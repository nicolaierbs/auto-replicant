// What the star chart on the dashboard shows: all known stars with their position, footholds, relay links, vessels and where the Galactic Observatory is looking. Everything comes from memory, nothing is asked for.
import * as M from './dashboard/model.js';
import { network, reachOf, queue } from './next-foothold.js';
import { observatory, emptiest } from './observatory.js';

const NEAR = 40; // light years: after the trip to Sol the star list reaches across the galaxy, and the chart would shrink to a dot
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), round = n => Math.round(n * 1000) / 1000;

export function chartData(p, s, sp) {
  const l = new Map(), base = M.starOf(p.place || s.here), entries = Object.entries(sp.d.responses);
  // The newest star list wins, and what a scan has shown completes it
  for (const [, a] of entries.filter(([k, a]) => /^\/replicants\/\w+\/stars\b/.test(k) && a.data && a.data.stars).sort((x, y) => x[1].t - y[1].t)) for (const x of a.data.stars) if (x.position) l.set(x.designation, { star: x.designation, position: x.position, color: x.color, type: x.spectral_type, explored: !!x.explored });
  for (const [k, a] of entries) {
    const n = (k.match(/^\/locations\/([^/-]+)$/) || [])[1], d = a.data; if (!n || !d || !d.system_scanned || !(d.star || {}).position) continue;
    l.set(n, { star: n, position: d.star.position, color: d.star.color, type: d.star.spectral_type, explored: true, planets: (d.planets || []).length, belt: M.stations(d).some(q => q.belt), life: !!d.life_detected });
  }
  const middle = l.get(base); if (middle) for (const [n, x] of l) if (distance(middle.position, x.position) > NEAR) l.delete(n);
  const reach = new Map(); for (const d of network(s)) { const x = M.starOf(d.location); if (l.has(x)) reach.set(x, Math.max(reach.get(x) || 0, reachOf(d))); }
  const home = l.get(base), stars = [...l.values()].map(x => ({ ...x, position: ['x', 'y', 'z'].map(k => x.position[k]), ly: home ? Math.round(distance(home.position, x.position) * 10) / 10 : null, kind: x.star === base ? 'base' : reach.has(x.star) ? 'foothold' : [p.foothold, ...queue(p)].some(q => q && q.star === x.star) ? 'planned' : null }));
  const names = [...reach.keys()], links = names.flatMap((a, i) => names.slice(i + 1).filter(b => distance(l.get(a).position, l.get(b).position) <= Math.max(reach.get(a), reach.get(b))).map(b => [a, b]));
  const vessels = s.all.map(e => { const t = e.rep.travel, a = t && M.starOf(t.origin), b = t && M.starOf(t.destination); return { name: e.rep.name, at: t ? (a === b ? a : null) : M.starOf(e.rep.location), ...(t && a !== b ? { from: a, to: b, start: Date.parse(t.departed_at), end: Date.parse(t.arrives_at) } : {}) }; }).filter(v => l.has(v.at) || (l.has(v.from) && l.has(v.to)));
  const u = p.observatory, look = u && !u.finished && observatory(p, s) && u.look, own = look && l.get(look.star); let direction = own && look.direction;
  if (own && direction === undefined) direction = (emptiest(own.position, [...l.values()].filter(x => x !== own).map(x => x.position)) || {}).direction; // a search from before the direction was kept
  return { stars, links, vessels, search: direction ? { star: look.star, direction: direction.map(round), until: look.until } : null };
}
