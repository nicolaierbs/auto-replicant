// Order “replicate”: once an Empty Replicant Matrix and a finished System Hub are where the vessel is, the matrix is stowed in the hub and the replicant is copied into it once.
// Both cannot be undone or are visible to others, so only on explicit order and exactly once. Then the order ends and the hub stays where it is.
import * as M from './dashboard/model.js';

const type = (d, t) => d.device_type === t, hostType = 'system_hub', empty = 'empty_replicant_matrix';
const fits = (k, d) => k.goal ? d.device_code === k.goal : type(d, hostType);
const inhabited = d => !!d.hosting_replicant || (d.stowed_devices || []).some(x => type(x, 'replicant_matrix'));

// Source, matrix and hub, as far as everything is ready at the place of the vessel
export function cloneStatus(p, s) {
  const E = s.E, ship = E.rep.hosted_device_code, present = d => !d.travel && !d.attached_to_device_code && !!s.place && d.location === s.place;
  const hub = s.devices.find(d => fits(p.clone, d) && present(d) && d.device_code !== ship && !d.stowed_in_device_code && !inhabited(d) && !/compact|unfurl/.test(d.status || '')) || null;
  const m = s.devices.filter(d => type(d, empty) && d.replicant_code === E.code);
  return { source: s.devices.find(d => type(d, 'replicant_matrix') && d.stowed_in_device_code === ship) || null, hub, matrix: (hub && m.find(d => d.stowed_in_device_code === hub.device_code)) || m.find(d => present(d) || (s.place && d.stowed_in_device_code === ship)) || null };
}
// What the order is still waiting for, for display and replies
export function waitsFor(p, s) {
  const missing = [!s.devices.some(d => type(d, empty)) && 'Empty Replicant Matrix', !s.devices.some(d => fits(p.clone, d)) && 'System Hub'].filter(Boolean), l = cloneStatus(p, s);
  return missing.length ? 'once the ' + missing.join(' and the ') + (missing.length > 1 ? ' are' : ' is') + ' printed' : l.hub && l.matrix ? 'now' : 'once your vessel, the matrix and the unfolded hub are in the same place';
}
export const readyToClone = (p, s) => { if (!p.clone) return false; const l = cloneStatus(p, s); return !!(l.source && l.hub && l.matrix); };

export async function replicate(planner, s, now) {
  const p = planner.p, k = p.clone; if (!k) return;
  const finished = (name, code) => { p.clone = null; planner.decision('Replicated: ' + [name, code && '(' + code + ')'].filter(Boolean).join(' ') + ' now lives in ' + M.typeName(k.type) + ' ' + k.hub, 'You ordered it for when the matrix and the hub are ready'); };
  // If the server's reply did not arrive, the new occupant shows that it worked
  const fresh = k.sent && s.all.find(e => e !== s.E && e.rep.hosted_device_code === k.hub); if (fresh) return finished(fresh.rep.name, fresh.code);
  if (!readyToClone(p, s)) return; const { source, hub, matrix } = cloneStatus(p, s), act = (d, x) => planner.sp.act('POST', '/devices/' + d.device_code, x, 'You ordered a copy of your replicant in ' + M.typeName(hub.device_type) + ' ' + hub.device_code);
  if (now - (planner.movedAt[matrix.device_code] || 0) < 9000) return; planner.movedAt[matrix.device_code] = now;
  if (matrix.stowed_in_device_code !== hub.device_code) { await act(matrix, { command: 'stow', target: hub.device_code }); planner.note('Empty Replicant Matrix ' + matrix.device_code + ' is stowed in ' + M.typeName(hub.device_type) + ' ' + hub.device_code); return; }
  Object.assign(k, { hub: hub.device_code, type: hub.device_type, sent: now }); planner.sp.save();
  try { const r = await act(source, { command: 'replicate', target: matrix.device_code }) || {}; finished(r.new_replicant_name || 'your new replicant', r.new_replicant_code); }
  finally { planner.sp.expire(['account', 'devices', 'replicant']); } // after an error too, look again before another attempt
}
