// What the star chart on the dashboard shows: all known stars with their position, footholds, relay links, vessels and where the Galactic Observatories are looking. Everything comes from memory, nothing is asked for.
import * as M from './dashboard/model.js';
import { network, reachOf, queue } from './next-foothold.js';
import { ventures } from './pilots.js';
import { amounts } from './transport.js';
import { scopes, searches, orderOf, knownStars, sky, nextSearch, idleStatus } from './observatory.js';

const NEAR = 40; // light years: after the trip to Sol the star list reaches across the galaxy, and the chart would shrink to a dot
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), round = n => Math.round(n * 1000) / 1000;

export function chartData(p, s, sp, now = Date.now()) {
  const l = knownStars(sp.d.responses), base = M.starOf(p.place || s.here);
  const middle = l.get(base); if (middle) for (const [n, x] of l) if (distance(middle.position, x.position) > NEAR) l.delete(n);
  const reach = new Map(); for (const d of network(s)) { const x = M.starOf(d.location); if (l.has(x)) reach.set(x, Math.max(reach.get(x) || 0, reachOf(d))); }
  const home = l.get(base), stars = [...l.values()].map(x => ({ ...x, position: ['x', 'y', 'z'].map(k => x.position[k]), ly: home ? Math.round(distance(home.position, x.position) * 10) / 10 : null, kind: x.star === base ? 'base' : reach.has(x.star) ? 'foothold' : [...ventures(p), ...queue(p)].some(q => q && q.star === x.star) ? 'planned' : null }));
  const names = [...reach.keys()], links = names.flatMap((a, i) => names.slice(i + 1).filter(b => distance(l.get(a).position, l.get(b).position) <= Math.max(reach.get(a), reach.get(b))).map(b => [a, b]));
  const vessels = s.all.map(e => { const t = e.rep.travel, a = t && M.starOf(t.origin), b = t && M.starOf(t.destination); return { name: e.rep.name, at: t ? (a === b ? a : null) : M.starOf(e.rep.location), ...(t && a !== b ? { from: a, to: b, start: Date.parse(t.departed_at), end: Date.parse(t.arrives_at) } : {}) }; }).filter(v => l.has(v.at) || (l.has(v.from) && l.has(v.to)));
  // Everything else that flies between two stars, with what it carries
  const all = [...s.devices, ...s.remote], homes = new Set(s.all.map(e => e.rep.hosted_device_code)), traffic = all.filter(d => d.travel && !homes.has(d.device_code) && !d.stowed_in_device_code && !d.attached_to_device_code).map(d => {
    const t = d.travel, with_ = all.filter(x => x !== d && (x.stowed_in_device_code === d.device_code || x.attached_to_device_code === d.device_code)).map(x => x.device_code), goods = Object.assign({}, ...[d.device_code, ...with_].map(c => ((p.freight || {})[c] || {}).l || {})), n = {}; for (const c of with_) { const k = M.typeName(all.find(x => x.device_code === c).device_type); n[k] = (n[k] || 0) + 1; }
    return { code: d.device_code, type: d.device_type, from: M.starOf(t.origin), to: M.starOf(t.final_destination || t.destination), goal: t.final_destination || t.destination, start: Date.parse(t.departed_at), end: Date.parse(t.final_arrives_at || t.arrives_at), load: [...Object.entries(n).map(([k, m]) => m + ' ' + k + (m > 1 ? 's' : '')), amounts(goods)].filter(Boolean).join(', ') };
  }).filter(v => v.from !== v.to && l.has(v.from) && l.has(v.to));
  const observatories = scopes(s).filter(h => h.location && !h.travel && l.has(M.starOf(h.location))).map(h => { const u = orderOf(p, h); return { code: h.device_code, star: M.starOf(h.location), text: u ? nextSearch(p, s, now, u).text : idleStatus(p, s, sp, h) }; });
  // The direction is worked out for a search from before it was kept
  const looking = searches(p).filter(u => u.look && l.has(u.look.star) && scopes(s).some(h => h.device_code === u.hub)).map(({ look }) => ({ star: look.star, direction: look.direction === undefined ? (sky(look.star, l) || {}).direction : look.direction, until: look.until })).filter(x => x.direction).map(x => ({ ...x, direction: x.direction.map(round) }));
  return { stars, links, vessels, traffic, observatories, searches: looking };
}
