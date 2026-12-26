// Star chart: puts stars from three dimensions on a flat picture and finds a free spot for every name. Only numbers here, app.js draws them.
const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0), unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };

// The plane in which the stars lie furthest apart, so that as few as possible cover each other. Always turned the same way, so that the picture only changes with the stars.
export function plane(points) {
  const n = points.length || 1, mid = [0, 1, 2].map(k => points.reduce((a, q) => a + q[k], 0) / n), rel = points.map(q => q.map((x, k) => x - mid[k]));
  const cov = [0, 1, 2].map(i => [0, 1, 2].map(j => rel.reduce((a, q) => a + q[i] * q[j], 0) / n)), axes = [];
  for (let a = 0; a < 2; a++) {
    let v = unit(a ? [.3, .5, .8] : [.8, .5, .3]); const across = w => unit(axes.reduce((q, x) => q.map((y, k) => y - dot(q, x) * x[k]), w));
    v = across(v); for (let i = 0; i < 200; i++) { const w = cov.map(row => dot(row, v)); if (Math.hypot(...w) < 1e-12) break; v = across(w); }
    const big = v.reduce((m, x, k) => Math.abs(x) > Math.abs(v[m]) ? k : m, 0); axes.push(v[big] < 0 ? v.map(x => -x) : v);
  }
  return { mid, axes };
}

const covers = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
export const RADIUS = { base: 9, foothold: 9, planned: 7, other: 5 };

// Places in the picture: stars with the spot for their name, links, vessels and the search of the Observatory
export function layout(chart, { width = 440, height = 292, margin = 26, now = Date.now() } = {}) {
  const stars = chart.stars || []; if (!stars.length) return null;
  const { mid, axes } = plane(stars.map(x => x.position)), flat = q => axes.map(a => dot(q.map((x, k) => x - mid[k]), a)), raw = stars.map(x => flat(x.position));
  const min = [0, 1].map(k => Math.min(...raw.map(q => q[k]))), max = [0, 1].map(k => Math.max(...raw.map(q => q[k]))), top = margin + 8;
  const scale = Math.min((width - 2 * margin) / Math.max(max[0] - min[0], 1), (height - margin - top) / Math.max(max[1] - min[1], 1)), centre = [0, 1].map(k => (min[k] + max[k]) / 2);
  const point = q => ({ x: width / 2 + (q[0] - centre[0]) * scale, y: (height + top - margin) / 2 - (q[1] - centre[1]) * scale });
  const spots = stars.map((x, i) => ({ ...x, ...point(raw[i]), r: RADIUS[x.kind] || RADIUS.other, ring: (RADIUS[x.kind] || RADIUS.other) + (x.kind === 'base' ? 4 : 0) })), find = n => spots.find(x => x.star === n);
  const boxes = spots.map(x => ({ x: x.x - x.ring - 2, y: x.y - x.ring - 2, w: 2 * x.ring + 4, h: 2 * x.ring + 4 }));
  const links = (chart.links || []).map(([a, b]) => [find(a), find(b)]).filter(([a, b]) => a && b).map(([a, b]) => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }));

  // Vessels that are at the same star share one sign above it, one on its way is on the line between two stars
  const signs = []; for (const v of chart.vessels || []) {
    const at = v.at && find(v.at), a = v.from && find(v.from), b = v.to && find(v.to); if (!at && !(a && b)) continue; const same = at && signs.find(x => x.star === v.at); if (same) { same.names.push(v.name); continue; }
    const f = at ? 0 : Math.min(1, Math.max(0, (now - v.start) / ((v.end - v.start) || 1))); signs.push({ star: v.at || null, names: [v.name], x: at ? at.x : a.x + (b.x - a.x) * f, y: at ? at.y - at.ring - 1 : a.y + (b.y - a.y) * f, ...(at ? {} : { x1: a.x, y1: a.y, x2: b.x, y2: b.y }) });
  }
  for (const v of signs) { v.text = v.names.join(', '); v.w = v.text.length * 6.6 + 12; boxes.push({ x: v.x - v.w / 2, y: v.y - 21, w: v.w, h: 21 }); }

  // The search: an arrow from the star it starts at, as far as it points within the picture
  let search = null; const q = chart.search, from = q && find(q.star);
  if (from) { const d = axes.map(a => dot(q.direction, a)), n = Math.hypot(...d), len = 26 + 44 * n, ux = n > .05 ? d[0] / n : 0, uy = n > .05 ? -d[1] / n : 0; if (ux || uy) { search = { x1: from.x + ux * (from.ring + 3), y1: from.y + uy * (from.ring + 3), x2: from.x + ux * (from.ring + len), y2: from.y + uy * (from.ring + len), angle: Math.atan2(uy, ux) * 180 / Math.PI, until: q.until }; for (let i = 1; i <= 4; i++) boxes.push({ x: search.x1 + (search.x2 - search.x1) * i / 4 - 4, y: search.y1 + (search.y2 - search.y1) * i / 4 - 4, w: 8, h: 8 }); } }

  // Names: footholds first, each where it covers the least and stays in the picture. A few rounds, because a name can make room once all others are placed.
  const touches = (b, l) => { let n = 0; for (let i = 0; i <= 24; i++) { const x = l.x1 + (l.x2 - l.x1) * i / 24, y = l.y1 + (l.y2 - l.y1) * i / 24; if (x > b.x - 2 && x < b.x + b.w + 2 && y > b.y && y < b.y + b.h) n++; } return n; }, order = [...spots].sort((a, b) => b.r - a.r), placed = new Map();
  for (let round = 0; round < 4; round++) for (const x of order) {
    const w = x.star.length * (x.kind ? 7.9 : 7.2), h = 13, g = x.ring + 5, k = x.ring * .7 + 3, own = spots.indexOf(x), others = [...boxes.filter((_, j) => j !== own), ...order.filter(q => q !== x && placed.has(q)).map(q => placed.get(q).b)];
    const options = [[g, -h / 2, 'start'], [-g - w, -h / 2, 'end'], [-w / 2, g - 2, 'middle'], [-w / 2, 2 - g - h, 'middle'], [k, k, 'start'], [-k - w, k, 'end'], [k, -k - h, 'start'], [-k - w, -k - h, 'end']].map(([dx, dy, anchor], i) => {
      const b = { x: x.x + dx, y: x.y + dy, w, h }, outside = w * h - covers(b, { x: 2, y: 2, w: width - 4, h: height - 4 });
      return { b, anchor, cost: others.reduce((n, o) => n + covers(b, o), 0) * 4 + outside * 8 + links.reduce((n, l) => n + touches(b, l), 0) * 8 + i };
    });
    placed.set(x, options.reduce((a, q) => q.cost < a.cost ? q : a));
  }
  for (const [x, { b, anchor }] of placed) x.label = { ...b, anchor, tx: anchor === 'start' ? b.x : anchor === 'end' ? b.x + b.w : b.x + b.w / 2, ty: b.y + b.h - 3 };
  return { width, height, stars: spots, links, vessels: signs, search };
}
