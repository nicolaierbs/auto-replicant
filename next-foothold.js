// Order “next foothold”: finds the next star system for a foothold by itself and has it set up, with the same steps as “scout” and “foothold STAR”.
// First choice is a scanned system with a belt, without a foothold and in reach of the relay network. If there is none, the vessel scouts the unexplored stars. If none of those is known either, the order waits until the Galactic Observatory has found new ones.
import * as M from './dashboard/model.js';
import { RANGE } from './foothold.js';
import { knownSystems } from './scout.js';
import { running } from './hub-move.js';
import { readyToClone } from './replicate.js';
import { active as onTrail } from './trail.js';
import { needsVessel, awaited } from './divert.js';
import { searches } from './observatory.js';
import { others, settlers, racer, mainOnly, view, vessel, atBase } from './pilots.js';

const HUB_RANGE = 15, FAR = 50; // light years: a hub reaches twice as far as an FTL Relay (guide). Beyond FAR nothing is looked for, even if the trip to Sol has shown the whole galaxy.
const dataOf = (sp, star) => (sp.d.responses['/locations/' + star] || {}).data || {}, position = (sp, star) => (dataOf(sp, star).star || {}).position;

export const reachOf = d => d.device_type === 'system_hub' ? HUB_RANGE : RANGE;
export const network = s => [...s.devices, ...s.remote].filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d));
// Scanned systems without a foothold, much Conductive first, then the nearest. inReach: whether a relay there would find a link. all: also those without a belt, they only have salvage.
// Left out is what the user has called off while the automation was on, and where the System Hub of another player keeps others from mining.
export function candidates(p, s, sp, all = false) {
  const reach = new Map(); for (const d of network(s)) { const x = M.starOf(d.location); reach.set(x, Math.max(reach.get(x) || 0, reachOf(d))); }
  const hubs = new Set(Object.entries(sp.d.responses).filter(([k, a]) => /\/stars\?/.test(k) && a.data).flatMap(([, a]) => a.data.stars || []).filter(x => x.has_hub).map(x => x.designation));
  const base = p.place || s.here, linked = a => !!a && [...reach].some(([x, ly]) => { const b = position(sp, x); return b && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= ly; });
  return knownSystems(sp, base).filter(x => x.ly <= FAR && x.name !== M.starOf(base) && !reach.has(x.name) && !((p.nextFoothold || {}).skip || []).includes(x.name) && !(p.noFoothold || []).includes(x.name) && !hubs.has(x.name)).map(x => ({ name: x.name, belt: M.stations(dataOf(sp, x.name)).some(q => q.belt), inReach: linked(position(sp, x.name)) })).filter(x => all || x.belt);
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
const TRAIL = 'comes after the trail your vessel follows', trail = (p, s) => onTrail(p) && !settlers(s).length ? TRAIL + (p.clone && p.clone.want === 'heaven_vessel' ? ', or starts as soon as the new replicant can fly' : '') : null, before = (p, s) => needsVessel(p, s) ? 'waits for the Propulsors against ' + awaited(p, s).object : trail(p, s), vacant = s => 'once ' + (settlers(s).length ? 'a' : 'your') + ' vessel is free at the base';
export const queueStatus = (p, s) => { const l = due(p, s); return queue(p).map(q => ({ star: q.star, text: !l.includes(q) ? 'waits until a second replicant lives in the System Hub' + (p.clone ? '' : ', type “replicate” to order the copy') : l.indexOf(q) ? 'comes after the foothold at ' + l[l.indexOf(q) - 1].star : p.foothold ? 'comes after the foothold at ' + p.foothold.star : p.scouting ? 'comes after the scouting tour' : before(p, s) || 'is next, ' + vacant(s) })); };
// It only starts from the base, and what was promised to the vessel comes first, an asteroid too
export const ready = (p, s, e) => atBase(p, s, e) && !needsVessel(p, s) && (e === s.E ? !(onTrail(p) || mainOnly(p.scouting) || p.departure || p.assist || (p.helps || {})[e.code] || readyToClone(p, s)) : (p.scouting || {}).who !== e.code && (p.shop || {}).who !== e.code && !(p.departures || {})[e.code]);
// Who can fly now. Others come first, so that the vessel of the plan stays free. One foothold at a time, because the material does not last for more.
export const pilot = (p, s) => [...settlers(s), s.E].find(e => ready(p, s, e)) || null;
// Who can scout now: a Racing Vessel first, then whoever could fly a foothold
export const scout = (p, s) => others(s).find(e => racer(e) && ready(p, s, e) && !(p.helps || {})[e.code]) || pilot(p, s);
const by = (s, e) => others(s).length ? e.code + ': ' : ''; // the name in front of a command
export async function startQueued(planner, s) {
  const p = planner.p, [q] = due(p, s); if (!q || p.foothold) return; const e = q.who ? s.all.find(x => x.code === q.who && ready(p, s, x)) : pilot(p, s); if (!e) return;
  const { execute } = await import('./commands.js'), r = await execute(by(s, e) + 'foothold ' + q.star + (q.kit ? ' with ' + q.kit : ''), { sp: planner.sp, planner, ok: true }); if (!p.foothold) throw new Error(r.text);
  p.footholdQueue = queue(p).filter(x => x !== q); planner.sp.save(); planner.decision('The foothold at ' + q.star + ' is next', 'You ordered it to follow the one before');
}

// What it is waiting for, for display and replies
export function seekStatus(p, s, sp) {
  if (p.scouting) return 'chosen once the scouting tour is over'; const other = due(p, s).at(-1) || p.foothold; if (other) return 'comes after the foothold at ' + other.star; const t = before(p, s); if (t) return t;
  const auto = !!(p.nextFoothold || {}).auto, l = candidates(p, s, sp, auto), x = l.find(q => q.inReach && q.belt) || l.find(q => q.inReach); if (x) return x.name + ' is next, ' + vacant(s);
  const belts = l.filter(q => q.belt), far = belts.length ? '. ' + belts.map(q => q.name).join(' and ') + (belts.length > 1 ? ' have belts, but are' : ' has a belt, but is') + ' too far from your relays' : '';
  return (searches(p).length ? 'waits until the Galactic Observatory has found new stars' : 'waits for new stars, only a Galactic Observatory finds them') + far;
}

export async function seekFoothold(planner, s) {
  const p = planner.p, k = p.nextFoothold, sp = planner.sp, e = pilot(p, s), eyes = scout(p, s);
  if (!k || due(p, s).length || p.foothold || !eyes) return; const me = { who: eyes === s.E ? null : eyes.code };
  for (const x of new Set(network(s).map(d => M.starOf(d.location)))) if (!position(sp, x)) await sp.get('/locations/' + x).catch(() => null); // without its position the reach of a relay is unknown
  const { execute } = await import('./commands.js'), order = (text, who = e) => execute(by(s, who) + text, { sp, planner, ok: true }), all = candidates(p, s, sp, !!k.auto).filter(q => q.inReach), who = k.auto ? 'The automation for footholds is on' : 'You ordered the next one';
  const settle = async (x, why) => {
    const r = await order('foothold ' + x.name + (k.kit ? ' with ' + k.kit : ''));
    if (p.foothold) { p.nextFoothold = null; if (k.auto) p.foothold.auto = true; planner.decision('The next foothold will be at ' + x.name, who + ', and ' + why); } else { (k.skip ??= []).push(x.name); planner.note('No foothold at ' + x.name + ': ' + r.text); }
    sp.save();
  };
  const belt = all.find(q => q.belt); if (belt) return e && settle(belt, 'it has a belt in reach of your relays');
  if (p.scouting) return; // the other vessel is looking around already
  const stars = await unexplored(p, view(s, me), sp); if (!stars.length) { if (all.length && e) await settle(all[0], 'no belt and no unexplored star is left in reach. Its planets and moons may hold salvage'); return; }
  (k.tried ??= []).push(...stars); await order('scout ' + stars.join(' and '), eyes); sp.save();
  if (p.scouting) planner.decision((me.who ? vessel(s, me) : 'Your vessel') + ' scouts ' + stars.join(', ') + ' to find the next foothold', who + ', and no scanned system with a belt is free in reach');
}

// “auto footholds”: as soon as nothing of the kind is ordered any more, the next one is, with the drones of the last “next foothold with …”
const DRONES = '3 Survey Drones and 2 Mining Drones';
export function keepExpanding(planner, s) {
  const p = planner.p; if (!p.auto.footholds || !p.place || p.nextFoothold || p.foothold || due(p, s).length) return;
  p.nextFoothold = { kit: p.footholdKit || DRONES, since: planner.sp.now(), auto: true }; planner.sp.save();
}
