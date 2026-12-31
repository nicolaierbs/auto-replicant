import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, summaryText } from '../store.js';
import { Planner, forecast } from '../planner.js';
import { runCommand } from '../commands.js';
import { HUMANS } from '../terraform-player.js';

const S = 'TESTA', B = S + '-BELT-1', ME = 'AAAA0001', SHIP = '5A1B0001', AF = 'AF000001', D1 = 'D0000001', iso = t => new Date(t).toISOString();
const PARTS = { processing_array: { compute_core: 3 } }, BLUEPRINTS = { compute_core: [200, { conductive: 35 }], processing_array: [400, { conductive: 200 }], bio_seeder: [933, { structural: 750, carbon: 200 }], mining_drone: [600, { structural: 100, conductive: 50 }], survey_drone: [300, { structural: 60, rares: 5 }], autofactory: [2400, { structural: 200, conductive: 100 }], heaven_vessel: [28800, { structural: 500, conductive: 300 }], empty_replicant_matrix: [14400, { structural: 50, conductive: 100 }] };
const PLENTY = { structural: 5000, conductive: 5000, silicates: 5000, carbon: 5000, volatiles: 5000, rares: 5000 };

// Small game server with two printers: starts the first job of the queue once the material is enough, deducts it and reports the end
function world({ factory = true, supplies = PLENTY, status = 'idle' } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], place: B, supplies: { ...supplies }, finished: [], refuse: false, nr: 0 };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  w.dev = [d(SHIP, 'heaven_vessel', { printing: null, print_queue: [] }), d(D1, 'mining_drone', { mining: { resource_type: 'structural' }, status: 'mining' })]; if (factory) w.dev.push(d(AF, 'autofactory', { printing: null, print_queue: [], features: ['cruise', 'print', 'modular'], status }));
  const dev = c => w.dev.find(x => x.device_code === c), sys = { system_scanned: true, star: { designation: S }, planets: [{ designation: S + '-1', type: 'dwarf', scanned: true }], asteroid_belt: { belts: [{ designation: B, resources: Object.fromEntries(Object.keys(PLENTY).map(r => [r, 'high'])) }] } };
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: S }] };
    if (p === '/blueprints') return { blueprints: Object.entries(BLUEPRINTS).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources, components: PARTS[device_type] || {} })) };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { ...w.supplies } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return structuredClone(sys);
    if (p.startsWith('/locations/')) return { resource_sites: [{ designation: B + '-SITE-0', resources_remaining_pct: Object.fromEntries(Object.keys(PLENTY).map(r => [r, 100])) }] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) };
    return { name: 'T-1', location: w.place, hosted_device_code: SHIP, printing: structuredClone(dev(SHIP).printing), print_queue: structuredClone(dev(SHIP).print_queue) };
  };
  const post = async (p, b) => {
    const x = dev(p.split('/')[2]); if (b.command === 'enqueue_print' && w.refuse) throw new Error('not now');
    w.post.push([p, b]);
    if (p.endsWith('/print')) { assert.equal(w.place, B, 'the vessel only prints at the base'); dev(SHIP).print_queue.push({ device_type: b.device_type }); }
    if (b.command === 'enqueue_print') x.print_queue.push({ device_type: b.device_type });
    if (b.command === 'dequeue_print') x.print_queue.splice(b.index, 1);
    if (b.resource_type) x.mining = { resource_type: b.resource_type };
    return { status: 'ok' };
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'printer-')), 'state.json'), () => w.t); sp.live = true; sp.d.goal = null;
  const planner = new Planner(sp); planner.p.auto = {};
  const server = () => { for (const x of w.dev.filter(q => q.print_queue)) {
    if (x.printing && Date.parse(x.printing.completes_at) <= w.t) { w.finished.push([x.device_code, x.printing.device_type]); sp.applyEvent({ id: 'e' + ++w.nr, event: 'print.completed', category: 'print', device_code: x.device_code, created_at: iso(w.t), payload: { device_type: x.printing.device_type } }); if (/compute_core|processing_array/.test(x.printing.device_type)) w.dev.push(d('C' + String(w.nr).padStart(7, '0'), x.printing.device_type)); x.printing = null; }
    const q = x.print_queue[0], k = q && BLUEPRINTS[q.device_type][1]; if (x.printing || !q || Object.keys(k).some(r => (w.supplies[r] || 0) < k[r])) continue;
    const parts = Object.entries(PARTS[q.device_type] || {}).flatMap(([t, n]) => { const l = w.dev.filter(y => y.device_type === t).slice(0, n); return l.length < n ? [null] : l; }); if (parts.includes(null)) continue; w.dev = w.dev.filter(y => !parts.includes(y));
    for (const r in k) w.supplies[r] -= k[r]; x.print_queue.shift(); x.printing = { device_type: q.device_type, started_at: iso(w.t), completes_at: iso(w.t + BLUEPRINTS[q.device_type][0] * 1000) };
  } };
  const run = async (n, ms = 10000) => { for (let i = 0; i < n; i++) { w.t += ms; server(); for (const a of Object.values(sp.d.responses)) a.t = 0; await planner.tick(); } };
  return { w, sp, planner, dev, run, tell: (t, ok) => { for (const a of Object.values(sp.d.responses)) a.t = 0; return runCommand(t, { sp, planner, ok }); }, isPrinting: c => (dev(c).printing || {}).device_type || null, orders: () => w.post.filter(x => x[1].device_type).map(([p, b]) => (p.endsWith('/print') ? 'Vessel ' : 'Factory ') + b.device_type) };
}

