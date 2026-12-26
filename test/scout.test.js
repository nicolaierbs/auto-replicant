// Scouting flight: shortest route, every star exactly once, prints and promises come first
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { route, finding } from '../scout.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', D1 = 'D0000001', S = 'HOME', B = 'HOME-BELT-1', iso = t => new Date(t).toISOString();
const PLACES = { HOME: [0, 0, 0], ANNA: [1, 0, 0], BERTA: [2, 0, 0], CARLA: [3, 0, 0] };
function world() {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], place: B, flight: null, print: null, scanned: new Set([S]), dev: [], storage: { [B]: { structural: 500 } }, refused: null, lost: null, except: new Set() };
  w.dev = [{ device_code: SHIP, device_type: 'heaven_vessel', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [] }, { device_code: D1, device_type: 'mining_drone', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [] }];
  const pos = n => { const [x, y, z] = PLACES[n]; return { x, y, z }; }, star = () => String(w.place || S).split('-')[0];
  const sys = n => ({ system_scanned: w.scanned.has(n), star: { designation: n, position: pos(n) }, planets: [{ designation: n + '-1', type: 'dwarf', orbital_distance_au: 1, scanned: false }], asteroid_belt: n === 'BERTA' || n === S ? { belts: [{ designation: n + '-BELT-1', inner_radius_au: 2, outer_radius_au: 3, resources: { structural: 'low', conductive: n === S ? 'low' : 'high' } }] } : { present: false }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: star() }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.storage).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] };
    if (p.includes('/stars')) return { replicant_position: pos(star()), stars: Object.keys(PLACES).map(n => ({ designation: n, position: pos(n), explored: w.scanned.has(n), distance_from_replicant: PLACES[n][0] })) };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]);
    if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: w.flight ? [] : structuredClone(w.dev).filter(d => !w.except.has(star()) || d.device_code === SHIP || d.stowed_in_device_code === SHIP || (d.location || '').startsWith(star() + '-')) };
    return { name: 'T-1', location: w.flight ? null : w.place, travel: w.flight, hosted_device_code: SHIP, printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => {
    const what = p.split('/').pop(); if (b.dry_run) return { total_time_seconds: 60 }; if (w.refused && w.refused(what, b)) throw new Error('refused'); w.post.push([what, b.destination || b.command || '']);
    if (p.startsWith('/replicants/') && what === 'travel') { assert.ok(!w.flight && !w.print, 'flying already or printing'); w.flight = { destination: b.destination, arrives_at: iso(w.t + 30000) }; }
    if (p.startsWith('/replicants/') && what === 'scan') { assert.ok(!w.flight); w.scanned.add(star()); if (w.lost !== 'scan') return { ...sys(star()) }; }
    if (w.lost === what) { w.lost = null; throw new Error('timeout'); } return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'scout-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async (n, isFresh = true) => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { const z = w.flight.destination; w.place = z.includes('-') ? z : z + '-OORT'; w.flight = null; w.dev[0].location = w.place; } if (w.print && Date.parse(w.print.completes_at) <= w.t) w.print = null; if (isFresh) old(); await planner.tick(); } };
  return { w, sp, planner, tell, run, moves: () => w.post.map(x => x.join(' ').trim()) };
}
const TOUR = ['travel ANNA', 'scan', 'travel BERTA', 'scan', 'travel CARLA', 'scan', 'travel ' + B];

test('shortest route, also with a destination other than the start', () => {
  const s = [[3, 0], [1, 0], [2, 1]].map(([x, y], i) => ({ name: 'abc'[i], pos: { x, y, z: 0 } })); assert.deepEqual(route({ x: 0, y: 0, z: 0 }, s, { x: 4, y: 0, z: 0 }).names, ['b', 'c', 'a']);
  let r = 7; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647, many = Array.from({ length: 6 }, (_, i) => ({ name: String(i), pos: { x: rand(), y: rand(), z: rand() } })), d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), o = { x: 0, y: 0, z: 0 };
  const all = l => l.length ? l.flatMap((x, i) => all(l.filter((_, j) => j !== i)).map(q => [x, ...q])) : [[]], best = Math.min(...all(many).map(q => [o, ...q.map(x => x.pos), o].reduce((n, x, i, a) => i ? n + d(a[i - 1], x) : 0, 0))); assert.ok(Math.abs(route(o, many, o).ly - best) < 1e-9);
  assert.equal(route(o, Array.from({ length: 12 }, (_, i) => ({ name: 'n' + i, pos: { x: i, y: 0, z: 0 } })), o).names.length, 12);
});
test('scout asks first, flies to all unexplored stars, scans each once and returns', async () => {
  const { w, planner, tell, run, moves } = world(), a = await tell('scout'); assert.equal(a.question, 'Start the tour'); assert.match(a.text, /3 systems: ANNA, BERTA, CARLA\. Then it returns to HOME-BELT-1/); assert.equal(planner.p.scouting, null); await run(2); assert.deepEqual(moves(), []);
  assert.match((await tell('scout', true)).text, /next is ANNA, then 2 more/); await run(1); assert.equal(planner.hasWork, true, 'the computer stays awake'); assert.match((await planner.snapshot()).scouting, /on the way to ANNA, then 2 more/); await run(3); assert.match((await tell('plan')).text, /Scouting tour: 1 of 3 scanned, on the way to BERTA, then 1 more/); await run(20);
  assert.deepEqual(moves(), TOUR); assert.equal(planner.p.scouting, null); assert.equal(w.place, B); assert.ok(planner.p.log.some(x => /BERTA scanned: 1 planet; belt with Conductive high, Structural low/.test(x.text)));
  assert.match((await tell('systems')).text, /^BERTA, 2 light years from HOME: .*\nHOME: /); assert.match((await tell('scout')).text, /explored already/);
});
test('only the named stars or the nearest', async () => {
  const { planner, tell } = world(); assert.match((await tell('scout CARLA and ANNA')).text, /2 systems: ANNA, CARLA\./); assert.match((await tell('scout 1')).text, /1 system: ANNA\./); assert.match((await tell('scout DORA')).text, /don’t know a star called DORA/); assert.match((await tell('scout all unexplored systems')).text, /3 systems/); assert.equal(planner.p.scouting, null);
  assert.equal(isFreeText('scout ANNA, BERTA, CARLA, DORA, EMMA, FRIDA and GERDA'), false);
});
test('prints, an ordered departure and a promised handover come first', async () => {
  const { w, sp, planner, tell, run, moves } = world(); w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 60000) };
  sp.applyEvent({ id: '1', event: 'event.discovered', category: 'event', created_at: iso(w.t), payload: { designation: 'HOME-1-EVT-1', location: 'HOME-1', title: 'Boom', criteria: [{ devices: [], resources: { structural: 400 } }], rewards: { xp: 5 } } });
  assert.match((await tell('travel to HOME-1', true)).text, /departs to HOME-1/); const c = await tell('complete HOME-1'); assert.match(c.text, /still needs 400 Structural/); assert.equal(c.question, 'Hand over then'); await tell('complete HOME-1', true); assert.match((await tell('scout', true)).text, /starts with ANNA, then 2 more, once “Boom” is completed/);
  await run(5); assert.deepEqual(moves(), []); await run(6); assert.deepEqual(moves(), ['travel HOME-1'], 'the material is still missing'); w.storage['HOME-1'] = { structural: 400 }; planner.p.dropped = ['HOME-1']; await run(30);
  assert.deepEqual(moves(), ['travel HOME-1', 'HOME-1-EVT-1', ...TOUR]); assert.equal(planner.p.assist, null); assert.deepEqual(planner.p.dropped, []);
});
test('lost replies: nothing flies twice, no star is missing', async () => {
  for (const what of ['travel', 'scan']) { const { w, planner, tell, run, moves } = world(); await tell('scout', true); w.lost = what; await run(1, false); await run(12, false); await run(50); assert.deepEqual(moves().filter((x, i, l) => x !== l[i - 1]), TOUR, what); assert.equal(planner.p.scouting, null); }
});
test('a refused star is skipped after three attempts, an outage of the server does not count', async () => {
  const { w, planner, tell, run, moves } = world(); await tell('scout', true); w.refused = (what, b) => b.destination === 'BERTA'; await run(70); assert.deepEqual(moves(), TOUR.filter((_, i) => i !== 2 && i !== 3)); assert.ok(planner.p.log.some(x => /BERTA is left out/.test(x.text))); assert.equal(planner.p.scouting, null); assert.equal(planner.p.on, true);
});
test('cancelling and steering by hand end the tour', async () => {
  let u = world(); await u.tell('scout', true); await u.run(1); assert.match((await u.tell('cancel scouting')).text, /still finishes its flight to ANNA\. Type “travel to HOME-BELT-1”/); await u.run(10); assert.deepEqual(u.moves(), ['travel ANNA']);
  u = world(); await u.tell('scout', true); await u.run(1); await u.run(2); u.planner.manual('/replicants/' + ME + '/travel', {}); assert.equal(u.planner.p.scouting, null);
  u = world(); u.w.print = { device_type: 'mining_drone', started_at: iso(u.w.t), completes_at: iso(u.w.t + 60000) }; await u.tell('scout', true); assert.match((await u.tell('travel to HOME-1', true)).text, /The scouting tour is cancelled/); assert.equal(u.planner.p.scouting, null);
});
test('salvage goes on if the drones are out of range during the tour', async () => {
  const { w, sp, planner, tell, run } = world(); sp.applyEvent({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: 'HOME-1-SAL-1', location: 'HOME-1', name: 'P', resources: { rares: 9 } } });
  Object.assign(w.dev[1], { location: 'HOME-1', status: 'mining', mining: { resource_type: 'rares' } }); planner.p.salvage = { place: 'HOME-1', codes: [D1], home: B, back: false }; Object.assign(planner.p, { on: true, place: B }); for (const n of ['ANNA', 'BERTA', 'CARLA']) w.except.add(n);
  await tell('scout', true); await run(8); assert.notEqual(w.place, B); assert.deepEqual((planner.p.salvage || {}).codes, [D1]);
});
test('Finding in one sentence', () => { assert.equal(finding({ planets: [{}, {}], asteroid_belt: { present: false }, life_detected: true, active_location_events: [{}] }), '2 planets; no belt; life detected; 1 open request or event'); });
test('in flight between the stars the fleet stays visible but gets no commands', async () => {
  const { w, sp, planner, tell, run, moves } = world(), FAB = 'F0000001', T = 'C0000001', d = (device_code, device_type, x) => w.dev.push({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  d(FAB, 'autofactory', { features: ['print'], status: 'printing', printing: { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 3600000) } }); d(T, 'survey_drone', { status: 'searching', search: { completes_at: iso(w.t + 25000) } }); Object.assign(w.dev[1], { status: 'mining', mining: { resource_type: 'structural' } });
  await tell('print mining drone'); await run(1); await tell('scout', true); await run(1); w.t += 20000; assert.ok(w.flight); for (const a of Object.values(sp.d.responses)) a.t = 0; const n = w.post.length, b = await planner.snapshot(), z = c => b.devices.find(x => x.code === c).now.text;
  assert.equal(z(D1), 'Mining Structural at ' + B + ', out of control range'); assert.equal(z(FAB), 'Printing Mining Drone, out of control range'); assert.equal(z(T), 'Idle at ' + B + ', out of control range', 'the search is over by now'); assert.equal(z(SHIP), 'Travelling to ANNA');
  assert.equal(b.waiting, ''); assert.deepEqual(b.ongoing.map(x => [x.type, x.where]), [['mining_drone', 'Autofactory']]); assert.match((await tell('mine carbon with ' + D1)).text, /out of control range/); await planner.tick(); assert.equal(w.post.length, n);
  await run(25); assert.equal(w.place, B); assert.equal((await planner.snapshot()).devices.find(x => x.code === D1).now.text.includes('out of control'), false, 'reachable again after arrival'); assert.ok(moves().includes('scan'));
});
test('in a system without a relay the rest of the fleet is missing from the list: state and load stay known', async () => {
  const { w, sp, planner, tell, run } = world(), F = 'C0000009', W = 'E0000009'; w.dev.push({ device_code: 'F0000009', device_type: 'replicant_matrix', status: 'stowed', location: null, stowed_in_device_code: SHIP, operational_capacity: 100, features: [] }, { device_code: F, device_type: 'cargo_freighter', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: ['surge', 'cruise', 'transport'], cargo: [], cargo_used: 0, cargo_capacity: 500 }, { device_code: W, device_type: 'system_ward', status: 'warding', location: 'ANNA-OORT', stowed_in_device_code: null, operational_capacity: 100, features: [] });
  Object.assign(planner.p, { on: true, place: B, freight: { [F]: { job: 7, l: { structural: 5 } } }, transports: [{ id: 7, from: B, to: 'HOME-1', open: {}, delivered: {}, codes: [F] }] }); for (const n of ['ANNA', 'BERTA', 'CARLA']) w.except.add(n); await sp.situation();
  Object.assign(w, { place: 'ANNA-OORT' }); w.dev[0].location = w.place; await run(80); const b = await planner.snapshot(), z = c => (b.devices.find(x => x.code === c) || { now: {} }).now.text; assert.match(z(F), /out of control range/); assert.match(z(D1), /out of control range/); assert.doesNotMatch(z(W), /out of control/); assert.deepEqual(planner.p.freight[F].l, { structural: 5 }, 'after 13 minutes too');
  w.place = 'BERTA-OORT'; w.dev[0].location = w.place; await run(1); assert.match((await planner.snapshot()).devices.find(x => x.code === W).now.text, /Warding at ANNA-OORT, out of control range/); w.except.delete('CARLA'); w.flight = { destination: B, arrives_at: iso(w.t + 25000) }; await run(2);
  w.dev = w.dev.filter(d => d.device_code !== D1); w.place = B; w.dev[0].location = B; await run(1); const c = (await planner.snapshot()).devices.map(x => x.code); assert.ok(!c.includes(D1), 'in range and no longer there: forgotten'); assert.ok(c.includes(F)); assert.ok(c.includes(W), 'a distant ward stays known');
  w.dev.push({ device_code: D1, device_type: 'mining_drone', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [] }); await run(1); assert.equal((await planner.snapshot()).devices.filter(x => x.code === D1).length, 1);
});
test('a rich belt comes first in the comparison', () => { assert.equal(finding({ planets: [], asteroid_belt: { belts: [{ resources: { conductive: 'low', carbon: 'rich', volatiles: 'high' } }] } }), '0 planets; belt with Carbon rich, Volatiles high, Conductive low'); });
