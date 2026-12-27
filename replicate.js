// Order “replicate”: once an Empty Replicant Matrix and a finished System Hub (or, if ordered so, a new HEAVEN Vessel) are where the vessel is, the matrix is stowed in it and the replicant is copied into it once.
// Both cannot be undone or are visible to others, so only on explicit order and exactly once. Then the order ends and the hub or vessel stays where it is.
import * as M from './dashboard/model.js';

const type = (d, t) => d.device_type === t, hostType = k => k.want || 'system_hub', empty = 'empty_replicant_matrix', VESSEL = 'heaven_vessel';
// A spare vessel in another system, such as the one at Sol, and the matrix in it are there for the way back and do not count
const elsewhere = (p, s, d) => { const base = p.place || s.here; return !!d && type(d, VESSEL) && !!base && !!d.location && M.starOf(d.location) !== M.starOf(base); };
const fits = (p, s, d) => p.clone.goal ? d.device_code === p.clone.goal : type(d, hostType(p.clone)) && !elsewhere(p, s, d);
const taken = (s, d) => s.all.some(e => e.rep.hosted_device_code === d.device_code);
// Is there one that can be used for a copy? Also answers for the types before anything is ordered.
export const available = (p, s, t) => { const all = [...s.devices, ...s.remote]; return s.devices.some(d => type(d, t) && !elsewhere(p, s, d) && !(t === empty && d.stowed_in_device_code !== s.E.rep.hosted_device_code && elsewhere(p, s, all.find(h => h.device_code === d.stowed_in_device_code))) && !(t === VESSEL && (taken(s, d) || inhabited(d)))); };
// The same order in other words: “add a replicant to the new HEAVEN Vessel”
export const COPY_INTO = /^(?:please )?(?:add|put|create|make|copy|place|move)\b.*\breplicant\b.*\b(?:in|into|to|for|inside)\b.*\b(?:vessel|system hub)\b/i;
export const into = p => p.clone.goal ? 'device ' + p.clone.goal : p.clone.want === VESSEL ? 'the new HEAVEN Vessel' : 'the System Hub';
const inhabited = d => !!d.hosting_replicant || (d.stowed_devices || []).some(x => type(x, 'replicant_matrix'));

// Source, matrix and hub, as far as everything is ready at the place of the vessel
export function cloneStatus(p, s) {
  const E = s.E, ship = E.rep.hosted_device_code, present = d => !d.travel && !d.attached_to_device_code && !!s.place && d.location === s.place;
  const hub = s.devices.find(d => fits(p, s, d) && present(d) && d.device_code !== ship && !taken(s, d) && !d.stowed_in_device_code && !inhabited(d) && !/compact|unfurl/.test(d.status || '')) || null;
  const m = s.devices.filter(d => type(d, empty) && d.replicant_code === E.code);
  return { source: s.devices.find(d => type(d, 'replicant_matrix') && d.stowed_in_device_code === ship) || null, hub, matrix: (hub && m.find(d => d.stowed_in_device_code === hub.device_code)) || m.find(d => present(d) || (s.place && d.stowed_in_device_code === ship)) || null };
}
// What the order is still waiting for, for display and replies
export function waitsFor(p, s) {
  const k = p.clone, vessel = k.want === VESSEL, missing = [!available(p, s, empty) && 'Empty Replicant Matrix', !(vessel ? available(p, s, VESSEL) : s.devices.some(d => fits(p, s, d))) && M.typeName(hostType(k))].filter(Boolean), l = cloneStatus(p, s);
  return missing.length ? 'once the ' + missing.join(' and the ') + (missing.length > 1 ? ' are' : ' is') + ' printed' : l.hub && l.matrix ? 'now' : vessel ? 'once ' + s.E.rep.name + ' is at the base with the new vessel and the matrix' : 'once your vessel, the matrix and the unfolded hub are in the same place';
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
