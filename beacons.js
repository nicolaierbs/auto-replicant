// Automation “auto beacons”: every populated planet or moon in reach gets an FTL Beacon that reports when its inhabitants ask for help. It is printed next, and a Surge Plate sets it down (delivery.js).
// Populated means “intelligent” or “spacefaring”: only these species ask for help (guide). In reach means that an FTL Relay or System Hub of yours is active in the system.
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { orders, owed, everyDevice, carriers } from './delivery.js';

const T = 'ftl_beacon', MIN = 60000, code = d => d.device_code, POPULATED = /^(intelligent|spacefaring)$/, target = d => d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || null;

// All populated places that any scan has shown, from memory only
export function populated(p, responses) {
  const out = new Set(Object.keys(p.scans || {}).filter(c => POPULATED.test(p.scans[c].level)));
  for (const [k, { data: d }] of Object.entries(responses)) if (/^\/locations\/[^/]+$/.test(k) && d) for (const x of [...(d.planets || []), ...(d.moons || []), d.planet, d.moon]) if (x && x.designation && POPULATED.test(x.life_stage)) out.add(x.designation);
  return [...out].sort();
}
// Those without a beacon, and with none on the way or ordered. reach: false lists the ones that lack a relay.
export function beaconless(p, s, sp, reach = true) {
  const all = [...s.devices, ...s.remote], served = new Set([...all.filter(d => d.device_type === T).map(target), ...orders(p).filter(a => a.beacon && !a.help).map(a => a.star)]);
  // While your vessel flies, the server lists no devices. Then the relays count as they were last seen.
  const network = new Set((s.present ? s.devices : all).filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)).map(d => M.starOf(d.location)));
  return populated(p, sp.d.responses).filter(x => !served.has(x) && network.has(M.starOf(x)) === reach);
}
export async function orderBeacons(planner, s, places, now) {
  const p = planner.p, home = p.place || s.place; p.noBeacon = (p.noBeacon || []).filter(x => !places.includes(x));
  for (const place of places) {
    const a = { star: place, goal: place, home, beacon: true, open: { [T]: 1 }, delivered: {}, carrier: null, borrowed: [], since: now }, taken = new Set(orders(p).flatMap(x => Object.keys(x.fetch || {})));
    // One that lies unused at the base, for example from a delivery that was called off, goes along. Otherwise it is printed.
    const spare = s.devices.find(d => d.device_type === T && d.location === home && !d.travel && !d.stowed_in_device_code && !d.attached_to_device_code && !d.delivery && !p.pinned[code(d)] && !taken.has(code(d))); if (spare) a.fetch = { [code(spare)]: T };
    p.delivery ? (p.deliveries ||= []).push(a) : p.delivery = a;
  }
  const missing = owed(p, everyDevice(s), T) - p.prints.filter(t => t === T).length - s.running.filter(x => x.type === T).length; for (let i = 0; i < missing; i++) await planner.addPrint(T, true);
  planner.sp.save();
}
export async function provideBeacons(planner, s, now) {
  const p = planner.p, seen = planner.withoutBeacon ||= {}; if (!s.costs[T] || !s.present) return;
  const open = beaconless(p, s, planner.sp).filter(x => !(p.noBeacon || []).includes(x)); for (const x in seen) if (!open.includes(x)) delete seen[x];
  // A beacon that was just set down can be missing from the list for a moment, so a planet has to stay without one for a minute
  const due = open.filter(x => now - (seen[x] ??= now) >= MIN); if (!due.length || !carriers(p, [...s.devices, ...s.remote], true).length) return;
  await orderBeacons(planner, s, due, now); for (const x of due) { delete seen[x]; planner.decision('An FTL Beacon will go to ' + x, 'The planet is populated, and nothing reports when its inhabitants ask for help', 'auto beacons'); }
}
