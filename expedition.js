// Order “look for blueprints for PLACE at STAR and STAR”: a replicant flies to far systems with life, lets its Survey Drones scan the planets there and meets what the inhabitants ask for.
// According to the guide a request already unlocks the blueprint of every device it asks for, so finding one may be enough. Requests for materials are met from two Cargo Freighters that fly ahead, because every one that is met makes the next ones more interesting.
// There is no relay that far out: only what is in the system of the pilot can be steered. So its drones come back aboard before it flies on, and it picks the freighters up where they are.
// As soon as a blueprint is known that the megastructure still needs, another replicant can bring such devices from the base (then, contribute.js).
import * as M from './dashboard/model.js';
import { unknown } from './automation.js';
import { missing as lacks, handOver } from './transport.js';
import { knownStars } from './observatory.js';
import { needs, things, startGift } from './contribute.js';
import { settlers } from './pilots.js';

export const DRONES = 4, LOADS = [{ structural: 400, carbon: 100 }, { conductive: 250, silicates: 200, carbon: 50 }], MORE = 6; // what the inhabitants of our own systems have asked for so far, and how many unexplored stars come after the ones that were named
const TRIES = 3, BATCH = 8, SPARE = 2, PIN = 'expedition', DRONE = 'survey_drone', FREIGHT = 'cargo_freighter', code = d => d.device_code, sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0), gone = err => err.status >= 400 && err.status < 500 && err.status !== 429, short = (t, n = 160) => String(t || '').slice(0, n);
const idle = d => !d.travel && /^(idle|reserved|inactive|deployed)?$/.test(d.status || ''), loose = d => idle(d) && !d.stowed_in_device_code && !d.attached_to_device_code, goal = d => (d.travel || {}).final_destination || (d.travel || {}).destination, due = t => Date.parse((t || {}).final_arrives_at || (t || {}).arrives_at) || null, name = d => M.typeName(d.device_type) + ' ' + code(d);
const amounts = o => M.RES.filter(r => o[r] > 0).map(r => o[r] + ' ' + M.RES_NAME[r]).join(', '), cargo = f => Object.fromEntries((f.cargo || []).map(c => [c.resource_type, c.quantity])), list = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] || '';
// No automation uses what goes along, and its vessel neither prints nor takes other orders once it is loaded
export const joins = (p, d) => !!p.quest && [...p.quest.codes, ...p.quest.freight].includes(code(d));
export const setsOut = (p, c) => !!p.quest && p.quest.who === c && !!p.quest.locked;
export const travels = (p, c) => !!p.quest && p.quest.who === c;

// Where to look first in a system: a Super Earth is home to the Waiolani, then the habitable zone, then the nearest
const rank = x => /super.?earth/i.test(x.type || '') * 2 + !!x.in_habitable_zone;
export const bestPlanet = system => ((system || {}).planets || []).slice().sort((a, b) => rank(b) - rank(a) || (a.orbital_distance_au || 0) - (b.orbital_distance_au || 0))[0] || null;
const bestFirst = (goals, system) => { const w = c => { const x = (system.planets || []).find(q => c === q.designation || c.startsWith(q.designation + '-')); return x ? rank(x) : 0; }; return goals.slice().sort((a, b) => !!a.moon - !!b.moon || w(b.code) - w(a.code) || a.au - b.au); };
// Requests found on the way that can be met with materials alone
const asked = (p, star) => Object.entries(p.helpRequests || {}).filter(([, h]) => M.starOf(h.place) === star);
export const wantedNow = (u, costs) => u.want.filter(t => costs[t]);

