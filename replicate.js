// Order “replicate”: once an Empty Replicant Matrix and a finished System Hub (or, if ordered so, a new HEAVEN Vessel or the Cargo Vessel) are where the vessel is, the matrix is stowed in it and the replicant is copied into it once.
// Both cannot be undone or are visible to others, so only on explicit order and exactly once. Then the order ends and the hub or vessel stays where it is.
import * as M from './dashboard/model.js';
import { shares, atBase } from './pilots.js';
import { namesOf, newSim } from './simulate.js';
import { carriedBy } from './delivery.js';

const type = (d, t) => d.device_type === t, hostType = k => k.want || 'system_hub', empty = 'empty_replicant_matrix', VESSEL = 'heaven_vessel', isVessel = t => /^(heaven|cargo|racing)_vessel$/.test(t || '');
// A spare vessel in another system, such as the one at Sol, and the matrix in it are there for the way back and do not count
const elsewhere = (p, s, d) => { const base = p.place || s.here; return !!d && type(d, VESSEL) && !!base && !!d.location && M.starOf(d.location) !== M.starOf(base); };
const fits = (p, s, d) => p.clone.goal ? d.device_code === p.clone.goal : type(d, hostType(p.clone)) && !elsewhere(p, s, d);
const taken = (s, d) => s.all.some(e => e.rep.hosted_device_code === d.device_code);
// Is there one that can be used for a copy? Also answers for the types before anything is ordered.
export const available = (p, s, t) => { const all = [...s.devices, ...s.remote]; return s.devices.some(d => type(d, t) && !elsewhere(p, s, d) && !(t === empty && d.stowed_in_device_code !== s.E.rep.hosted_device_code && elsewhere(p, s, all.find(h => h.device_code === d.stowed_in_device_code))) && !(isVessel(t) && (taken(s, d) || inhabited(d)))); };
// The same order in other words: “add a replicant to the new HEAVEN Vessel”
export const COPY_INTO = /^(?:please )?(?:(?:add|put|create|make|copy|place|move)\b.*\breplicant\b.*\b(?:in|into|to|for|inside)\b.*\b(?:vessel|system hub)\b|(?:equip|provide|crew|staff)\b.*\bvessel\b.*\bwith\b.*\b(?:replicant|copy|clone)\b)/i;
export const wantedHost = text => !/\bvessel\b/i.test(text) ? null : /\bcargo\b/i.test(text) ? 'cargo_vessel' : /\bracing\b/i.test(text) ? 'racing_vessel' : VESSEL;
export const hostName = want => want === VESSEL ? 'the new HEAVEN Vessel' : isVessel(want) ? 'the ' + M.typeName(want) : 'the System Hub';
export const into = p => p.clone.goal ? 'device ' + p.clone.goal : hostName(p.clone.want);
const inhabited = d => !!d.hosting_replicant || (d.stowed_devices || []).some(x => type(x, 'replicant_matrix'));