test('Autofactory first, the vessel helps with short prints, long ones wait for the Autofactory', async () => {
  const { w, planner, tell, run, orders, isPrinting } = world(); for (const t of ['mining drone', 'survey drone', 'heaven vessel', 'mining drone']) await tell('print ' + t);
  await run(3); assert.deepEqual(orders(), ['Factory mining_drone', 'Vessel survey_drone']); assert.deepEqual(planner.p.prints, ['heaven_vessel', 'mining_drone']);
  await run(31); assert.deepEqual(orders().slice(2), ['Vessel mining_drone'], 'after the first short print the vessel takes the next short one, not the long one');
  await run(40); assert.equal(isPrinting(AF), 'heaven_vessel'); assert.deepEqual(planner.p.prints, []); await run(30, 1000000);
  assert.deepEqual(w.finished.map(x => x[1]).sort(), ['heaven_vessel', 'mining_drone', 'mining_drone', 'survey_drone'], 'everything exactly once'); assert.equal(orders().length, 4);
});
test('components are printed first, and a print that lacks them blocks no Autofactory', async () => {
  const { w, planner, tell, run, orders } = world(); w.dev.push({ device_code: 'C0000000', device_type: 'compute_core', status: 'idle', location: B, features: [] }); await tell('print processing array'); await run(1); assert.deepEqual(orders(), []); assert.equal((await planner.snapshot()).prints[0].status, 'waits for 2 Compute Cores');
  await run(9); assert.deepEqual(orders().map(x => x.split(' ')[1]), ['compute_core', 'compute_core'], 'one is there already'); await run(100); assert.deepEqual(w.finished.map(x => x[1]), ['compute_core', 'compute_core', 'processing_array']); assert.equal(w.dev.filter(d => d.device_type === 'compute_core').length, 0); assert.deepEqual(planner.p.prints, []);
  const b = world(); Object.assign(b.planner.p, { on: true, place: B, prints: ['processing_array', 'mining_drone'] }); b.dev(AF).print_queue.push({ device_type: 'processing_array' }); await b.run(120); assert.deepEqual(b.w.finished.map(x => x[1]).sort(), ['compute_core', 'compute_core', 'compute_core', 'mining_drone', 'processing_array'], 'also when it lay there already, as in the game');
});
test('terraforming devices only go to an Autofactory, and the snapshot shows an order for a planet and a research trip', async () => {
  const { planner, sp, tell, run, orders } = world(); for (const t of ['bio seeder', 'bio seeder', 'survey drone']) await tell('print ' + t); await run(3); assert.deepEqual(orders(), ['Factory bio_seeder', 'Vessel survey_drone']); assert.deepEqual(planner.p.prints, ['bio_seeder']); assert.deepEqual((await planner.snapshot()).prints.map(x => x.where), ['Autofactory'], 'the schedule knows it too'); await run(40); assert.deepEqual(orders().slice(2), [], 'the vessel is free and leaves it alone');
  Object.assign(planner.p, { world: { who: ME, name: 'T-1', body: 'DORA-3', star: 'DORA', home: B, range: HUMANS, kit: { bio_seeder: 1 }, codes: [], parts: [], lifts: [], drone: null, x: null, since: 0 }, study: { who: ME, name: 'T-1', back: B, over: true, q: { star: 'LAB' } } }); const b = await planner.snapshot(); assert.equal(b.world.body, 'DORA-3'); assert.match(b.world.text, /to print/); assert.equal(b.study.text, 'comes back to ' + B); assert.match((await tell('plan')).text, /Research at LAB: T-1 comes back.*\n?Terraforming of DORA-3: /); assert.ok(sp);
});
test('an Autofactory is being built: long prints wait for it, even if it shows up late', async () => {
  const u = world({ factory: false }), { w, planner, tell, run, orders, dev } = u; await tell('print autofactory'); await run(3); await tell('print heaven vessel'); await tell('print survey drone');
  const b = await planner.snapshot(); assert.deepEqual(b.prints.map(x => [x.type, x.where]), [['heaven_vessel', 'Autofactory'], ['survey_drone', 'Autofactory']].map(([t, o], i) => [t, i ? b.prints[1].where : o])); assert.ok(b.prints[0].from >= b.ongoing[0].until);
  await run(245); assert.equal(w.finished[0][1], 'autofactory'); assert.deepEqual(orders(), ['Vessel autofactory', 'Vessel survey_drone'], 'the vessel prints short ones, the long print waits');
  w.dev.push({ ...structuredClone(dev(SHIP)), device_code: AF, device_type: 'autofactory', printing: null, print_queue: [], status: 'idle' }); await run(3); assert.equal(orders().at(-1), 'Factory heaven_vessel'); assert.equal(dev(AF).printing.device_type, 'heaven_vessel');
});
test('without an Autofactory the vessel prints everything in order, long ones too', async () => {
  const { tell, run, orders } = world({ factory: false }); await tell('print heaven vessel'); await tell('print mining drone'); await run(20); assert.deepEqual(orders(), ['Vessel heaven_vessel']); await run(40, 1000000); assert.deepEqual(orders(), ['Vessel heaven_vessel', 'Vessel mining_drone']);
});
test('two identical prints: each printer gets one, none twice', async () => {
  const { tell, run, orders, w } = world(); await tell('print 2 mining drones'); await run(200); assert.deepEqual(orders(), ['Factory mining_drone', 'Vessel mining_drone']); assert.equal(w.finished.length, 2);
});
test('what is first keeps its material; “next” still gets its turn at the vessel at once', async () => {
  const { w, planner, tell, run, orders, isPrinting } = world({ supplies: { ...PLENTY, conductive: 200 } }); planner.p.pinned[D1] = 'structural';
  await tell('print heaven vessel'); await tell('print mining drone'); await run(12); assert.deepEqual(orders(), ['Factory heaven_vessel'], 'the drone would take the Conductive away from the vessel'); assert.deepEqual(planner.p.prints, ['heaven_vessel', 'mining_drone']);
  await tell('print survey drone next'); assert.deepEqual(planner.p.prints, ['survey_drone', 'heaven_vessel', 'mining_drone']); await run(2); assert.equal(isPrinting(SHIP), 'survey_drone');
  w.supplies.conductive = 360; await run(3); assert.equal(isPrinting(AF), 'heaven_vessel', 'starts without a new order'); assert.deepEqual(planner.p.prints, ['mining_drone']); await run(40); assert.equal(orders().at(-1), 'Vessel mining_drone'); assert.equal(orders().length, 3);
});
test('vessel under way in the same system: the Autofactory keeps printing, long and short', async () => {
  const { w, planner, tell, run, orders } = world(); planner.p.place = B; w.place = S + '-1'; await tell('print mining drone'); await tell('print survey drone'); await run(4); assert.deepEqual(orders(), ['Factory mining_drone']); assert.equal(planner.p.place, B);
  const b = await planner.snapshot(); assert.equal(b.waiting, ''); assert.ok(!b.recommendations.some(x => x.id === 'back')); assert.ok(b.prints[0].from >= b.ongoing[0].until); assert.equal(b.prints[0].where, 'Autofactory'); assert.equal(planner.hasWork, true); await run(70); assert.deepEqual(orders(), ['Factory mining_drone', 'Factory survey_drone']);
});
test('if the Autofactory refuses, only that rests: the plan stays on, one message is enough', async () => {
  const { w, planner, tell, run, orders } = world(); w.refuse = true; await tell('print heaven vessel'); await run(60); assert.equal(planner.p.on, true); assert.equal(planner.p.log.filter(x => /Autofactory AF000001 had a problem/.test(x.text)).length, 1); assert.deepEqual(orders(), []); assert.deepEqual(planner.p.prints, ['heaven_vessel']);
  await tell('print survey drone'); await run(2); assert.deepEqual(orders(), ['Vessel survey_drone']); w.refuse = false; await run(14); assert.equal(orders().at(-1), 'Factory heaven_vessel');
});
test('a compacted or removed Autofactory does not count', async () => {
  for (const x of [{ status: 'compacted' }, { location: S + '-1' }, { stowed_in_device_code: SHIP }, { in_control_range: false }]) { const u = world(); Object.assign(u.dev(AF), x); await u.tell('print heaven vessel'); await u.run(3); assert.deepEqual(u.orders(), ['Vessel heaven_vessel'], JSON.stringify(x)); }
});
test('a goal being printed is paid for: nothing is missing for it any more, and the next one is recommended', async () => {
  const u = world({ supplies: { ...PLENTY, conductive: 340 } }), { planner, sp, tell, run, dev } = u; planner.p.pinned[D1] = 'structural'; await tell('goal autofactory, then heaven vessel, then empty replicant matrix'); await tell('print autofactory'); await run(3); assert.equal(dev(AF).printing.device_type, 'autofactory');
  const s = await planner.state(); assert.equal(s.stock.conductive, 240); assert.equal(planner.forGoal(s, 1).conductive, -240); assert.equal(planner.forGoal(s, 2).conductive, 60); assert.equal(planner.forGoal(s).conductive, 160);
  const b = await planner.snapshot(); assert.deepEqual(b.goals.map(z => [z.type, !!z.isPrinting, z.missing]), [['autofactory', true, ''], ['heaven_vessel', false, '60 Conductive'], ['empty_replicant_matrix', false, '160 Conductive']]); const e = b.recommendations.find(x => x.id === 'next-print'); assert.equal(e.command, 'print HEAVEN Vessel'); assert.equal(e.dueAt, b.ongoing[0].until, 'only once the Autofactory is free');
  assert.match((await tell('plan')).text, /Printing Autofactory until 10:40, Autofactory[\s\S]*Goal: Autofactory, being printed until 10:40\nThen: HEAVEN Vessel, still missing in total 60 Conductive/); assert.match(summaryText(await sp.situation(), sp), /Goal autofactory: being printed/);
  await tell('print heaven vessel'); await tell('print empty replicant matrix'); assert.deepEqual((await planner.snapshot()).goals.map(z => z.missing), ['', '60 Conductive', '160 Conductive'], 'on the print list that changes nothing'); planner.p.prints = [];
  await run(250); assert.equal(sp.d.goal, 'heaven_vessel'); assert.deepEqual(planner.p.remote, ['empty_replicant_matrix']);
});
test('older saved state: the running print does not count for the list', async () => {
  const u = world({ factory: false }), { sp, dev, w } = u; const p = sp.d.plan; delete p.printer; Object.assign(p, { on: true, place: B, stamp: iso(w.t), sent: 0, order: null, prints: ['mining_drone'] }); dev(SHIP).printing = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 600000) };
  u.planner = new Planner(sp); assert.deepEqual(sp.d.plan.printer, {}); for (const a of Object.values(sp.d.responses)) a.t = 0; await u.planner.tick(); assert.deepEqual(u.planner.p.prints, ['mining_drone']); assert.equal(u.planner.p.printer[SHIP].stamp, iso(w.t)); assert.ok(!('stamp' in u.planner.p));
});
test('what only waits for material in the Autofactory makes way for a print further up that has everything, and comes back afterwards', async () => {
  const { w, planner, tell, run, dev, isPrinting } = world({ supplies: { ...PLENTY, conductive: 0 } }); planner.p.pinned[D1] = 'structural'; await tell('print heaven vessel'); await run(3); assert.equal(dev(AF).print_queue.length, 1); const away = () => w.post.filter(x => x[1].command === 'dequeue_print').length;
  await tell('print survey drone next'); await run(12); assert.equal(away(), 0, 'short ones take the free vessel'); assert.equal(isPrinting(SHIP), 'survey_drone'); await tell('print empty replicant matrix next'); assert.deepEqual(planner.p.prints, ['empty_replicant_matrix', 'heaven_vessel']); await run(12); assert.equal(away(), 0, 'without material nothing overtakes');
  w.supplies.conductive = 100; await run(4); assert.equal(away(), 1); assert.equal(isPrinting(AF), 'empty_replicant_matrix'); assert.ok(planner.p.log.some(x => /HEAVEN Vessel makes room for Empty Replicant Matrix/.test(x.text))); await run(20); assert.equal(away(), 1, 'no back and forth'); assert.deepEqual(planner.p.prints, ['heaven_vessel']);
  w.supplies.conductive = 5000; await run(50, 1000000); assert.deepEqual(w.finished.map(x => x[1]), ['survey_drone', 'empty_replicant_matrix', 'heaven_vessel']);
});
test('removing also takes the job out of the Autofactory\'s queue, cancelling by hand stops the plan', async () => {
  const { w, planner, tell, run, dev } = world({ supplies: { structural: 100 } }); planner.p.pinned[D1] = 'structural'; planner.p.on = true; planner.p.place = B; planner.p.prints = ['autofactory', 'heaven_vessel']; w.t += 1; assert.deepEqual((await planner.snapshot()).prints.map(x => x.where), ['', 'Autofactory'], 'who prints the short ones is not settled yet'); planner.p.prints = []; await tell('print heaven vessel'); await run(2); assert.equal(dev(AF).print_queue.length, 1); assert.match((await planner.snapshot()).prints[0].status, /waiting for resources/);
  assert.match((await tell('remove heaven vessel')).text, /removed/); assert.deepEqual(w.post.at(-1), ['/devices/' + AF, { command: 'dequeue_print', index: 0 }]); assert.deepEqual(dev(AF).print_queue, []); assert.deepEqual(planner.p.prints, []); await run(12); assert.equal(w.post.filter(x => x[1].command === 'enqueue_print').length, 1);
  await tell('print mining drone'); await run(1); planner.manual('/devices/' + AF, { command: 'deactivate' }); assert.equal(planner.p.on, false);
});
test('schedule: two printers run side by side, and there are times far ahead too', () => {
  const all = Object.fromEntries(Object.keys(PLENTY).map(r => [r, 500])), v = forecast({ now: 0, drones: [], stock: PLENTY, rest: all, costs: Object.fromEntries(Object.entries(BLUEPRINTS).map(([t, x]) => [t, x[1]])), duration: Object.fromEntries(Object.entries(BLUEPRINTS).map(([t, x]) => [t, x[0]])), yields: all, printer: [{ code: AF, factory: true }, { code: SHIP, factory: false }], prints: ['heaven_vessel', 'empty_replicant_matrix', 'mining_drone', 'mining_drone'] }).prints;
  assert.deepEqual(v.map(d => [d.code, d.from / 1000, d.until / 1000]), [[AF, 0, 28800], [AF, 28800, 43200], [SHIP, 0, 600], [SHIP, 600, 1200]]);
});
test('travelling: with an Autofactory the print list goes on within the system, in another one it does not', async () => {
  const { tell, run, planner } = world(); await tell('print heaven vessel'); await tell('print heaven vessel'); await run(2); assert.match((await tell('travel to planet 1')).text, /The Autofactory continues the print list/); assert.match((await tell('travel to TESTB')).text, /print list waits/); assert.ok(planner.p.prints.length);
});
test('on the way the server lists no devices, but the print list still takes orders', async () => {
  const { w, planner, tell, run, orders, dev } = world(); await tell('print heaven vessel'); await run(3); await tell('print mining drone'); w.place = null; dev(AF).in_control_range = false;
  const t = await tell('print survey drone next'); assert.match(t.text, /Survey Drone added to the print list\. The printers at .+-BELT-1 are out of contact until your vessel arrives\./); assert.deepEqual(planner.p.prints.slice(0, 2), ['survey_drone', 'mining_drone']); const before = orders().length; await run(3); assert.equal(orders().length, before, 'nothing is sent meanwhile');
  w.place = B; dev(AF).in_control_range = true; await run(3); assert.equal(orders()[before], 'Vessel survey_drone'); assert.ok(planner.p.on);
});