// What comes next: { text } with acts: [[path, body, message]], and pick, print, lock, done, meet, more, finished for the plan. systems: star → its map, goals: places without a scan where the pilot is
export function nextStep(p, s, systems = {}, goals = []) {
  const u = p.quest, e = s.all.find(x => x.code === u.who); if (!e) return { text: 'waits until its replicant reports again' }; if (u.held) return { text: 'stands still. ' + u.held + ' Type “go on with the expedition” to try again', held: true };
  const who = e.rep.name, ship = e.rep.hosted_device_code, fleet = [...s.devices, ...s.remote], find = c => fleet.find(d => code(d) === c), v = find(ship) || {}, flight = e.rep.travel, at = flight ? null : e.rep.location, star = M.starOf(at), home = M.starOf(u.home), inv = s.L.inv;
  const drones = u.codes.map(find).filter(Boolean), hold = drones.filter(d => d.stowed_in_device_code === ship), out = drones.filter(d => !hold.includes(d)), freight = u.freight.map(find).filter(Boolean), away = freight.filter(f => M.starOf(goal(f) || f.location) !== home);
  const fly = (to, why = '') => ({ text: 'next: ' + who + ' flies to ' + to + why, key: to, acts: [['/replicants/' + u.who + '/travel', { destination: to }, who + ' flies to ' + to + why]] }), few = (l, f, text) => ({ text, acts: l.slice(0, BATCH).map(f) }), order = (d, b, text) => ['/devices/' + code(d), b, text], wait = (text, t) => ({ text, until: t || null });
  const fill = f => { const i = u.freight.indexOf(code(f)), load = Object.fromEntries(Object.entries(LOADS[i % LOADS.length]).map(([r, n]) => [r, Math.min(n, Math.floor(s.stock[r] || 0))]).filter(([, n]) => n > 0)); return sum(load) >= 400 ? { text: 'next: load ' + name(f), acts: [order(f, { command: 'collect_resources', resources: load }, name(f) + ' loads ' + amounts(load) + ' for the expedition')] } : null; };
  // A freighter that another order took along comes back, loads and flies after the vessel (seen on 2026-12-30: both had left for a transport in the round they were picked). It can be steered from home, so nobody has to be there.
  const strays = freight.filter(f => f.in_control_range !== false && loose(f) && M.starOf(f.location) !== star && ![...u.seen, ...u.stars].includes(M.starOf(f.location))), lost = strays.find(f => f.location !== u.home); if (lost) return { text: 'next: ' + name(lost) + ' comes back to ' + u.home, acts: [order(lost, { command: 'travel', destination: u.home }, name(lost) + ' comes back to ' + u.home + ' for the expedition')] };
  const owed = (Object.entries(p.helpRequests || {}).find(([id, h]) => !h.settled && u.seen.includes(M.starOf(h.place)) && !(u.no || {})[id] && !(h.devices || []).length) || [])[1]; // a request it has found, but could not meet yet
  if (u.gone && !u.ending && (owed || u.stars.length) && strays.length) { const f = strays[0], to = owed ? owed.place : target(u.stars[0], systems), n = f.cargo_used > 0 ? { text: 'next: ' + name(f) + ' flies after ' + who, acts: [order(f, { command: 'travel', destination: to }, name(f) + ' flies after ' + who + ' to ' + to + ' with ' + amounts(cargo(f)))] } : fill(f); if (n) return n; }
  if (!u.gone) {
    // Two freighters with materials and the drones first. The base keeps two freighters for itself.
    if (u.freight.length < LOADS.length) {
      const other = [(p.shop || {}).freight, (p.jobs || {}).freight], l = fleet.filter(d => d.device_type === FREIGHT && !other.includes(code(d)) && !joins(p, d)), free = l.filter(d => d.location === u.home && d.in_control_range !== false && loose(d) && !(d.cargo_used > 0) && !p.pinned[code(d)] && !d.busy), need = LOADS.length - u.freight.length, spare = l.length - SPARE;
      if (spare > 0 && free.length) { const l = free.slice(0, Math.min(need, spare)); return { text: 'next: pick ' + list(l.map(name)), pick: { freight: l.map(code) } }; } // all at once, otherwise a transport takes the next one
      const coming = p.prints.filter(t => t === FREIGHT).length + s.running.filter(x => x.type === FREIGHT).length + s.printer.reduce((a, x) => a + x.waitingPrints.filter(t => t === FREIGHT).length, 0), lack = need - Math.max(0, spare) - coming;
      return { text: 'waits until ' + (need === 1 ? 'a Cargo Freighter is' : need + ' Cargo Freighters are') + ' free at ' + u.home, ...(lack > 0 ? { print: { type: FREIGHT, n: lack } } : {}), seeks: spare > 0 };
    }
    const empty = freight.find(f => loose(f) && f.location === u.home && !(f.cargo_used > 0)); if (empty) return fill(empty) || wait('waits until ' + amounts(LOADS[u.freight.indexOf(code(empty)) % LOADS.length]) + ' are in stock'); const under = u.locked ? null : freight.find(f => f.travel || f.location !== u.home); if (under) return wait('waits for ' + name(under), due(under.travel));
    if (u.codes.length < DRONES) {
      const l = s.devices.filter(d => d.device_type === DRONE && d.location === u.home && loose(d) && !d.stays && !d.delivery && !d.reserved && !d.kept && !d.tracking_site && !joins(p, d) && !p.pinned[code(d)] && !p.repairs.includes(code(d))).slice(0, DRONES - u.codes.length); if (l.length) return { text: 'next: pick ' + things(DRONE, l.length), pick: { codes: l.map(code) } };
      const lack = DRONES - u.codes.length - p.prints.filter(t => t === DRONE).length - s.running.filter(x => x.type === DRONE).length - s.printer.reduce((a, x) => a + x.waitingPrints.filter(t => t === DRONE).length, 0); return { text: 'waits for ' + things(DRONE, DRONES - u.codes.length), ...(lack > 0 ? { print: { type: DRONE, n: lack } } : {}) };
    }
    if (!u.locked) return flight || at !== u.home || (p.departures || {})[u.who] || (p.helps || {})[u.who] || v.status !== 'idle' || e.rep.printing || (e.rep.print_queue || []).length ? wait('has everything ready and waits until ' + who + '’s vessel is free at ' + u.home) : { text: 'next: load ' + who + '’s vessel', lock: true };
    if (flight) return wait(who + ' is on its way to ' + goal(e.rep), due(flight)); const busy = out.filter(d => !loose(d)); if (busy.length) return wait('waits until ' + name(busy[0]) + ' is free');
    if (out.length) { const lost = out.find(d => d.location !== u.home); return lost ? few([lost], d => order(d, { command: 'travel', destination: u.home }, name(d) + ' comes to ' + u.home), 'gathers its drones') : few(out, d => d.replicant_code !== u.who && !(u.kept || []).includes(code(d)) ? order(d, { command: 'change_owner', target: u.who }, 'hand ' + name(d) + ' over to ' + who) : order(d, { command: 'stow', target: ship }, 'take ' + name(d) + ' aboard'), 'loads its drones, ' + hold.length + ' are aboard'); }
    const first = target(u.stars[0], systems), waiting = freight.filter(f => loose(f) && M.starOf(f.location) === home); if (waiting.length) return few(waiting, f => order(f, { command: 'travel', destination: first }, name(f) + ' flies ahead to ' + first + ' with ' + amounts(cargo(f))), 'sends its freighters ahead');
    return fly(first, ' with ' + things(DRONE, hold.length));
  }
  if (flight) return wait(who + ' is on its way to ' + goal(e.rep), due(flight));
  // Bring the drones back aboard. Whoever is left in another system gets picked up.
  const gather = () => { const here = out.filter(d => M.starOf(goal(d) || d.location) === star); if (!here.length) return out.length ? fly(M.starOf(goal(out[0]) || out[0].location), ' to pick up ' + name(out[0])) : null; const ready = here.filter(loose), near = ready.filter(d => d.location === at), far = ready.filter(d => d.location !== at); return near.length ? few(near, d => order(d, { command: 'stow', target: ship }, 'take ' + name(d) + ' aboard'), 'takes its drones aboard') : far.length ? few(far, d => order(d, { command: 'travel', destination: at }, name(d) + ' comes back to ' + who), 'gathers its drones') : wait('waits for its drones at ' + star, due(here[0].travel)); };
  if (star === home) {
    if (!u.ending && u.stars.length) return fly(target(u.stars[0], systems)); if (at !== u.home) return fly(u.home); // it was called back and sent out again
    if (hold.length) return few(hold, d => order(d, { command: 'deploy' }, 'unload ' + name(d)), 'unloads its drones'); const full = freight.filter(f => loose(f) && f.location === u.home && f.cargo_used > 0); if (full.length) return few(full, f => order(f, { command: 'deposit_resources' }, 'unload ' + name(f)), 'unloads its freighters');
    const stray = away.find(f => !f.travel); if (stray) return fly(stray.location, ' to pick up ' + name(stray)); const flying = freight.find(f => f.travel); return flying ? wait('waits for ' + name(flying), due(flying.travel)) : { text: 'is done', finished: true };
  }
  const system = systems[star], open = u.stars.includes(star), met = asked(p, star);
  if (open && !u.ending) { // looks around here
    if (!system || !system.system_scanned) return { text: 'next: scan ' + star, key: star, acts: [['/replicants/' + u.who + '/scan', {}, 'scan ' + star]] };
    if (!system.life_detected) return { text: star + ' has no life', done: star };
    const left = bestFirst(goals.filter(g => !(u.skip || []).includes(g.code) && !(g.moon && met.length)), system), scanning = out.filter(d => !loose(d));
    if (left.length || scanning.length) {
      if (hold.length) { const b = left[0] && left[0].code; if (b && !goals.some(g => g.code === at)) return fly(b, ' to set down its drones'); return few(hold, d => order(d, { command: 'deploy' }, 'set down ' + name(d) + ' at ' + at), 'sets down its drones at ' + at); }
      const taken = new Set(scanning.map(d => goal(d) || d.location)), acts = []; for (const d of out.filter(loose)) { const g = left.find(x => x.code === d.location && !taken.has(x.code)) || left.find(x => !taken.has(x.code) && !out.some(q => loose(q) && q.location === x.code)); if (!g) continue; taken.add(g.code); acts.push(g.code === d.location ? order(d, { command: 'scan' }, name(d) + ' scans ' + g.code) : order(d, { command: 'travel', destination: g.code }, name(d) + ' flies to ' + g.code + ' to scan it')); }
      return { text: 'scans ' + star + ', ' + left.length + (left.length === 1 ? ' place' : ' places') + ' to go', acts };
    }
    return gather() || { text: star + ' is explored', done: star };
  }
  const back = gather(); if (back) return back;
  // Requests found so far, as long as the freighters carry what they need. One that is only being loaded at home counts too: the vessel explores on meanwhile and comes back to the request.
  const coming = freight.filter(f => !(f.cargo_used > 0) && M.starOf(goal(f) || f.location) === home && (f.travel || fill(f))); let later = false;
  if (!u.ending) for (const [id, h] of Object.entries(p.helpRequests || {})) {
    if (h.settled || !u.seen.includes(M.starOf(h.place)) || (u.no || {})[id]) continue; const m = lacks(h, inv), there = M.starOf(h.place);
    if ((h.devices || []).length) return { text: '“' + h.title + '” asks for devices', refuse: [id, 'it asks for ' + list(h.devices.map(x => things(x.type, x.n)))] };
    if (!sum(m)) return at === h.place ? { text: 'next: complete “' + h.title + '” at ' + h.place, meet: id } : fly(h.place, ' to complete “' + h.title + '”');
    const l = freight.filter(f => M.RES.some(r => m[r] > 0 && cargo(f)[r] > 0)), all = l.reduce((a, f) => { const c = cargo(f); for (const r in c) a[r] = (a[r] || 0) + c[r]; return a; }, {}), rest = Object.fromEntries(Object.entries(m).map(([r, n]) => [r, n - (all[r] || 0)]).filter(([, n]) => n > 0)); if (sum(rest)) { if (Object.entries(rest).every(([r, n]) => coming.reduce((a, f) => a + (LOADS[u.freight.indexOf(code(f)) % LOADS.length][r] || 0), 0) >= n)) { later = true; continue; } return { text: '“' + h.title + '” needs more', refuse: [id, 'the freighters lack ' + amounts(rest)] }; }
    const first = l.find(f => f.travel && goal(f) !== h.place), parked = l.find(f => !f.travel && f.location !== h.place), ready = l.find(f => !f.travel && f.location === h.place), x = first ? M.starOf(goal(first)) : parked ? M.starOf(parked.location) : ready ? there : null;
    if (x && x !== star) return fly(first ? goal(first) : parked ? parked.location : h.place, ' for “' + h.title + '”'); if (first) return wait('waits for ' + name(first) + ' at ' + star, due(first.travel));
    if (parked) return { text: 'next: send ' + name(parked) + ' to ' + h.place, acts: [order(parked, { command: 'travel', destination: h.place }, name(parked) + ' flies to ' + h.place + ' for “' + h.title + '”')] };
    if (ready) { const c = cargo(ready), part = Object.fromEntries(Object.entries(m).map(([r, n]) => [r, Math.min(n, c[r] || 0)]).filter(([, n]) => n > 0)); return { text: 'next: unload ' + name(ready), acts: [order(ready, { command: 'deposit_resources', resources: part }, name(ready) + ' unloads ' + amounts(part) + ' at ' + h.place)] }; }
    return star === there ? wait('waits for its freighters at ' + h.place, due(l[0].travel)) : fly(h.place, ' to complete “' + h.title + '”');
  }
  if (later && !u.stars.length) return wait('waits for ' + name(coming[0]) + ', which gets loaded at ' + u.home, due(coming[0].travel));
  if (!u.ending && u.stars.length) { const x = systems[u.stars[0]]; return x && x.system_scanned && !x.life_detected ? { text: u.stars[0] + ' has no life', done: u.stars[0] } : fly(target(u.stars[0], systems)); } if (!u.ending) return { text: 'looks for more stars nearby', more: true };
  const local = away.filter(f => M.starOf(goal(f) || f.location) === star), send = local.filter(loose); if (send.length) return few(send, f => order(f, { command: 'travel', destination: u.home }, name(f) + ' flies home'), 'sends its freighters home');
  if (local.length) return wait('waits for ' + name(local[0]), due(local[0].travel)); if (away.length) return fly(goal(away[0]) || away[0].location, ' to send ' + name(away[0]) + ' home');
  return fly(u.home);
}
const target = (star, systems) => { const s = systems[star], b = s && s.life_detected && bestPlanet(s); return b ? b.designation : star; };
// The nearest star nobody of ours has looked at yet
export function nearest(responses, from, not) {
  const l = knownStars(responses), at = (l.get(from) || {}).position, off = x => Math.hypot(x.x - at.x, x.y - at.y, x.z - at.z); if (!at) return null;
  return [...l.values()].filter(x => !x.explored && !not.includes(x.star) && !((responses['/locations/' + x.star] || {}).data || {}).system_scanned).sort((a, b) => off(a.position) - off(b.position))[0] || null;
}

