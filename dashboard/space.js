// 3D star map: the footholds with relay links, flights and signs, and if wanted all stars of the catalogue as a cloud. The graphics card draws the cloud (WebGL, no library), everything else is on a second canvas above it.
// The first half is arithmetic only, so that it can be tested without a browser. Distances are light years, z points up.
export const CLASSES = 'OBAFGKM';
const FOV = 50 * Math.PI / 180, STEEP = 1.5;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], along = (a, v, n) => [a[0] + v[0] * n, a[1] + v[1] * n, a[2] + v[2] * n], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
const between = (x, min, max) => Math.min(max, Math.max(min, x));

// The camera turns around a point. look: { target, yaw, pitch, dist }
export function camera(look, width, height) {
  const { target, yaw, pitch, dist } = look, back = [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch)], f = back.map(x => -x), r = unit(cross(f, [0, 0, 1]));
  return { eye: along(target, back, dist), f, r, u: cross(r, f), k: Math.min(width, height) / 2 / Math.tan(FOV / 2), width, height, dist };
}
// Where a point is in the picture and how far away (z). null: behind the camera
export function project(c, q) { const d = sub(q, c.eye), z = dot(d, c.f); return z < .05 ? null : { x: c.width / 2 + dot(d, c.r) * c.k / z, y: c.height / 2 - dot(d, c.u) * c.k / z, z }; }
// A line between two points, cut off where it goes behind the camera
export function line(c, a, b) { const za = dot(sub(a, c.eye), c.f), zb = dot(sub(b, c.eye), c.f), near = .1; if (za < near && zb < near) return null; const cut = (p, q, zp, zq) => zp >= near ? p : along(p, sub(q, p), (near - zp) / (zq - zp)); return [project(c, cut(a, b, za, zb)), project(c, cut(b, a, zb, za))]; }

// The view that shows all points as large as possible. share: the part of them that has to fit, so that a few far away stars do not shrink everything
export function overview(points, width, height, { margin = 60, share = 1, yaws = 24, pitches = [.35, .6, .9] } = {}) {
  if (!points.length) return { target: [0, 0, 0], yaw: 0, pitch: .6, dist: 30 };
  const middle = k => { const l = points.map(q => q[k]).sort((a, b) => a - b); return share < 1 ? l[l.length >> 1] : (l[0] + l.at(-1)) / 2; }, target = [0, 1, 2].map(middle), w = Math.max(40, width / 2 - margin), h = Math.max(40, height / 2 - margin); let best = null;
  for (let i = 0; i < yaws; i++) for (const pitch of pitches) {
    const yaw = i / yaws * 2 * Math.PI, c = camera({ target, yaw, pitch, dist: 0 }, width, height), need = points.map(q => { const d = sub(q, target); return Math.max(Math.abs(dot(d, c.r)) * c.k / w, Math.abs(dot(d, c.u)) * c.k / h) - dot(d, c.f); }).sort((a, b) => a - b), dist = Math.max(4, need[Math.min(need.length - 1, Math.ceil(need.length * share) - 1)]);
    if (!best || dist < best.dist - 1e-6) best = { target, yaw, pitch, dist };
  }
  return best;
}

