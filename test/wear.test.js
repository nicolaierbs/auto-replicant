// “auto repair”: whatever is worn at the base gets repaired, and what flies stays there until it is done
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { awaits, vesselWaits } from '../wear.js';
import { lonely } from '../guard.js';
import { nextStep } from '../foothold.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', PLATE = 'CCCCCCCC', HAUL = 'DDDDDDDD', BOT = 'EEEEEEEE', B = 'HOME-BELT-1', Z = 'ANNA-BELT-1', T0 = Date.parse('2026-01-01T10:00:00Z'), iso = t => new Date(t).toISOString();
let nr = 0; const device = (type, place, more = {}) => ({ device_code: (0xF0000000 + ++nr).toString(16).toUpperCase(), device_type: type, status: 'idle', location: place, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ME, features: [], created_at: iso(T0 - 9e7), ...more });
// Repairs take 15 s per percent and end when the target leaves, as seen in the game on 2026-12-29. The target itself reports nothing.
function world({ plate = 100, haul = 100, dev = [] } = {}) {
  const w = { t: T0, post: [], refuse: null, storage: { [B]: { structural: 5000 }, [Z]: { conductive: 5000 } } };
  w.dev = [{ ...device('heaven_vessel', B), device_code: SHIP, stow_capacity: 10, stow_used: 0 }, device('ftl_relay', 'HOME-2-L4', { status: 'relaying' }), device('ftl_relay', 'ANNA-2-L4', { status: 'relaying' }), device('maintenance_drone', B, { device_code: BOT }),
    device('surge_plate', B, { device_code: PLATE, features: ['surge', 'cruise', 'attach'], attach_capacity: 1, operational_capacity: plate }), device('transport_hauler', B, { device_code: HAUL, features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: PLATE, operational_capacity: haul }), ...dev];
  const find = c => w.dev.find(d => d.device_code === c), hanging = d => w.dev.filter(x => x.attached_to_device_code === d.device_code), sys = n => ({ system_scanned: true, star: { designation: n, position: { x: n === 'HOME' ? 0 : 5, y: 0, z: 0 } }, planets: [], asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { structural: 'rich', conductive: 'rich' } }] } });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: 'HOME' }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'system_hub', print_time: 9000, resources: { conductive: 90000 } }, { device_type: 'maintenance_drone', print_time: 900, resources: { structural: 150 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.storage).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] }; const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(d => ({ ...d, ...(d.features.includes('attach') ? { attached_devices: hanging(d).map(x => ({ device_code: x.device_code, device_type: x.device_type })) } : {}) }))) };
    return { name: 'T-1', location: B, travel: null, hosted_device_code: SHIP, printing: null, print_queue: [] };
  };
  const post = async (p, b) => {
    const d = find(p.split('/')[2]); if (w.refuse && w.refuse(b)) throw Object.assign(new Error('Cannot repair this device'), { status: 400 }); w.post.push([d ? d.device_type : p, b.command, b.destination || b.target || '']); if (!d) return {};
    if (b.command === 'repair') { const x = find(b.target); assert.ok(d.status === 'idle' && x.location === d.location, 'not possible'); Object.assign(d, { status: 'repairing (' + b.target + ')', repair: { target_device_code: b.target, progress_percent: 0, eta_seconds: 1, started_at: iso(w.t) } }); }
    if (b.command === 'travel') { assert.ok(!d.travel && d.features.includes('surge')); for (const x of [d, ...hanging(d)]) Object.assign(x, { travel: { destination: b.destination, arrives_at: iso(w.t + 120000) }, status: 'travelling', location: null }); }
    if (b.command === 'collect_resources') { d.cargo_used = Object.values(b.resources).reduce((n, x) => n + x, 0); d.cargo = b.resources; for (const r in b.resources) w.storage[d.location][r] -= b.resources[r]; }
    if (b.command === 'deposit_resources') { for (const r in d.cargo) w.storage[d.location][r] = (w.storage[d.location][r] || 0) + d.cargo[r]; d.cargo_used = 0; }
    return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'wear-')), 'state.json'), () => w.t); sp.live = true; sp.d.goal = null;
  const planner = new Planner(sp); Object.assign(planner.p, { place: B, on: true, auto: { repairWorn: true }, minimum: {} }); const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) {
    w.t += 10000; for (const d of w.dev) if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) Object.assign(d, { location: d.travel.destination, travel: null, status: 'idle' });
    for (const d of w.dev) if (d.repair) { const x = find(d.repair.target_device_code); if (x.location === d.location) x.operational_capacity = Math.min(100, x.operational_capacity + (w.stuck ? 0 : 10 / 15)); if (x.location !== d.location || x.operational_capacity >= 100 || w.stuck) Object.assign(d, { status: 'idle', repair: null }); }
    old(); await planner.tick(); } };
  return { w, sp, planner, tell, run, dev: find, moves: () => w.post.map(x => x.filter(Boolean).join(' ')) };
}
const log = u => u.planner.p.log.map(x => x.text), flights = u => u.moves().filter(x => /travel/.test(x));

