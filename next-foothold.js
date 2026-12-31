// Order “next foothold”: finds the next star system for a foothold by itself and has it set up, with the same steps as “scout” and “foothold STAR”.
// First choice is a scanned system with a belt, without a foothold and in reach of the relay network. If there is none, the vessel scouts the unexplored stars. If none of those is known either, the order waits until the Galactic Observatory has found new ones.
import * as M from './dashboard/model.js';
import { KIT, RANGE } from './foothold.js';
import { knownSystems } from './scout.js';
import { running } from './hub-move.js';
import { readyToClone } from './replicate.js';
import { active as onTrail } from './trail.js';
import { hunts } from './bill.js';
import { needsVessel, awaited } from './divert.js';
import { searches, aim } from './observatory.js';
import { others, settlers, racer, mainOnly, view, vessel, atBase, ventures, flying } from './pilots.js';

const HUB_RANGE = 15, FAR = 50; // light years: a hub reaches twice as far as an FTL Relay (guide). Beyond FAR nothing is looked for, even if the trip to Sol has shown the whole galaxy.
const dataOf = (sp, star) => (sp.d.responses['/locations/' + star] || {}).data || {}, position = (sp, star) => (dataOf(sp, star).star || {}).position;

export const reachOf = d => d.device_type === 'system_hub' ? HUB_RANGE : RANGE;
export const network = s => [...s.devices, ...s.remote].filter(d => /^(ftl_relay|system_hub)$/.test(d.device_type) && !d.travel && d.location && running(d));
// Whether a relay in this system would find a link to the others
const reaches = s => { const l = new Map(); for (const d of network(s)) { const x = M.starOf(d.location); l.set(x, Math.max(l.get(x) || 0, reachOf(d))); } return l; };
const gap = (a, b) => a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : Infinity;
// Without its position the reach of a relay is unknown
export async function locate(sp, s) { for (const x of new Set(network(s).map(d => M.starOf(d.location)))) if (!position(sp, x)) await sp.get('/locations/' + x).catch(() => null); }
export const linked = (s, sp, star, reach = reaches(s)) => [...reach].some(([x, ly]) => gap(position(sp, star), position(sp, x)) <= ly);
// Scanned systems without a foothold, much Conductive first, then the nearest. inReach: whether a relay there would find a link. all: also those without a belt, they only have salvage.
// Left out is what the user has called off while the automation was on, and where the System Hub of another player keeps others from mining.
export function candidates(p, s, sp, all = false) {
  const reach = reaches(s);
  const hubs = new Set(Object.entries(sp.d.responses).filter(([k, a]) => /\/stars\?/.test(k) && a.data).flatMap(([, a]) => a.data.stars || []).filter(x => x.has_hub).map(x => x.designation));
  const base = p.place || s.here;
  return knownSystems(sp, base).filter(x => x.ly <= FAR && x.name !== M.starOf(base) && !reach.has(x.name) && !ventures(p).some(k => k.star === x.name) && !((p.nextFoothold || {}).skip || []).includes(x.name) && !(p.noFoothold || []).includes(x.name) && !hubs.has(x.name)).map(x => ({ name: x.name, belt: M.stations(dataOf(sp, x.name)).some(q => q.belt), inReach: linked(s, sp, x.name, reach) })).filter(x => all || x.belt);
}
// Stars nobody has scanned yet. What this order has sent the vessel to already does not count again.
async function unexplored(p, s, sp, fits = () => true) {
  const r = await sp.get('/replicants/' + s.E.code + '/stars?per_page=50').catch(() => null);
  return ((r && r.stars) || []).filter(x => !x.explored && !(x.distance_from_replicant > FAR) && !dataOf(sp, x.designation).system_scanned && !(p.nextFoothold.tried || []).includes(x.designation) && fits(x)).sort((a, b) => a.distance_from_replicant - b.distance_from_replicant).map(x => x.designation).slice(0, 12);
}