const maps = (sp, l) => Object.fromEntries(l.filter(Boolean).map(x => [x, (sp.d.responses['/locations/' + x] || {}).data]).filter(([, d]) => d));
export async function explore(planner, s, now) {
  const p = planner.p, u = p.quest, sp = planner.sp; if (!u) return; const e = s.all.find(x => x.code === u.who); if (!e) return; u.name = e.rep.name; const ship = u.ship = e.rep.hosted_device_code; if (u.locked) p.pinned[ship] = PIN;
  const at = e.rep.travel ? null : e.rep.location, star = M.starOf(at); if (u.locked && !u.gone && M.starOf(at || goal(e.rep)) !== M.starOf(u.home)) { u.gone = now; sp.save(); }
  // A new request may have brought a blueprint, so the list is read again once for each
  for (const [id, h] of Object.entries(p.helpRequests || {})) if ([...u.seen, ...u.stars].includes(M.starOf(h.place)) && !(u.found ||= {})[id]) { u.found[id] = now; sp.expire(['blueprints']); sp.save(); planner.decision('“' + h.title + '” at ' + h.place + ' was found by ' + u.name + ': it asks for ' + ([amounts(h.needs || {}), ...(h.devices || []).map(x => things(x.type, x.n))].filter(Boolean).join(', ') || 'nothing the plan understands'), 'You ordered the expedition'); }
  const won = wantedNow(u, s.costs).filter(t => !u.won.includes(t)); if (won.length) { u.won.push(...won); sp.save(); planner.decision('Blueprint found: ' + list(won.map(M.typeName)), 'The expedition of ' + u.name + ' was after it'); }
  if (u.won.length === u.want.length && !u.ending) { u.ending = true; sp.save(); }
  if (u.then && u.won.length && !p.gift) await order(planner, s);
  const nearby = u.gone && star && star !== M.starOf(u.home), here = nearby && !u.held ? await sp.get('/locations/' + star).catch(() => null) : null; if (!u.held) for (const x of u.stars.slice(0, 1)) if (x !== star && !sp.d.responses['/locations/' + x]) await sp.get('/locations/' + x).catch(() => null);
  const goals = here && here.system_scanned && u.stars.includes(star) && !u.ending ? await unknown(sp, here) : []; u.last = star ? { star, goals } : null; const n = nextStep(p, s, maps(sp, [star, u.stars[0]]), goals);
  u.seeks = !!n.seeks; if (n.pick) { u.codes.push(...(n.pick.codes || [])); u.freight.push(...(n.pick.freight || [])); for (const d of s.devices) if (joins(p, d) && d.status === 'idle') Object.assign(d, { kept: true, busy: true, status: 'reserved' }); sp.save(); return; }
  if (n.print) { for (let i = 0; i < n.print.n; i++) await planner.addPrint(n.print.type, true); planner.decision(things(n.print.type, n.print.n) + (n.print.n === 1 ? ' goes' : ' go') + ' on the print list', 'The expedition needs ' + (n.print.n === 1 ? 'it' : 'them')); return; }
  if (n.lock) { u.locked = now; p.pinned[ship] = PIN; sp.save(); return; }
  if (n.done) { u.stars = u.stars.filter(x => x !== n.done); u.seen.push(n.done); sp.save(); const l = asked(p, n.done).length; planner.note(n.done + ' is explored: ' + (l ? l + (l === 1 ? ' request' : ' requests') : 'no request')); return; }
  if (n.refuse) { const [id, why] = n.refuse; (u.no ||= {})[id] = why; sp.save(); planner.decision('“' + p.helpRequests[id].title + '” at ' + p.helpRequests[id].place + ' stays open: ' + why, 'The expedition can’t meet it'); return; }
  if (n.more) {
    if (!u.won.length && (u.more || 0) < MORE) { await sp.get('/replicants/' + u.who + '/stars?per_page=50').catch(() => null); const x = nearest(sp.d.responses, star, u.seen); if (x) { u.more = (u.more || 0) + 1; u.stars.push(x.star); sp.save(); planner.decision(x.star + ' comes next, nobody has looked there yet', 'None of the systems so far brought a blueprint'); return; } }
    u.ending = true; sp.save(); return;
  }
  if (n.finished) { p.quest = null; for (const c in p.pinned) if (p.pinned[c] === PIN) delete p.pinned[c]; sp.save(); planner.decision('The expedition is over: ' + u.seen.length + (u.seen.length === 1 ? ' system' : ' systems') + ' explored, ' + (u.won.length ? 'blueprint of ' + list(u.won.map(M.typeName)) : 'no new blueprint') + (u.met ? ', ' + u.met + (u.met === 1 ? ' request' : ' requests') + ' met' : ''), 'You ordered it'); return; }
  if (now - (planner.movedAt.quest || 0) < 9000 || (!n.meet && !(n.acts || []).length)) return; planner.movedAt.quest = now; const key = n.meet || n.key;
  try {
    if (n.meet) { await handOver(planner, s, n.meet, { ...p.helpRequests[n.meet], auto: true }); p.helpRequests[n.meet].settled = true; u.met = (u.met || 0) + 1; planner.decision(u.name + ' completed “' + p.helpRequests[n.meet].title + '” at ' + p.helpRequests[n.meet].place, 'You ordered the expedition'); sp.expire(['blueprints']); }
    for (const [path, b, text] of n.acts || []) {
      try { await sp.act('POST', path, b, 'You ordered the expedition'); if (b.destination) planner.note(text); }
      catch (err) { if (b.command === 'change_owner' && gone(err)) { (u.kept ||= []).push(path.split('/')[2]); continue; } if (/^\/devices/.test(path) && gone(err)) { const d = b.destination || (([...s.devices, ...s.remote].find(x => path.endsWith(code(x))) || {}).location), c = (u.misses ||= {}); if (/^(travel|scan)$/.test(b.command) && goals.some(g => g.code === d) && (c[d] = (c[d] || 0) + 1) >= TRIES) { (u.skip ||= []).push(d); planner.decision(d + ' stays unscanned: ' + short(err.message), 'It was refused ' + TRIES + ' times'); continue; } } throw err; }
    }
    if (u.stumbled) delete u.stumbled;
  } catch (err) {
    if (gone(err)) { const c = u.stumbled && u.stumbled.key === (key || n.text) ? u.stumbled : (u.stumbled = { key: key || n.text, n: 0 }); if (++c.n >= TRIES) { delete u.stumbled; if (n.meet) { (u.no ||= {})[n.meet] = short(err.message); planner.decision('“' + p.helpRequests[n.meet].title + '” can’t be completed: ' + short(err.message), 'It was refused ' + TRIES + ' times'); } else { u.held = 'The server refused “' + n.text.replace(/^next: /, '') + '”: ' + short(err.message) + '.'; planner.decision('The expedition stands still. ' + u.held, 'It was refused ' + TRIES + ' times'); } } }
    throw err;
  } finally { sp.expire(['devices', 'replicant']); sp.save(); }
}
// The follow-up: as many of the first device as half the stock pays for, but at most what the printers at the base make in a day
async function order(planner, s) { const u = planner.p.quest; if (await bring(planner, s, { who: u.then, site: u.site, title: u.title, types: u.won, why: 'You ordered it for as soon as a blueprint is there' })) { u.then = null; planner.sp.save(); } }
// Orders a contribution of the device that is worth most per hour of printing. types: only these. Returns whether there was one to order.
export async function bring(planner, s, { who, site, title, types, why }) {
  const e = s.all.find(x => x.code === who), open = needs(await planner.sp.get('/locations/' + site).catch(() => null)), l = Object.keys(open || {}).filter(t => s.costs[t] && (!types || types.includes(t))); if (!e || !l.length) return false;
  const worth = t => sum(s.costs[t]) / (s.duration[t] || 1), type = l.sort((a, b) => worth(b) - worth(a))[0], n = share(s, type, open[type], ((([...s.devices, ...s.remote].find(d => code(d) === e.rep.hosted_device_code) || {}).stow_capacity) || 10) - 1);
  startGift(planner, s, { e, site, title, type, n }); planner.decision(e.rep.name + ' brings ' + things(type, n) + ' to ' + title, why); return true;
}
// Another megastructure from now on: an expedition under way looks for what that one needs
export function aimAt(p, s, { site, title, open, then }) {
  const u = p.quest; if (!u || u.ending || u.site === site) return false; const want = Object.keys(open).filter(t => !s.costs[t]); if (!want.length) return false;
  Object.assign(u, { site, title, want, won: [], then: u.then || then || null }); return true;
}
export const share = (s, type, open, room) => Math.max(1, Math.min(open, room, Math.floor(Math.min(...Object.entries(s.costs[type]).filter(([, n]) => n > 0).map(([r, n]) => (s.stock[r] || 0) / n)) / 2), Math.floor(86400 * Math.max(1, s.printer.filter(d => d.factory).length) / (s.duration[type] || 1))));

