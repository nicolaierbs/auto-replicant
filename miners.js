// Automation “auto mining drones”: every system with a foothold always has at least one Mining Drone. One that has none gets a spare one from another system, otherwise a new one is printed, and a Surge Plate or Cargo Vessel takes it there (delivery.js).
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { orders, owed, everyDevice, carriers, footholdWaits } from './delivery.js';
import { pickDrones, chosen } from './foothold.js';
import { ventures } from './pilots.js';

const T = 'mining_drone', MIN = 60000, LONG = 3600, code = d => d.device_code, place = d => d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || null;
const network = s => s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d));

// Systems in reach where none is, none is flying to and none is ordered. What the user called off (noMiner) stays off until the automation is switched on again.
export function minerless(p, s) {
  if ((p.minimum || {})[T] === 0) return []; // the user has said that no system needs one
  const staffed = new Set([...s.devices, ...s.remote].filter(d => d.device_type === T && !d.stowed_in_device_code && !d.delivery && !d.reserved && place(d)).map(d => M.starOf(place(d))));
  return [...new Set([M.starOf(s.here), ...network(s).map(d => M.starOf(d.location))])].filter(x => !staffed.has(x) && !ventures(p).some(k => k.star === x) && !(p.noMiner || []).includes(x) && !orders(p).some(a => a.star === x && a.open[T] > 0));
}
// Where a delivery sets drones down: at the belt, and in a system without one at its relay
export async function landing(planner, s, star) { return (M.stations(await planner.sp.get('/locations/' + star).catch(() => null)).find(q => q.belt) || {}).code || (network(s).find(d => M.starOf(d.location) === star) || {}).location || null; }

export async function provideMiners(planner, s, now) {
  const p = planner.p, base = M.starOf(s.here), seen = planner.withoutMiner ||= {}; if (!s.costs[T] || !s.present) return;
  const open = minerless(p, s); for (const x in seen) if (!open.includes(x)) delete seen[x];
  // A drone that was just set down or printed can be missing from the list for a moment, so a system has to stay without one for a minute
  const due = open.filter(x => now - (seen[x] ??= now) >= MIN); if (!due.length) return;
  for (const star of due) {
    delete seen[star]; if (star === base) { planner.decision('The base gets a new Mining Drone', 'Every system should always have at least one', 'auto mining drones'); continue; }
    if (!carriers(p, [...s.devices, ...s.remote]).length) continue; const goal = await landing(planner, s, star); if (!goal) continue;
    const count = {}; for (const d of s.devices) if (d.device_type === T && d.location && !d.delivery && !d.stowed_in_device_code) count[M.starOf(d.location)] = (count[M.starOf(d.location)] || 0) + 1; // the last one of a system never leaves
    const taken = new Set(orders(p).flatMap(a => Object.keys(a.fetch || {}))), [spare] = pickDrones(p, { ...s, devices: s.devices.filter(d => count[M.starOf(d.location)] > 1 && !d.delivery && !d.reserved && !d.controller_device_code && !taken.has(code(d)) && !chosen(p, code(d))) }, T, 1);
    const old = orders(p).find(a => a.star === star), a = old || { star, goal, home: s.here, open: {}, delivered: {}, carrier: null, borrowed: [], since: now }; a.open[T] = 1; if (spare) (a.fetch ||= {})[code(spare)] = T;
    if (!old) p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a;
    planner.decision('A Mining Drone will go to ' + star + (spare ? ', ' + code(spare) + ' from ' + M.starOf(spare.location) : ''), 'Every system should always have at least one, and none is there', 'auto mining drones');
  }
  const missing = owed(p, everyDevice(s), T) + footholdWaits(p, s.devices, T) + due.includes(base) - p.prints.filter(t => t === T).length - s.running.filter(x => x.type === T).length;
  if (missing > 0) { const i = p.prints.findIndex(t => (s.duration[t] || 0) > LONG); p.prints.splice(i < 0 ? p.prints.length : i, 0, ...Array(missing).fill(T)); }
  planner.sp.save();
}
