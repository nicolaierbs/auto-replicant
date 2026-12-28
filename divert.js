// Order “divert HALPLON-OBJ-1”: Propulsors push an incoming asteroid off its course before it hits a planet. Then the order ends.
// Without the blueprint a vessel in the system scans it first, because that counts as discovering the asteroid and blueprints come with achievements. No source says that this one brings the Propulsor.
// Propulsors print at the base, in a free vessel there too. Those with a drive fly to the asteroid, the others go with a Surge Plate (delivery.js). There they are switched on, and the measured thrust shows whether more are needed.
// Everything left at the asteroid is lost in the end, so nothing sets off for it in the last hour. Once it is off its course, all Propulsors but one come home.
// From another player's notes (Sk3yNet/Replicant.Space-frontend on GitHub), not seen here yet: the likelihood never drops to 0, 1% is enough, and an asteroid can strike many hours after its time.
import * as M from './dashboard/model.js';
import { orders, aboard } from './delivery.js';
import { assignment } from './printer.js';
import { nextCopy } from './replicate.js';

const T = 'propulsor', MIN = 60000, HOUR = 60 * MIN, code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), can = (d, f) => (d.features || []).includes(f);
export const FIRST = 4, MOST = 20, SHARE = .6, ENOUGH = 1, OVERDUE = 48 * HOUR; // the thrust weakens on the way in, so only this share of it is counted on. From a likelihood of 1% on more thrust is wasted
const loose = d => !d.travel && !!d.location && !d.attached_to_device_code && !d.stowed_in_device_code && d.in_control_range !== false, off = d => !d.status || /^(idle|inactive|stationary|deployed|offline)/.test(d.status);
const piece = n => n + ' Propulsor' + (n === 1 ? '' : 's');

// Asteroids on their way to a planet, the next impact first, from memory only
export function asteroids(responses, now) {
  const l = Object.entries(responses).flatMap(([k, { data }]) => /^\/locations\/[^/-]+$/.test(k) && data ? (data.system_objects || []).map(o => ({ ...o, star: k.split('/')[2], eta: Date.parse(o.impact_eta) })) : []);
  return l.filter(o => o.object_type === 'incoming_asteroid' && o.status === 'active' && o.eta > now).sort((a, b) => a.eta - b.eta);
}
// Only where you have devices in reach can anything be done about it
export const reachable = (s, star) => [...s.devices, ...s.remote].some(d => M.starOf(d.location) === star && d.in_control_range !== false && !d.stowed_in_device_code);
// Each vessel scans once while it is empty and once more with a replicant aboard, because the server may only count the second
const attempt = d => code(d) + (d.hosting_replicant ? ' with ' + d.hosting_replicant.replicant_code : '');
const scanner = (s, k) => [...s.devices, ...s.remote].find(d => can(d, 'system_scan') && loose(d) && M.starOf(d.location) === k.star && !k.tries.includes(attempt(d)));
// While it is about to show whether Propulsors can be printed, nothing starts printing at the base, because the next print there can take hours
export const holds = (p, s, events, now) => !!p.divert && !s.costs[T] && !!(p.divert.look || p.divert.unlocked || scanner(s, p.divert) || events.some(e => e.event === 'print.completed' && (e.payload || {}).device_type === 'heaven_vessel' && now - Date.parse(e.created_at) < 3 * MIN));
// A foothold can wait, an asteroid can’t: vessels stay at the base while one is about to scan and until all Propulsors are printed
export function needsVessel(p, s) {
  const k = p.divert; if (!k || k.status === 'off_target' || (k.likelihood != null && k.likelihood <= ENOUGH)) return false; if (!s.costs[T]) return !!(k.look || k.unlocked || scanner(s, k));
  return k.eta - s.now > 2 * HOUR && [...s.devices, ...s.remote].filter(d => d.device_type === T).length < k.count;
}
// An empty vessel at the base has a printer of its own
// A Cargo Vessel prints along too, but not while several Propulsors wait for it to fly them to another system or are aboard already, because it can’t fly while it prints
const toFly = (p, s, k, d) => (p.delivery || {}).carrier === code(d) || [...s.devices, ...s.remote].some(x => x.stowed_in_device_code === code(d) && x.device_type === T) || M.starOf(s.here) !== k.star && s.devices.filter(d => d.device_type === T && loose(d) && d.location === s.here).length > 1;
const helper = (p, s, k) => (k.refused || 0) < 3 && !(p.clone && nextCopy(p, s).act) ? s.devices.find(d => can(d, 'print') && can(d, 'cradle') && !(d.device_type === 'cargo_vessel' && toFly(p, s, k, d)) && loose(d) && d.location === s.here && d.status === 'idle' && !d.printing && !(d.print_queue || []).length && !p.pinned[code(d)] && !d.own && (d.device_type === 'cargo_vessel' || !s.all.some(e => e.rep.hosted_device_code === code(d)))) : null;