test('a worn Surge Plate unloads, stays at the base until it is repaired, and then flies again', async () => {
  const u = world({ plate: 59 }), { w, tell, run, dev } = u; dev(PLATE).operational_capacity = 95; await tell('transport 400 conductive from ANNA-BELT-1 to HOME-BELT-1'); await run(3); assert.equal(flights(u).length, 1); dev(PLATE).operational_capacity = 59;
  while (!w.storage[B].conductive) { assert.ok(w.t < T0 + 9e6); await run(1); } assert.equal(w.storage[B].conductive, 80, 'the load does not wait for the repair'); assert.equal(flights(u).length, 2); await run(4);
  assert.deepEqual(u.moves().slice(-1), ['maintenance_drone repair ' + PLATE]); assert.match(log(u).join('\n'), /Repair of CCCCCCCC started/); assert.match(log(u).join('\n'), /Repair of Surge Plate CCCCCCCC planned/); const shown = (await u.planner.snapshot()).devices; assert.equal(shown.find(x => x.code === PLATE).now.text, 'Being repaired');
  await run(50); assert.equal(flights(u).length, 2, 'it stays for all of it'); await run(60); assert.ok(dev(PLATE).operational_capacity > 99); assert.ok(flights(u).length > 2, 'it flies again'); assert.equal(u.moves().filter(x => /repair/.test(x)).length, 1);
  await run(400); assert.equal(w.storage[B].conductive, 400);
});
test('a worn freighter on a sound plate holds the plate too, and what waits is shown', async () => {
  const u = world({ haul: 70, dev: [device('mining_drone', B, { operational_capacity: 50 })] }), { tell, run, dev } = u; await tell('transport 80 conductive from ANNA-BELT-1 to HOME-BELT-1'); await run(2); assert.deepEqual(u.moves(), ['maintenance_drone repair ' + HAUL], 'before the Mining Drone, because it is held back');
  await run(60); assert.equal(dev(HAUL).operational_capacity, 100); assert.ok(flights(u).length); assert.ok(u.moves().filter(x => /repair/.test(x)).length >= 2, 'then the Mining Drone');
});
test('repairs: what the server refuses or what does not get better is left out for six hours and holds nothing up', async () => {
  const u = world({ plate: 60 }), { w, tell, run } = u; w.refuse = b => b.command === 'repair'; await tell('transport 80 conductive from ANNA-BELT-1 to HOME-BELT-1'); await run(4); assert.match(log(u).join('\n'), /Repair of CCCCCCCC was refused: Cannot repair this device/); assert.ok(flights(u).length); assert.equal(log(u).filter(x => /refused/.test(x)).length, 1);
  const v = world({ plate: 60 }); v.w.stuck = true; await v.tell('transport 80 conductive from ANNA-BELT-1 to HOME-BELT-1'); await v.run(8); assert.match(log(v).join('\n'), /was not repaired, still at 60%/); assert.ok(flights(v).length);
});
test('auto repair off: nothing is held back, but “repair CODE” still is', async () => {
  const u = world({ plate: 60 }), { planner, tell, run } = u; planner.p.auto = {}; await tell('transport 400 conductive from ANNA-BELT-1 to HOME-BELT-1'); await run(3); assert.equal(flights(u).length, 1); assert.match((await tell('repair ' + PLATE)).text, /CCCCCCCC will be repaired once back at HOME-BELT-1/); await run(30); assert.ok(u.moves().includes('maintenance_drone repair ' + PLATE)); assert.equal(flights(u).length, 2);
});
test('who waits for a repair: not with drones on it, not shortly before an asteroid hits, not without a free Maintenance Drone', () => {
  const p = { on: true, place: B, auto: { repairWorn: true }, repairs: [] }, plate = device('surge_plate', B, { features: ['surge', 'attach'], operational_capacity: 60 }), bot = device('maintenance_drone', B), is = (d, l, q = p) => awaits(q, d, [d, ...l], [], T0);
  assert.equal(is(plate, [bot]), true); assert.equal(is({ ...plate, operational_capacity: 91 }, [bot]), false); assert.equal(is({ ...plate, location: Z }, [bot]), false); assert.equal(is(plate, []), false); assert.equal(is(plate, [{ ...bot, ami_directive: { name: 'patrol' } }]), false, 'nobody can tell one on patrol what to do');
  assert.equal(is(plate, [bot, device('survey_drone', B, { attached_to_device_code: plate.device_code })]), false); const rock = h => ({ ...p, delivery: { star: 'X-OBJ-1', what: 'propulsor', open: { propulsor: 1 }, until: T0 + h * 3600000 } }); assert.equal(is(plate, [bot], rock(2)), false); assert.equal(is(plate, [bot], rock(5)), true);
  assert.equal(is(plate, [{ ...bot, replicant_code: 'X' }]), false); assert.equal(is({ ...plate, shared: true }, [{ ...bot, replicant_code: 'X' }]), true); assert.equal(is(plate, [bot], { ...p, on: false }), false); assert.equal(is({ ...plate, operational_capacity: 97 }, [bot], { ...p, running: { code: plate.device_code } }), true, 'until it is done');
  const cargo = device('cargo_vessel', B, { features: ['surge', 'attach', 'cradle', 'transport', 'print'], operational_capacity: 80 }); assert.equal(is(cargo, [bot]), true); assert.equal(is({ ...cargo, own: true }, [bot]), false); assert.equal(awaits(p, cargo, [cargo, bot], [{ rep: { hosted_device_code: cargo.device_code, printing: {} } }], T0), false, 'a print would be lost');
});
test('a worn vessel leaves for a foothold only once it is repaired', () => {
  const ship = device('heaven_vessel', B, { device_code: SHIP, operational_capacity: 70, stow_capacity: 10, stow_used: 2 }), bot = device('maintenance_drone', B), aboard = ['ftl_relay', 'survey_drone'].map(t => device(t, null, { stowed_in_device_code: SHIP, status: 'stowed' })), rep = { hosted_device_code: SHIP, location: B, print_queue: [] };
  const s = x => ({ now: T0, here: B, place: B, present: true, rep, E: { code: ME, rep }, all: [{ code: ME, rep }], devices: [x, bot, ...aboard], remote: [], running: [], printer: [], bot, may: () => true, L: { inv: {} } }), p = { on: true, place: B, auto: { repairWorn: true }, repairs: [], pinned: {}, prints: [], minimum: {}, foothold: { star: 'ANNA', home: B, point: 'ANNA-2-L4', belt: Z, kit: { ftl_relay: 1, survey_drone: 1 }, visited: [], fetch: [] } };
  assert.equal(vesselWaits(p, s(ship), T0), true); assert.match(nextStep(p, s(ship), T0).text, /leaves once your vessel is repaired/); assert.doesNotMatch(nextStep(p, s({ ...ship, operational_capacity: 95 }), T0).text, /repaired/); assert.equal(vesselWaits(p, { ...s(ship), bot: null }, T0), false);
});
test('a Maintenance Drone that is worn and alone in its system gets a second one, because none repairs itself', async () => {
  const relay = device('ftl_relay', 'ANNA-2-L4', { status: 'relaying' }), m = (o, c) => device('maintenance_drone', o, { operational_capacity: c }), s = l => ({ here: B, devices: [relay, ...l], remote: [] });
  assert.deepEqual(lonely({}, s([m(B, 100), m(Z, 78)])), ['ANNA']); assert.deepEqual(lonely({}, s([m(B, 100), m(Z, 87)])), []); assert.deepEqual(lonely({}, s([m(B, 100), m(Z, 78), m(Z, 100)])), []); assert.deepEqual(lonely({ noGuard: ['ANNA'] }, s([m(B, 100), m(Z, 78)])), []); assert.deepEqual(lonely({}, s([m(B, 70), m(Z, 100)])), ['HOME']);
  const u = world({ dev: [device('maintenance_drone', Z, { status: 'coordinating', ami_directive: { name: 'patrol' }, operational_capacity: 75 })] }); u.planner.p.auto = { guard: true }; await u.run(2); assert.deepEqual(u.planner.p.prints, ['maintenance_drone']); assert.equal(u.planner.p.delivery.star, 'ANNA');
});
