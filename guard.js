// Automation “auto maintenance”: every system with a foothold gets a Maintenance Drone on patrol, and that comes before Mining Drones. A new foothold gets it with the vessel (foothold.js), the others with a delivery. The base needs one too, for the repairs of the plan.
import * as M from './dashboard/model.js';
import { running } from './hub-move.js';
import { orders, owed, everyDevice, carriers, footholdWaits } from './delivery.js';
import { ventures } from './pilots.js';
import { assignment } from './printer.js';
import { landing } from './miners.js';
import { ALONE } from './wear.js';

const T = 'maintenance_drone', MIN = 60000, LONG = 3600, code = d => d.device_code, place = d => d.location || (d.travel || {}).final_destination || (d.travel || {}).destination || null, onDuty = d => d.device_type === T && !d.stowed_in_device_code && !d.delivery && !d.reserved;

// Systems in reach where none is, none is flying to and none is ordered. What the user called off (noGuard) stays off until the next order or until the automation is switched on again.
const lacking = (p, s, fits) => {
  const count = {}; for (const d of [...s.devices, ...s.remote]) if (onDuty(d) && place(d)) (count[M.starOf(place(d))] ||= []).push(d); const network = s.devices.filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d)).map(d => M.starOf(d.location));
  return [...new Set([M.starOf(s.here), ...network])].filter(x => fits(count[x] || []) && !ventures(p).some(k => k.star === x) && !(p.noGuard || []).includes(x) && !orders(p).some(a => a.star === x && (a.open[T] > 0 || (a.patrol || []).length)));
};
export const unguarded = (p, s) => lacking(p, s, l => !l.length);
// Where the only one is worn itself. None repairs itself, but two keep each other in shape: at the base both have been at 100% for days.
export const lonely = (p, s) => lacking(p, s, ([d, ...others]) => d && !others.length && (d.operational_capacity ?? 100) <= ALONE);

export async function guard(planner, s, now) {
  const p = planner.p, base = M.starOf(s.here), none = unguarded(p, s), open = [...none, ...lonely(p, s)]; let fresh = false; if (!s.costs[T] || !s.present) return;
  for (const star of open) if (star !== base && carriers(p, [...s.devices, ...s.remote]).length) {
    const goal = await landing(planner, s, star); if (!goal) continue;
    const a = orders(p).find(x => x.star === star); if (a) a.open[T] = 1; else { const n = { star, goal, home: s.here, open: { [T]: 1 }, delivered: {}, carrier: null, borrowed: [], since: now }; p.delivery ? (p.deliveries ||= []).push(n) : p.delivery = n; }
    fresh = true; planner.decision('A Maintenance Drone will go to ' + star, none.includes(star) ? 'None looks after your devices there' : 'The one there is worn, and it can’t repair itself', 'auto maintenance');
  }
  // One that is missing gets printed. A drone just finished can be missing from the list for a moment, so anything but a new order has to stay missing for a minute.
  const missing = owed(p, everyDevice(s), T) + footholdWaits(p, s.devices, T) + open.includes(base) - p.prints.filter(t => t === T).length - s.running.filter(x => x.type === T).length; if (missing <= 0) planner.guardMissing = null;
  const who = assignment(p, s.printer, now), at = f => { const i = p.prints.findIndex((t, j) => !who[j] && f(t)); return i < 0 ? p.prints.length : i; }, mining = t => t === 'mining_drone';
  if (missing > 0 && (fresh || now - (planner.guardMissing ??= now) >= MIN)) { planner.guardMissing = null; const i = Math.min(at(mining), at(t => (s.duration[t] || 0) > LONG)); p.prints.splice(i, 0, ...Array(missing).fill(T)); planner.decision(missing + ' Maintenance Drone' + (missing > 1 ? 's' : '') + ' added to the print list', 'Every system should have one, before more Mining Drones', 'auto maintenance'); }
  else { const from = p.prints.findLastIndex((t, j) => t === T && !who[j]), to = at(mining); if (from > to) { p.prints.splice(to, 0, ...p.prints.splice(from, 1)); planner.decision('Maintenance Drone moved ahead of the Mining Drones on the print list', 'Every system should have one first', 'auto maintenance'); } }
  // Whoever has nothing to do away from the base goes on patrol, only then does it find and repair worn devices
  for (const d of s.devices) if (onDuty(d) && d.status === 'idle' && !d.travel && !d.attached_to_device_code && d.location && M.starOf(d.location) !== base && !(d.ami_directive || {}).name && !p.pinned[code(d)] && now - (planner.movedAt[code(d)] || 0) > MIN) {
    planner.movedAt[code(d)] = now; await planner.sp.act('POST', '/devices/' + code(d), { command: 'set_directive', directive: 'patrol' }, 'It looks after your devices in ' + M.starOf(d.location)); planner.note(code(d) + ' goes on patrol in ' + M.starOf(d.location));
  }
}
