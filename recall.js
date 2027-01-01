// Automation “auto recall”: a foothold where no site has been open for hours only keeps a small crew (CREW in foothold.js), and its other Survey and Mining Drones come back to the base.
// First they gather at one place of their system by themselves. Then a Cargo Vessel collects them on a round trip through several systems, as an ordinary delivery to the base (delivery.js), and only while nothing else is to be delivered: Propulsors against an asteroid come first.
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { orders, carriers, capacity, aboard, mightCarry, toGoText } from './delivery.js';
import { ventures } from './pilots.js';
import { pickDrones, chosen, isQuiet, minimumAt, minimumText, QUIET } from './foothold.js';
import { route } from './scout.js';

const TYPES = ['survey_drone', 'mining_drone'], TOUR = 5, AT_ONCE = 4, HOUR = 3600000, MIN = 60000; // so many systems per flight, so that the vessel is soon back for Propulsors, and so many short flights per round, because the server only takes 60 commands a minute
const code = d => d.device_code, place = d => d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || null, count = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const reach = s => new Set(s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)).map(d => M.starOf(d.location)));

// Where something can be mined: a belt site is open as long as a Survey Drone keeps it, a salvage site until it is empty
export const openStars = (p, devices) => new Set([...devices.filter(d => d.mining || d.tracking_site).map(d => M.starOf(place(d))), ...Object.values(p.finds || {}).filter(f => !f.empty).map(f => M.starOf(f.place))]);
// Remembers since when nothing has been open in a system (p.quiet). While a system is out of reach its time goes on, but nothing is fetched.
export function watchQuiet(p, s, now) {
  const q = p.quiet ||= {}, open = openStars(p, [...s.devices, ...s.remote]), out = x => open.has(x) || x === M.starOf(p.place) || ventures(p).some(k => k.star === x);
  for (const x in q) if (out(x)) delete q[x]; p.quietNow = (p.quietNow || []).filter(x => x in q); for (const x of reach(s)) if (!out(x)) q[x] ??= now;
}
// “bring the spare drones home”: does not wait for the three hours, except where a Survey Drone is searching or scanning right now, because that can open a site any minute
export function recallNow(p, s, now) {
  p.auto.recall = true; p.noRecall = []; watchQuiet(p, s, now); const busy = new Set(s.devices.filter(d => d.device_type === 'survey_drone' && (/^(search|scan)/.test(d.status || '') || d.search || d.scan)).map(d => M.starOf(place(d))));
  const out = { quiet: [], busy: [] }; for (const x of reach(s)) if (x in p.quiet) { if (busy.has(x) && !isQuiet(p, x, now)) out.busy.push(x); else { if (!p.quietNow.includes(x)) p.quietNow.push(x); out.quiet.push(x); } } return out;
}
// The user called it off: these systems keep their drones until the automation is switched on again
export function keepThere(p, a) { const stars = Object.keys(p.recall || {}).filter(x => Object.keys(p.recall[x].codes).some(c => c in (a.fetch || {}))); p.noRecall = [...new Set([...(p.noRecall || []), ...stars])]; for (const x of stars) delete p.recall[x]; }

// Up to five systems that are close together, the farthest from the base first, in the order of the shortest round trip
export function tour(stars, where, home, room, size) {
  const at = x => where(x) || where(home) || { x: 0, y: 0, z: 0 }, far = (a, b) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y, at(a).z - at(b).z), l = [...stars].sort((a, b) => far(b, home) - far(a, home) || a.localeCompare(b)), first = l.shift(); if (!first) return [];
  const out = [first]; let n = size(first); for (const x of l.sort((a, b) => far(a, first) - far(b, first) || a.localeCompare(b))) if (out.length < TOUR && n + size(x) <= room) { out.push(x); n += size(x); }
  return route(at(home), out.map(name => ({ name, pos: at(name) })), at(home)).names;
}