export function callOff(p) {
  const u = p.quest; if (!u.gone && !u.codes.length && !u.freight.length) { p.quest = null; return 'The expedition is called off.'; }
  if (!u.gone) { for (const c in p.pinned) if (p.pinned[c] === PIN) delete p.pinned[c]; u.gone = 1; u.locked ||= 1; u.ending = true; delete u.held; return 'The expedition is called off, what is loaded gets unloaded.'; }
  u.ending = true; delete u.held; return u.name + ' gathers its drones and freighters and comes home.';
}
// For the dashboard and the prompt box, from memory only: what comes next, and what the last round found out about the places to scan (u.last)
export const view = (p, s, sp) => { const u = p.quest, e = s.all.find(x => x.code === u.who), star = e && !e.rep.travel ? M.starOf(e.rep.location) : null; return nextStep(p, s, maps(sp, [star, u.stars[0]]), star && (u.last || {}).star === star ? u.last.goals : []); };
export const status = (p, s, sp, clock) => { const u = p.quest, n = view(p, s, sp); return 'Expedition of ' + u.name + ' for blueprints' + (u.stars.length ? ', still to visit: ' + list(u.stars) : '') + '. Now: ' + n.text.replace(/^next: /, 'next, ') + (n.until ? ' until ' + clock(n.until) : '') + '.' + (u.won.length ? ' Found: ' + list(u.won.map(M.typeName)) + '.' : '') + (u.met ? ' Requests met: ' + u.met + '.' : ''); };