// Source, matrix and hub, as far as everything is ready at the place of the vessel
export function cloneStatus(p, s) {
  const E = s.E, ship = E.rep.hosted_device_code, present = d => !d.travel && !d.attached_to_device_code && !!s.place && d.location === s.place;
  const hub = s.devices.find(d => fits(p, s, d) && present(d) && d.device_code !== ship && !taken(s, d) && !d.stowed_in_device_code && !inhabited(d) && !/compact|unfurl/.test(d.status || '')) || null;
  const m = s.devices.filter(d => type(d, empty) && d.replicant_code === E.code);
  return { source: s.devices.find(d => type(d, 'replicant_matrix') && d.stowed_in_device_code === ship) || null, hub, matrix: (hub && m.find(d => d.stowed_in_device_code === hub.device_code)) || m.find(d => present(d) || (s.place && d.stowed_in_device_code === ship)) || null };
}
// What can be done now for the copy: act is stow, fly or copy, or null while something is missing. Usually the replicant of the plan is the original, and everything has to be where it is.
// If it is away, another replicant at the base is copied into a new vessel instead: the empty vessel flies to it, with the matrix on board. From the guide, a vessel takes travel as a device command; after three refusals it waits for the replicant of the plan.
export function nextCopy(p, s) {
  const l = cloneStatus(p, s), k = p.clone; if (l.source && l.hub && l.matrix) return { ...l, act: l.matrix.stowed_in_device_code === l.hub.device_code ? 'copy' : 'stow' }; if (!isVessel(k.want)) return { act: null };
  const base = p.place || s.here, loose = d => !d.travel && !d.attached_to_device_code && !d.stowed_in_device_code && !!d.location, matrixOf = e => s.devices.find(d => type(d, 'replicant_matrix') && d.stowed_in_device_code === e.rep.hosted_device_code);
  const idle = s.devices.filter(d => fits(p, s, d) && loose(d) && !d.printing && !(d.cargo_used > 0) && !taken(s, d) && !inhabited(d)), hub = idle.find(d => M.starOf(d.location) === M.starOf(base));
  if (!hub) { // a Cargo Vessel may have ended a trip in another system, then it comes home for its replicant
    const away = k.want !== VESSEL && available(p, s, empty) && (k.refusals || 0) < 3 && idle.find(d => !(p.freight || {})[d.device_code] && !carriedBy(p, d.device_code)); return away ? { act: 'fly', hub: away, goal: base } : { act: null };
  }
  const matrix = s.devices.find(d => type(d, empty) && (d.stowed_in_device_code === hub.device_code || (loose(d) && d.location === hub.location))), aboard = !!matrix && matrix.stowed_in_device_code === hub.device_code;
  const others = shares(s) && (k.refusals || 0) < 3 ? s.all.filter(e => e !== s.E && atBase(p, s, e) && matrixOf(e)) : [], other = others.find(e => e.rep.location === hub.location) || others[0] || null, there = other && hub.location === other.rep.location, source = other && matrixOf(other);
  if (there && aboard) return { act: 'copy', source, hub, matrix, other };
  if (atBase(p, s, s.E) || !other) return hub.location === base ? { act: null } : { act: 'fly', hub, goal: base }; // the original of the plan is here or comes back
  if (!matrix) return { act: null };
  return aboard ? { act: 'fly', hub, matrix, goal: other.rep.location, other } : { act: 'stow', source, hub, matrix, other };
}
// Who will most likely be copied, for display and replies: while the replicant of the plan is away, another one at the base
export const original = (p, s, want) => (isVessel(want) && shares(s) && !atBase(p, s, s.E) && s.all.find(e => e !== s.E && atBase(p, s, e))) || s.E;
// What the order is still waiting for, for display and replies
export function waitsFor(p, s) {
  const k = p.clone, vessel = isVessel(k.want), what = k.want === VESSEL ? 'the new vessel' : 'the ' + M.typeName(k.want || 'system_hub'), missing = [!available(p, s, empty) && !s.remote.some(d => type(d, empty) && s.remote.some(h => h.device_code === d.stowed_in_device_code && fits(p, s, h))) && 'Empty Replicant Matrix', !(vessel ? available(p, s, k.want) || s.remote.some(d => fits(p, s, d) && !taken(s, d) && !inhabited(d)) : s.devices.some(d => fits(p, s, d))) && M.typeName(hostType(k))].filter(Boolean), l = cloneStatus(p, s), n = nextCopy(p, s);
  return missing.length ? 'once the ' + missing.join(' and the ') + (missing.length > 1 ? ' are' : ' is') + ' printed' : l.hub && l.matrix ? 'now' : n.act === 'fly' ? 'once ' + what + ' has flown to ' + n.goal : n.act ? 'now, ' + n.other.rep.name + ' is the original' : vessel && k.want !== VESSEL && !s.devices.some(d => type(d, k.want) && d.location === (p.place || s.here)) ? 'once ' + what + ' is back at the base' : vessel ? 'once ' + s.E.rep.name + ' is at the base with ' + what + ' and the matrix' : 'once your vessel, the matrix and the unfolded hub are in the same place';
}
// Is a replicant about to be copied into this very device? Then it must not fly away first.
export const movesIn = (p, s, c) => { const n = p.clone && nextCopy(p, s); return !!n && /^(stow|copy)$/.test(n.act) && n.hub.device_code === c; };
export const readyToClone = (p, s) => !!p.clone && !!nextCopy(p, s).act;

export async function replicate(planner, s, now) {
  const p = planner.p, k = p.clone; if (!k) return;
  const finished = (name, code) => {
    p.clone = null; delete (p.grounded || {})[k.hub]; const plays = k.sim && !p.sim; if (plays) p.sim = newSim(code, name, k.sim, p.place || s.here, now); // at once, before another automation takes the vessel
    planner.decision('Replicated: ' + [name, code && '(' + code + ')'].filter(Boolean).join(' ') + ' now lives in ' + M.typeName(k.type) + ' ' + k.hub + (plays ? ' and plays ' + namesOf(k.sim) + ' next' : ''), 'You ordered it for when the matrix and the hub are ready');
  };
  // If the server's reply did not arrive, the new occupant shows that it worked
  const fresh = k.sent && s.all.find(e => e !== s.E && e.rep.hosted_device_code === k.hub); if (fresh) return finished(fresh.rep.name, fresh.code);
  const n = nextCopy(p, s); if (!n.act) return; const { source, hub, matrix } = n, sp = planner.sp, key = (matrix || hub).device_code;
  const act = async (d, x) => { try { return await sp.act('POST', '/devices/' + d.device_code, x, 'You ordered a copy of your replicant in ' + M.typeName(hub.device_type) + ' ' + hub.device_code + (n.other ? ', and ' + n.other.rep.name + ' is at the base' : '')); } catch (e) { if (n.other && e.status >= 400 && e.status < 500 && e.status !== 429) { k.refusals = (k.refusals || 0) + 1; if (k.refusals === 3) planner.note('The copy of ' + n.other.rep.name + ' was refused three times, it waits for ' + s.E.rep.name + ' now'); sp.save(); } throw e; } };
  if (now - (planner.movedAt[key] || 0) < 9000) return; planner.movedAt[key] = now;
  if (n.act === 'fly') { await act(hub, { command: 'travel', destination: n.goal }); planner.note(M.typeName(hub.device_type) + ' ' + hub.device_code + ' flies to ' + n.goal + (n.other && n.matrix ? ', where ' + n.other.rep.name + ' gets copied into it' : '')); return; }
  if (matrix.stowed_in_device_code !== hub.device_code) { await act(matrix, { command: 'stow', target: hub.device_code }); planner.note('Empty Replicant Matrix ' + matrix.device_code + ' is stowed in ' + M.typeName(hub.device_type) + ' ' + hub.device_code); return; }
  Object.assign(k, { hub: hub.device_code, type: hub.device_type, sent: now }); planner.sp.save();
  try { const r = await act(source, { command: 'replicate', target: matrix.device_code }) || {}; if (k.sim && !r.new_replicant_code) return; finished(r.new_replicant_name || 'your new replicant', r.new_replicant_code); }
  finally { planner.sp.expire(['account', 'devices', 'replicant']); } // after an error too, look again before another attempt
}