// Names: the most important first, each beside, below or above its star where nothing has a place yet. Whoever finds none goes without a name, until the map is enlarged.
export function names(list, width, height, blocked = []) {
  const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, taken = [...blocked, ...list.filter(x => x.r >= 5).map(x => ({ x: x.x - x.r, y: x.y - x.r, w: 2 * x.r, h: 2 * x.r, of: x }))], out = [];
  for (const x of [...list].sort((a, b) => b.rank - a.rank || a.z - b.z)) {
    if (!x.text) continue; const { w, h } = x, g = x.r + 5, seats = [[g, -h / 2], [-g - w, -h / 2], [-w / 2, g - 1], [-w / 2, -g - h + 1], [g * .8, g * .5], [-g * .8 - w, g * .5], [g * .8, -g * .5 - h], [-g * .8 - w, -g * .5 - h]].map(([dx, dy]) => ({ x: x.x + dx, y: x.y + dy, w, h, of: x })), spot = seats.find(b => b.x > 2 && b.y > 2 && b.x + w < width - 2 && b.y + h < height - 2 && !taken.some(o => o.of !== x && hits(b, o))) || (x.rank >= 90 ? seats[0] : null); // the one that is selected or pointed at always has its name
    if (spot) { taken.push({ ...spot, of: null }); out.push(spot); }
  }
  return out;
}
// The star of the cloud closest to a spot in the picture, -1 if none is within reach. Runs through all of them, so without any extra objects.
export function nearest(c, positions, x, y, reach = 5) {
  const [ex, ey, ez] = c.eye, [fx, fy, fz] = c.f, [rx, ry, rz] = c.r, [ux, uy, uz] = c.u, px = (x - c.width / 2) / c.k, py = (c.height / 2 - y) / c.k; let best = -1, least = (reach / c.k) ** 2;
  for (let i = 0, n = positions.length; i < n; i += 3) { const a = positions[i] - ex, b = positions[i + 1] - ey, d = positions[i + 2] - ez, z = a * fx + b * fy + d * fz; if (z < .05) continue; const dx = (a * rx + b * ry + d * rz) / z - px, dy = (a * ux + b * uy + d * uz) / z - py, q = dx * dx + dy * dy; if (q < least) { least = q; best = i / 3; } }
  return best;
}
// The file of the catalogue as catalogue.js packs it
export function unpack(buffer) {
  const size = new DataView(buffer).getUint32(0, true), { t, n, names } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))), from = 4 + size + 3 & ~3;
  return { t, count: n, names: names ? names.split(' ') : [], positions: new Float32Array(buffer, from, n * 3), info: new Uint8Array(buffer, from + n * 12, n * 3) };
}
export const typeOf = b => b === 255 ? '' : CLASSES[Math.floor(b / 10)] + b % 10;

