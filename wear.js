// Automation “auto repair”: whatever is worn at the base gets repaired there, one device at a time. Devices in other systems are looked after by the Maintenance Drone on patrol (guard.js).
// Seen on 2026-12-29: about 15 s per percent, a Surge Plate may keep its Transport Hauler, and a device that leaves keeps what was repaired so far. The device itself still reports idle meanwhile, so whatever flies has to be held back, otherwise it is off again within seconds.
import * as M from './dashboard/model.js';
import { orders } from './delivery.js';

const HOUR = 3600000, REST = 6 * HOUR, URGENT = 3 * HOUR, code = d => d.device_code, can = (d, x) => (d.features || []).includes(x);
export const LIMIT = 90, ALONE = 80, WAITS = 'waits for repair'; // ALONE: a Maintenance Drone does not repair itself, so at this level a second one joins it
const worn = d => (d.operational_capacity ?? 100) <= LIMIT, stowed = d => !!d.stowed_in_device_code;
// Freighters, Surge Plates and Cargo Vessels are only ever at the base for a moment
const carries = d => (can(d, 'transport') || (can(d, 'surge') && can(d, 'attach'))) && (!can(d, 'cradle') || d.device_type === 'cargo_vessel') && !d.own;
const refused = (p, c, now) => now - ((p.noRepair || {})[c] || -Infinity) < REST;
export const giveUp = (p, c, now) => { p.noRepair = { ...Object.fromEntries(Object.entries(p.noRepair || {}).filter(([, t]) => now - t < REST)), [c]: now }; };
const inWork = (p, d, devices) => (p.running || {}).code === code(d) || devices.some(x => x.repair && x.repair.target_device_code === code(d) && !(x.repair.progress_percent >= 100));
const wanted = (p, d, devices, now) => !!p.on && (((p.auto.repairWorn && worn(d)) || p.repairs.includes(code(d))) && !refused(p, code(d), now) || inWork(p, d, devices));
// Someone who can do it: free of a directive, because nobody can tell one on patrol what to repair, and allowed to work on that device
const mechanic = (d, x, place) => code(x) !== code(d) && (d.shared || !d.replicant_code || x.replicant_code === d.replicant_code) && !(x.ami_directive || {}).name && x.device_type === 'maintenance_drone' && x.location === place && !x.travel && !stowed(x) && x.in_control_range !== false && !x.delivery && !x.reserved;

// Whether a carrier at the base stays there for its repair: not with drones on it, and not while Propulsors have to reach an asteroid within three hours
export function awaits(p, d, devices, units, now) {
  if (!p.place || d.location !== p.place || d.travel || d.status !== 'idle' || stowed(d) || !carries(d) || d.in_control_range === false || !wanted(p, d, devices, now)) return false;
  const load = devices.filter(x => x.attached_to_device_code === code(d) || (x.stowed_in_device_code === code(d) && !/replicant_matrix$/.test(x.device_type))), unit = units.find(e => e.rep.hosted_device_code === code(d));
  return !load.some(x => !can(x, 'transport')) && !d.printing && !(unit && (unit.rep.printing || (unit.rep.print_queue || []).length)) && !orders(p).some(a => a.what && a.until - now < URGENT) && (inWork(p, d, devices) || devices.some(x => mechanic(d, x, p.place)));
}
const still = d => /^(idle|waits|coordinating|inactive)/.test(d.status || '') && !d.delivery && !d.reserved;
// The same for the vessel of a replicant, just before it leaves the base
export function vesselWaits(p, s, now) {
  const d = s.devices.find(x => code(x) === s.rep.hosted_device_code); return !!d && !!p.place && s.place === p.place && !s.rep.travel && still(d) && mendable(s, d) && !!s.bot && s.may(s.bot, d) && wanted(p, d, s.devices, now);
}
// What a repair would not interrupt: a print would be lost, and so would a search or the site a Survey Drone keeps open
export const mendable = (s, d) => d.location === s.here && !d.travel && !stowed(d) && !d.printing && !d.search && !d.scan && !d.tracking_site && !s.running.some(x => x.code === code(d)) && !(s.printer || []).some(x => x.code === code(d) && x.waitingPrints.length);

// The most worn device goes on the repair list if none on it can be repaired right now. Whatever is held back for it goes first.
export function maintainWorn(planner, s, now) {
  const p = planner.p, bot = s.bot, find = c => s.devices.find(d => code(d) === c); if (!bot || p.running || p.repairs.some(c => { const d = find(c); return !d || (d.location === s.here && !d.travel); })) return;
  const others = s.devices.filter(d => d.device_type !== 'mining_drone' && still(d) && (code(d) !== code(bot) || s.devices.some(x => mechanic(d, x, s.here))));
  const [d] = [...s.drones.filter(x => !x.pinned).map(x => find(x.code)), ...others].filter(d => d && worn(d) && mendable(s, d) && s.may(bot, d) && !refused(p, code(d), now) && !inWork(p, d, s.devices)).sort((a, b) => !!b.worn - !!a.worn || a.operational_capacity - b.operational_capacity);
  if (d) { p.repairs.push(code(d)); planner.decision('Repair of ' + M.typeName(d.device_type) + ' ' + code(d) + ' planned', 'It is at ' + Math.round(d.operational_capacity) + '%, the limit is ' + LIMIT + '%' + (d.worn ? ', and it stays at the base until it is done' : ''), 'auto repair'); }
}
