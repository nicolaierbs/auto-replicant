// All known sites and salvage sites in all star systems, for the dashboard.
// Everything comes from memory. It only asks about places where our own drones work or keep a site open, and only if the answer is out of date.
import * as M from './dashboard/model.js';

const placeFrom = c => c.replace(/-(SITE|SAL)-\d+$/, ''), nr = c => Number((c.match(/-(\d+)$/) || [])[1] || 0);
export async function deposits(planner, s, missing = {}) {
  const p = planner.p, sp = planner.sp, known = [...new Set([...Object.keys(p.totals), ...Object.keys(p.finds)])], all = [...s.devices, ...s.remote], places = [], empty = [];
  const names = [...new Set([...known.map(placeFrom), ...all.filter(d => /-BELT-\d+$/.test(d.location || '')).map(d => d.location)])];
  for (const place of names) {
    const here = all.filter(d => d.location === place && !d.travel && !d.stowed_in_device_code), path = '/locations/' + place, active = here.some(d => d.mining || d.tracking_site);
    const placeInfo = active ? await sp.get(path).catch(() => null) : null, a = sp.d.responses[path] || {}, present = (placeInfo || a.data || {}).resource_sites || [], sites = [];
    for (const x of present) {
      const g = p.totals[x.designation], pct = x.resources_remaining_pct || {}, rest = Object.fromEntries(M.RES.map(r => [r, Math.round(g ? (pct[r] || 0) / 100 * (g[r] || 0) : pct[r] || 0)]).filter(([, n]) => n > 0));
      if (Object.keys(rest).length && !(p.finds[x.designation] || {}).empty) sites.push({ code: x.designation, rest, ...(g ? {} : { percent: true }) });
    }
    for (const [c, f] of Object.entries(p.finds)) if (f.place === place && !f.empty && !sites.some(x => x.code === c)) sites.push({ code: c, rest: Object.fromEntries(M.RES.filter(r => f.amounts[r] > 0).map(r => [r, Math.round(f.amounts[r])])) });
    for (const x of sites) Object.assign(x, { name: (p.finds[x.code] || {}).name || 'Site ' + nr(x.code), salvage: /-SAL-/.test(x.code) });
    const minedBy = {}; for (const d of here) if (d.mining) minedBy[d.mining.resource_type] = (minedBy[d.mining.resource_type] || 0) + 1;
    const goneOnes = known.filter(c => placeFrom(c) === place && !sites.some(x => x.code === c)).sort((x, y) => nr(x) - nr(y)); if (goneOnes.length) empty.push({ place, names: goneOnes.map(c => (p.finds[c] || {}).name || 'Site ' + nr(c)) });
    if (sites.length || /-BELT-\d+$/.test(place)) places.push({ place, asOf: a.t || null, sites: sites.sort((x, y) => nr(x.code) - nr(y.code)), minedBy, searching: here.filter(d => /^search/.test(d.status || '')).length });
  }
  const home = M.starOf(s.here); places.sort((a, b) => (M.starOf(b.place) === home) - (M.starOf(a.place) === home) || a.place.localeCompare(b.place));
  return { places, empty, missing: Object.fromEntries(M.RES.map(r => [r, Math.ceil(missing[r] || 0)]).filter(([, n]) => n > 0)) };
}
