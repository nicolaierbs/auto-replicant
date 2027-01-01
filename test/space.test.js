// 3D star map: camera, names and pointing at a star are plain arithmetic, and the catalogue of all stars arrives as one small file, fetched rarely
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, utimesSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { camera, project, line, overview, names, nearest, unpack, typeOf } from '../dashboard/space.js';
import { pack, typeByte, Catalogue, KEEP } from '../catalogue.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' is not ' + b), W = 800, H = 600, look = { target: [10, 20, 30], yaw: .7, pitch: .4, dist: 50 };
const star = (designation, x, y, z, more = {}) => ({ designation, position: { x, y, z }, spectral_type: 'M7', estimated_planets: 3, has_hub: false, ...more }), bytes = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);

test('3D: the point the camera turns around is in the middle, up is up, and what is closer is larger', () => {
  const c = camera(look, W, H), m = project(c, look.target); near(m.x, 400); near(m.y, 300); near(m.z, 50); assert.ok(project(c, [10, 20, 35]).y < 300, 'z points up'); assert.equal(project(c, c.eye.map((x, i) => x - c.f[i] * 5)), null, 'behind the camera');
  const side = z => { const q = look.target.map((x, i) => x + c.f[i] * z + c.r[i] * 5); return project(c, q).x - 400; }; assert.ok(side(-20) > side(0) && side(0) > side(20)); for (const [a, b] of [[c.f, c.r], [c.f, c.u], [c.r, c.u]]) near(a.reduce((n, x, i) => n + x * b[i], 0), 0);
});
test('3D: a line that runs behind the camera is cut off there, one that is all behind it is left out', () => {
  const c = camera(look, W, H), at = (z, x = 0) => c.eye.map((e, i) => e + c.f[i] * z + c.r[i] * x), l = line(c, at(20, 3), at(-20, 3)); assert.equal(l.length, 2); near(l[1].z, .1, 1e-6); near(l[0].z, 20); assert.ok(l.every(p => Number.isFinite(p.x))); assert.equal(line(c, at(-1), at(-9)), null);
});
test('3D: the overview shows every star with room around it, and a few far away ones do not shrink it if asked', () => {
  const points = Array.from({ length: 60 }, (_, i) => [200 + 20 * Math.sin(i * 2.1), -150 + 15 * Math.cos(i * 1.3), 130 + 8 * Math.sin(i * .7)]), v = overview(points, W, H, { margin: 60 }), c = camera(v, W, H); for (const q of points) { const p = project(c, q); assert.ok(p && p.x > 59 && p.x < 741 && p.y > 59 && p.y < 541, JSON.stringify(p)); }
  const far = overview([...points, [30000, 0, 0]], W, H, { share: .95 }); assert.ok(far.dist < v.dist * 1.5, String(far.dist)); assert.ok(overview([...points, [30000, 0, 0]], W, H).dist > 10000); assert.ok(overview([], W, H).dist > 0); assert.ok(overview([[1, 2, 3]], W, H).dist >= 4);
});
test('3D: names never cover each other, a sign or a foothold, and the most important one gets its place', () => {
  const list = Array.from({ length: 40 }, (_, i) => ({ text: 'STAR' + i, star: 'STAR' + i, x: 380 + i % 8 * 9, y: 280 + Math.floor(i / 8) * 9, r: 6, z: i, w: 50, h: 13, rank: i === 16 ? 50 : 0 })), sign = { x: 300, y: 200, w: 60, h: 15 }, l = names(list, W, H, [sign]), hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  assert.ok(l.length > 3 && l.length < 40); assert.equal(l[0].of.star, 'STAR16'); for (const [i, a] of l.entries()) { for (const b of l.slice(i + 1)) assert.ok(!hit(a, b)); assert.ok(!hit(a, sign)); for (const x of list) if (x !== a.of) assert.ok(!hit(a, { x: x.x - 6, y: x.y - 6, w: 12, h: 12 })); assert.ok(a.x > 0 && a.y > 0 && a.x + a.w < W && a.y + a.h < H); }
  const chosen = names(list.map((x, i) => ({ ...x, rank: i === 19 ? 100 : 0 })), W, H); assert.equal(chosen[0].of.star, 'STAR19', 'the selected one always, even in a crowd');
});
test('3D: the star of the cloud under the pointer', () => {
  const c = camera(look, W, H), at = (x, y, z) => c.eye.map((e, i) => e + c.f[i] * z + c.r[i] * x + c.u[i] * y), cloud = new Float32Array([...at(0, 0, 40), ...at(9, 0, 40), ...at(0, 0, -40)]), p = project(c, at(9, 0, 40)); assert.equal(nearest(c, cloud, 401, 300), 0); assert.equal(nearest(c, cloud, p.x, p.y + 2), 1); assert.equal(nearest(c, cloud, 100, 100), -1); assert.equal(nearest(c, new Float32Array(0), 1, 1), -1);
});
test('catalogue: packed and read again, with what is unusable left out', () => {
  const l = [star('SOL', 0, 0, 0, { spectral_type: 'G2', estimated_planets: 8, has_hub: true }), star('HALPLON', 195.684, -151.6447, 133.3235), star('<b>', 1, 1, 1), star('NOWHERE', null, 1, 1), null, star('ODD', 28900.5, 1, -2, { spectral_type: 'DA', estimated_planets: undefined })], a = unpack(bytes(pack(l, 1234)));
  assert.deepEqual([a.t, a.count, a.names], [1234, 3, ['SOL', 'HALPLON', 'ODD']]); near(a.positions[3], 195.684, 1e-4); near(a.positions[6], 28900.5, .01); assert.deepEqual([...a.info], [42, 8, 1, 67, 3, 0, 255, 0, 0]); assert.deepEqual(['G2', 'M7', 'O', 'DA', null].map(t => typeOf(typeByte(t))), ['G2', 'M7', 'O0', '', '']);
  for (let n = 0; n < 6; n++) assert.equal(unpack(bytes(pack(Array.from({ length: n }, (_, i) => star('A'.repeat(i + 1), i, 0, 0)), 1))).count, n, 'any length of the head');
});
test('catalogue: asked for once, then kept for a week, and an old one is shown while the new one arrives', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'stars-')), 'stars.bin'); let asked = 0, fails = false, l = [star('SOL', 0, 0, 0)]; const now = Date.now(), sp = { now: () => now, get: async p => { assert.equal(p, '/stars'); asked++; await null; if (fails) throw new Error('down'); return { stars: l }; } }, c = new Catalogue(sp, file);
  fails = true; await assert.rejects(c.get(), /down/); assert.ok(!existsSync(file)); fails = false; await Promise.all([c.get(), c.get(), c.get()]); assert.equal(asked, 2, 'three pages, one request'); await c.get(); assert.equal(asked, 2);
  const old = (now - KEEP - 1000) / 1000; utimesSync(file, old, old); l = [star('SOL', 0, 0, 0), star('NEW', 1, 1, 1)]; assert.equal(unpack(bytes(await c.get())).count, 1); await c.busy; assert.equal(asked, 3); assert.equal(unpack(bytes(readFileSync(file))).count, 2); utimesSync(file, old, old); fails = true; assert.equal(unpack(bytes(await c.get())).count, 2, 'the old one is better than none'); await c.busy.catch(() => {});
  { fails = false; const n = asked; await c.get(now + 3600000); assert.equal(asked, n + 1, 'older than wanted'); await c.get(now - 3600000); assert.equal(asked, n + 1, 'new enough'); fails = true; assert.ok((await c.get(now + 3600000)).length, 'the old one has to do'); }
  l = []; fails = false; await assert.rejects(new Catalogue(sp, file + '2').get(), /no stars/);
});
