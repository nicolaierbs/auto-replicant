// Order “divert HALPLON-OBJ-1”: Propulsors push an incoming asteroid off its course before it hits a planet. Then the order ends.
// Without the blueprint a vessel in the system scans it first, because that counts as discovering the asteroid and blueprints come with achievements. No source says that this one brings the Propulsor.
// Propulsors print at the base, in a free vessel there too. Those with a drive fly to the asteroid, the others go with a Surge Plate (delivery.js). There they are switched on, and the measured thrust shows whether more are needed.
// Everything left at the asteroid is lost in the end, so nothing sets off for it in the last 40 minutes. Once it is off its course, all Propulsors but one come home.
// From another player's notes (Sk3yNet/Replicant.Space-frontend on GitHub), not seen here yet: the likelihood never drops to 0, 1% is enough, and an asteroid can strike many hours after its time.
import * as M from './dashboard/model.js';
import { orders, aboard } from './delivery.js';
import { assignment, limits } from './printer.js';
import { starsOf } from './requests.js';
import { nextCopy } from './replicate.js';

const T = 'propulsor', MIN = 60000, HOUR = 60 * MIN, code = d => d.device_code, name = d => M.typeName(d.device_type) + ' ' + code(d), can = (d, f) => (d.features || []).includes(f);
export const FIRST = 4, MOST = 20, SHARE = .6, ENOUGH = 1, OVERDUE = 48 * HOUR; // the thrust weakens on the way in, so only this share of it is counted on. From a likelihood of 1% on more thrust is wasted
const LAST = 40 * MIN, FLIGHT = 15 * MIN, TIGHT = 4 * HOUR, WATCH = 3 * HOUR, FULL = .85, WORTH = .5; // nothing flies there after LAST: a Cargo Vessel takes about nine minutes, so whatever leaves before still pushes for half an hour; TIGHT: every printer helps; WATCH: how old a star map may get; FULL: the share of thrust seen near a planet
export const loose = d => !d.travel && !!d.location && !d.attached_to_device_code && !d.stowed_in_device_code && d.in_control_range !== false, off = d => !d.status || /^(idle|inactive|stationary|deployed|offline)/.test(d.status);
const piece = n => n + ' Propulsor' + (n === 1 ? '' : 's');

// Several asteroids at once: p.divert hits first, p.diverts later. They share the Propulsors, and whoever hits first gets the next ones.
export const pushes = p => [p.divert, ...(p.diverts || [])].filter(Boolean);
const setPushes = (p, l) => { l.sort((a, b) => a.eta - b.eta); p.divert = l[0] || null; p.diverts = l.slice(1); };
export function addDivert(p, o, count, now, more = {}) {
  const old = pushes(p).find(k => k.object === o.designation), k = { tries: [], look: null, unlocked: false, since: now, ...(old || {}), object: o.designation, target: o.impact_target, star: o.star, eta: o.eta, count: count || FIRST, fixed: !!count, ...more };
  p.noDivert = (p.noDivert || []).filter(x => x !== o.designation); setPushes(p, [...pushes(p).filter(x => x !== old), k]); return k;
}
const active = (k, now) => k.status !== 'off_target' && !(k.likelihood != null && k.likelihood <= ENOUGH) && k.eta - now >= LAST;
// Which asteroid a Propulsor belongs to: where it is or flies to, what carries it there, or which order has picked it. null: free for the next one
export function belongs(p, d) {
  const to = d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || ''; if (/-OBJ-\d+$/.test(to)) return to;
  const a = orders(p).find(a => (a.fetch || {})[code(d)] || aboard(d, a.carrier)); return a ? a.goal : d.delivery || null;
}
const propulsors = s => [...s.devices, ...s.remote].filter(d => d.device_type === T), gap = (p, s, k) => Math.max(0, k.count - propulsors(s).filter(d => belongs(p, d) === k.object).length);
// What the asteroids that hit earlier still need
const ahead = (p, s, k, now) => pushes(p).filter(x => x !== k && active(x, now) && (x.eta < k.eta || (x.eta === k.eta && x.object < k.object))).reduce((n, x) => n + gap(p, s, x), 0);
// Which one still waits for Propulsors, for messages of others that wait for them
export const awaited = (p, s) => pushes(p).find(k => k.status !== 'off_target' && !k.served && gap(p, s, k) > 0) || p.divert;
// How many the asteroids still need, without the one that is just being dealt with, and how many are free or being printed right now
const needed = (p, s, now, k = null) => pushes(p).filter(x => x !== k && active(x, now)).reduce((n, x) => n + gap(p, s, x), 0), pool = (p, s) => propulsors(s).filter(d => !belongs(p, d)).length + s.running.filter(x => x.type === T).length;
// Propulsors on the print list that no other asteroid needs and that are not meant for the reserve
const surplus = (p, s, k, now) => Math.max(0, p.prints.filter(t => t === T).length - Math.max(0, needed(p, s, now, k) + ((p.reserve || {}).n || 0) - pool(p, s)));

