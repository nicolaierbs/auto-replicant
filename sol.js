// Order “travel to Sol”: the replicant teleports to Sol through its FTL Slingshot, scans the system there and comes back through the slingshot at Sol. The scan ends the last tutorial and releases the account into the wider game, for good.
// While it is away, its vessel at home stands empty. So it only leaves if a second replicant lives at home and may use its devices, all orders of the vessel are done, and a Maintenance Drone is on patrol there:
// a shot leaves a slingshot at 5%, and it needs 80% to fire (guide). If the one at Sol is still worn from the last trip, the replicant gets it repaired first (repairAtSol). Every step follows what the server reports, so the order survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { shares, mainOnly, settlers, mainFoothold } from './pilots.js';
export { shares };
import { running } from './hub-move.js';
import { due } from './next-foothold.js';
import { patrol } from './upkeep.js';
import { frontIndex } from './printer.js';
import { amounts } from './transport.js';
import { finding } from './scout.js';
import { hunts } from './bill.js';

const READY = 80, PATIENCE = 2 * 60000, HOLD = 5 * 60000, MAX_SITES = 5, KIT = ['mining_drone', 'survey_drone'], TRIES = 3, BOT = 'maintenance_drone', code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), percent = d => Math.round(d.operational_capacity ?? 100) + '%';
const isSling = d => d.device_type === 'ftl_slingshot', isFree = d => /^(idle|reserved)$/.test(d.status) && !d.travel, starAt = d => M.starOf(d.location || (d.travel || {}).final_destination || (d.travel || {}).destination);
// From the shot until it is back: its vessel at home is empty, so no other order may use it
export const away = p => !!(p.sol && p.sol.sent && !p.sol.returned);
export const busy = p => !!(p.sol && (p.sol.ready || p.sol.sent) && !p.sol.stay);
export const slingshot = (p, s) => { const u = p.sol || {}, l = [...s.devices, ...s.remote].filter(isSling), own = l.filter(d => code(d) !== (p.solTrip || {}).back); return l.find(d => code(d) === u.slingshot) || own.find(d => d.stowed_in_device_code === s.rep.hosted_device_code) || own.find(d => M.starOf(d.location) === M.starOf(s.here)) || null; };

// While the replicant gets the slingshot at Sol repaired, no automation sends the drones there elsewhere
export const keeps = (p, d) => !!(p.sol && p.sol.repair && M.starOf(d.location) === M.starOf(p.sol.repair) && [...KIT, BOT].includes(d.device_type));
// What the next trip will find there, for the question before it starts
export function worn(p, s) {
  const l = [...s.devices, ...s.remote], back = p.solTrip && l.find(d => code(d) === p.solTrip.back); if (!p.solTrip || (back && (back.operational_capacity ?? 100) >= READY)) return ''; const bot = back && l.find(d => d.device_type === BOT && starAt(d) === M.starOf(back.location)), who = s.E.rep.name;
  return bot ? ' The slingshot at Sol was used on your last trip. ' + name(bot) + ' looks after it, and ' + who + ' waits there if it is not at ' + READY + '% yet.'
    : ' Careful: the slingshot at Sol ' + (back ? 'is at ' + percent(back) + ' since' : 'was used on') + ' your last trip, and nobody repairs it there. So ' + who + ' first mines at the belt of Sol, prints a Maintenance Drone with the vessel there and only comes back once the slingshot is at ' + READY + '%. That can take hours, and your vessel at home stands empty meanwhile.';
}

// Someone has to stay at home who can act there. Otherwise the text says what is missing.
export function unstaffed(p, s) {
  const star = M.starOf((p.sol || {}).home || s.here), others = s.all.filter(e => e !== s.E), there = others.filter(e => !e.rep.travel && M.starOf(e.rep.location) === star);
  if (!there.length) return 'waits until a second replicant lives in ' + star + (others.length || p.clone ? '' : ', type “replicate” to order the copy');
  if (p.hubMove && !p.hubMove.finished) return 'waits until the System Hub is active at ' + p.hubMove.goal;
  if (!there.some(e => !e.host || e.host.device_type !== 'system_hub' || running(e.host))) return 'waits until the System Hub in ' + star + ' is active';
  return shares(s) ? null : 'waits until ' + there[0].rep.name + ' may use the devices of ' + s.E.rep.name + ', type “share devices” for that';
}
const before = (p, s) => hunts(p, s.E.code) ? 'comes after the search for Bill' : mainFoothold(p) ? 'comes after the foothold at ' + mainFoothold(p).star : due(p, s).length && !settlers(s).length ? 'comes after the foothold at ' + due(p, s).at(-1).star : mainOnly(p.scouting) ? 'comes after the scouting tour' : p.clone ? 'comes after the copy of your replicant' : p.departure ? 'comes after the trip to ' + p.departure : p.assist ? 'comes after “' + ((p.helpRequests[p.assist] || {}).title || 'the request') + '”' : null;
const caretakers = (s, star) => s.devices.filter(d => d.device_type === BOT && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !d.delivery && !d.reserved && M.starOf(d.location) === star && (d.operational_capacity ?? 100) >= 50);
const onPatrol = d => [code(d), { command: 'set_directive', directive: 'patrol' }, code(d) + ' goes on patrol in ' + M.starOf(d.location) + ' and repairs the FTL Slingshot'];

