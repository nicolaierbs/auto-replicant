// What the Terraforming tab draws: the seven readings of a planet in words, and the lines of their course. Only data here, app.js draws it.
export const READINGS = { temperature: ['Temperature', ' K', 1], pressure: ['Pressure', ' atm', 2], oxygen: ['Oxygen', '%', 1], toxicity: ['Toxicity', '', 1], hydrosphere: ['Water', '%', 1], tectonic: ['Tectonics', '', 1], biosphere: ['Biosphere', '', 1] };
export const reads = (key, v) => v === null || v === undefined ? '' : v.toFixed(READINGS[key][2]) + READINGS[key][1];
export const goalText = (key, [lo, hi]) => lo + ' to ' + hi + READINGS[key][1];
// How much a report changes it. What rounds to nothing is steady.
export const drift = x => { if (x.delta === null || x.delta === undefined) return ''; const n = Math.abs(x.delta), digits = n >= 1 ? 1 : n >= .1 ? 2 : 3; return n < .0005 ? 'steady' : (x.delta > 0 ? 'rises' : 'falls') + ' by ' + n.toFixed(digits) + ' per report'; };
export const verdict = x => x.value === null ? 'Not measured' : x.right ? 'Right' : x.flood && !x.low ? 'Flooded' : x.low ? 'Too low' : 'Too high'; // flooded: on purpose, an ocean calms the crust

// The line of one reading, in percent of the drawing. The range it has to be in always fits, and so does everything it has been. Where it is now is the last point.
export function plot(course, i, x, now) {
  const points = course.filter(p => Number.isFinite(p[i + 1])).map(p => [p[0], p[i + 1]]); if (x.value !== null && x.seen && (!points.length || x.seen > points.at(-1)[0])) points.push([x.seen, x.value]); if (!points.length) return null;
  const [lo, hi] = x.range, values = points.map(p => p[1]), least = Math.min(lo, ...values), most = Math.max(hi, ...values), room = (most - least) * .12 || 1, bottom = least < 0 || least - room >= 0 ? least - room : 0, top = most + room, from = points[0][0], to = Math.max(now, points.at(-1)[0]), r = n => Math.round(n * 100) / 100;
  const px = t => r(to > from ? (t - from) / (to - from) * 100 : 100), py = v => r((top - v) / (top - bottom) * 100), l = points.map(([t, v]) => ({ t, v, x: px(t), y: py(v) }));
  return { from, to, points: l, line: l.map((p, k) => (k ? 'L' : 'M') + p.x + ' ' + p.y).join(''), high: py(hi), low: py(lo), last: l.at(-1) };
}
// The point next to where the pointer is, in percent
export const nearest = (points, at) => points.reduce((a, b) => Math.abs(b.x - at) < Math.abs(a.x - at) ? b : a);
