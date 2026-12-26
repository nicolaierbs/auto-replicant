// Order “next foothold”: finds the next star system for a foothold by itself and has it set up, with the same steps as “scout” and “foothold STAR”.
// First choice is a scanned system with a belt, without a foothold and in reach of the relay network. If there is none, the vessel scouts the unexplored stars. If none of those is known either, the order waits until the Galactic Observatory has found new ones.
import * as M from './dashboard/model.js';
import { RANGE } from './foothold.js';
import { knownSystems } from './scout.js';
import { running } from './hub-move.js';
import { readyToClone } from './replicate.js';

const HUB_RANGE = 15, FAR = 50; // light years: a hub reaches twice as far as an FTL Relay (guide). Beyond FAR nothing is looked for, even if the trip to Sol has shown the whole galaxy.
const dataOf = (sp, star) => (sp.d.responses['/locations/' + star] || {}).data || {}, position = (sp, star) => (dataOf(sp, star).star || {}).position;

export const reachOf = d => d.device_type === 'system_hub' ? HUB_RANGE : RANGE;
export const network = s => [...s.devices, ...s.remote].filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d));
// Scanned systems with a belt and no foothold, much Conductive first, then the nearest. inReach: whether a relay there would find a link.
export function candidates(p, s, sp) {
  const reach = new Map(); for (const d of network(s)) { const x = M.starOf(d.location); reach.set(x, Math.max(reach.get(x) || 0, reachOf(d))); }
  const base = p.place || s.here, linked = a => !!a && [...reach].some(([x, ly]) => { const b = position(sp, x); return b && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= ly; });
  return knownSystems(sp, base).filter(x => x.ly <= FAR && x.name !== M.starOf(base) && !reach.has(x.name) && !((p.nextFoothold || {}).skip || []).includes(x.name) && M.stations(dataOf(sp, x.name)).some(q => q.belt)).map(x => ({ name: x.name, inReach: linked(position(sp, x.name)) }));
}
// Stars nobody has scanned yet. What this order has sent the vessel to already does not count again.
async function unexplored(p, s, sp) {
  const r = await sp.get('/replicants/' + s.E.code + '/stars?per_page=50').catch(() => null);
  return ((r && r.stars) || []).filter(x => !x.explored && !(x.distance_from_replicant > FAR) && !dataOf(sp, x.designation).system_scanned && !(p.nextFoothold.tried || []).includes(x.designation)).sort((a, b) => a.distance_from_replicant - b.distance_from_replicant).map(x => x.designation).slice(0, 12);
}

// Named footholds ordered while another one is under way (p.footholdQueue): one after the other, before the plan looks for one by itself
export const queue = p => p.footholdQueue || [];
// One with needs: 'copy' also waits until another replicant lives in a System Hub. Until then it holds up neither the others nor “next foothold”.
export const copied = s => s.all.some(e => e !== s.E && !!e.host && e.host.device_type === 'system_hub');
export const due = (p, s) => queue(p).filter(q => q.needs !== 'copy' || copied(s));
export const noCopy = p => p.clone ? '' : ' No copy is ordered yet, type “replicate” for that.';
export const queueStatus = (p, s) => { const l = due(p, s); return queue(p).map(q => ({ star: q.star, text: !l.includes(q) ? 'waits until a second replicant lives in the System Hub' + (p.clone ? '' : ', type “replicate” to order the copy') : l.indexOf(q) ? 'comes after the foothold at ' + l[l.indexOf(q) - 1].star : p.foothold ? 'comes after the foothold at ' + p.foothold.star : p.scouting ? 'comes after the scouting tour' : 'is next, once your vessel is free at the base' })); };
const atRest = (p, s) => !(p.scouting || p.foothold || p.departure || p.assist || s.rep.travel || !s.place || M.starOf(s.place) !== M.starOf(p.place || s.here) || readyToClone(p, s)); // it only starts from the base, and what was promised comes first
export async function startQueued(planner, s) {
  const p = planner.p, [q] = due(p, s); if (!q || !atRest(p, s)) return;
  const { execute } = await import('./commands.js'), r = await execute('foothold ' + q.star + (q.kit ? ' with ' + q.kit : ''), { sp: planner.sp, planner, ok: true }); if (!p.foothold) throw new Error(r.text);
  p.footholdQueue = queue(p).filter(x => x !== q); planner.sp.save(); planner.decision('The foothold at ' + q.star + ' is next', 'You ordered it to follow the one before');
}

// What it is waiting for, for display and replies
export function seekStatus(p, s, sp) {
  if (p.scouting) return 'chosen once the scouting tour is over'; const before = due(p, s).at(-1) || p.foothold; if (before) return 'comes after the foothold at ' + before.star;
  const l = candidates(p, s, sp), x = l.find(q => q.inReach); if (x) return x.name + ' is next, once your vessel is free at the base';
  const far = l.length ? '. ' + l.map(q => q.name).join(' and ') + (l.length > 1 ? ' have belts, but are' : ' has a belt, but is') + ' too far from your relays' : '', o = p.observatory;
  return (o && !o.finished ? 'waits until the Galactic Observatory has found new stars' : 'waits for new stars, only a Galactic Observatory finds them') + far;
}

export async function seekFoothold(planner, s) {
  const p = planner.p, k = p.nextFoothold, sp = planner.sp;
  if (!k || due(p, s).length || !atRest(p, s)) return;
  for (const x of new Set(network(s).map(d => M.starOf(d.location)))) if (!position(sp, x)) await sp.get('/locations/' + x).catch(() => null); // without its position the reach of a relay is unknown
  const { execute } = await import('./commands.js'), order = text => execute(text, { sp, planner, ok: true }), x = candidates(p, s, sp).find(q => q.inReach);
  if (x) {
    const r = await order('foothold ' + x.name + (k.kit ? ' with ' + k.kit : ''));
    if (p.foothold) { p.nextFoothold = null; planner.decision('The next foothold will be at ' + x.name, 'You ordered the next one, and it has a belt in reach of your relays'); } else { (k.skip ??= []).push(x.name); planner.note('No foothold at ' + x.name + ': ' + r.text); }
    sp.save(); return;
  }
  const stars = await unexplored(p, s, sp); if (!stars.length) return;
  (k.tried ??= []).push(...stars); await order('scout ' + stars.join(' and ')); sp.save();
  if (p.scouting) planner.decision('Your vessel scouts ' + stars.join(', ') + ' to find the next foothold', 'You ordered the next one, and no scanned system with a belt is free in reach');
}