// The slingshot for the way back is worn, and no Maintenance Drone is at Sol. The vessel there flies to the belt, its drones mine what one costs, and it prints one. That one stays on patrol, so later trips need none of this.
function repairAtSol(p, s, now, back) {
  const u = p.sol, q = M.stations(s.E.system).find(x => x.belt), belt = (q || {}).code, cost = s.costs[BOT], intro = s.E.rep.name + ' is at Sol. ' + name(back) + ' is at ' + percent(back) + ' and needs ' + READY + '% for the way back. ', l = s.rep.printing;
  if (!cost || !belt) return { text: intro + (cost ? 'There is no known belt to mine the material for a Maintenance Drone' : 'You have no blueprint for a Maintenance Drone that could repair it'), stuck: true };
  const out = (text, act = null, more = {}) => ({ text: intro + text, repair: belt, ...(act ? { act } : {}), ...more }), job = u.job && now - u.job.t < (s.duration[u.job.type] || 0) * 1000 + PATIENCE ? u.job.type : null;
  if (l || job || (s.rep.print_queue || []).length) return out('The vessel there prints ' + M.typeName(l ? l.device_type : job || s.rep.print_queue[0].device_type || 'something'));
  if (s.place !== belt) return out('Next: fly to ' + belt + ' to mine the material for a Maintenance Drone', [null, { destination: belt }, s.E.rep.name + ' flies to ' + belt + ' to mine the material for a Maintenance Drone']);
  const stock = s.L.inv[belt] || {}, lacks = t => Object.fromEntries(M.RES.map(r => [r, ((s.costs[t] || {})[r] || 0) - Math.floor(stock[r] || 0)]).filter(([, n]) => n > 0)), open = lacks(BOT), print = (type, why) => out('Next: print ' + M.typeName(type) + why, [null, { device_type: type }, 'The vessel at Sol prints ' + M.typeName(type) + why], { shipPrint: type });
  if (!Object.keys(open).length) return print(BOT, ' for the slingshot');
  const held = d => (u.held || {})[code(d)] > now, kit = s.devices.filter(d => KIT.includes(d.device_type) && !held(d)).sort((a, b) => KIT.indexOf(a.device_type) - KIT.indexOf(b.device_type)), there = kit.filter(d => d.location === belt && !d.travel);
  const stowed = kit.find(d => d.stowed_in_device_code === s.rep.hosted_device_code); if (stowed) return out('Next: set down ' + name(stowed), [code(stowed), { command: 'deploy' }, name(stowed) + ' is set down at ' + belt]);
  const stray = kit.find(d => isFree(d) && !d.tracking_site && !p.pinned[code(d)] && d.location && d.location !== belt && M.starOf(d.location) === M.starOf(belt)); if (stray) return out('Next: bring ' + name(stray) + ' to the belt', [code(stray), { command: 'travel', destination: belt }, name(stray) + ' flies to ' + belt]);
  const all = s.devices.filter(d => KIT.includes(d.device_type) && (d.location === belt || starAt(d) === M.starOf(belt))), searchers = all.filter(d => d.device_type === 'survey_drone'), diggers = all.filter(d => d.device_type === 'mining_drone'), room = !((u.sites || 0) + searchers.filter(d => /^search/.test(d.status)).length >= MAX_SITES);
  const searcher = room && there.find(d => d.device_type === 'survey_drone' && isFree(d) && !d.tracking_site); if (searcher) return out('Next: search the belt', [code(searcher), { command: 'search' }, code(searcher) + ' searches ' + belt + ' for a site']);
  // Every drone mines what takes longest, until it is complete or the open sites hold no more of it
  const can = Object.keys(open).filter(r => !u.open || u.open.includes(r)), at = d => (d.mining || {}).resource_type, rate = r => M.LEVEL[q.belt.resources[r]] || 1;
  for (const d of there) if (d.device_type === 'mining_drone' && (d.mining || isFree(d)) && !can.includes(at(d)) && !(d.mining && p.pinned[code(d)] === at(d))) {
    const time = r => open[r] / rate(r) / (diggers.filter(x => x !== d && at(x) === r).length + 1), r = can.slice().sort((a, b) => time(b) - time(a))[0]; if (r) return out('Next: mine ' + M.RES_NAME[r], [code(d), { command: d.mining ? 'retarget' : 'start_mining', resource_type: r }, code(d) + ' mines ' + M.RES_NAME[r] + ' at ' + belt]);
  }
  const missing = 'For a Maintenance Drone that repairs it, ' + amounts(open) + ' are still missing at ' + belt;
  if (!diggers.length) return out(missing + ', and no Mining Drone is there', null, { stuck: true });
  if (can.length || searchers.some(d => /^search/.test(d.status) || d.travel)) return out(missing);
  // Sites stay open, so another Survey Drone has to find what the open ones do not hold
  return room && s.costs.survey_drone && !Object.keys(lacks('survey_drone')).length ? print('survey_drone', ' to find more sites') : out(missing + ', and the open sites hold none of it', null, { stuck: true });
}

