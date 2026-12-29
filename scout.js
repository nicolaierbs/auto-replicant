// Order “scout”: the vessel flies to unexplored stars on the shortest route, scans every system and returns to the base.
// The order waits until all prints of the vessel are done. Steering the vessel by hand ends it.
import * as M from './dashboard/model.js';
import { view, vessel, upper } from './pilots.js';
import { vesselWaits } from './wear.js';

export const MAX_STARS = 12, MIN_PER_LY = 0.5; // measured: about 30 s per light year
const distance = (a, b) => a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 0;

// Shortest route from the start over all stars back home (Held-Karp, milliseconds for up to twelve stars)
export function route(start, stars, home) {
  const n = stars.length, full = (1 << n) - 1, best = new Map(); if (!n) return { names: [], ly: distance(start, home) };
  for (let j = 0; j < n; j++) best.set((1 << j) * n + j, [distance(start, stars[j].pos), -1]);
  for (let m = 1; m <= full; m++) for (let j = 0; j < n; j++) {
    const here = best.get(m * n + j); if (!here) continue;
    for (let i = 0; i < n; i++) if (!(m & (1 << i))) { const z = (m | (1 << i)) * n + i, w = here[0] + distance(stars[j].pos, stars[i].pos); if (!best.has(z) || w < best.get(z)[0]) best.set(z, [w, j]); }
  }
  let ly = Infinity, j = 0; for (let i = 0; i < n; i++) { const w = best.get(full * n + i)[0] + distance(stars[i].pos, home); if (w < ly) { ly = w; j = i; } }
  const names = []; for (let m = full, i = j; i >= 0;) { names.unshift(stars[i].name); const v = best.get(m * n + i)[1]; m &= ~(1 << i); i = v; }
  const far = n => distance(start, stars.find(x => x.name === n).pos); if (distance(start, home) < 1e-9 && far(names[0]) > far(names[n - 1])) names.reverse(); // a round trip is equally long both ways: the nearest first
  return { names, ly };
}

// What a scan reveals about a system, in one sentence
export function finding(d) {
  const pl = d.planets || [], g = ((d.asteroid_belt || {}).belts || []).map(b => 'belt with ' + M.RES.map(r => [r, (b.resources || {})[r]]).filter(([, x]) => x && x !== 'none').sort((a, b) => level(b[1]) - level(a[1])).map(([r, x]) => M.RES_NAME[r] + ' ' + x).join(', '));
  return [pl.length + (pl.length === 1 ? ' planet' : ' planets'), ...(g.length ? g : ['no belt']), d.life_detected ? 'life detected' : '', (d.active_location_events || []).length ? d.active_location_events.length + ' open request' + (d.active_location_events.length > 1 ? 's' : '') + ' or event' + (d.active_location_events.length > 1 ? 's' : '') : ''].filter(Boolean).join('; ');
}
const level = x => ['scarce', 'low', 'moderate', 'high', 'rich'].indexOf(x);

// All scanned systems from memory, those with much Conductive first
export function knownSystems(sp, base) {
  const l = Object.entries(sp.d.responses).filter(([k, a]) => /^\/locations\/[^/-]+$/.test(k) && a.data && a.data.system_scanned && a.data.planets).map(([k, a]) => ({ name: k.slice(11), d: a.data })), pos = x => (x && x.d.star || {}).position, home = pos(l.find(x => x.name === M.starOf(base)));
  const quality = x => Math.max(-1, ...((x.d.asteroid_belt || {}).belts || []).map(b => level((b.resources || {}).conductive)));
  return l.map(x => ({ name: x.name, text: finding(x.d), ly: home && pos(x) && pos(x) !== home ? Math.round(distance(home, pos(x)) * 10) / 10 : 0, g: quality(x) })).sort((a, b) => b.g - a.g || a.ly - b.ly);
}

// Finish printing first: the server does not let a printing vessel fly. An ordered flight and a promised handover come first too.
const before = (p, s) => first(p, s) || (vesselWaits(p, s, s.now) ? 'once ' + vessel(s, p.scouting) + ' is repaired' : '');
const first = (p, s) => p.scouting.who ? isPrinting(p, s) ? 'once ' + vessel(s, p.scouting) + ' has finished printing' : '' : p.assist ? 'once “' + ((p.helpRequests[p.assist] || {}).title || 'the request') + '” is completed' : p.departure ? 'after the trip to ' + p.departure : isPrinting(p, s) ? 'once your vessel has finished printing' : '';
const isPrinting = (p, s) => !!(s.rep.printing || (s.rep.print_queue || []).length || (p.onsite && p.onsite.place === s.place && p.onsite.list.length));
export function tourStatus(p, all) {
  const k = p.scouting, s = view(all, k), from = k.open.length + k.seen.length, rest = k.open.length > 1 ? ', then ' + (k.open.length - 1) + ' more' : '', count = (k.who ? s.E.rep.name + ' flies, ' : '') + (k.seen.length ? k.seen.length + ' of ' + from + ' scanned, ' : '');
  const first = before(p, s); if (first) return count + (k.seen.length ? 'continues' : 'starts') + ' with ' + (k.open[0] || k.home) + rest + ', ' + first;
  if (s.rep.travel) return count + (k.open.length ? 'on the way to ' + k.open[0] + rest : 'returning to ' + k.home);
  return count + (k.open.length ? 'next is ' + k.open[0] + rest : 'returning to ' + k.home);
}

export async function runScouting(planner, all, now) {
  const p = planner.p, k = p.scouting, sp = planner.sp, s = k ? view(all, k) : all; if (!k || s.rep.travel || !s.place || before(p, s)) return;
  const here = M.starOf(s.place), send = async (what, x, reason) => { try { return await sp.act('POST', '/replicants/' + s.E.code + '/' + what, x, reason); } finally { sp.expire(['replicant', 'devices']); } }; // after an error too, look again first
  // If the server refuses something three times, it goes on without that star. An outage does not count.
  const step = async (star, act) => {
    try { const r = await act(); k.misses = 0; return r; }
    catch (e) { if (!sp.outage() && (k.misses = (k.misses || 0) + 1) >= 3) { k.misses = 0; if (star) { k.open = k.open.filter(x => x !== star); planner.decision(star + ' is left out of the scouting tour', 'The server refused three times: ' + e.message); } else { p.scouting = null; planner.decision('The scouting tour ends at ' + s.place, 'The way back was refused three times: ' + e.message); } sp.save(); } throw e; }
  };
  if (k.open.includes(here)) {
    await step(here, () => send('scan', {}, 'Scouting tour: ' + here + ' was not explored yet'));
    k.open = k.open.filter(x => x !== here); k.seen.push(here); sp.save();
    const d = await sp.get('/locations/' + here).catch(() => null); planner.note(here + ' scanned' + (d && d.planets ? ': ' + finding(d) : ''));
  }
  if (!k.open.length && (s.place === k.home || (!k.seen.length && M.starOf(k.home) === here))) { p.scouting = null; sp.save(); planner.decision('Scouting tour finished, ' + k.seen.length + (k.seen.length === 1 ? ' system' : ' systems') + ' scanned. Type “systems” to compare them', 'All ordered stars were visited'); return; }
  const goal = k.open[0] || k.home; await step(k.open[0] || null, () => send('travel', { destination: goal }, k.open.length ? 'Scouting tour: ' + goal + ' is not explored yet' : 'Scouting tour finished, back to the base'));
  planner.note(upper(vessel(s, k)) + ' flies to ' + goal + (k.open.length ? ' to scan it' : ', the scouting tour is done'));
}