// --- In the browser ---
const HUES = [[.61, .69, 1], [.68, .76, 1], [.8, .86, 1], [.97, .97, 1], [1, .95, .84], [1, .82, .6], [1, .63, .45], [.75, .75, .8]]; // O to M, and unknown
const VERTEX = `attribute vec3 at; attribute vec3 hue; uniform vec3 eye, f, r, u; uniform vec4 lens; uniform vec2 dot_; varying vec4 tint;
void main() { vec3 d = at - eye; float z = dot(d, f); gl_Position = vec4(dot(d, r) * lens.x, dot(d, u) * lens.y, 0.0, z); float s = lens.z / max(z, .01); gl_PointSize = clamp(s, dot_.x, dot_.y); tint = vec4(hue, clamp(.32 + s / dot_.y, .32, 1.0)); }`;
const FRAGMENT = 'precision mediump float; varying vec4 tint; void main() { float d = length(gl_PointCoord - .5); gl_FragColor = vec4(tint.rgb, tint.a * smoothstep(.5, .12, d)); }';
const INK = '#f3f3f3', DIM = '#a9afbb', SIGNAL = '#ffd014', RED = '#e0304a', BLUE = '#7fb0ff', DEEP = '#2f6bea', SKY = '#0b0e14';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Space {
  // box holds the two canvases. on: { hover(star, spot), pick(star, inCloud), change() }
  constructor(box, cloud, marks, on) {
    Object.assign(this, { box, cloud, marks, on, look: null, home: null, data: null, all: null, spots: [], tags: [], width: 0, height: 0, hot: null, frame: 0, flight: null, fingers: new Map(), moved: false }); this.pen = marks.getContext('2d'); this.start();
    cloud.addEventListener('webglcontextlost', e => { e.preventDefault(); this.gl = null; }); cloud.addEventListener('webglcontextrestored', () => { this.start(); this.load(this.all); });
    box.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(between(e.deltaY * (e.deltaMode ? 16 : 1), -240, 240) * .0018), false); }, { passive: false });
    box.addEventListener('contextmenu', e => e.preventDefault());
    box.addEventListener('pointerdown', e => { if (!this.fingers.size) this.moved = false; this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, shift: e.button === 2 || e.shiftKey }); this.flight = null; });
    addEventListener('pointermove', e => this.drag(e)); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => this.lift(e, n === 'pointerup'));
    box.addEventListener('pointermove', e => { if (!this.fingers.size && e.pointerType !== 'touch') this.hover(e); }); box.addEventListener('pointerleave', () => { if (!this.fingers.size) on.hover(null); });
    box.addEventListener('keydown', e => { const turn = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key]; if (turn) this.turn(...turn); else if (e.key === '+' || e.key === '=') this.zoom(1 / 1.25); else if (e.key === '-') this.zoom(1.25); else if (e.key === '0') this.reset(); else return; e.preventDefault(); });
  }
  start() {
    const gl = this.gl = this.cloud.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) return;
    const part = (kind, text) => { const x = gl.createShader(kind); gl.shaderSource(x, text); gl.compileShader(x); return x; }, p = this.program = gl.createProgram(); gl.attachShader(p, part(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(p, part(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { this.gl = null; return; }
    gl.useProgram(p); this.at = Object.fromEntries(['eye', 'f', 'r', 'u', 'lens', 'dot_'].map(n => [n, gl.getUniformLocation(p, n)])); this.places = gl.createBuffer(); this.hues = gl.createBuffer(); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE); gl.clearColor(11 / 255, 14 / 255, 20 / 255, 1);
  }
  // All stars of the catalogue, or null for none
  load(all) {
    this.all = all; const gl = this.gl; if (gl && all) {
      const c = new Uint8Array(all.count * 4); for (let i = 0; i < all.count; i++) { const b = all.info[i * 3], h = HUES[b === 255 ? 7 : Math.floor(b / 10)] || HUES[7]; for (let k = 0; k < 3; k++) c[i * 4 + k] = h[k] * 255; }
      for (const [name, buffer, data, n, kind, unit_, step] of [['at', this.places, all.positions, 3, gl.FLOAT, false, 0], ['hue', this.hues, c, 3, gl.UNSIGNED_BYTE, true, 4]]) { const a = gl.getAttribLocation(this.program, name); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, kind, unit_, step, 0); }
    }
    if (!all && this.look && this.look.dist > this.far) this.reset(); this.redraw();
  }
  // What the plan knows: { stars, links, vessels, traffic, searches, observatories, rings, notes }
  set(data, width, height) {
    const sized = width !== this.width || height !== this.height; Object.assign(this, { data, width, height }); this.places_ = new Map(data.stars.map(x => [x.star, x.position]));
    if (sized) { const d = this.sharp = Math.min(2, devicePixelRatio || 1); for (const c of [this.cloud, this.marks]) { c.width = Math.round(width * d); c.height = Math.round(height * d); c.style.width = width + 'px'; c.style.height = height + 'px'; } }
    const mine = data.stars.filter(x => x.kind || x.hold), home = overview((mine.length ? mine : data.stars).map(x => x.position), width, height); if (!this.look) this.look = { ...home }; this.home = home; this.draw();
  }
  get far() { return Math.max(300, this.home ? this.home.dist * 5 : 0); }
  get limit() { return this.all ? 90000 : this.far; }
  // The whole catalogue in one view
  whole() { const a = this.all; if (!a) return; if (!a.view) { const l = [], step = Math.max(1, Math.floor(a.count / 1500)); for (let i = 0; i < a.count; i += step) l.push([...a.positions.subarray(i * 3, i * 3 + 3)]); a.view = overview(l, this.width, this.height, { margin: 20, share: .97, yaws: 8 }); } this.fly(a.view); }
  reset() { if (this.home) this.fly(this.home); }
  turn(yaw, pitch) { this.flight = null; this.look = { ...this.look, yaw: this.look.yaw + yaw, pitch: between(this.look.pitch + pitch, -STEEP, STEEP) }; this.redraw(); }
  zoom(f, smooth = true) { const dist = between((this.flight ? this.flight.to : this.look).dist * f, 1.5, this.limit); if (smooth) this.fly({ ...this.look, ...(this.flight || {}).to, dist }); else { this.flight = null; this.look = { ...this.look, dist }; this.redraw(); } }
  // Turns around this star from now on, and comes closer if it was seen from very far away
  focus(star) { const q = this.place(star); if (q && this.look) this.fly({ ...this.look, target: q, dist: Math.min(this.look.dist, this.home.dist) }); }
  place(star) { const own = this.places_ && this.places_.get(star); if (own) return own; const i = this.all ? this.all.names.indexOf(star) : -1; return i < 0 ? null : [...this.all.positions.subarray(i * 3, i * 3 + 3)]; }
  fly(to) {
    const turn = (to.yaw - this.look.yaw) % (2 * Math.PI), yaw = this.look.yaw + (turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn); to = { ...to, yaw, target: [...to.target] }; if (calm()) { this.look = to; this.flight = null; } else this.flight = { from: this.look, to, start: performance.now(), ms: 650 }; this.redraw();
  }
  drag(e) {
    const f = this.fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; if (!this.moved && Math.hypot(e.clientX - f.x0, e.clientY - f.y0) < 5) return; if (!this.moved) { this.moved = true; this.box.classList.add('drag'); this.on.hover(null); }
    const l = [...this.fingers.values()], before = l.length === 2 ? Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) : 0; f.x = e.clientX; f.y = e.clientY;
    if (before) { const now = Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y); if (now > 5) this.zoom(before / now, false); return; }
    if (f.shift) { const c = camera(this.look, this.width, this.height), n = this.look.dist / c.k; this.look = { ...this.look, target: along(along(this.look.target, c.r, -dx * n), c.u, dy * n) }; this.redraw(); } else this.turn(-dx * .006, dy * .006);
  }
  lift(e, done) { const f = this.fingers.get(e.pointerId); if (!f) return; this.fingers.delete(e.pointerId); if (this.fingers.size) return; this.box.classList.remove('drag'); if (done && !this.moved && !f.shift) { const [star, cloud] = this.under(e); if (star) this.on.pick(star, cloud); } }
  // The star under the pointer: one of ours first, otherwise one of the cloud
  under(e) {
    const b = this.box.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, near = this.spots.map(s => [s, Math.hypot(s.x - x, s.y - y) - s.r]).filter(([s, d]) => d < 6).sort((a, b) => a[0].z - b[0].z)[0]; if (near) return [near[0].star, false];
    const name = this.tags.find(q => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h); if (name) return [name.of.star, false]; const i = this.all && this.look ? nearest(camera(this.look, this.width, this.height), this.all.positions, x, y) : -1; return i < 0 ? [null] : [this.all.names[i], true];
  }
  hover(e) { if (this.waits) return; this.waits = true; requestAnimationFrame(() => { this.waits = false; if (this.fingers.size || !this.data) return; const [star] = this.under(e); this.box.style.cursor = star ? 'pointer' : ''; this.on.hover(star); }); }
  // Where a star is in the picture right now
  spot(star) { const q = this.place(star), p = q && this.look && project(camera(this.look, this.width, this.height), q); return p && p.x > 0 && p.y > 0 && p.x < this.width && p.y < this.height ? p : null; }
  mark(star) { if (star === this.hot) return; this.hot = star; this.redraw(); }
  redraw() { if (!this.frame && this.data) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); }); }
  draw() {
    if (!this.data || !this.width) return; const f = this.flight; if (f) { const t = between((performance.now() - f.start) / f.ms, 0, 1), s = t * t * (3 - 2 * t), mix = (a, b) => a + (b - a) * s; this.look = { target: f.from.target.map((x, i) => mix(x, f.to.target[i])), yaw: mix(f.from.yaw, f.to.yaw), pitch: mix(f.from.pitch, f.to.pitch), dist: Math.exp(mix(Math.log(f.from.dist), Math.log(f.to.dist))) }; if (t >= 1) this.flight = null; }
    const c = camera(this.look, this.width, this.height); this.drawCloud(c); this.drawMarks(c); this.on.change(); if (this.flight) this.redraw();
  }
  drawCloud(c) {
    const gl = this.gl, d = this.sharp; if (!gl) return; gl.viewport(0, 0, this.cloud.width, this.cloud.height); gl.clear(gl.COLOR_BUFFER_BIT); if (!this.all) return;
    gl.uniform3fv(this.at.eye, c.eye); gl.uniform3fv(this.at.f, c.f); gl.uniform3fv(this.at.r, c.r); gl.uniform3fv(this.at.u, c.u); gl.uniform4f(this.at.lens, c.k * 2 / c.width, c.k * 2 / c.height, 90 * d, 0); gl.uniform2f(this.at.dot_, 1.6 * d, 8 * d); gl.drawArrays(gl.POINTS, 0, this.all.count);
  }
  drawMarks(c) {
    const g = this.pen, { data, home } = this, now = Date.now(), find = n => this.places_.get(n), ref = home.dist, depth = z => between(1.15 - (z - c.dist + ref * .45) / (ref * 1.4), .3, 1); g.setTransform(this.sharp, 0, 0, this.sharp, 0, 0); g.clearRect(0, 0, this.width, this.height); if (!this.gl) { g.fillStyle = SKY; g.fillRect(0, 0, this.width, this.height); }
    const stroke = (a, b, color, width, alpha, dash = []) => { const l = line(c, a, b); if (!l) return null; g.globalAlpha = alpha * depth((l[0].z + l[1].z) / 2); g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath(); g.moveTo(l[0].x, l[0].y); g.lineTo(l[1].x, l[1].y); g.stroke(); return l; };
    const base = data.stars.find(x => x.kind === 'base');
    if (data.rings && base) { // circles around the base, one every ten light years, and a thread from each foothold to their plane: they show how deep in space something is
      const [x, y, z] = base.position, mine = data.stars.filter(q => q.hold), most = Math.ceil(Math.max(10, ...mine.map(q => Math.hypot(q.position[0] - x, q.position[1] - y))) / 10);
      for (let i = 1; i <= Math.min(most, 12); i++) { const at = a => [x + Math.cos(a) * i * 10, y + Math.sin(a) * i * 10, z]; // in twelve pieces, so that the far side is fainter
        for (let k = 0; k < 12; k++) { let last = null, deep = 0; g.beginPath(); for (let j = 0; j <= 6; j++) { const p = project(c, at((k * 6 + j) * Math.PI / 36)); if (p) { last ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); deep = p.z; } last = p; } g.setLineDash([]); g.lineWidth = 1; g.strokeStyle = '#5f7396'; g.globalAlpha = .5 * depth(deep); g.stroke(); } const p = project(c, at(-Math.PI / 2)); if (p && ref / c.dist > .35) { g.globalAlpha = .75; g.fillStyle = DIM; g.font = '10.5px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(i * 10 + ' ly', p.x, p.y - 4); } }
      for (const q of mine) stroke(q.position, [q.position[0], q.position[1], z], '#5f7396', 1, .45, [2, 3]);
    }
    for (const [a, b] of data.links) if (find(a) && find(b)) stroke(find(a), find(b), '#8693ab', 1.4, .55);
    const flies = v => { const a = find(v.from), b = find(v.to); if (!a || !b) return null; return { at: along(a, sub(b, a), between((now - v.start) / ((v.end - v.start) || 1), 0, 1)), b }; };
    const arrow = (at, to, size, fill, edge) => { const p = project(c, at), q = project(c, to); if (!p || !q) return; g.save(); g.globalAlpha = 1; g.setLineDash([]); g.translate(p.x, p.y); g.rotate(Math.atan2(q.y - p.y, q.x - p.x)); g.beginPath(); g.moveTo(size, 0); g.lineTo(-size * .6, size * .75); g.lineTo(-size * .6, -size * .75); g.closePath(); g.fillStyle = fill; g.fill(); if (edge) { g.strokeStyle = edge; g.lineWidth = 1.5; g.stroke(); } g.restore(); };
    for (const v of data.traffic) { const x = flies(v); if (x) { stroke(x.at, x.b, BLUE, 1, .6); arrow(x.at, x.b, 7, v.load ? BLUE : SKY, BLUE); } }
    for (const q of data.searches) { const a = find(q.star); if (a) { const to = along(a, unit(q.direction), 7); stroke(a, to, BLUE, 2, .95, [5, 4]); arrow(to, along(to, unit(q.direction), .5), 7, BLUE); } }
    // Our stars from back to front. Seen from far away a foothold shrinks to a dot without a number.
    const spots = this.spots = data.stars.map(x => { const p = project(c, x.position); if (!p || p.x < -40 || p.y < -40 || p.x > this.width + 40 || p.y > this.height + 40) return null; const r = (x.hold ? 9.5 : 3.2) * between((ref / p.z) ** .75, x.kind === 'base' ? ref / p.z > .5 ? 1 : .55 : .25, 1.7); // the base stays in sight from any distance
      return { ...x, ...p, r, rank: (x.sel ? 100 : 0) + (x.star === this.hot ? 90 : 0) + (x.badge ? 30 : 0) + (x.kind === 'base' ? 40 : 0) + (x.hold ? 10 : 0) }; }).filter(Boolean).sort((a, b) => b.z - a.z);
    g.setLineDash([]); g.textBaseline = 'alphabetic';
    for (const x of spots) {
      g.globalAlpha = x.faint ? .2 : x.kind === 'base' ? 1 : x.hold ? Math.max(.62, depth(x.z)) : depth(x.z); const ring = (r, color, width, dash = []) => { g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.arc(x.x, x.y, r, 0, 7); g.stroke(); g.setLineDash([]); }, fill = (r, color, a = 0, b = 2 * Math.PI) => { g.fillStyle = color; g.beginPath(); if (b - a < 6.28) g.moveTo(x.x, x.y); g.arc(x.x, x.y, r, a, b); g.closePath(); g.fill(); };
      if (x.kind === 'base') fill(x.r + 4, SIGNAL); if (x.star === this.hot || x.sel) ring(x.r + (x.kind === 'base' ? 7 : 4), x.star === this.hot ? BLUE : INK, 2);
      if (!x.hold) { if (x.explored) fill(x.r, DIM); else ring(x.r, DIM, 1.2, [2, 2]); continue; }
      const { count, atWork, planned } = x.hold; if (planned) { fill(x.r, SKY); ring(x.r, INK, 1.5, [3, 2.5]); } else { fill(x.r, '#fff'); if (atWork) fill(x.r, SIGNAL, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.min(1, atWork / Math.max(1, count))); ring(x.r, '#141414', 1); }
      if (x.r >= 6.5) { g.fillStyle = planned ? INK : '#141414'; g.font = '700 ' + Math.round(x.r * 1.2) + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(count, x.x, x.y + x.r * .42); }
      if (x.badge && x.r >= 4) { const bx = x.x + x.r * .85, by = x.y - x.r * .85; g.fillStyle = x.badge === '!' ? RED : DEEP; g.beginPath(); g.arc(bx, by, 6, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '700 10.5px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(x.badge, bx, by + 3.8); }
    }
    // Vessels in red and Observatories in blue: a sign above the star, or on the way between two
    const signs = new Map(), sign = (key, at, text, color) => { const s = signs.get(key); if (s) s.text += ', ' + text; else signs.set(key, { at, text, color }); }; const close = ref / c.dist > .3;
    for (const v of data.vessels) { const x = v.from && flies(v), at = v.at ? find(v.at) : x && x.at; if (!at) continue; if (x) { stroke(at, x.b, RED, 1.5, .9, [4, 4]); arrow(at, x.b, 6, RED); } sign(v.at || v.name, at, v.name, RED); }
    if (close) for (const n of new Set(data.observatories.map(u => u.star))) if (find(n)) { const many = data.observatories.filter(u => u.star === n).length; sign('scope ' + n, find(n), many > 1 ? many + ' Observatories' : 'Observatory', DEEP); }
    g.font = '700 11.5px system-ui, sans-serif'; const boards = []; for (const s of signs.values()) { const p = project(c, s.at), b = !close && base && project(c, base.position); if (!p || (b && Math.hypot(p.x - b.x, p.y - b.y) < 60)) continue; const w = g.measureText(s.text).width + 10, own = spots.find(x => Math.hypot(x.x - p.x, x.y - p.y) < 1), up = (own ? own.r + (own.kind === 'base' ? 4 : 0) : 5) + 5; let y = p.y - up - 15; while (boards.some(b => Math.abs(b.y - y) < 16 && b.x < p.x + w / 2 && p.x - w / 2 < b.x + b.w)) y -= 17; boards.push({ x: p.x - w / 2, y, w, h: 15, r: 0, ...s }); }
    if (this.hot && !spots.some(x => x.star === this.hot)) { const q = this.place(this.hot), p = q && project(c, q); if (p) { g.globalAlpha = 1; g.strokeStyle = BLUE; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, 7, 0, 7); g.stroke(); } }
    // Names last, so that nothing covers them
    const size = x => { g.font = (x.hold ? '700 ' : '') + '11.5px system-ui, sans-serif'; const w = g.measureText(x.star).width; g.font = '10.5px system-ui, sans-serif'; return Math.ceil(Math.max(w, x.sub ? g.measureText(x.sub).width : 0)); }, seen = spots.filter(x => x.sel || x.star === this.hot || x.r >= (x.hold ? 4.5 : 3)).map(x => ({ ...x, text: x.star, r: x.r + (x.kind === 'base' ? 4 : 0), w: size(x), h: x.sub ? 25 : 13 }));
    this.tags = names(seen, this.width, this.height, boards);
    for (const b of boards) { g.globalAlpha = 1; g.fillStyle = b.color; g.beginPath(); g.roundRect(b.x, b.y, b.w, 15, 3); g.fill(); g.fillStyle = '#fff'; g.font = '700 11.5px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(b.text, b.x + b.w / 2, b.y + 11.5); }
    g.textAlign = 'left'; g.lineJoin = 'round'; for (const { x, y, of } of this.tags) {
      g.globalAlpha = of.faint ? .25 : of.sel || of.kind === 'base' ? 1 : Math.max(.75, depth(of.z)); if (of.sel) { g.fillStyle = INK; g.beginPath(); g.roundRect(x - 3, y - 1, of.w + 6, 15, 3); g.fill(); }
      const text = (t, ty, color, bold, edge) => { g.font = bold + 'px system-ui, sans-serif'; if (edge) { g.strokeStyle = SKY; g.lineWidth = 3.5; g.strokeText(t, x, ty); } g.fillStyle = color; g.fillText(t, x, ty); }; text(of.star, y + 10.5, of.sel ? '#141414' : of.hold ? INK : DIM, (of.hold ? '700 ' : '') + '11.5', !of.sel); if (of.sub) text(of.sub, y + 23, DIM, '10.5', true);
    }
    g.globalAlpha = 1;
  }
}