// What comes next: { text, act: [device or null for the replicant, command, message], … }, or only { text } while waiting. stuck: worth a message, because it does not go on by itself.
export function nextStep(p, s, now) {
  const u = p.sol, star = M.starOf(u.home), at = M.starOf(s.place), who = s.E.rep.name, sling = slingshot(p, s), aboard = d => d.stowed_in_device_code === s.rep.hosted_device_code;
  if (s.rep.travel && u.sent && !u.returned && (u.repair || u.scanned) && s.rep.travel.destination && M.starOf(s.rep.travel.destination) !== star) return { text: who + ' is at Sol and flies to ' + s.rep.travel.destination, repair: u.repair };
  if (!s.place || s.rep.travel) return { text: u.sent && !u.returned ? who + ' is being teleported' : 'waits until your vessel has arrived' };

  if (u.sent && at !== star) { // at Sol
    if (!u.scanned) return { text: who + ' is at Sol, next: scan the system', scan: true };
    if (u.stay) return { text: who + ' is at Sol and stays there until you type “come back from Sol”' };
    const l = s.devices.filter(d => isSling(d) && code(d) !== u.slingshot && (M.starOf(d.location) === at || aboard(d))), back = l.find(d => (u.leads || {})[code(d)]) || l[0];
    if (!back) return { text: who + ' is at Sol and finds no slingshot for the way back', stuck: now - u.scanned > PATIENCE };
    if (u.back && now - u.back < PATIENCE) return { text: who + ' is on the way back' };
    if ((u.backTries || 0) >= TRIES) return { text: who + ' is at Sol, the way back was refused three times' + (u.error ? ': ' + u.error : '') + '. Type “come back from Sol” to try again', stuck: true };
    if (!(u.leads || {})[code(back)] && !u.anyway) return { text: who + ' is at Sol, but ' + name(back) + ' there does not seem to lead to the vessel at home. Type “come back from Sol” to use it anyway', stuck: true };
    // A Maintenance Drone at Sol stays there with the slingshot, so that another trip is possible
    const bot = s.devices.find(d => d.device_type === BOT && (starAt(d) === at || aboard(d))), tired = (back.operational_capacity ?? 100) < READY; if (bot && (tired || !u.anyway) && !patrol(bot) && (aboard(bot) || isFree(bot))) return { text: 'next: leave ' + name(bot) + ' at Sol for the slingshot', act: aboard(bot) ? [code(bot), { command: 'deploy' }, name(bot) + ' is set down at ' + s.place] : onPatrol(bot) };
    if (aboard(back)) return { text: 'next: set up the slingshot for the way back', act: [code(back), { command: 'deploy' }, name(back) + ' is set up at ' + s.place] };
    if (tired && !bot) return repairAtSol(p, s, now, back);
    if (s.rep.printing || (s.rep.print_queue || []).length) return { text: who + ' is at Sol and comes back once the vessel there has finished printing' };
    if (s.place !== back.location) return { text: 'next: fly back to the slingshot', act: [null, { destination: back.location }, who + ' flies back to ' + name(back) + ' at ' + back.location] };
    if (tired) return { text: who + ' is at Sol and waits until ' + name(bot) + ' has repaired ' + name(back) + ', it is at ' + percent(back) + ' and needs ' + READY + '%' };
    return { text: 'next: come back to ' + star, shot: 'back', act: [null, { target: code(back) }, who + ' comes back through ' + name(back)] };
  }
  if (at !== star) return { text: 'starts once your vessel is back in ' + star };

  const bots = caretakers(s, star), duty = bots.find(patrol), next = bots.filter(d => d.status === 'idle' && !(d.ami_directive || {}).name && !p.pinned[code(d)] && code(d) !== (p.running || {}).code && code(d) !== (p.running || {}).bot).find(d => !s.bot || code(d) !== code(s.bot));
  if (u.sent && (u.scanned || u.returned)) { // back home: the order ends when the slingshot could fire again
    if (!sling || (sling.operational_capacity ?? 100) >= READY) return { text: 'is done', returned: true, finished: true };
    return { text: who + ' is back. ' + name(sling) + ' is at ' + percent(sling) + (duty ? ' and gets repaired by ' + name(duty) : ' and waits for a Maintenance Drone'), returned: true, ...(!duty && next ? { act: onPatrol(next) } : {}) };
  }
  if (u.sent && now - u.sent < PATIENCE) return { text: who + ' is being teleported' };
  if ((u.tries || 0) >= TRIES) return { text: 'was refused three times' + (u.error ? ': ' + u.error : ''), giveUp: true };

  const open = unstaffed(p, s) || before(p, s); if (open) return { text: open };
  // One stays on patrol for the slingshot. The base keeps its own for the repairs of the plan, so a second one is printed if there is only one.
  if (!duty) return next ? { text: 'next: assign ' + name(next) + ' to the slingshot', act: onPatrol(next) } : { text: 'waits for a Maintenance Drone that can repair the slingshot', print: BOT };
  if (s.rep.printing || (s.rep.print_queue || []).length || (p.onsite && p.onsite.list.length)) return { text: 'leaves once your vessel has finished printing', ready: true };
  if (!sling) return { text: 'finds no FTL Slingshot', stuck: true };
  if (sling.stowed_in_device_code && !aboard(sling)) return { text: 'waits until ' + name(sling) + ' is unloaded, it is stowed in ' + sling.stowed_in_device_code, stuck: true };
  const place = aboard(sling) ? u.home : sling.location; if (s.place !== place) return { text: 'next: fly to ' + place, ready: true, act: [null, { destination: place }, 'Your vessel flies to ' + place + ' for the trip to Sol'] };
  if (aboard(sling)) return { text: 'next: set up the slingshot', ready: true, act: [code(sling), { command: 'deploy' }, name(sling) + ' is set up at ' + place] };
  if (u.link === null) return { text: name(sling) + ' is not linked to an empty matrix', stuck: true };
  if ((sling.operational_capacity ?? 100) < READY) return { text: 'waits until ' + name(duty) + ' has repaired the slingshot, it is at ' + percent(sling) + ' and needs ' + READY + '%', ready: true };
  return { text: 'next: teleport to Sol', ready: true, shot: 'sent', act: [null, { target: code(sling) }, who + ' teleports to Sol through ' + name(sling)] };
}

