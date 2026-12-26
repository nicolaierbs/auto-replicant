// Another look at known planets: inhabited ones daily, the others every three days, one drone after the other per system
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explore, learnScans } from '../automation.js';

const HOUR = 3600000, T0 = Date.parse('2026-01-05T10:00:00Z'), B = 'HOME-BELT-1', LIFE = { 'HOME-1': 'none', 'HOME-2': 'intelligent', 'HOME-3': 'prebiotic' };
function world(drones, scans = {}) {
  const w = { t: T0, post: [], fetched: [] }, planets = Object.keys(LIFE).map((designation, i) => ({ designation, orbital_distance_au: i + 1, scanned: true, moon_count: 0 })), p = { scans, auto: {}, running: null };
  w.dev = drones.map(([location, more], i) => ({ device_code: 'S' + i, device_type: 'survey_drone', status: 'idle', location, ...more }));
  const planner = { p, movedAt: {}, note: x => w.post.push(x), sp: { get: async path => { const o = path.split('/')[2]; w.fetched.push(o); return { planet: { life_stage: LIFE[o] } }; }, act: async (_, path, b, reason) => { const d = w.dev.find(x => path.endsWith(x.device_code)); w.reason = reason; if (b.command === 'travel') Object.assign(d, { travel: { destination: b.destination }, status: 'travelling', location: null }); else Object.assign(d, { status: b.command + 'ning' }); if (b.command === 'search') d.status = 'searching'; } } };
  const s = () => ({ here: B, devices: w.dev, system: { planets: planets.map(x => ({ ...x, scanned: !(w.unknown || []).includes(x.designation) })) }, belt: { au: 2.5 }, placeInfo: { resource_sites: w.sites || [] } });
  return { w, p, planner, launch: (shortage = ['conductive'], pressing = true) => explore(planner, s(), w.t, shortage, pressing), advance: ms => { w.t += ms; for (const d of w.dev) if (d.travel) Object.assign(d, { location: d.travel.destination, travel: null, status: 'idle' }); else if (d.status === 'scanning') d.status = 'idle'; } };
}
test('the inhabited planet is due at once, the others only after three days; one drone looks, the other searches', async () => {
  const { w, p, launch, advance } = world([[B], [B]]); await launch(); assert.deepEqual(w.post, ['S0 travels to HOME-2 to scan it again', 'S1 searches the belt for a new site']); assert.match(w.reason, /short of/); assert.equal(p.scans['HOME-2'].level, 'intelligent');
  advance(5 * 60000); await launch(); assert.equal(w.post.at(-1), 'S0 scans HOME-2 again'); assert.match(w.reason, /not been scanned for a while, and its inhabitants may ask for help again/); assert.equal(p.scans['HOME-2'].t, w.t);
  advance(5 * 60000); w.post.length = 0; w.fetched.length = 0; await launch(); assert.deepEqual(w.post, ['S0 returns to the belt to search for a new site'], 'then back, not once more'); assert.deepEqual(w.fetched, [], 'the life stages are remembered, no new request');
});
test('after three days the others are due, inhabited ones first, and never two drones at once', async () => {
  const { w, launch } = world([[B], [B], [B]], { 'HOME-1': { t: T0 - 73 * HOUR, level: 'none' }, 'HOME-2': { t: T0 - 25 * HOUR, level: 'intelligent' }, 'HOME-3': { t: T0 - 71 * HOUR, level: 'prebiotic' } }); await launch([], false);
  assert.equal(w.post.filter(x => /again/.test(x)).length, 1); assert.match(w.post[0], /travels to HOME-2 to scan it again/); w.t += 40000; await launch([], false); assert.equal(w.post.filter(x => /again/.test(x)).length, 1);
});
test('whoever keeps a site open or searches stays, and without due planets nothing changes', async () => {
  const old = { 'HOME-1': { t: 0, level: 'none' }, 'HOME-2': { t: 0, level: 'intelligent' }, 'HOME-3': { t: 0, level: 'none' } };
  const a = world([[B, { status: 'tracking', tracking_site: 'X' }], [B, { status: 'searching' }]], old); await a.launch(); assert.deepEqual(a.w.post, []);
  const isFresh = Object.fromEntries(Object.entries(old).map(([c, x]) => [c, { ...x, t: T0 - HOUR }])), b = world([[B]], isFresh); await b.launch(); assert.deepEqual(b.w.post, ['S0 searches the belt for a new site']);
});
test('all free drones search as long as the belt has room, but only one while places are still unknown', async () => {
  const fresh = Object.fromEntries(Object.keys(LIFE).map(c => [c, { t: T0 - HOUR, level: 'none' }])), searching = u => u.w.post.filter(x => /searches the belt/.test(x)).length, u = world([[B], [B], [B]], fresh), site = i => ({ designation: B + '-SITE-' + i, resources_remaining_pct: { silicates: 50 } });
  await u.launch([], false); assert.equal(searching(u), 3, 'also when nothing is missing');
  const f = world([[B], [B], [B]], fresh); f.w.sites = [1, 2, 3].map(site); await f.launch([], false); assert.equal(searching(f), 2, 'five sites at most'); const full = world([[B]], fresh); full.w.sites = [1, 2, 3, 4, 5].map(site); await full.launch([], false); assert.deepEqual(full.w.post, []);
  const n = world([[B], [B], [B]], fresh); n.w.unknown = ['HOME-1', 'HOME-3']; await n.launch(['rares'], false); assert.equal(searching(n), 1); assert.equal(n.w.post.filter(x => /to scan it$/.test(x)).length, 2);
});
test('the plan learns scans from the reports, moons only if someone lives there', () => {
  const p = {}, m = (report, h) => ({ event: 'scan.completed', created_at: new Date(T0 + h * HOUR).toISOString(), payload: { report } }); learnScans(p, [m({ planet: { designation: 'A-1', life_stage: 'intelligent' }, moons: [] }, 5), m({ planet: { designation: 'A-1', life_stage: 'complex' } }, 1), m({ moon: { designation: 'A-1-1', life_stage: 'none' } }, 2), m({ moon: { designation: 'A-1-2', life_stage: 'spacefaring' } }, 2), m({}, 3)]);
  assert.deepEqual(p.scans, { 'A-1': { t: T0 + 5 * HOUR, level: 'intelligent' }, 'A-1-2': { t: T0 + 2 * HOUR, level: 'spacefaring' } });
});