export async function recallDrones(planner, s, now) {
  const p = planner.p, sp = planner.sp, l = p.recall ||= {}, home = M.starOf(p.place), all = [...s.devices, ...s.remote], near = reach(s), map = x => (sp.d.responses['/locations/' + x] || {}).data; watchQuiet(p, s, now);
  const order = orders(p).find(a => a.recall), vessel = order && all.find(d => code(d) === order.carrier), loaded = d => !!order && aboard(d, order.carrier), forget = c => { if (order && c in (order.fetch || {})) { order.open[order.fetch[c]]--; delete order.fetch[c]; } };
  // Whoever is needed there again, has other work or is gone does not come along any more
  for (const x in l) {
    for (const c in l[x].codes) { const d = s.devices.find(q => code(q) === c); if (d && loaded(d)) continue; if (!d || !isQuiet(p, x, now) || M.starOf(place(d)) !== x || d.mining || d.tracking_site || d.controller_device_code || d.kept || d.reserved || p.pinned[c] || chosen(p, c) || (d.delivery && !(order && c in (order.fetch || {})))) { delete l[x].codes[c]; forget(c); } }
    if (!Object.keys(l[x].codes).length) delete l[x];
  }
  // Something else wants the carrier: with drones aboard it flies home with those, the others come with the next flight
  if (order && orders(p).some(a => a !== order && !a.carrier) && all.some(loaded)) for (const c of Object.keys(order.fetch)) { const d = all.find(q => code(q) === c); if (d && !loaded(d) && d.location !== (vessel || {}).location) forget(c); }
  for (const x of near) if (isQuiet(p, x, now) && x !== home) {
    const there = { ...s, devices: s.devices.filter(d => M.starOf(d.location) === x && !d.delivery && !d.reserved && !d.kept && !d.busy && !chosen(p, code(d)) && !((l[x] || { codes: {} }).codes[code(d)])) }, w = TYPES.flatMap(t => pickDrones(p, there, t, Infinity)); if (!w.length) continue;
    const belt = (M.stations(map(x)).find(q => q.belt) || {}).code, often = o => w.filter(d => d.location === o).length, e = l[x] ||= { place: belt || w.map(d => d.location).sort((a, b) => often(b) - often(a) || a.localeCompare(b))[0], codes: {} }; for (const d of w) e.codes[code(d)] = d.device_type;
    planner.decision(w.map(d => M.typeName(d.device_type) + ' ' + code(d)).join(', ') + ' will come back from ' + x + ' to ' + p.place, (now - p.quiet[x] >= QUIET ? 'No site has been open there for ' + Math.floor((now - p.quiet[x]) / HOUR) + ' h' : 'No site is open there') + ', so ' + minimumText({ minimum: minimumAt(p, x, now) }) + ' are enough');
  }
  // They gather at one place, so that the vessel stops only once per system. If the server refuses one, the others still go.
  let error = null, sent = 0; for (const x in l) for (const c in l[x].codes) {
    const d = s.devices.find(q => code(q) === c); if (!d || d.travel || d.status !== 'idle' || d.location === l[x].place || loaded(d) || now - (planner.movedAt[c] || 0) < MIN || sent >= AT_ONCE) continue; planner.movedAt[c] = now; sent++;
    try { await sp.act('POST', '/devices/' + c, { command: 'travel', destination: l[x].place }, 'From there it is brought back to ' + p.place); planner.note(c + ' travels to ' + l[x].place + ', from there it comes back to ' + p.place); } catch (e) { if (sp.outage()) throw e; error ??= e; }
  }
  const complete = Object.keys(l).filter(x => near.has(x) && Object.keys(l[x].codes).every(c => { const d = s.devices.find(q => code(q) === c); return d && !d.travel && d.location === l[x].place && /^(idle|reserved)$/.test(d.status); })), room = all.some(d => mightCarry(p, d)) ? 50 : Math.max(0, ...carriers(p, all).map(capacity)), size = x => Object.keys(l[x].codes).length;
  if (!orders(p).length && complete.length && room) {
    const names = tour(complete, x => ((map(x) || {}).star || {}).position, home, room, size), a = { star: home, goal: p.place, home: p.place, recall: true, stops: names, open: {}, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: now };
    for (const x of names) for (const [c, t] of Object.entries(l[x].codes)) { a.fetch[c] = t; a.open[t] = (a.open[t] || 0) + 1; } p.delivery = a;
    planner.decision(toGoText(a.open) + ' get picked up in ' + names.join(', ') + ' and brought to ' + p.place, 'No site is open there, and nothing else is to be delivered');
  }
  sp.save(); if (error) throw error;
}
export const recallText = (p, out) => (out.quiet.length ? count(out.quiet.length, 'system') + ' without an open site: ' + out.quiet.join(', ') + '. Each keeps ' + minimumText({ minimum: minimumAt(p, out.quiet[0], 0) }) + '. The others gather there and come back to ' + p.place + ' as soon as nothing else is to be delivered.' : 'Every system in reach has an open site or is searching for one, so no drone is spare.') + (out.busy.length ? ' In ' + out.busy.join(', ') + ' a Survey Drone is still searching.' : '');