// What comes next: { text }, with scan, act, order or finished if something is to be done
export function nextDivert(p, s, now) {
  const k = p.divert, left = k.eta - now, all = [...s.devices, ...s.remote], mine = all.filter(d => d.device_type === T && !(/-OBJ-\d+$/.test(d.location || '') && d.location !== k.object)), there = mine.filter(d => loose(d) && d.location === k.object), home = p.place || s.here, drives = d => can(d, 'cruise') && M.starOf(home) === k.star, launch = (d, x, text, more) => ({ text: 'next: ' + text, act: [code(d), x, text], ...more });
  const carried = orders(p).filter(a => a.goal === k.object), busy = true;
  const missed = k.status === 'off_target', on = d => !off(d) || (k.on || {})[code(d)];
  if (missed || (k.likelihood != null && k.likelihood <= ENOUGH)) {
    if (carried.length || p.prints.includes(T)) return { text: 'calls back what is on its way', recall: true };
    const stays = there.find(on) || there[0], spare = left > 2 * HOUR ? there.filter(d => d !== stays) : [], runs = spare.find(on); if (runs) return launch(runs, { command: 'deactivate' }, 'switch off ' + name(runs) + ', it comes home');
    const flies = spare.find(drives); if (flies) return launch(flies, { command: 'travel', destination: home }, 'bring ' + name(flies) + ' home');
    const fetch = spare.filter(d => !orders(p).some(a => (a.fetch || {})[code(d)])); if (fetch.length) return { text: 'next: have a Surge Plate bring ' + piece(fetch.length) + ' home', fetch: fetch.map(code) };
    if (missed) return { text: 'is off its course, ' + k.target + ' is safe', finished: true };
    if (stays && !on(stays)) return launch(stays, { command: 'activate' }, 'switch on ' + name(stays), { on: true });
    return { text: 'only ' + Math.round(k.likelihood) + '% likely to hit ' + k.target + ' now' + (stays ? ', one Propulsor keeps pushing' : '') };
  }
  if (!s.costs[T]) {
    if (left < 3 * HOUR) return { text: 'there is no blueprint for a Propulsor in time', finished: true };
    if (k.look || k.unlocked) return { text: 'checks whether the scan unlocked Propulsors', check: now - k.look >= MIN, busy };
    const v = scanner(s, k); if (v) return { text: 'next: scan ' + k.star + ' with ' + name(v), scan: v, busy };
    const next = s.running.find(x => x.type === 'heaven_vessel'); return { text: (k.tries.length ? 'the scan unlocked no Propulsors, ' + (p.clone ? 'a replicant in the new vessel tries again' : 'another vessel there would try again') : 'waits for a vessel to scan ' + k.star + ', that may unlock Propulsors') + (next && next.until && !k.tries.length ? '. The new HEAVEN Vessel does it as soon as it is printed' : '') };
  }
  const late = left < HOUR + 10 * MIN; if (late && (carried.length || p.prints.includes(T))) return { text: 'calls back what would arrive too late', recall: true };
  const idle = there.find(d => off(d) && now - ((k.on || {})[code(d)] || 0) > 10 * MIN); if (idle) return launch(idle, { command: 'activate' }, 'switch on ' + name(idle), { on: true, busy });
  const pushing = there.filter(on).length, state = (pushing ? piece(pushing) + ' push' + (pushing === 1 ? 'es' : '') + ', it hits ' + k.target + ' with ' + Math.round(k.likelihood ?? 100) + '%' : 'no Propulsor pushes yet'); if (late) return { text: state + (left < 0 ? ', the impact is overdue' : ', too late for more') };
  const flies = mine.find(d => drives(d) && loose(d) && off(d) && d.location !== k.object && M.starOf(d.location) === k.star && !p.pinned[code(d)]); if (flies) return launch(flies, { command: 'travel', destination: k.object }, 'fly ' + name(flies) + ' to ' + k.object, { busy });
  // Print what is missing, but no more than the stock at the base pays for, so that the rest of the print list does not wait for material. The first one is printed in any case.
  const listed = p.prints.filter(t => t === T).length, have = mine.length + listed + s.running.filter(x => x.type === T).length, cost = s.costs[T], paid = Math.min(...M.RES.filter(r => cost[r] > 0).map(r => Math.floor(((s.stock[r] || 0) - listed * cost[r]) / cost[r])));
  const n = left > 2 * HOUR + (s.duration[T] || 0) * 1000 ? Math.max(0, Math.min(k.count - have, Math.max(paid, have ? 0 : 1))) : 0, waiting = mine.filter(d => !drives(d) && loose(d) && d.location === home && !d.delivery && !p.pinned[code(d)]);
  if (n || waiting.length) return { text: 'next: ' + (n ? 'print ' + piece(n) : 'take ' + piece(waiting.length) + ' along'), order: n, waiting: waiting.map(code), busy };
  const v = listed ? helper(p, s, k) : null, who = v ? assignment(p, s.printer, now) : [], i = p.prints.findLastIndex((t, j) => t === T && !who[j]), before = who.filter((c, j) => c && p.prints[j] === T).length + 1;
  if (v && i >= 0 && !M.RES.some(r => (cost[r] || 0) * before > (s.stock[r] || 0))) return launch(v, { command: 'enqueue_print', device_type: T }, 'print a Propulsor in ' + name(v), { index: i, busy });
  return { text: state + (have > pushing ? ', ' + piece(have - pushing) + ' to come' : ''), busy };
}