// Named footholds ordered while no vessel is free for them (p.footholdQueue): one after the other, before the plan looks for one by itself
export const queue = p => p.footholdQueue || [];
// One with needs: 'copy' also waits until another replicant lives in a System Hub. Until then it holds up neither the others nor “next foothold”.
export const copied = s => s.all.some(e => e !== s.E && !!e.host && e.host.device_type === 'system_hub');
// One with needs: 'link' waits until a relay of yours reaches it. Meanwhile the Observatories look for a star in between (observatory.js), and one that would bring it into reach is the next foothold. Then it goes first.
export const due = (p, s) => queue(p).filter(q => q.needs === 'copy' ? copied(s) : q.needs !== 'link' || q.linked);
async function markLinks(planner, s) {
  const p = planner.p; if (!queue(p).some(q => q.needs === 'link')) return; await locate(planner.sp, s); for (const q of queue(p)) if (q.needs === 'link' && !!q.linked !== linked(s, planner.sp, q.star)) { q.linked = !q.linked; if (q.linked) { p.footholdQueue = [q, ...queue(p).filter(x => x !== q)]; planner.decision(q.star + ' is in reach of your relays now, its foothold comes next', 'You ordered it for as soon as that is so'); } planner.sp.save(); }
}
export const noCopy = p => p.clone ? '' : ' No copy is ordered yet, type “replicate” for that.';
const TRAIL = 'comes after the trail your vessel follows', trail = (p, s) => onTrail(p) && !settlers(s).length ? TRAIL + (p.clone && p.clone.want === 'heaven_vessel' ? ', or starts as soon as the new replicant can fly' : '') : null, before = (p, s) => needsVessel(p, s) ? 'waits for the Propulsors against ' + awaited(p, s).object : trail(p, s), vacant = s => 'once ' + (settlers(s).length ? 'a' : 'your') + ' vessel is free at the base';
export const queueStatus = (p, s) => { const l = due(p, s); return queue(p).map(q => ({ star: q.star, text: !l.includes(q) && q.needs === 'link' ? 'waits until one of your relays is within ' + RANGE + ' light years. Observatories nearby look for a star in between' : !l.includes(q) ? 'waits until a second replicant lives in the System Hub' + (p.clone ? '' : ', type “replicate” to order the copy') : l.indexOf(q) ? 'comes after the foothold at ' + l[l.indexOf(q) - 1].star : behind(p, s) ? 'comes after the foothold at ' + behind(p, s) : p.scouting ? 'comes after the scouting tour' : before(p, s) || 'is next, ' + vacant(s) })); };
// It only starts from the base, and what was promised to the vessel comes first, an asteroid too
export const ready = (p, s, e) => atBase(p, s, e) && !needsVessel(p, s) && (e === s.E ? !(onTrail(p) || hunts(p, e.code) || mainOnly(p.scouting) || p.departure || p.assist || (p.helps || {})[e.code] || readyToClone(p, s)) : (p.scouting || {}).who !== e.code && (p.shop || {}).who !== e.code && (p.sim || {}).who !== e.code && (p.jobs || {}).who !== e.code && (p.tour || {}).who !== e.code && (p.quest || {}).who !== e.code && (p.world || {}).who !== e.code && (p.study || {}).who !== e.code && !hunts(p, e.code) && !(p.departures || {})[e.code]);
// Two footholds are set up at once (the user's wish since 2026-12-30), if there is another free vessel and the base has the materials for all it takes along, on top of the print list. Until then it was one, because Conductive was short.
export const AT_ONCE = 2;
export function room(p, s) {
  const n = ventures(p).length; if (!n || n >= AT_ONCE) return !n; const l = [...p.prints, ...Object.entries(KIT).flatMap(([t, c]) => Array(c).fill(t))];
  return M.RES.every(r => l.reduce((a, t) => a + (((s.costs || {})[t] || {})[r] || 0), 0) <= ((s.stock || {})[r] || 0));
}
// Who can fly now. Others come first, so that the vessel of the plan stays free.
export const vacantPilot = (p, s, e) => ready(p, s, e) && !flying(p, s, e);
export const pilot = (p, s) => [...settlers(s), s.E].find(e => vacantPilot(p, s, e)) || null;
// The footholds the next one has to wait for, because no vessel is free or the materials do not last
const behind = (p, s) => ventures(p).length && !(room(p, s) && pilot(p, s)) ? ventures(p).map(k => k.star).join(' or ') : null;
// Who can scout now: a Racing Vessel first, then whoever could fly a foothold
export const scout = (p, s) => others(s).find(e => racer(e) && vacantPilot(p, s, e) && !(p.helps || {})[e.code]) || pilot(p, s);
const by = (s, e) => others(s).length ? e.code + ': ' : ''; // the name in front of a command
export async function startQueued(planner, s) {
  const p = planner.p; await markLinks(planner, s); if (!due(p, s).length || !room(p, s)) return; const who = q => q.who ? s.all.find(x => x.code === q.who && vacantPilot(p, s, x)) : pilot(p, s);
  if (ventures(p).length) await locate(planner.sp, s); const q = due(p, s).find(q => who(q) && (!ventures(p).length || linked(s, planner.sp, q.star))); if (!q || (!ventures(p).length && q !== due(p, s)[0])) return; const e = who(q); // next to another one only what the relays reach already
  const { execute } = await import('./commands.js'), r = await execute(by(s, e) + 'foothold ' + q.star + (q.kit ? ' with ' + q.kit : ''), { sp: planner.sp, planner, ok: true }); if (!ventures(p).some(k => k.star === q.star)) throw new Error(r.text);
  p.footholdQueue = queue(p).filter(x => x !== q); planner.sp.save(); planner.decision('The foothold at ' + q.star + ' is next', 'You ordered it to follow the one before');
}