// Reserve (p.reserve.n): the user has Propulsors built that wait at the base. The next asteroid takes from them. With “auto reserve” on, those that are lost get printed again, otherwise the reserve shrinks.
export function parseReserve(text) {
  const t = String(text).trim().toLowerCase().replace(/[.!]+$/, ''), kind = /\bpropul(?:sor|sion|ser)s?\b/; if (/^(?:cancel|drop|stop|end)\s+(?:the\s+|my\s+)?(?:propul\w+\s+)?reserve\b/.test(t)) return { off: true };
  if (!kind.test(t) || /\b(?:divert|asteroids?|vessel|ship|next|first|now|before|deliver|transport)\b|-obj-/.test(t)) return null; const m = t.match(/^(?:please\s+)?(?:print|build|make|produce|order|add|reserve|keep|stockpile)\s+(?:me\s+|another\s+)?(\d{1,3})\s+(?:more\s+|spare\s+|additional\s+|extra\s+)*propul/); return m && Number(m[1]) ? { n: Number(m[1]) } : null;
}
// How many on the print list are for the reserve: an asteroid may take what is printed, but what it lacks beyond that gets printed on top
const kept = (p, s, now) => Math.min(p.prints.filter(t => t === T).length, Math.max(0, ((p.reserve || {}).n || 0) - Math.max(0, pool(p, s) - needed(p, s, now))));
// Propulsors that will be back at the base: all but the one that stays at each asteroid, those that still have to fly there included, as long as there is time to fetch them (nextDivert), and those a carrier brings home
const homing = (p, s, now) => { const home = p.place || s.here, l = propulsors(s).map(d => belongs(p, d)).filter(Boolean); return l.filter(o => !/-OBJ-\d+$/.test(o) && M.starOf(o) === M.starOf(home)).length + pushes(p).filter(k => k.eta - now > 2 * HOUR).reduce((n, k) => n + Math.max(0, Math.max(l.filter(o => o === k.object).length, active(k, now) ? k.count : 0) - 1), 0); };
const refills = p => !!(p.auto || {}).reserve;
// What the snapshot and the messages show: how many of them are there already, and how many come back from an asteroid
export const reserveView = (p, s, now) => p.reserve ? { n: p.reserve.n, ...(refills(p) ? { back: homing(p, s, now) } : {}), ready: Math.min(p.reserve.n, Math.max(0, propulsors(s).filter(d => !belongs(p, d) && loose(d) && d.location === (p.place || s.here)).length - needed(p, s, now))) } : null;
// Those that came home from an asteroid count too, otherwise they would be taken for the new ones and nothing would get printed
export async function addReserve(planner, n, s) { const p = planner.p, free = pool(p, s) - needed(p, s, planner.sp.now()); for (let i = 0; i < n; i++) await planner.addPrint(T); p.reserve = { n: Math.max((p.reserve || {}).n || 0, free) + n, low: null }; planner.sp.save(); }
export function dropReserve(planner, s) { const p = planner.p; if (!p.reserve) return null; const n = p.reserve.n; p.reserve = null; clear(p, surplus(p, s, null, planner.sp.now())); planner.sp.save(); return n; }
const clear = (p, extra) => { for (let i = p.prints.length - 1; i >= 0 && extra > 0; i--) if (p.prints[i] === T) { p.prints.splice(i, 1); extra--; } };
// Order on the print list: first what the asteroids need, then everything else, and the reserve last, because it can wait
export function arrange(planner, s, now) {
  const p = planner.p, who = assignment(p, s.printer, now), rest = p.prints.filter((t, i) => !who[i]), there = pool(p, s) + who.filter((c, i) => c && p.prints[i] === T).length, need = needed(p, s, now), all = rest.filter(t => t === T).length;
  if (p.reserve) { // An asteroid has taken some once they are missing for longer than it takes the server to list a new one
    const have = there + all - need + (refills(p) ? homing(p, s, now) : 0); if (have >= p.reserve.n) p.reserve.low = null; else if (now - (p.reserve.low ??= now) > 3 * MIN && refills(p)) refill(planner, s, p.reserve.n - have); else if (now - p.reserve.low > 3 * MIN) { const taken = p.reserve.n - Math.max(0, have); planner.decision(piece(taken) + ' of the reserve ' + (taken === 1 ? 'is' : 'are') + ' used, ' + (have > 0 ? have : 'none') + ' left', need ? 'The asteroids come first' : 'They are no longer at the base'); p.reserve = have > 0 ? { n: have, low: null } : null; save(planner); }
  }
  const front = pushes(p).length ? Math.min(all, Math.max(0, need - there)) : 0, last = Math.min(all - front, Math.max(0, ((p.reserve || {}).n || 0) - Math.max(0, there - need))); if (!front && !last) return;
  let seen = 0; const middle = rest.filter(t => t !== T || (++seen > front && seen <= all - last)), next = [...Array(front).fill(T), ...middle, ...Array(last).fill(T)]; if (next.join() === rest.join()) return; let i = 0; p.prints = p.prints.map((t, j) => who[j] ? t : next[i++]); save(planner);
}
// What is missing in the reserve goes to the end of the print list, but only what the stock pays for after everything else on it, so that nothing waits for material because of the reserve
function refill(planner, s, missing) {
  const p = planner.p, cost = s.costs[T]; if (!cost) return; const left = r => (s.stock[r] || 0) - p.prints.reduce((n, t) => n + ((s.costs[t] || {})[r] || 0), 0), paid = Math.min(...M.RES.filter(r => cost[r] > 0).map(r => Math.floor(left(r) / cost[r]))), n = Math.min(missing, paid); if (n < Math.min(missing, 3)) return;
  p.prints.push(...Array(n).fill(T)); p.reserve.low = null; planner.decision(piece(n) + ' more for the reserve', 'Asteroids have used some, and it refills itself to ' + p.reserve.n, 'auto reserve'); save(planner);
}
const save = planner => planner.sp.save();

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
  const l = pushes(p).filter(k => k.status !== 'off_target' && !(k.likelihood != null && k.likelihood <= ENOUGH)); if (!l.length) return false; if (!s.costs[T]) return l.some(k => k.look || k.unlocked || scanner(s, k));
  return l.filter(k => k.eta - s.now > 2 * HOUR).reduce((n, k) => n + gap(p, s, k), 0) > propulsors(s).filter(d => !belongs(p, d)).length;
}
// An empty vessel at the base has a printer of its own
// A Cargo Vessel prints along too, but not while several Propulsors wait for it to fly them to another system or are aboard already, because it can’t fly while it prints
const toFly = (p, s, k, d) => (p.delivery || {}).carrier === code(d) || [...s.devices, ...s.remote].some(x => x.stowed_in_device_code === code(d) && x.device_type === T) || M.starOf(s.here) !== k.star && s.devices.filter(d => d.device_type === T && loose(d) && d.location === s.here).length > 1;
const helper = (p, s, k) => (k.refused || 0) < 3 && !(p.clone && nextCopy(p, s).act) ? s.devices.find(d => can(d, 'print') && can(d, 'cradle') && !(d.device_type === 'cargo_vessel' && toFly(p, s, k, d)) && loose(d) && d.location === s.here && d.status === 'idle' && !d.printing && !(d.print_queue || []).length && !p.pinned[code(d)] && !d.own && (d.device_type === 'cargo_vessel' || !s.all.some(e => e.rep.hosted_device_code === code(d)))) : null;