export async function travelToSol(planner, s, now) {
  const p = planner.p, u = p.sol, sp = planner.sp; if (!u) return;
  // Where do the slingshots lead? The one at Sol has to lead to the matrix that stays behind in the vessel at home.
  const own = slingshot(p, s), star = M.starOf(u.home), device = c => sp.get('/devices/' + c).catch(() => undefined);
  if (!u.sent && own && u.link === undefined && s.place && !before(p, s) && !unstaffed(p, s)) { const d = own.linked_device !== undefined ? own : await device(code(own)); if (d) u.link = d.linked_device || null; }
  if (away(p) && s.place && M.starOf(s.place) !== star) for (const d of s.devices.filter(d => isSling(d) && code(d) !== u.slingshot && (M.starOf(d.location) === M.starOf(s.place) || d.stowed_in_device_code === s.rep.hosted_device_code))) if ((u.leads ||= {})[code(d)] === undefined) {
    const x = d.linked_device !== undefined ? d : await device(code(d)); if (!x) continue; const goal = x.linked_device, m = goal && goal !== u.matrix ? await device(goal) : null; u.leads[code(d)] = !!goal && (goal === u.matrix || (m || {}).stowed_in_device_code === u.ship); sp.save();
  }
  if (u.repair && s.place === u.repair) { const l = ((await sp.get('/locations/' + u.repair).catch(() => null)) || {}).resource_sites; if (l) { u.sites = l.filter(x => x.site_type !== 'salvage').length; u.open = M.RES.filter(r => l.some(x => !x.depleted && (x.resources_remaining_pct || {})[r] > 0)); } }
  const n = nextStep(p, s, now); if ((u.repair || null) !== (n.repair || null)) { u.repair = n.repair || null; sp.save(); } if (!!u.ready !== !!n.ready) { u.ready = !!n.ready; sp.save(); }
  if (n.stuck && u.reported !== n.text) { u.reported = n.text; planner.note('The trip to Sol: ' + n.text); sp.save(); }
  if (n.giveUp) { p.sol = null; sp.save(); planner.decision('The trip to Sol is called off', 'It ' + n.text); return; }
  if (n.returned && !u.returned) { u.returned = now; p.solTrip = { t: now, back: u.backWith || null }; sp.save(); planner.decision(s.E.rep.name + ' is back from Sol', 'You ordered the trip there and back'); }
  if (n.finished) { p.sol = null; sp.save(); planner.decision('The trip to Sol is finished' + (own ? ', the slingshot is at ' + percent(own) + ' again' : ''), 'You ordered it'); return; }
  if (n.print && !u.printed) { u.printed = true; if (!p.prints.includes(n.print) && !s.running.some(x => x.type === n.print) && s.costs[n.print]) { p.prints.splice(frontIndex(p, s.printer, s.duration[n.print] || 0, now), 0, n.print); planner.decision('Maintenance Drone added to the print list', 'The slingshot for the trip to Sol needs one that repairs it, and the base keeps its own'); } sp.save(); return; }
  if (n.scan) {
    try { await sp.act('POST', '/replicants/' + s.E.code + '/scan', {}, 'The scan of Sol ends the last tutorial'); }
    catch (e) { u.scanTries = (u.scanTries || 0) + 1; sp.save(); if (u.scanTries < 5) throw e; planner.decision('Sol could not be scanned, ' + s.E.rep.name + ' comes back without it', e.message); }
    finally { sp.expire(['replicant', 'devices', 'tutorial', 'account', 'stars']); }
    const failed = (u.scanTries || 0) >= 5; u.scanned = now; sp.save(); if (!failed) { const d = await sp.get('/locations/' + M.starOf(s.place)).catch(() => null); planner.note('Sol scanned' + (d && d.planets ? ': ' + finding(d) : '')); } return;
  }
  if (!n.act) return; const [c, x, text] = n.act, key = c || s.E.code; if (now - (planner.movedAt[key] || 0) < 9000) return; planner.movedAt[key] = now;
  if (n.shot === 'sent') Object.assign(u, { sent: now, tries: (u.tries || 0) + 1, slingshot: x.target, ship: s.rep.hosted_device_code, matrix: code(s.devices.find(d => d.device_type === 'replicant_matrix' && d.stowed_in_device_code === s.rep.hosted_device_code) || { device_code: null }) });
  if (n.shipPrint) u.job = { type: n.shipPrint, t: now }; if (c && n.repair) (u.held ||= {})[c] = now + 25000; // the list may still show the old state
  if (n.shot === 'back') Object.assign(u, { back: now, backTries: (u.backTries || 0) + 1, backWith: x.target }); sp.save(); // before the command: if the reply is lost, where the replicant is shows whether it worked
  try { await sp.act('POST', c ? '/devices/' + c : '/replicants/' + s.E.code + (n.shot ? '/teleport' : n.shipPrint ? '/print' : '/travel'), x, n.repair ? 'The slingshot at Sol is worn and has to be repaired for the way back' : 'You ordered a trip to Sol'); u.error = null; }
  catch (e) { u.error = e.message; if (c && n.repair) u.held[c] = now + HOLD; if (n.shipPrint && e.status >= 400 && e.status < 500) u.job = null; sp.save(); throw e; } finally { sp.expire(['replicant', 'devices', 'account']); } // whoever is refused does not hold up the others
  planner.note(text);
}
