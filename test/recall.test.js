// “auto recall”: a foothold without an open site keeps a small crew, a Cargo Vessel brings the other drones back to the base
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { tour } from '../recall.js';
import { staying, minimumAt } from '../foothold.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', CARGO = 'FFFFFFFF', PLATE = 'CCCCCCCC', HAUL = 'DDDDDDDD', B = 'HOME-BELT-1', HOUR = 3600000, iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
const COST = { survey_drone: [300, { conductive: 30 }], mining_drone: [600, { conductive: 50 }], maintenance_drone: [900, { conductive: 80 }] }, WHERE = { HOME: 0, ANNA: 5, BERTA: 9, CLARA: 11 }, BELTS = ['HOME', 'ANNA'];
let nr = 0; const T0 = Date.parse('2026-01-01T10:00:00Z'), device = (type, place, more = {}) => ({ device_code: (0xE0000000 + ++nr).toString(16).toUpperCase(), device_type: type, status: 'idle', location: place, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ME, features: ['cruise'], created_at: iso(T0 - 9e7 + nr), ...more });
const cargo = (more = {}) => device('cargo_vessel', B, { device_code: CARGO, features: ['surge', 'cruise', 'cradle', 'print', 'attach', 'transport'], stow_capacity: 50, attach_capacity: 3, cargo_capacity: 200, cargo_used: 0, available_commands: ['travel'], hosting_replicant: null, ...more });
const plate = (more = {}) => device('surge_plate', B, { device_code: PLATE, features: ['surge', 'cruise', 'attach'], attach_capacity: 1, ...more }), hauler = () => device('transport_hauler', B, { device_code: HAUL, features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: PLATE });
// 3 Survey Drones, 2 Mining Drones and 1 Maintenance Drone at a system's planets
const crew = (x, places = [1, 1, 2, 2, 1]) => [...[0, 1, 2].map(i => device('survey_drone', x + '-' + places[i])), ...[3, 4].map(i => device('mining_drone', x + '-' + places[i])), device('maintenance_drone', x + '-1', { status: 'coordinating', ami_directive: { name: 'patrol' } })];
function world(dev, { sites = {} } = {}) {
  const w = { t: T0, post: [], sites, dev: [device('heaven_vessel', B, { device_code: SHIP, stow_capacity: 10, stow_used: 0 }), ...Object.keys(WHERE).map(x => device('ftl_relay', x + '-2-L4', { status: 'relaying' })), ...dev] };
  const held = c => w.dev.filter(d => d.stowed_in_device_code === c), hanging = c => w.dev.filter(d => d.attached_to_device_code === c), brief = l => l.map(x => ({ device_code: x.device_code, device_type: x.device_type }));
  const sys = n => ({ system_scanned: true, star: { designation: n, position: { x: WHERE[n], y: 0, z: 0 } }, planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: BELTS.includes(n) ? { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] } : {}, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: 'HOME' }] };
    if (p === '/blueprints') return { blueprints: Object.entries(COST).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources })) };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { structural: 5000, conductive: 5000 } }] };
    if (p === '/tutorials') return { tutorials: [] }; if (p.startsWith('/accounts/events')) return { events: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: structuredClone(w.sites[p.slice(11)] || []) };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(d => ({ ...d, ...(d.device_type === 'cargo_vessel' ? { stow_used: held(d.device_code).length, stowed_devices: brief(held(d.device_code)) } : {}), ...(d.features.includes('attach') ? { attached_devices: brief(hanging(d.device_code)) } : {}) }))) };
    return { name: 'T-1', location: B, travel: null, hosted_device_code: SHIP, printing: null, print_queue: [] };
  };
  const post = async (p, b) => {
    const c = p.split('/')[2], d = w.dev.find(x => x.device_code === c); w.post.push([d ? d.device_type : c, b.command, b.destination || '', c]); if (!d) return {};
    assert.ok(!d.travel, d.device_type + ' is flying already'); if (w.refuse === c) throw Object.assign(new Error('This drone cannot cruise'), { status: 422 });
    if (b.command === 'attach') { const x = w.dev.find(q => q.device_code === b.device); assert.equal(x.location, d.location); assert.ok(hanging(c).length < d.attach_capacity, 'full'); x.attached_to_device_code = c; }
    if (b.command === 'detach') for (const x of hanging(c)) x.attached_to_device_code = null;
    if (b.command === 'stow') { const v = w.dev.find(q => q.device_code === b.target); assert.equal(v.location, d.location, 'not at the same place'); assert.ok(!d.mining && !d.stowed_in_device_code); Object.assign(d, { stowed_in_device_code: b.target, status: 'stowed', location: null }); }
    if (b.command === 'deploy') { const v = w.dev.find(q => q.device_code === d.stowed_in_device_code); assert.ok(!v.travel, 'in flight'); Object.assign(d, { stowed_in_device_code: null, status: 'idle', location: v.location }); }
    if (b.command === 'travel') { assert.ok(d.features.includes('surge') || star(d.location) === star(b.destination), d.device_type + ' has no surge drive'); for (const x of [d, ...hanging(c)]) Object.assign(x, { travel: { destination: b.destination, arrives_at: iso(w.t + 240000) }, status: 'travelling', location: null }); }
    if (b.command === 'search') Object.assign(d, { status: 'searching', search: { completes_at: iso(w.t + 4e6) } });
    if (b.command === 'start_mining') Object.assign(d, { status: 'mining (' + b.resource_type + ')', mining: { resource_type: b.resource_type } });
    return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'recall-')), 'state.json'), () => w.t); sp.live = true; sp.d.goal = null;
  const planner = new Planner(sp), old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); }; Object.assign(planner.p, { place: B, on: true, auto: { recall: true } });
  const run = async (n, step = 10000) => { if (!w.read) { w.read = true; for (const x in WHERE) await sp.get('/locations/' + x); } for (let i = 0; i < n; i++) { w.t += step; for (const d of w.dev) if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) Object.assign(d, { location: d.travel.destination, travel: null, status: 'idle' }); old(); await planner.tick(); } };
  const on = x => w.dev.filter(d => star(d.location) === x && /_drone$/.test(d.device_type)).map(d => d.device_type.replace('_drone', '')).sort().join(' '), flights = t => w.post.filter(x => x[0] === t && x[1] === 'travel').map(x => x[2]);
  return { w, sp, planner, p: planner.p, tell, run, on, flights, dev: c => w.dev.find(d => d.device_code === c), complaints: () => planner.p.log.filter(x => /problem/.test(x.text)).map(x => x.text) };
}
const FULL = 'maintenance mining mining survey survey survey', SMALL = 'maintenance mining survey', OPEN = { 'ANNA-BELT-1': [{ designation: 'ANNA-BELT-1-SITE-1', resources_remaining_pct: { conductive: 90 } }] };