// What it is waiting for, for display and replies
export function seekStatus(p, s, sp) {
  if (p.scouting) return 'chosen once the scouting tour is over'; const other = (due(p, s).at(-1) || {}).star || behind(p, s); if (other) return 'comes after the foothold at ' + other; const t = before(p, s); if (t) return t;
  const auto = !!(p.nextFoothold || {}).auto, l = candidates(p, s, sp, auto), x = l.find(q => q.inReach && q.belt) || l.find(q => q.inReach); if (x) return x.name + ' is next, ' + vacant(s);
  const belts = l.filter(q => q.belt), far = belts.length ? '. ' + belts.map(q => q.name).join(' and ') + (belts.length > 1 ? ' have belts, but are' : ' has a belt, but is') + ' too far from your relays' : '';
  return (searches(p).length ? 'waits until the Galactic Observatory has found new stars' : 'waits for new stars, only a Galactic Observatory finds them') + far;
}

export async function seekFoothold(planner, s) {
  const p = planner.p, k = p.nextFoothold, sp = planner.sp, e = pilot(p, s), eyes = scout(p, s);
  if (!k || due(p, s).length || !room(p, s) || !eyes) return; const me = { who: eyes === s.E ? null : eyes.code };
  await locate(sp, s);
  const { execute } = await import('./commands.js'), order = (text, who = e) => execute(by(s, who) + text, { sp, planner, ok: true }), all = candidates(p, s, sp, !!k.auto).filter(q => q.inReach), who = k.auto ? 'The automation for footholds is on' : 'You ordered the next one';
  const settle = async (x, why) => {
    const r = await order('foothold ' + x.name + (k.kit ? ' with ' + k.kit : ''));
    const made = ventures(p).find(q => q.star === x.name); if (made) { p.nextFoothold = null; if (k.auto) made.auto = true; planner.decision('The next foothold will be at ' + x.name, who + ', and ' + why); } else { (k.skip ??= []).push(x.name); planner.note('No foothold at ' + x.name + ': ' + r.text); }
    sp.save();
  };
  const tour = async (stars, why) => { (k.tried ??= []).push(...stars); await order('scout ' + stars.join(' and '), eyes); sp.save(); if (p.scouting) planner.decision((me.who ? vessel(s, me) : 'Your vessel') + ' scouts ' + stars.join(', ') + ' to find the next foothold', who + ', and ' + why); };
  // A foothold waits for a link: first comes the system that gives it one, explored or not
  const goal = aim(p), close = a => gap(a, position(sp, goal)) <= RANGE; if (goal) {
    const bridge = all.find(q => close(position(sp, q.name))); if (bridge) return e && settle(bridge, 'from there your relays reach ' + goal);
    const dark = p.scouting ? [] : await unexplored(p, view(s, me), sp, x => close(x.position)); if (dark.length) return tour(dark, 'a relay there would reach ' + goal);
  }
  const belt = all.find(q => q.belt); if (belt) return e && settle(belt, 'it has a belt in reach of your relays');
  if (p.scouting) return; // the other vessel is looking around already
  const stars = await unexplored(p, view(s, me), sp); if (!stars.length) { if (all.length && e) await settle(all[0], 'no belt and no unexplored star is left in reach. Its planets and moons may hold salvage'); return; }
  await tour(stars, 'no scanned system with a belt is free in reach');
}

// “auto footholds”: as soon as nothing of the kind is ordered any more, or a second vessel is free for another one, the next one is, with the drones of the last “next foothold with …”
const DRONES = '3 Survey Drones and 2 Mining Drones';
export function keepExpanding(planner, s) {
  const p = planner.p; if (!p.auto.footholds || !p.place || p.nextFoothold || due(p, s).length || (ventures(p).length && !(room(p, s) && pilot(p, s)))) return;
  p.nextFoothold = { kit: p.footholdKit || DRONES, since: planner.sp.now(), auto: true }; planner.sp.save();
}