// What the prompt box understands about it. null: the text is about something else.
const FORM = /^(?:look|search|hunt) for (?:the |a )?(?:missing )?blueprints?(?: for (?:the )?(?:megastructure |site )?(?:at )?([A-Z]+(?:-[A-Z0-9]+)+))? (?:at|in|around) (.+?)(?:,? (?:and )?then ([\w-]+) (?:contributes|delivers|brings)(?: .*)?)?$/i;
export async function questCommand(text, { sp, planner, s, who, ok, pausedNote, clock }) {
  const p = planner.p, t = text.replace(/[.!?]+$/, ''), k = t.toLowerCase(), m = t.match(FORM);
  if (/^(?:the |my |show )?expedition$/.test(k)) return { text: p.quest ? status(p, s, sp, clock) : 'No expedition is ordered. “look for blueprints for PLACE at STAR and STAR” orders one.' };
  if (/^(?:cancel|stop|end) (?:the |my )?expedition$/.test(k)) { if (!p.quest) return { text: 'No expedition is ordered.' }; const r = callOff(p); sp.save(); return { text: r }; }
  if (/^(?:go on|continue|resume)(?: with)?(?: the)? expedition$/.test(k)) { if (!p.quest) return { text: 'No expedition is ordered.' }; delete p.quest.held; delete p.quest.stumbled; sp.save(); return { text: status(p, s, sp, clock) }; }
  if (!m) return null; if (p.quest) return { text: status(p, s, sp, clock) }; if (!m[1]) return { text: 'For which megastructure? For example “look for blueprints for PLACE at STAR and STAR”.' };
  const site = m[1].toUpperCase(), place = await sp.get('/locations/' + site).catch(() => null), open = needs(place); if (!open) return { text: site + ' is no megastructure, or nobody has scanned it yet.' };
  const title = short((place.megastructure || {}).title || (place.megastructure || {}).name || site, 60), want = Object.keys(open).filter(x => !s.costs[x]); if (!want.length) return { text: 'You know every blueprint that ' + title + ' still needs.' };
  const stars = m[2].toUpperCase().split(/\s*,\s*(?:AND\s+)?|\s+AND\s+/).filter(Boolean), odd = stars.find(x => !/^[A-Z]{3,}$/.test(x)); if (odd || !stars.length) return { text: 'I don’t know the star “' + short(odd, 40) + '”.' };
  const l = settlers(s), e = who && who !== s.E ? who : l[0]; if (!e || !l.includes(e)) return { text: e ? e.rep.name + ' has no HEAVEN Vessel, and that is what it takes.' : 'That needs another replicant with a HEAVEN Vessel, the one of the plan stays free.' };
  if (p.pinned[e.rep.hosted_device_code] || (p.shop || {}).who === e.code || (p.sim || {}).who === e.code || (p.jobs || {}).who === e.code || (p.tour || {}).who === e.code) return { text: e.rep.name + ' has another order that takes its vessel far away.' };
  const next = m[3] ? s.all.find(x => x !== s.E && x !== e && x.rep.name.toLowerCase() === m[3].toLowerCase()) : null; if (m[3] && !(next && next.host && /_vessel$/.test(next.host.device_type))) return { text: 'I know no replicant “' + short(m[3], 30) + '” with a vessel that could bring the devices.' };
  const what = e.rep.name + ' flies to ' + list(stars) + ' with ' + things(DRONE, DRONES) + ' and two loaded Cargo Freighters, has every planet with life scanned and meets requests for materials. A request also teaches the blueprints it needs, and ' + title + ' still needs ' + list(want.map(M.typeName)) + '. If nothing turns up, up to ' + MORE + ' unexplored stars nearby come next, then it flies home.' + (next ? ' As soon as a blueprint is there, the base prints such devices and ' + next.rep.name + ' brings them to ' + title + ', where they stay.' : ''); if (!ok) return { text: what, question: 'Send it off' };
  p.quest = { who: e.code, name: e.rep.name, ship: e.rep.hosted_device_code, home: p.place || s.place, site, title, want, then: next ? next.code : null, stars, seen: [], codes: [], freight: [], won: [], since: sp.now() }; sp.save(); return { text: what + ' Type “expedition” to follow it, “cancel expedition” to call it back.' + (p.on ? '' : pausedNote) };
}
