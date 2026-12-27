// Order “travel to Sol”: the replicant teleports to Sol through its FTL Slingshot, scans the system there and comes back through the slingshot at Sol. The scan ends the last tutorial and releases the account into the wider game, for good.
// While it is away, its vessel at home stands empty. So it only leaves if a second replicant lives at home and may use its devices, all orders of the vessel are done, and a Maintenance Drone is on patrol there:
// a shot leaves a slingshot at 5%, and it needs 80% to fire (guide). Every step follows what the server reports, so the order survives restarts and lost replies.
import * as M from './dashboard/model.js';
import { shares, mainOnly, others } from './pilots.js';
export { shares };
import { running } from './hub-move.js';
import { queue } from './next-foothold.js';
import { patrol } from './upkeep.js';
import { frontIndex } from './printer.js';
import { finding } from './scout.js';

const READY = 80, PATIENCE = 2 * 60000, TRIES = 3, BOT = 'maintenance_drone', code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), percent = d => Math.round(d.operational_capacity ?? 100) + '%';
const isSling = d => d.device_type === 'ftl_slingshot';
// From the shot until it is back: its vessel at home is empty, so no other order may use it
export const away = p => !!(p.sol && p.sol.sent && !p.sol.returned);
export const busy = p => !!(p.sol && (p.sol.ready || p.sol.sent) && !p.sol.stay);
export const slingshot = (p, s) => { const u = p.sol || {}, l = [...s.devices, ...s.remote].filter(isSling), own = l.filter(d => code(d) !== (p.solTrip || {}).back); return l.find(d => code(d) === u.slingshot) || own.find(d => d.stowed_in_device_code === s.rep.hosted_device_code) || own.find(d => M.starOf(d.location) === M.starOf(s.here)) || null; };

// Someone has to stay at home who can act there. Otherwise the text says what is missing.
export function unstaffed(p, s) {
  const star = M.starOf((p.sol || {}).home || s.here), others = s.all.filter(e => e !== s.E), there = others.filter(e => !e.rep.travel && M.starOf(e.rep.location) === star);
  if (!there.length) return 'waits until a second replicant lives in ' + star + (others.length || p.clone ? '' : ', type “replicate” to order the copy');
  if (p.hubMove && !p.hubMove.finished) return 'waits until the System Hub is active at ' + p.hubMove.goal;
  if (!there.some(e => !e.host || e.host.device_type !== 'system_hub' || running(e.host))) return 'waits until the System Hub in ' + star + ' is active';
  return shares(s) ? null : 'waits until ' + there[0].rep.name + ' may use the devices of ' + s.E.rep.name + ', type “share devices” for that';
}
const before = (p, s) => mainOnly(p.foothold) ? 'comes after the foothold at ' + p.foothold.star : queue(p).length && !others(s).length ? 'comes after the foothold at ' + queue(p).at(-1).star : mainOnly(p.scouting) ? 'comes after the scouting tour' : p.clone ? 'comes after the copy of your replicant' : p.departure ? 'comes after the trip to ' + p.departure : p.assist ? 'comes after “' + ((p.helpRequests[p.assist] || {}).title || 'the request') + '”' : null;
const caretakers = (s, star) => s.devices.filter(d => d.device_type === BOT && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !d.delivery && !d.reserved && M.starOf(d.location) === star && (d.operational_capacity ?? 100) >= 50);
const onPatrol = d => [code(d), { command: 'set_directive', directive: 'patrol' }, code(d) + ' goes on patrol in ' + M.starOf(d.location) + ' and repairs the FTL Slingshot'];

// What comes next: { text, act: [device or null for the replicant, command, message], … }, or only { text } while waiting. stuck: worth a message, because it does not go on by itself.
export function nextStep(p, s, now) {
  const u = p.sol, star = M.starOf(u.home), at = M.starOf(s.place), who = s.E.rep.name, sling = slingshot(p, s), aboard = d => d.stowed_in_device_code === s.rep.hosted_device_code;
  if (!s.place || s.rep.travel) return { text: u.sent && !u.returned ? who + ' is being teleported' : 'waits until your vessel has arrived' };

  if (u.sent && at !== star) { // at Sol
    if (!u.scanned) return { text: who + ' is at Sol, next: scan the system', scan: true };
    if (u.stay) return { text: who + ' is at Sol and stays there until you type “come back from Sol”' };
    const l = s.devices.filter(d => isSling(d) && code(d) !== u.slingshot && (d.location === s.place || aboard(d))), back = l.find(d => (u.leads || {})[code(d)]) || l[0];
    if (!back) return { text: who + ' is at Sol and finds no slingshot for the way back', stuck: now - u.scanned > PATIENCE };
    if (u.back && now - u.back < PATIENCE) return { text: who + ' is on the way back' };
    if ((u.backTries || 0) >= TRIES) return { text: who + ' is at Sol, the way back was refused three times' + (u.error ? ': ' + u.error : '') + '. Type “come back from Sol” to try again', stuck: true };
    if (!(u.leads || {})[code(back)] && !u.anyway) return { text: who + ' is at Sol, but ' + name(back) + ' there does not seem to lead to the vessel at home. Type “come back from Sol” to use it anyway', stuck: true };
    // If a Maintenance Drone came with the vessel there, it stays with the slingshot, so that another trip is possible
    const bot = s.devices.find(d => d.device_type === BOT && !d.travel && (d.location === s.place || aboard(d))); if (bot && !u.anyway && !patrol(bot) && (aboard(bot) || bot.status === 'idle')) return { text: 'next: leave ' + name(bot) + ' at Sol for the slingshot', act: aboard(bot) ? [code(bot), { command: 'deploy' }, name(bot) + ' is set down at ' + s.place] : onPatrol(bot) };
    if (aboard(back)) return { text: 'next: set up the slingshot for the way back', act: [code(back), { command: 'deploy' }, name(back) + ' is set up at ' + s.place] };
    if ((back.operational_capacity ?? 100) < READY) return { text: who + ' is at Sol and waits until ' + name(back) + ' is repaired, it is at ' + percent(back) + ' and needs ' + READY + '%', stuck: !bot };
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
  if (away(p) && s.place && M.starOf(s.place) !== star) for (const d of s.devices.filter(d => isSling(d) && code(d) !== u.slingshot && (d.location === s.place || d.stowed_in_device_code === s.rep.hosted_device_code))) if ((u.leads ||= {})[code(d)] === undefined) {
    const x = d.linked_device !== undefined ? d : await device(code(d)); if (!x) continue; const goal = x.linked_device, m = goal && goal !== u.matrix ? await device(goal) : null; u.leads[code(d)] = !!goal && (goal === u.matrix || (m || {}).stowed_in_device_code === u.ship); sp.save();
  }
  const n = nextStep(p, s, now); if (!!u.ready !== !!n.ready) { u.ready = !!n.ready; sp.save(); }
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
  if (n.shot === 'back') Object.assign(u, { back: now, backTries: (u.backTries || 0) + 1, backWith: x.target }); sp.save(); // before the command: if the reply is lost, where the replicant is shows whether it worked
  try { await sp.act('POST', c ? '/devices/' + c : '/replicants/' + s.E.code + (n.shot ? '/teleport' : '/travel'), x, 'You ordered a trip to Sol'); u.error = null; }
  catch (e) { u.error = e.message; throw e; } finally { sp.expire(['replicant', 'devices', 'account']); }
  planner.note(text);
}