test('auto recall: after three hours without a site a small crew stays, and the others come home on one round trip', async () => {
  const anna = crew('ANNA', ['BELT-1', 'BELT-1', 'BELT-1', 'BELT-1', 'BELT-1']); Object.assign(anna[0], { status: 'tracking', tracking_site: 'ANNA-BELT-1-SITE-1' }); const u = world([cargo(), ...anna, ...crew('BERTA'), ...crew('CLARA')], { sites: OPEN }), { w, p, run, on, flights } = u;
  await run(17, 600000); assert.deepEqual([on('ANNA'), on('BERTA'), on('CLARA')], [FULL, FULL, FULL], 'not before three hours have passed'); assert.deepEqual(w.post, []);
  await run(2, 600000); const seen = new Set(); for (let i = 0; i < 220; i++) { await run(1); if (p.delivery) seen.add(JSON.stringify(Object.keys(p.recall).sort())); }
  assert.deepEqual([on('ANNA'), on('BERTA'), on('CLARA')], [FULL, SMALL, SMALL]); assert.equal(on('HOME'), 'mining mining survey survey survey survey'); assert.ok(seen.size);
  assert.equal(flights('cargo_vessel').length, 3, 'one stop per system and back'); assert.deepEqual(flights('cargo_vessel').map(star), ['BERTA', 'CLARA', 'HOME'], 'the nearest first'); assert.equal(p.delivery, null); assert.deepEqual(p.recall, {}); assert.deepEqual(u.complaints(), []); assert.ok(p.on);
  assert.ok(p.log.some(x => /will come back from BERTA to HOME-BELT-1/.test(x.text))); const holds = (await u.planner.snapshot()).footholds; assert.deepEqual(holds.filter(x => x.quiet).map(x => x.star), ['BERTA', 'CLARA']);
  await run(400); assert.equal(flights('cargo_vessel').length, 3, 'nothing is left to fetch');
});
test('auto recall: whoever is fetched first gathers in one place, and the one that stays is not sent anywhere', async () => {
  const c = crew('BERTA', [1, 2, 1, 2, 2]), u = world([cargo(), ...c]), { w, run, on } = u; u.p.quiet = { BERTA: T0 - 4 * HOUR }; await run(1); await run(3); const moved = w.post.filter(x => x[1] === 'travel' && /drone/.test(x[0])); assert.equal(moved.length, 1, 'the others are there already'); assert.equal(moved[0][2], 'BERTA-2'); assert.ok(![c[0], c[3]].some(d => moved.some(x => x[3] === d.device_code)), 'the oldest of a kind stay');
  await run(150); assert.equal(on('BERTA'), SMALL); assert.equal(c[0].location, 'BERTA-1'); assert.equal(w.post.filter(x => x[1] === 'stow').length, 3); assert.deepEqual(u.complaints(), []);
});
test('auto recall: every other delivery comes first, and one that comes up on the way sends the vessel home at once', async () => {
  const other = at => ({ star: 'ANNA', goal: 'ANNA-BELT-1', home: B, open: { mining_drone: 1 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: at }), long = { BERTA: T0 - 4 * HOUR, CLARA: T0 - 4 * HOUR };
  const u = world([cargo(), ...crew('BERTA'), ...crew('CLARA')]); u.p.quiet = { ...long }; u.p.delivery = other(T0 + 9 * HOUR); await u.run(60); assert.deepEqual(u.flights('cargo_vessel'), [], 'waits'); assert.equal(Object.keys(u.p.recall).length, 2, 'but they gather already'); u.p.delivery = null;
  while (!u.w.dev.some(d => d.stowed_in_device_code)) await u.run(1); (u.p.deliveries ||= []).push(other(T0 + 99 * HOUR)); await u.run(60); assert.deepEqual(u.flights('cargo_vessel').map(star), ['BERTA', 'HOME'], 'no second stop'); assert.equal(u.on('BERTA'), SMALL); assert.equal(u.on('CLARA'), FULL, 'with the next flight'); assert.deepEqual(u.complaints(), []);
  assert.equal(u.p.delivery.star, 'ANNA'); u.p.delivery = null; await u.run(160); assert.equal(u.on('CLARA'), SMALL);
});
test('auto recall: a new site keeps the drones there, and so does calling the flight off', async () => {
  const u = world([cargo(), ...crew('BERTA')]); u.p.quiet = { BERTA: T0 - 4 * HOUR }; while (!u.p.delivery) await u.run(1); u.p.finds['BERTA-1-SAL-1'] = { place: 'BERTA-1', name: 'Wreck', amounts: { carbon: 90 }, empty: false }; await u.run(90); assert.equal(u.on('BERTA'), FULL); assert.equal(u.p.delivery, null); assert.deepEqual([u.p.recall, u.p.quiet.BERTA], [{}, undefined]); assert.equal(u.dev(CARGO).location, B); assert.ok(!u.p.log.some(x => /finished/.test(x.text)));
  u.p.finds['BERTA-1-SAL-1'].empty = true; await u.run(30); assert.equal(u.p.delivery, null, 'the three hours start again');
  const v = world([cargo(), ...crew('BERTA')]); v.p.quiet = { BERTA: T0 - 4 * HOUR }; while (!v.p.delivery) await v.run(1); await v.tell('cancel delivery to HOME'); await v.run(90); assert.equal(v.on('BERTA'), FULL); assert.equal(v.p.delivery, null); assert.deepEqual(v.p.noRecall, ['BERTA']);
  assert.match((await v.tell('auto recall on')).text, /^On: A foothold without an open site for three hours keeps one/); await v.run(150); assert.equal(v.on('BERTA'), SMALL);
  const x = world([cargo(), ...crew('BERTA')]); x.p.quiet = { BERTA: T0 - 4 * HOUR }; assert.match((await x.tell('auto recall off')).text, /^Off/); await x.run(60); assert.equal(x.on('BERTA'), FULL); assert.deepEqual(x.w.post, []);
  const y = world([cargo(), ...crew('BERTA')]); y.p.quiet = { BERTA: T0 - 4 * HOUR }; while (!y.p.delivery) await y.run(1); await y.tell('auto recall off'); await y.run(60); assert.equal(y.on('BERTA'), FULL); assert.deepEqual([y.p.recall, y.p.delivery], [{}, null], 'switched off half way, nobody is left waiting for a flight');
});
test('“bring the spare drones home” does not wait three hours, but leaves out where a search is under way', async () => {
  const searching = crew('ANNA', ['BELT-1', 'BELT-1', 'BELT-1', 'BELT-1', 'BELT-1']); for (const d of searching.slice(0, 2)) Object.assign(d, { status: 'searching', search: { completes_at: iso(T0 + 4e6) } });
  const u = world([cargo(), ...searching, ...crew('BERTA')]); u.p.auto = {}; const t = (await u.tell('Take the other devices back to Home')).text; assert.match(t, /^2 systems without an open site: BERTA, CLARA\. Each keeps 1 Survey Drone, 1 Mining Drone and 1 Maintenance Drone\. .* come back to HOME-BELT-1 .* In ANNA a Survey Drone is still searching\.$/);
  await u.run(150); assert.equal(u.on('BERTA'), SMALL); assert.equal(u.on('ANNA'), FULL); assert.ok(u.p.log.some(x => /will come back from BERTA/.test(x.text))); for (const c of ['bring spare drones home', 'recall the spare drones', 'bring all idle drones back to the base']) assert.match((await u.tell(c)).text, /without an open site/, c); assert.match((await u.tell('bring the drones back to Berta')).text, /come back to your base, HOME-BELT-1/);
});
test('auto recall: without a Cargo Vessel an empty plate flies, a transporter is never taken off its plate, and a vessel under way is waited for', async () => {
  const u = world([plate(), ...crew('BERTA')]); u.p.quiet = { BERTA: T0 - 4 * HOUR }; await u.run(420); assert.equal(u.on('BERTA'), SMALL); assert.equal(u.flights('surge_plate').filter(x => star(x) === 'BERTA').length, 3, 'one per flight'); assert.deepEqual(u.complaints(), []);
  const v = world([plate(), hauler(), ...crew('BERTA')]); v.p.quiet = { BERTA: T0 - 4 * HOUR }; await v.run(120); assert.equal(v.dev(HAUL).attached_to_device_code, PLATE); assert.equal(v.on('BERTA'), FULL); assert.match((await v.planner.snapshot()).delivery.text, /waits for a free Surge Plate/);
  const x = world([plate(), cargo({ status: 'printing (survey_drone)', printing: { device_type: 'survey_drone', completes_at: iso(T0 + 9e8) } }), ...crew('BERTA')]); x.p.quiet = { BERTA: T0 - 4 * HOUR }; await x.run(60); assert.deepEqual(x.flights('surge_plate'), []); assert.match((await x.planner.snapshot()).delivery.text, /waits until Cargo Vessel FFFFFFFF is free/); Object.assign(x.dev(CARGO), { status: 'idle', printing: null }); await x.run(120); assert.equal(x.on('BERTA'), SMALL);
  const z = world(crew('BERTA')); z.p.quiet = { BERTA: T0 - 4 * HOUR }; await z.run(60); assert.equal(z.p.delivery, null, 'nothing can fetch them'); assert.equal(z.on('BERTA'), FULL);
});
test('auto recall: one drone that the server refuses does not keep the others', async () => {
  const c = crew('BERTA', [1, 2, 1, 1, 1]), u = world([cargo(), ...c, ...crew('CLARA')]); u.p.quiet = { BERTA: T0 - 4 * HOUR, CLARA: T0 - 4 * HOUR }; u.w.refuse = c[1].device_code; await u.run(160); assert.equal(u.on('CLARA'), SMALL); assert.equal(u.on('BERTA'), FULL); assert.match(u.complaints()[0], /Bringing spare drones home had a problem .* cannot cruise/);
});
test('the small crew: what counts where, the command for it, and drones that leave are not counted', async () => {
  const p = { auto: { recall: true }, minimum: { survey_drone: 2, mining_drone: 2, maintenance_drone: 1 }, quiet: { BERTA: 0, CLARA: 2 * HOUR } }, at = (x, t = 3 * HOUR) => Object.values(minimumAt(p, x, t)); assert.deepEqual(at('BERTA'), [1, 1, 1]); assert.deepEqual([at('CLARA'), at('ANNA')], [[2, 2, 1], [2, 2, 1]]); assert.deepEqual(at('CLARA', 5 * HOUR), [1, 1, 1]); p.noRecall = ['BERTA']; assert.deepEqual(at('BERTA'), [2, 2, 1]); p.noRecall = []; p.minimum.mining_drone = 0; assert.deepEqual(at('BERTA'), [1, 0, 1], 'never more than the normal minimum'); p.minimum.mining_drone = 2;
  const l = [...crew('BERTA'), ...crew('CLARA')], names = () => { const s = staying(p, l, 3 * HOUR); return l.map(d => +s.has(d.device_code)).join(''); }; assert.equal(names(), '100101' + '110111'); p.recall = { BERTA: { place: 'BERTA-1', codes: { [l[0].device_code]: 'survey_drone' } } }; assert.equal(names(), '010101' + '110111', 'whoever is picked goes, even if it was there first');
  const { tell, p: q } = world([]); assert.match((await tell('keep at least 2 mining drones and 1 survey drone in systems without open sites')).text, /for three hours keeps 1 Survey Drone, 2 Mining Drones and 1 Maintenance Drone\. The others come back/); assert.deepEqual(q.crew, { survey_drone: 1, mining_drone: 2, maintenance_drone: 1 }); assert.equal(q.minimum.mining_drone, 2);
  assert.match((await tell('keep at least 3 mining drones in every system')).text, /^Every system keeps at least 2 Survey Drones, 3 Mining Drones/); assert.equal(q.crew.mining_drone, 2);
});
test('a round trip: the farthest system and what lies near it, five at most and no more than fits', () => {
  const pos = { H: 0, A: 1, B: 2, C: 3, D: 10, E: 11, F: 12, G: 13 }, where = x => ({ x: pos[x], y: 0, z: 0 }), all = ['A', 'B', 'C', 'D', 'E', 'F', 'G']; assert.deepEqual(tour(all, where, 'H', 50, () => 2), ['C', 'D', 'E', 'F', 'G']); assert.deepEqual(tour(all, where, 'H', 4, () => 2), ['F', 'G']); assert.deepEqual(tour(['A'], where, 'H', 1, () => 2), ['A'], 'one per flight if need be'); assert.deepEqual(tour([], where, 'H', 50, () => 2), []); assert.equal(tour(['X', 'Y'], () => undefined, 'H', 50, () => 1).length, 2, 'without known positions too');
});