// Flights to the asteroid turn round, and what is not printed yet is not needed any more
function recall(p, s, k) {
  for (const a of orders(p)) if (a.goal === k.object) Object.assign(a, { star: a.home, goal: a.home, open: { [T]: s.devices.filter(d => d.device_type === T && aboard(d, a.carrier)).length }, fetch: {} });
  p.deliveries = (p.deliveries || []).filter(a => a.what !== T || a.open[T] > 0 || a.carrier); if (p.delivery && p.delivery.what === T && !p.delivery.open[T] && !p.delivery.carrier && !(p.delivery.borrowed || []).length) p.delivery = null;
  p.prints = p.prints.filter(t => t !== T);
}
export function cancelDivert(planner, s) { const p = planner.p, k = p.divert; if (!k) return null; recall(p, s, k); p.divert = null; planner.sp.save(); return k; }

export async function divert(planner, s, now) {
  const p = planner.p, k = p.divert, sp = planner.sp; if (!k) return; const over = (text, reason) => { cancelDivert(planner, s); planner.decision(text, reason); };
  // How it ended is in the events. Until then the server says how likely the impact is; it is asked every half hour, and at once after an event.
  const end = sp.d.events.find(e => /^system\.object_(diverted|impacted)$/.test(e.event) && (e.payload || {}).object_designation === k.object); if (end) return over(/diverted/.test(end.event) ? k.object + ' has missed ' + k.target + ', it was diverted' : k.object + ' has hit ' + k.target, 'The game server reported it');
  const place = await sp.get('/locations/' + k.object).catch(e => { if (e.status === 404) return null; throw e; }), o = (place || {}).object; if (!place) return over(k.object + ' is no longer in ' + k.star, 'Its impact was due'); if (now > k.eta + OVERDUE) return over(k.object + ' is two days overdue', 'The game server has not said how it ended');
  if (o) {
    Object.assign(k, { eta: Date.parse(o.impact_eta) || k.eta, status: o.status, likelihood: o.impact_likelihood }); const hours = (k.eta - now) / HOUR - 1, each = o.current_thrust_per_hour / o.active_propulsors;
    if (each > 0 && hours > 0 && !k.fixed && k.status !== 'off_target') { const need = Math.min(MOST, Math.ceil(o.required_strength * (o.impact_likelihood ?? 100) / 100 / (each * hours * SHARE))); if (need > k.count) { k.count = need; planner.decision(k.object + ' needs ' + piece(need), 'Each one pushes with ' + Math.round(each * 10) / 10 + ' an hour, and ' + Math.round(hours) + ' hours are left'); } }
  }
  if (s.costs[T] && !k.known) { k.known = true; if (k.tries.length) planner.decision('Propulsors can be printed now', 'Their blueprint came after the scan of ' + k.star); sp.save(); }
  const n = nextDivert(p, s, now);
  if (n.finished) return over(k.status === 'off_target' ? k.object + ' is off its course, ' + k.target + ' is safe. One Propulsor stays there until the end. More may come: “place FTL beacon at ' + k.target + '”' : k.object + ' can’t be diverted: ' + n.text, k.status === 'off_target' ? 'The Propulsors pushed it aside' : 'It hits ' + k.target + ' in less than three hours');
  if (n.recall) { recall(p, s, k); return sp.save(); }
  if (n.check) {
    if (k.unlocked) return sp.expire(['blueprints']); sp.expire(['blueprints']); const l = ((await sp.get('/blueprints')) || {}).blueprints || []; k.look = null; if (l.some(b => b.device_type === T)) k.unlocked = true; else planner.decision('The scan of ' + k.star + ' unlocked no Propulsors', p.clone ? 'It tries again once a replicant lives in the new vessel' : 'It tries again with another vessel'); return sp.save();
  }
  if (n.scan) {
    const d = n.scan, host = (d.hosting_replicant || {}).replicant_code, key = attempt(d), why = 'It may count as discovering ' + k.object + ' and unlock Propulsors';
    try { const r = await sp.act('POST', host ? '/replicants/' + host + '/scan' : '/devices/' + code(d), host ? {} : { command: 'system_scan' }, why) || {}; k.look = Math.max(now, Date.parse(r.completes_at) || 0); k.tries.push(key); sp.expire(['system']); planner.note(name(d) + ' scans ' + k.star); }
    catch (e) { const f = k.failed ||= {}; if (e.status >= 400 && e.status < 500 && e.status !== 429 && (f[key] = (f[key] || 0) + 1) >= 3) k.tries.push(key); throw e; } finally { sp.save(); }
    return;
  }
  if (n.fetch) { const a = { star: p.place, goal: p.place, home: p.place, beacon: true, what: T, open: { [T]: n.fetch.length }, fetch: Object.fromEntries(n.fetch.map(c => [c, T])), delivered: {}, carrier: null, borrowed: [], since: now }; p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a; return sp.save(); }
  if ('order' in n) {
    const drive = M.starOf(p.place) === k.star && (((s.L.plans.find(b => b.device_type === T) || {}).features) || []).includes('cruise');
    if (!drive) { let a = orders(p).find(x => x.goal === k.object); if (!a) { a = { star: k.object, goal: k.object, home: p.place, beacon: true, what: T, open: { [T]: 0 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: now }; p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a; } a.open[T] += n.order + n.waiting.length; for (const c of n.waiting) a.fetch[c] = T; }
    for (let i = 0; i < n.order; i++) await planner.addPrint(T, true); if (n.order) planner.decision(piece(n.order) + (n.order === 1 ? ' goes' : ' go') + ' to the front of the print list', 'You want ' + k.object + ' diverted'); return sp.save();
  }
  if (!n.act || now - (planner.movedAt[n.act[0]] || 0) < 9000) return; const [c, x, text] = n.act; planner.movedAt[c] = now;
  try { await sp.act('POST', '/devices/' + c, x, 'You want ' + k.object + ' diverted'); }
  catch (e) { if (!(n.on && /already/i.test(e.message)) && !(x.command === 'deactivate' && /nothing to deactivate/i.test(e.message))) { // the server switches them off itself once the asteroid is off its course (seen 2026-12-28)
      if ('index' in n && e.status >= 400 && e.status < 500 && e.status !== 429) { k.refused = (k.refused || 0) + 1; sp.save(); } throw e; } } finally { sp.expire(['devices']); }
  if (n.on) { (k.on ||= {})[c] = now; const a = sp.d.responses['/locations/' + k.object]; if (a) a.t = 0; } if (x.command === 'deactivate' && k.on) delete k.on[c]; if ('index' in n) p.prints.splice(n.index, 1); planner.note(k.object + ': ' + text); sp.save();
}