// What comes next: { text }, with scan, act, order or finished if something is to be done
export function nextDivert(p, s, now, k = p.divert) {
  const left = k.eta - now, own = propulsors(s).filter(d => belongs(p, d) === k.object), free = propulsors(s).filter(d => !belongs(p, d)), first = ahead(p, s, k, now), lacks = gap(p, s, k), there = own.filter(d => loose(d) && d.location === k.object), home = p.place || s.here, drives = d => can(d, 'cruise') && M.starOf(home) === k.star, launch = (d, x, text, more) => ({ text: 'next: ' + text, act: [code(d), x, text], ...more });
  const carried = orders(p).filter(a => a.goal === k.object), busy = true;
  const missed = k.status === 'off_target', booked = d => d.status === 'reserved' /* idle, and a flight home is ordered for it */, on = d => !(off(d) || booked(d)) || (k.on || {})[code(d)];
  if (missed || (k.likelihood != null && k.likelihood <= ENOUGH)) {
    if (carried.length || surplus(p, s, k, now)) return { text: 'calls back what is on its way', recall: true };
    const stays = there.find(on) || there.find(d => !booked(d)) || there[0], spare = left > 2 * HOUR ? there.filter(d => d !== stays) : [], runs = spare.find(on); if (runs) return launch(runs, { command: 'deactivate' }, 'switch off ' + name(runs) + ', it comes home');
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
  const late = left < LAST; if (late && (carried.length || surplus(p, s, k, now))) return { text: 'calls back what would arrive too late', recall: true };
  const idle = there.find(d => off(d) && now - ((k.on || {})[code(d)] || 0) > 10 * MIN); if (idle) return launch(idle, { command: 'activate' }, 'switch on ' + name(idle), { on: true, busy });
  const pushing = there.filter(on).length, state = (pushing ? piece(pushing) + ' push' + (pushing === 1 ? 'es' : '') + ', it hits ' + k.target + ' with ' + Math.round(k.likelihood ?? 100) + '%' : 'no Propulsor pushes yet'); if (late) return { text: state + (left < 0 ? ', the impact is overdue' : ', too late for more') };
  const flies = [...own, ...free.slice(first, first + lacks)].find(d => drives(d) && loose(d) && off(d) && d.location !== k.object && M.starOf(d.location) === k.star && !p.pinned[code(d)]); if (flies) return launch(flies, { command: 'travel', destination: k.object }, 'fly ' + name(flies) + ' to ' + k.object, { busy });
  // Print what is missing, but no more than the stock at the base pays for, so that the rest of the print list does not wait for material. The first one is printed in any case.
  const listed = p.prints.filter(t => t === T).length, have = own.length + Math.max(0, free.length + listed - kept(p, s, now) + s.running.filter(x => x.type === T).length - first), cost = s.costs[T], paid = Math.min(...M.RES.filter(r => cost[r] > 0).map(r => Math.floor(((s.stock[r] || 0) - listed * cost[r]) / cost[r])));
  const n = left > LAST + FLIGHT + (s.duration[T] || 0) * 1000 ? Math.max(0, Math.min(k.count - have, Math.max(paid, have ? 0 : 1))) : 0, waiting = free.filter(d => !drives(d) && loose(d) && d.location === home && !p.pinned[code(d)]).slice(first, first + lacks);
  if (n || waiting.length) return { text: 'next: ' + (n ? 'print ' + piece(n) : 'take ' + piece(waiting.length) + ' along'), order: n, waiting: waiting.map(code), busy };
  const v = listed && first + lacks > pool(p, s) ? helper(p, s, k) : null, who = v ? assignment(p, s.printer, now) : [], i = p.prints.findLastIndex((t, j) => t === T && !who[j]), before = who.filter((c, j) => c && p.prints[j] === T).length + 1;
  if (v && i >= 0 && !M.RES.some(r => (cost[r] || 0) * before > (s.stock[r] || 0))) return launch(v, { command: 'enqueue_print', device_type: T }, 'print a Propulsor in ' + name(v), { index: i, busy });
  const come = Math.min(have, Math.max(k.count, own.length)) - pushing; return { text: state + (come > 0 ? ', ' + piece(come) + ' to come' : ''), busy };
}

// Flights to the asteroid turn round, and what is not printed yet is not needed any more
function recall(p, s, k, now) {
  const extra = surplus(p, s, k, now);
  for (const a of orders(p)) if (a.goal === k.object) Object.assign(a, { star: a.home, goal: a.home, open: { [T]: s.devices.filter(d => d.device_type === T && aboard(d, a.carrier)).length }, fetch: {} });
  drop(p); clear(p, extra);
}
// Orders for Propulsors with nothing left to bring and no carrier under way
function drop(p) {
  p.deliveries = (p.deliveries || []).filter(a => a.what !== T || a.open[T] > 0 || a.carrier); if (p.delivery && p.delivery.what === T && !p.delivery.open[T] && !p.delivery.carrier && !(p.delivery.borrowed || []).length) p.delivery = null;
}
// How many Propulsors are missing on top of those that push already, null if that can't be told. A reading can be half an hour old, so what they have pushed since then counts too. Those there push until the end, new ones only from about an hour from now.
export function lacking(o, read, eta, now) {
  const all = o.current_thrust_per_hour, each = all / o.active_propulsors, left = (eta - now) / HOUR; if (!(each > 0) || !(left > 0)) return null;
  const since = read ? Math.min(HOUR, Math.max(0, now - read)) / HOUR : 0, rest = o.required_strength * (o.impact_likelihood ?? 100) / 100 - all * since - all * left * SHARE;
  return rest <= 0 ? 0 : left > 1 ? Math.ceil(rest / (each * (left - 1) * SHARE)) : null;
}
// Those that push already are enough: what is aboard still goes there, the rest is not printed for it and stays at the base for the next one
function trim(planner, s, k, now, pushing) {
  const p = planner.p, mine = orders(p).filter(a => a.goal === k.object), loaded = a => propulsors(s).filter(d => aboard(d, a.carrier)), away = propulsors(s).filter(d => d.location === k.object || (d.travel && belongs(p, d) === k.object) || mine.some(a => aboard(d, a.carrier))), count = Math.max(pushing, away.length), fewer = k.count - count; if (fewer <= 0) return;
  k.count = count; for (const a of mine) { const l = loaded(a); Object.assign(a, { open: { [T]: l.length }, fetch: {} }, l.length ? {} : { star: a.home, goal: a.home }); }
  for (const d of propulsors(s)) if (d.delivery === k.object && !away.includes(d)) d.delivery = null; // free for the next one at once
  drop(p); clear(p, Math.min(fewer, surplus(p, s, null, now))); planner.decision(k.object + ' needs no more Propulsors', (pushing === 1 ? 'The one there pushes' : 'The ' + pushing + ' there push') + ' it aside in time'); planner.sp.save();
}
// Called off or over: the automation leaves that asteroid alone from then on
export function cancelDivert(planner, s, k = planner.p.divert) { const p = planner.p; if (!k) return null; recall(p, s, k, planner.sp.now()); setPushes(p, pushes(p).filter(x => x !== k)); p.noDivert = [...new Set([...(p.noDivert || []), k.object])]; planner.sp.save(); return k; }

// When the next Propulsors could be at an asteroid, the earliest first: what lies free at the base, then one print after the other on every printer there. A long print in an Autofactory makes room if time is short (makeRoom).
function arrivals(p, s, now, skip) {
  const time = (s.duration[T] || 0) * 1000, out = propulsors(s).filter(d => !belongs(p, d) && loose(d)).map(() => now + FLIGHT); for (const x of s.running) if (x.type === T) out.push(Math.max(now, x.until || now) + FLIGHT);
  const at = s.printer.filter(d => (limits(p, s, d) || [T]).includes(T)).map(d => { const l = d.printJob, end = l ? Math.max(now, Date.parse(l.completes_at) || now) : now; return l && l.device_type !== T && interrupts(d, now) ? now : end; });
  for (let i = 0; i < MOST + skip && at.length; i++) { const j = at.indexOf(Math.min(...at)); at[j] += time; out.push(at[j] + FLIGHT); } return out.sort((a, b) => a - b).slice(skip);
}
// How many Propulsors it takes, and how much of the necessary push they manage in time (share)
export function outlook(p, s, o, now, skip) {
  const each = (s.L.plans.find(b => b.device_type === T) || {}).strength, need = o.required_strength * (o.impact_likelihood ?? 100) / 100; if (!(each > 0) || !(need > 0)) return { count: FIRST, share: 1 };
  const l = arrivals(p, s, now, skip).filter(t => t < o.eta - LAST).slice(0, MOST), push = n => l.slice(0, n).reduce((sum, t) => sum + each * (o.eta - t) / HOUR, 0); let count = l.findIndex((_, i) => push(i + 1) * SHARE >= need) + 1; if (!count) count = l.length;
  return { count, share: Math.min(1, push(count) * FULL / need) };
}
// An asteroid can't wait, a print can: a long one in an Autofactory is stopped if it is not half done, the server gives its materials back, and it comes right after the Propulsors
const interrupts = (d, now) => { const l = d.printJob, from = Date.parse((l || {}).started_at), until = Date.parse((l || {}).completes_at); return !!d.factory && !!l && l.device_type !== T && until - now > HOUR && now - from < (until - from) / 2; };
async function makeRoom(planner, s, now) {
  const p = planner.p, k = pushes(p).find(k => active(k, now) && k.eta - now < TIGHT), who = assignment(p, s.printer, now); if (!k || !s.costs[T] || ahead(p, s, k, now) + gap(p, s, k) <= pool(p, s) || !p.prints.some((t, i) => t === T && !who[i])) return;
  const d = s.printer.find(d => interrupts(d, now) && now - (planner.movedAt[d.code] || 0) > MIN); if (!d) return; const type = d.printJob.device_type; planner.movedAt[d.code] = now;
  await planner.sp.act('POST', '/devices/' + d.code, { command: 'deactivate' }, k.object + ' hits ' + k.target + ' in less than four hours, and Propulsors come first'); p.prints.splice(p.prints.lastIndexOf(T) + 1, 0, type); planner.sp.expire(['devices', 'supplies']);
  planner.decision(M.typeName(type) + ' makes room for the Propulsors in Autofactory ' + d.code + ' and starts again after them. Its materials are back in stock', k.object + ' hits ' + k.target + ' in less than four hours');
}

// Automation “auto asteroids”: every asteroid on its way to a planet or moon where a relay or hub of yours runs gets diverted. The server reports new ones only where a hub or beacon sees them, so the star maps are looked at again every three hours.
export async function watchAsteroids(planner, s, now) {
  const p = planner.p, sp = planner.sp, reach = starsOf(s), map = star => sp.d.responses['/locations/' + star]; if (!s.costs[T]) return;
  const old = [...reach].filter(x => map(x) && now - map(x).t >= WATCH).slice(0, 2); for (const star of old) { map(star).t = 0; await sp.get('/locations/' + star).catch(() => null); }
  const l = asteroids(sp.d.responses, now); p.noDivert = (p.noDivert || []).filter(x => l.some(o => o.designation === x)); p.tooLate = (p.tooLate || []).filter(x => l.some(o => o.designation === x));
  for (const o of l) {
    if (!reach.has(o.star) || p.noDivert.includes(o.designation) || (o.impact_likelihood ?? 100) <= ENOUGH || pushes(p).some(k => k.object === o.designation)) continue;
    const skip = pushes(p).filter(k => active(k, now) && k.eta <= o.eta).reduce((n, k) => n + gap(p, s, k), 0), { count, share } = outlook(p, s, o, now, skip);
    if (share < WORTH) { if (!p.tooLate.includes(o.designation)) { p.tooLate.push(o.designation); planner.decision(o.designation + ' will hit ' + o.impact_target + ', it can’t be diverted in time', 'Propulsors would manage ' + Math.round(share * 100) + '% of the push it takes'); } continue; }
    p.tooLate = p.tooLate.filter(x => x !== o.designation); addDivert(p, o, 0, now, { count, auto: true, calm: o.eta - now > TIGHT }); planner.decision(o.designation + ' is on its way to ' + o.impact_target + ' and gets diverted with ' + piece(count), 'Every asteroid in reach gets diverted, before anything else' + (share < 1 ? '. Its chance is about ' + Math.round(share * 100) + '%' : '')); sp.save();
  }
  arrange(planner, s, now); await makeRoom(planner, s, now);
}

export async function divert(planner, s, now, k = planner.p.divert) {
  const p = planner.p, sp = planner.sp; if (!k) return; const over = (text, reason) => { cancelDivert(planner, s, k); planner.decision(text, reason); }, wish = k.auto ? 'Every asteroid in reach gets diverted' : 'You want ' + k.object + ' diverted'; k.calm = k.eta - now > TIGHT;
  // How it ended is in the events. Until then the server says how likely the impact is; it is asked every half hour, and at once after an event.
  const end = sp.d.events.find(e => /^system\.object_(diverted|impacted)$/.test(e.event) && (e.payload || {}).object_designation === k.object); if (end) return over(/diverted/.test(end.event) ? k.object + ' has missed ' + k.target + ', it was diverted' : k.object + ' has hit ' + k.target, 'The game server reported it');
  const place = await sp.get('/locations/' + k.object).catch(e => { if (e.status === 404) return null; throw e; }), o = (place || {}).object; if (!place) return over(k.object + ' is no longer in ' + k.star, 'Its impact was due'); if (now > k.eta + OVERDUE) return over(k.object + ' is two days overdue', 'The game server has not said how it ended');
  if (o) {
    Object.assign(k, { eta: Date.parse(o.impact_eta) || k.eta, status: o.status, likelihood: o.impact_likelihood }); const more = k.fixed || k.status === 'off_target' ? null : lacking(o, (sp.d.responses['/locations/' + k.object] || {}).t, k.eta, now);
    if (more > 0) { const need = Math.min(MOST, o.active_propulsors + more, k.auto ? propulsors(s).filter(d => belongs(p, d) === k.object).length + arrivals(p, s, now, ahead(p, s, k, now)).filter(t => t < k.eta - LAST).length : MOST); if (need > k.count) { k.count = need; planner.decision(k.object + ' needs ' + piece(need), 'Each one pushes with ' + Math.round(o.current_thrust_per_hour / o.active_propulsors * 10) / 10 + ' an hour, and ' + Math.round((k.eta - now) / HOUR) + ' hours are left'); } }
    if (more === 0) trim(planner, s, k, now, o.active_propulsors);
  }
  if (s.costs[T] && !k.known) { k.known = true; if (k.tries.length) planner.decision('Propulsors can be printed now', 'Their blueprint came after the scan of ' + k.star); sp.save(); }
  // One delivery per asteroid, with everything it still lacks: so the asteroid that hits first gets every new Propulsor until it has enough
  k.served = !active(k, now) || !gap(p, s, k); const flying = M.starOf(p.place) === k.star && (((s.L.plans.find(b => b.device_type === T) || {}).features) || []).includes('cruise'); let a = orders(p).find(x => x.what === T && x.goal === k.object);
  if (s.costs[T] && active(k, now) && !flying) {
    if (!a && !k.served) { a = { star: k.object, goal: k.object, home: p.place, beacon: true, what: T, open: { [T]: 0 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: now }; p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a; }
    if (a) { a.open[T] = Math.max(propulsors(s).filter(d => aboard(d, a.carrier)).length, k.count - propulsors(s).filter(d => d.location === k.object).length); Object.assign(a, { until: k.eta, calm: k.calm }); }
  }
  const n = nextDivert(p, s, now, k);
  if (n.finished) return over(k.status === 'off_target' ? k.object + ' is off its course, ' + k.target + ' is safe. One Propulsor stays there until the end. More may come: “place FTL beacon at ' + k.target + '”' : k.object + ' can’t be diverted: ' + n.text, k.status === 'off_target' ? 'The Propulsors pushed it aside' : 'It hits ' + k.target + ' in less than three hours');
  if (n.recall) { recall(p, s, k, now); return sp.save(); }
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
    if (a) for (const c of n.waiting) a.fetch[c] = T;
    for (let i = 0; i < n.order; i++) await planner.addPrint(T, true); if (n.order) planner.decision(piece(n.order) + (n.order === 1 ? ' goes' : ' go') + ' to the front of the print list', wish); return sp.save();
  }
  if (!n.act || now - (planner.movedAt[n.act[0]] || 0) < 9000) return; const [c, x, text] = n.act; planner.movedAt[c] = now;
  try { await sp.act('POST', '/devices/' + c, x, wish); }
  catch (e) { if (!(n.on && /already/i.test(e.message)) && !(x.command === 'deactivate' && /nothing to deactivate/i.test(e.message))) { // the server switches them off itself once the asteroid is off its course (seen 2026-12-28)
      if ('index' in n && e.status >= 400 && e.status < 500 && e.status !== 429) { k.refused = (k.refused || 0) + 1; sp.save(); } throw e; } } finally { sp.expire(['devices']); }
  if (n.on) { (k.on ||= {})[c] = now; const a = sp.d.responses['/locations/' + k.object]; if (a) a.t = 0; } if (x.command === 'deactivate' && k.on) delete k.on[c]; if ('index' in n) p.prints.splice(n.index, 1); planner.note(k.object + ': ' + text); sp.save();
}
