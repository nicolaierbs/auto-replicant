// “deliver … to …”: new prints fly to a foothold on a Surge Plate, the transporter on it waits meanwhile
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { beaconless } from '../beacons.js';
import { parseDelivery, toGoText, nextDelivery, rotate, starName, parseBeacons, carriers, onlyPrints, assignedDevices, owed, everyDevice } from '../delivery.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', PLATE = 'CCCCCCCC', HAUL = 'DDDDDDDD', B = 'HOME-BELT-1', Z = 'ANNA-BELT-1', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
const COST = { survey_drone: [300, { conductive: 30 }], mining_drone: [600, { conductive: 50 }], maintenance_drone: [900, { conductive: 80 }], ftl_beacon: [100, { conductive: 15 }], system_hub: [57600, { conductive: 9000 }], surge_plate: [1200, { conductive: 60 }] };
let nr = 0; const T0 = Date.parse('2026-01-01T10:00:00Z'), device = (type, place, more = {}) => ({ device_code: (0xE0000000 + ++nr).toString(16).toUpperCase(), device_type: type, status: 'idle', location: place, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ME, features: [], created_at: iso(T0 - 9e7), ...more });
function world({ dev = [], conductive = 5000, plate = 1, storage = {} } = {}) {
  const w = { t: T0, post: [], print: null, waiting: null, storage: { [B]: { structural: 5000, conductive }, ...storage } };
  w.dev = [{ ...device('heaven_vessel', B), device_code: SHIP, stow_capacity: 10, stow_used: 0 }, device('ftl_relay', 'HOME-2-L4', { status: 'relaying' }), device('ftl_relay', 'ANNA-2-L4', { status: 'relaying' }), ...dev];
  if (plate) w.dev.push(device(plate > 1 ? 'surge_platform' : 'surge_plate', B, { device_code: PLATE, features: ['surge', 'cruise', 'attach'], attach_capacity: plate, attached_devices: [{ device_code: HAUL, device_type: 'transport_hauler' }] }), device('transport_hauler', B, { device_code: HAUL, features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: PLATE }));
  const held = t => w.dev.filter(d => d.stowed_in_device_code === t.device_code), attachedNow = t => w.dev.filter(d => d.attached_to_device_code === t.device_code), sys = n => ({ system_scanned: true, star: { designation: n, position: { x: n === 'HOME' ? 0 : 5, y: 0, z: 0 } }, planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: 'HOME' }] };
    if (p === '/blueprints') return { blueprints: Object.entries(COST).map(([device_type, [print_time, resources]]) => ({ device_type, print_time, resources })) };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.storage).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]);
    if (p === '/locations/HOME-9') throw new Error('Location not found'); if (p.startsWith('/locations/')) return { resource_sites: structuredClone((w.sites || {})[p.slice(11)] || []) };
    if (p.startsWith('/accounts/events')) { w.asked = (w.asked || 0) + 1; return { events: w.requests || [] }; }
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.map(d => ({ ...d, ...(d.stow_capacity && d.device_type === 'cargo_vessel' ? { stow_used: held(d).length, stowed_devices: [...(d.stowed_devices || []), ...held(d).map(x => ({ device_code: x.device_code, device_type: x.device_type }))] } : {}) })).map(d => d.features.includes('attach') ? { ...d, attached_devices: attachedNow(d).map(x => ({ device_code: x.device_code, device_type: x.device_type })) } : d)) };
    return { name: 'T-1', location: B, travel: null, hosted_device_code: SHIP, printing: w.print, print_queue: w.waiting ? [{ device_type: w.waiting }] : [] };
  };
  // as on the server: a print waits until all material is there
  const begin = () => { const type = w.waiting, [duration, k] = COST[type] || []; if (!type || w.print || k.conductive > w.storage[B].conductive) return; w.waiting = null; w.print = { device_type: type, started_at: iso(w.t), completes_at: iso(w.t + duration * 1000) }; w.storage[B].conductive -= k.conductive; };
  const post = async (p, b) => {
    const [, kind, c, what] = p.split('/'), d = kind === 'devices' && w.dev.find(x => x.device_code === c); w.post.push([d ? d.device_type : what, b.command || b.device_type, b.destination || (b.device ? w.dev.find(x => x.device_code === b.device).device_type : '')]);
    if (what === 'print') { assert.ok(!w.print && !w.waiting); w.waiting = b.device_type; begin(); }
    if (d) {
      assert.ok(!d.travel, d.device_type + ' is flying already');
      if (b.command === 'attach') { const x = w.dev.find(q => q.device_code === b.device); assert.equal(x.location, d.location, 'not at the same place'); assert.ok(!x.attached_to_device_code && !x.travel && !x.mining, 'not ready'); assert.ok(attachedNow(d).length < d.attach_capacity, 'full'); x.attached_to_device_code = c; }
      if (b.command === 'detach') for (const x of attachedNow(d)) x.attached_to_device_code = null;
      if (b.command === 'stow') { const v = w.dev.find(q => q.device_code === b.target); assert.ok(v && v.stow_capacity, 'no hold'); assert.equal(v.location, d.location, 'not at the same place'); assert.ok(!d.mining && !d.travel && !d.attached_to_device_code && !d.stowed_in_device_code, 'not ready'); assert.ok(held(v).length < v.stow_capacity, 'full'); Object.assign(d, { stowed_in_device_code: b.target, status: 'stowed', location: null }); }
      if (b.command === 'deploy' && d.stowed_in_device_code) { const v = w.dev.find(q => q.device_code === d.stowed_in_device_code); assert.ok(!v.travel, 'in flight'); Object.assign(d, { stowed_in_device_code: null, status: 'idle', location: v.location }); }
      if (b.command === 'travel' && d.device_type === 'cargo_vessel' && w.unmanned) throw new Error('This vessel needs a replicant');
      if (b.command === 'travel') { assert.ok(!d.attached_to_device_code, 'hangs on the plate'); assert.ok(d.features.includes('surge') || star(d.location) === star(b.destination), d.device_type + ' has no surge drive'); for (const x of [d, ...attachedNow(d)]) Object.assign(x, { travel: { destination: b.destination, arrives_at: iso(w.t + 240000) }, status: 'travelling', location: null }); }
      if (b.command === 'deactivate') Object.assign(d, { status: 'idle', mining: null });
      if (b.command === 'replicate') { if (w.noCopy) throw Object.assign(new Error('Not now'), { status: 409 }); const m = w.dev.find(q => q.device_code === b.target); assert.ok(held(w.dev.find(q => q.device_code === m.stowed_in_device_code)), 'not aboard'); m.device_type = 'replicant_matrix'; return { new_replicant_name: 'T-2', new_replicant_code: 'X' }; }
      if (b.command === 'set_directive') Object.assign(d, { status: 'coordinating', ami_directive: { name: b.directive } });
      if (b.command === 'search') Object.assign(d, { status: 'searching', search: { completes_at: iso(w.t + 6e6) } });
      if (b.command === 'start_mining') { if (!(w.sites || {})[d.location]) throw new Error('no active resource sites'); Object.assign(d, { status: 'mining (' + b.resource_type + ')', mining: { resource_type: b.resource_type } }); }
    }
    return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'delivery-')), 'state.json'), () => w.t); sp.live = true; sp.d.goal = null;
  const planner = new Planner(sp); Object.assign(planner.p, { place: B, on: true, auto: {}, minimum: {} }); const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) { w.t += 10000; for (const d of w.dev) if (d.travel && Date.parse(d.travel.arrives_at) <= w.t) Object.assign(d, { location: d.travel.destination, travel: null, status: 'idle' }); if (w.print && Date.parse(w.print.completes_at) <= w.t) { w.dev.push(device(w.print.device_type, B, { created_at: iso(w.t) })); w.print = null; } begin(); old(); await planner.tick(); } };
  const moves = () => w.post.filter(x => x[0] !== 'survey_drone' && x[1] !== undefined).map(x => x.filter(Boolean).join(' ')), at = o => w.dev.filter(d => d.location === o && /drone/.test(d.device_type)).map(d => d.device_type).sort();
  return { w, sp, planner, tell, run, moves, on: at, dev: c => w.dev.find(d => d.device_code === c) };
}
const complaints = u => u.planner.p.log.filter(x => /problem/.test(x.text)).map(x => x.text);

test('deliver: prints at the base, flies them over one by one, brings the plate back and attaches the transporter again', async () => {
  const u = world({ dev: [device('mining_drone', B), device('survey_drone', B)] }), { planner, tell, run, moves, on: at, dev } = u; planner.p.auto = { explore: true, supply: true, clearSites: true };
  await tell('print mining drone'); await tell('print system hub'); const t = await tell('deliver 1 survey drone and 2 mining drones to anna'); assert.match(t.text, /Surge Plate CCCCCCCC takes 1 Survey Drone and 2 Mining Drones from HOME-BELT-1 to ANNA-BELT-1 as they are printed, one per flight\. 1 of them was on the print list already\. 2 more are on it now\. The transporter on it waits/);
  assert.deepEqual(planner.p.prints, ['mining_drone', 'survey_drone', 'mining_drone', 'system_hub'], 'before the long print'); await run(2); const b = await planner.snapshot(); assert.equal(b.delivery.star, 'ANNA'); assert.match(b.delivery.text, /waits until the next drone is printed, 1 Survey Drone and 2 Mining Drones to go/); const footholdOf = b.footholds.find(x => x.star === 'ANNA'); assert.equal(footholdOf.miner.incoming, 2); assert.equal(footholdOf.arriving, '1 Survey Drone'); assert.equal(dev(HAUL).attached_to_device_code, PLATE, 'until then the transporter stays attached');
  let flight = 0; for (let i = 0; i < 330; i++) { await run(1); const m = (await planner.snapshot()).footholds.find(x => x.star === 'ANNA').miner; assert.equal(m.count + m.incoming, 2, 'not counted twice while flying'); if (m.count && u.w.dev.some(d => d.device_type === 'mining_drone' && d.travel)) flight++; } assert.ok(flight); assert.deepEqual(at(Z), ['mining_drone', 'mining_drone', 'survey_drone']); assert.deepEqual(at(B), ['mining_drone', 'survey_drone'], 'what was there before stays'); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B); assert.deepEqual(complaints(u), []);
  const z = moves().filter(x => /^surge_plate/.test(x)); assert.deepEqual(z.slice(0, 6), ['surge_plate detach', 'surge_plate attach mining_drone', 'surge_plate travel ' + Z, 'surge_plate detach', 'surge_plate travel ' + B, z[5]]); assert.equal(z.filter(x => x === 'surge_plate travel ' + Z).length, 3); assert.equal(z.at(-1), 'surge_plate attach transport_hauler'); assert.ok(planner.p.log.some(x => /Delivery to ANNA finished: .*2 Mining Drones/.test(x.text)));
});
test('between the drones the transporter keeps flying, and a loaded plate is not interrupted', async () => {
  const u = world({ conductive: 60, storage: { [Z]: { conductive: 400 } } }), { planner, tell, run, moves, on: at, dev } = u; planner.p.auto = { supply: true }; const g = u.sp.source.post; u.sp.source.post = async (p, b) => { const r = await g(p, b), d = dev(HAUL); if (b.command === 'collect_resources') { d.cargo_used = b.resources.conductive; u.w.storage[Z].conductive -= d.cargo_used; } if (b.command === 'deposit_resources') { u.w.storage[B].conductive += d.cargo_used; d.cargo_used = 0; } return r; };
  await tell('deliver 2 mining drones to ANNA'); await run(420); assert.equal(at(Z).length, 2); assert.equal(planner.p.delivery, null); assert.ok(moves().includes('transport_hauler collect_resources')); assert.equal(moves().filter(x => x === 'transport_hauler collect_resources').length, moves().filter(x => x === 'transport_hauler deposit_resources').length + (dev(HAUL).cargo_used ? 1 : 0)); assert.deepEqual(complaints(u), []);
});
test('a bigger carrier takes several at once', async () => {
  const u = world({ plate: 4 }), { planner, tell, run, moves, on: at } = u; await tell('deliver 3 survey drones to ANNA'); planner.p.delivery.since -= 1e9; for (let i = 0; i < 3; i++) u.w.dev.push(device('survey_drone', B)); planner.p.prints = []; await run(80); assert.equal(at(Z).length, 3); assert.equal(moves().filter(x => x === 'surge_platform travel ' + Z).length, 1); assert.equal(planner.p.delivery, null); assert.deepEqual(complaints(u), []);
});
test('cancelling returns the transporter to the plate, steering it yourself ends the order', async () => {
  const u = world(), { planner, tell, run, on: at, dev } = u; await tell('deliver 2 survey drones to ANNA'); await run(40); assert.ok(dev(PLATE).travel); assert.match((await tell('cancel delivery')).text, /What is on the way still arrives/); await run(60); assert.equal(at(Z).length, 1); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE);
  await tell('deliver 1 survey drone to ANNA'); planner.p.delivery.carrier = PLATE; planner.manual('/devices/' + PLATE, { command: 'travel', destination: Z }); assert.equal(planner.p.delivery, null); assert.match((await tell('cancel delivery')).text, /No delivery/);
});
test('a Maintenance Drone goes along, repairs nothing at the base first and goes on patrol at the destination', async () => {
  const u = world({ dev: [device('mining_drone', B, { operational_capacity: 70 })] }), { w, planner, tell, run, moves, dev } = u; assert.match((await tell('Build a maintenance drone and deliver it to Anna')).text, /takes 1 Maintenance Drone from HOME-BELT-1 to ANNA-BELT-1/); planner.p.auto = { repairWorn: true }; assert.equal((await planner.snapshot()).footholds.find(x => x.star === 'ANNA').arriving, '1 Maintenance Drone');
  await run(180); const m = w.dev.find(d => d.device_type === 'maintenance_drone'); assert.equal(m.location, Z); assert.equal(m.ami_directive.name, 'patrol'); assert.equal(moves().filter(x => /^maintenance_drone/.test(x)).length, 1); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.deepEqual(complaints(u), []);
});
test('a transporter about to load is not called home empty', () => {
  const plate = { device_code: PLATE, device_type: 'surge_plate', status: 'idle', location: Z, features: ['surge', 'attach'], attach_capacity: 1, attached_devices: [{ device_code: HAUL }] }, haul = { device_code: HAUL, device_type: 'transport_hauler', status: 'idle', location: Z, features: ['cruise', 'transport'], cargo_used: 0, attached_to_device_code: PLATE }, fresh = { device_code: 'E1', device_type: 'mining_drone', status: 'reserved', location: B, features: [], delivery: 'ANNA' };
  const p = { delivery: { star: 'ANNA', goal: Z, home: B, open: { mining_drone: 1 }, delivered: {}, carrier: null, borrowed: [] }, pinned: {}, repairs: [], freight: { [HAUL]: { job: 1, l: null } } }, s = { devices: [plate, haul, fresh], remote: [] };
  const n = nextDelivery(p, s); assert.equal(n.act, undefined); assert.match(n.text, /waits until Surge Plate CCCCCCCC is free/); assert.equal(n.carrier, PLATE, 'picked');
  p.freight = {}; assert.deepEqual(nextDelivery(p, s).act.slice(0, 2), [PLATE, { command: 'travel', destination: B }], 'without an order it comes at once');
});
test('from: existing drones from another system, free ones first, nothing printed, alongside a running delivery', async () => {
  const C = 'CARLA-BELT-1', atWork = { status: 'mining', mining: { resource_type: 'carbon' } }, u = world({ dev: [device('ftl_relay', 'CARLA-2-L4', { status: 'relaying' }), device('mining_drone', C, atWork), device('mining_drone', C), device('mining_drone', C, atWork), device('mining_drone', B)] }), { w, planner, tell, run, moves, on: at, dev } = u, [m1, m2] = w.dev.filter(d => d.location === C).map(d => d.device_code);
  await tell('deliver 1 survey drone to ANNA'); assert.deepEqual(planner.p.prints, ['survey_drone']); const t = await tell('Deliver 2 mining drones from Carlo to ANNA'); assert.match(t.text, new RegExp('picks up Mining Drone ' + m2 + ', Mining Drone ' + m1 + ' in CARLA and takes them to ANNA-BELT-1, one per flight')); assert.deepEqual(planner.p.prints, ['survey_drone'], 'nothing extra printed'); assert.deepEqual(planner.p.delivery.open, { survey_drone: 1, mining_drone: 2 });
  await tell('deliver 1 survey drone to ANNA'); assert.deepEqual(planner.p.prints, ['survey_drone', 'survey_drone'], 'picked ones do not count as prints'); await run(330);
  assert.deepEqual(at(Z), ['mining_drone', 'mining_drone', 'survey_drone', 'survey_drone']); assert.equal(at(C).length, 1); assert.equal(at(B).length, 1, 'the one at the base stays'); assert.ok(moves().includes('mining_drone deactivate')); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B); assert.deepEqual(complaints(u), []);
  assert.match((await tell('deliver 1 survey drone from CARLA to ANNA')).text, /no free Survey Drone in CARLA/); assert.equal(planner.p.delivery, null); assert.match((await tell('deliver 5 mining drones from CARLA to HOME')).text, /to HOME-BELT-1\. More are not free there/); await run(120); assert.equal(at(B).length, 2); assert.equal(planner.p.delivery, null); assert.deepEqual(complaints(u), []);
});
test('from: cancelling leaves the picked ones where they are', async () => {
  const C = 'CARLA-BELT-1', u = world({ dev: [device('ftl_relay', 'CARLA-2-L4', { status: 'relaying' }), device('mining_drone', C), device('mining_drone', C)] }), { planner, tell, run, on: at, dev } = u; await tell('move 2 mining drones from CARLA to ANNA'); await run(4); await tell('cancel delivery'); await run(90); assert.equal(at(C).length, 2); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B);
});
test('rescan planets makes all known planets due and is not read as a delivery', async () => {
  const { tell, planner } = world(); planner.p.auto = { explore: true }; planner.p.scans = { 'HOME-1': { t: 5, level: 'none' }, 'HOME-2': { t: 9, level: 'intelligent' } }; for (const t of ['rescan planets', 'Scan all planets again']) { planner.p.scans['HOME-1'].t = 5; assert.match((await tell(t)).text, /your 2 known planets again/); assert.equal(planner.p.scans['HOME-1'].t, 0); } planner.p.auto.explore = false; assert.match((await tell('rescan planets')).text, /Type “explore on”/);
});
test('beacons go first, share the plate with a running delivery, and the hauler returns to it at the end', async () => {
  const u = world(), { w, planner, tell, run, on: at, dev } = u, beacons = () => w.dev.filter(d => d.device_type === 'ftl_beacon').map(d => d.location).sort();
  await tell('deliver 3 survey drones to ANNA'); await run(40); assert.ok(dev(PLATE).travel, 'the first drone is on its way');
  assert.match((await tell('place FTL Beacons at planet 2 and ANNA-1')).text, /2 FTL Beacons are next on the print list\. A Surge Plate takes them to HOME-2 and ANNA-1/); assert.deepEqual(planner.p.prints.slice(0, 2), ['ftl_beacon', 'ftl_beacon']); assert.match((await tell('place a beacon at ANNA-1')).text, /ordered already/);
  const b = await planner.snapshot(); assert.deepEqual(b.deliveries.map(x => [x.star, x.beacon]), [['ANNA', false], ['HOME-2', true], ['ANNA-1', true]]); for (const q of ['deliveries', 'plan']) assert.match((await tell(q)).text, /Drones for ANNA: .+\nFTL Beacon for HOME-2: .+\nFTL Beacon for ANNA-1: /); let before; for (let i = 0; i < 400 && planner.p.delivery; i++) { await run(1); if (beacons().filter(x => /-[12]$/.test(x)).length === 2) before ??= at(Z).length; }
  assert.ok(before < 3, 'both were set down before the last drone'); assert.deepEqual(beacons(), ['ANNA-1', 'HOME-2']); assert.equal(at(Z).length, 3); assert.equal(planner.p.delivery, null); assert.deepEqual(planner.p.deliveries, []); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(dev(PLATE).location, B); assert.deepEqual(complaints(u), []); assert.match((await tell('place a beacon at ANNA-1')).text, /has a beacon already/); assert.equal((await tell('deliveries')).text, 'No delivery is running.');
});
test('with a second Surge Plate the hauler flies on during a delivery', async () => {
  const u = world(), { w, planner, tell, run, moves, on: at, dev } = u; await tell('deliver 2 survey drones to ANNA'); await run(36); assert.equal(dev(HAUL).attached_to_device_code, null); const two = device('surge_plate', B, { features: ['surge', 'cruise', 'attach'], attach_capacity: 1 }); w.dev.push(two); await run(3);
  assert.equal(dev(HAUL).attached_to_device_code, two.device_code); assert.equal(planner.p.delivery.borrowed.length, 0); await run(120); assert.equal(at(Z).length, 2); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, two.device_code); assert.equal(dev(PLATE).location, B); assert.deepEqual(complaints(u), []); assert.equal(moves().filter(x => x === 'surge_plate attach transport_hauler').length, 1);
});
test('Mining Drones go on mining until the Surge Plate has come for them', async () => {
  const site = o => [{ designation: o + '-SITE-1', name: 'Site 1', site_index: 1, resources_remaining_pct: { structural: 100, conductive: 100, silicates: 100 } }], u = world({ dev: [device('mining_drone', 'CARLA-BELT-1'), device('ftl_relay', 'CARLA-2-L4', { status: 'relaying' })] }), { w, planner, tell, run, on: at, dev } = u; w.sites = { [B]: site(B), 'CARLA-BELT-1': site('CARLA-BELT-1') };
  planner.p.auto = { clearSites: true, supply: true, salvaging: true }; Object.assign(dev(PLATE), { location: null, status: 'travelling', travel: { destination: B, arrives_at: iso(T0 + 2e6) } }); dev(HAUL).attached_to_device_code = null; await tell('deliver 1 mining drone to ANNA'); await tell('deliver 1 mining drone from CARLA to ANNA');
  await run(100); const miners = w.dev.filter(d => d.device_type === 'mining_drone'); assert.deepEqual(miners.map(d => [d.location, !!d.mining]).sort(), [['CARLA-BELT-1', true], [B, true]], 'both work while the plate is away'); assert.equal((await planner.state()).devices.filter(d => d.delivery === 'ANNA').length, 2);
  await run(300); assert.deepEqual(at(Z), ['mining_drone', 'mining_drone']); assert.equal(planner.p.delivery, null); assert.deepEqual(complaints(u), []); assert.equal(w.post.filter(x => x[1] === 'deactivate').length, 2);
});
test('two deliveries at once: only what is missing is printed, and one can be cancelled alone', async () => {
  const { planner, tell, run, on: at } = world({ dev: [device('ftl_relay', 'CARLA-2-L4', { status: 'relaying' })] }); await tell('deliver 2 survey drones to ANNA'); assert.match((await tell('deliver 1 survey drone to CARLA')).text, /delivery to ANNA comes first if only one Surge Plate is free/); assert.equal(planner.p.prints.length, 3); await tell('deliver 1 survey drone to CARLA'); assert.equal(planner.p.prints.length, 4); assert.equal(planner.p.deliveries.length, 1);
  assert.match((await tell('cancel delivery to Carla')).text, /delivery to CARLA is called off/); assert.equal(planner.p.delivery.star, 'ANNA'); assert.equal(planner.p.deliveries.length, 0); assert.match((await tell('cancel delivery to HOME')).text, /No delivery to HOME/); await tell('deliver 1 survey drone to CARLA'); await run(330); assert.equal(at(Z).length, 2); assert.equal(at('CARLA-BELT-1').length, 1); assert.equal(planner.p.delivery, null);
});
test('a new message makes the plan read the active requests once, but only with a beacon', async () => {
  const u = world(), { w, planner, sp, run } = u, msg = t => { sp.d.events = [{ event: 'message.new', created_at: iso(t), payload: {} }]; }; w.requests = [{ designation: 'ANNA-1-EVT-002', location: 'ANNA-1', title: 'Seed Shortage', criteria: { devices: [], resources: { carbon: 80 } }, rewards: { resources: { rares: 90 }, xp: 50 } }];
  msg(w.t); await run(2); assert.equal(w.asked, undefined); w.dev.push(device('ftl_beacon', 'ANNA-1')); await run(3); assert.equal(w.asked, 1); assert.deepEqual(planner.p.helpRequests['ANNA-1-EVT-002'].needs, { carbon: 80 }); assert.equal(planner.p.helpRequests['ANNA-1-EVT-002'].reward, '90 Rares and 50 XP'); msg(w.t); await run(2); assert.equal(w.asked, 2);
});
test('what counts as a beacon order', async () => {
  assert.deepEqual(parseBeacons('Place FTL Beacons at HALPLON-4 and CERKEUS-3'), ['HALPLON-4', 'CERKEUS-3']); assert.deepEqual(parseBeacons('print a beacon and deliver it to HALPLON-4'), ['HALPLON-4']); assert.deepEqual(parseBeacons('put two beacons at A-1, B-2, and C-3'), ['A-1', 'B-2', 'C-3']); for (const t of ['print ftl beacon', 'deliver 2 mining drones to ANNA', 'why beacon']) assert.equal(parseBeacons(t), null, t); assert.equal(isFreeText('place FTL beacons at the planets HALPLON-4 and CERKEUS-3 please'), false);
  const { tell, planner } = world(); assert.match((await tell('place a beacon at ANNA')).text, /not a planet or moon/); assert.match((await tell('place a beacon at CARLA-1')).text, /no FTL Relay of yours in CARLA/); assert.match((await tell('place a beacon at HOME-9')).text, /no place called HOME-9/); assert.equal(planner.p.delivery, null); assert.deepEqual(planner.p.prints, []);
});
test('understanding and questions back', async () => {
  assert.deepEqual(parseDelivery('At Alubiana, print 3 survey drones and 5 mining dreones'), { what: { survey_drone: 3, mining_drone: 5 }, star: 'ALUBIANA', printJob: true }); assert.deepEqual(parseDelivery('deliver two more survey drones to ANNA').what, { survey_drone: 2 }); assert.deepEqual(parseDelivery('Build a maintenance drone and deliver it to Alubiana'), { what: { maintenance_drone: 1 }, star: 'ALUBIANA', printJob: false }); assert.deepEqual(parseDelivery('deliver 2 mining drones from Cerkus to ALUBIANA'), { what: { mining_drone: 2 }, star: 'ALUBIANA', from: 'CERKUS', printJob: false }); assert.equal(parseDelivery('move 1 survey drone to ALUBIANA from CERKEUS-BELT-1').from, 'CERKEUS'); assert.equal(starName('Cerkus', ['HALPLON', 'CERKEUS', 'ALUBIANA']), 'CERKEUS'); assert.equal(starName('ANNE', ['ANNA', 'ANNI']), 'ANNE', 'ambiguous'); for (const t of ['transport 40 conductive from CERKEUS to HALPLON', 'print 3 mining drones', 'bring 40 conductive to ANNA', 'print 2 mining drones on the vessel', 'deliver hub to ANNA']) assert.equal(parseDelivery(t), null, t); assert.equal(isFreeText('deliver 3 survey drones and 5 mining drones to ALUBIANA'), false);
  assert.equal(toGoText({ survey_drone: 3, mining_drone: 5, maintenance_drone: 1 }), '3 Survey Drones, 5 Mining Drones and 1 Maintenance Drone'); assert.equal(toGoText({ survey_drone: 1, mining_drone: 0 }), '1 Survey Drone');
  const { tell, planner } = world(); assert.match((await tell('deliver 2 mining drones to CARLA')).text, /no foothold/); assert.match((await tell('deliver 2 mining drones to HOME')).text, /is your base/); assert.match((await tell('print 2 mining drones and 1 survey drone at HOME')).text, /2 Mining Drones and 1 Survey Drone added/); assert.deepEqual(planner.p.prints, ['mining_drone', 'mining_drone', 'survey_drone']); assert.equal(planner.p.delivery, null); assert.match((await world({ plate: 0 }).tell('deliver 2 mining drones to ANNA')).text, /needs a Surge Plate/);
});
test('supply: a small load flies if it makes the next print possible, otherwise only one that is worth it', async () => {
  const launch = async prints => { const u = world({ conductive: 20, storage: { [Z]: { conductive: 40 } } }); u.planner.p.auto = { supply: true }; u.dev(HAUL).cargo_capacity = 500; u.planner.p.prints = prints; await u.run(3); assert.deepEqual(complaints(u), []); return u.moves().includes('surge_plate travel ' + Z); };
  assert.equal(await launch(['system_hub']), false, '40 of 8980 are not worth the flight'); assert.equal(await launch(['mining_drone', 'system_hub']), true, 'the 30 for the Mining Drone are');
});

const CARGO = 'FFFFFFFF', cargo = (place = B, more = {}) => device('cargo_vessel', place, { device_code: CARGO, features: ['surge', 'cruise', 'system_scan', 'mine', 'cradle', 'print', 'census', 'attach', 'transport'], stow_capacity: 50, attach_capacity: 3, cargo_capacity: 200, cargo_used: 0, available_commands: ['travel', 'enqueue_print'], hosting_replicant: null, ...more });
const flights = u => u.w.post.filter(x => x[0] === 'cargo_vessel' && x[1] === 'travel').map(x => x[2]), plateMoves = u => u.w.post.filter(x => /^surge_/.test(x[0])).map(x => x.filter(Boolean).join(' '));

test('Cargo Vessel: takes everything ordered in one flight, waits for prints under way, and leaves the Surge Plate and its transporter alone', async () => {
  const u = world({ dev: [cargo()] }), { planner, tell, run, on: at, dev } = u; planner.p.auto = { supply: true };
  const t = await tell('deliver 1 survey drone and 2 mining drones to anna'); assert.match(t.text, /Cargo Vessel FFFFFFFF takes 1 Survey Drone and 2 Mining Drones from HOME-BELT-1 to ANNA-BELT-1 as they are printed\. /); assert.doesNotMatch(t.text, /one per flight|waits at the base/);
  await run(40); assert.deepEqual(flights(u), [], 'the Survey Drone alone is not worth a flight'); assert.match((await planner.snapshot()).delivery.text, /Cargo Vessel FFFFFFFF waits for the Mining Drone that is being printed/);
  await run(200); assert.deepEqual(flights(u), [Z, B], 'one flight there, one back'); assert.deepEqual(at(Z), ['mining_drone', 'mining_drone', 'survey_drone']); assert.equal(dev(CARGO).location, B);
  assert.equal(planner.p.delivery, null); assert.deepEqual(plateMoves(u), []); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.deepEqual(complaints(u), []); assert.ok(planner.p.on);
});

test('Cargo Vessel: if the server does not let it fly without a replicant, it unloads and the Surge Plate takes the drones', async () => {
  const u = world({ dev: [cargo()] }), { planner, tell, run, on: at, dev } = u; u.w.unmanned = true;
  await tell('deliver 2 survey drones to anna'); await run(230); assert.ok(planner.p.on, 'the plan goes on'); assert.deepEqual(at(Z), ['survey_drone', 'survey_drone']); assert.equal(flights(u).length, 3, 'tried three times'); assert.ok(planner.p.log.some(x => /Cargo Vessel FFFFFFFF stays where it is, the server refused three times: This vessel needs a replicant\. Surge Plates take/.test(x.text)));
  assert.equal(u.w.dev.filter(d => d.stowed_in_device_code === CARGO).length, 0); assert.equal(planner.p.delivery, null); assert.equal(dev(HAUL).attached_to_device_code, PLATE);
  u.w.unmanned = false; assert.match((await tell('deliver 1 survey drone to anna')).text, /Cargo Vessel FFFFFFFF takes/, 'the next order tries again'); await run(120); assert.equal(flights(u).length, 5);
});

test('Cargo Vessel: carries drones with another replicant aboard too, but not while an empty matrix waits in it, and no beacons', async () => {
  const lives = { hosting_replicant: { name: 'T-2', replicant_code: 'X' }, stowed_devices: [{ device_code: 'M', device_type: 'replicant_matrix' }] }, u = world({ dev: [cargo(B, lives)] }); assert.match((await u.tell('deliver 2 survey drones to anna')).text, /Cargo Vessel FFFFFFFF takes/); await u.run(200); assert.deepEqual(flights(u), [Z, B]); assert.deepEqual(u.on(Z), ['survey_drone', 'survey_drone']); assert.deepEqual(plateMoves(u), []); assert.deepEqual(complaints(u), []);
  const v = world({ dev: [cargo(B, { stowed_devices: [{ device_code: 'M', device_type: 'empty_replicant_matrix' }] })] }); assert.match((await v.tell('deliver 1 survey drone to anna')).text, /Surge Plate CCCCCCCC takes/); await v.run(120); assert.deepEqual(flights(v), []); assert.deepEqual(v.on(Z), ['survey_drone']);
  assert.equal(carriers({}, [cargo(B, { own: true })]).length, 0, 'the vessel of the plan is no freighter'); assert.equal(carriers({}, [cargo(B, { cargo_used: 5 })]).length, 0, 'loaded with materials'); assert.equal(carriers({ place: B, freight: { [CARGO]: {} } }, [cargo(Z)]).length, 0, 'on its way with a transport'); assert.equal(carriers({ place: B, freight: { [CARGO]: {} } }, [cargo(B)]).length, 1, 'at the base drones come first');
  const w = world({ dev: [cargo()] }); await w.tell('place an FTL beacon at ANNA-1'); await w.run(90); assert.ok(w.w.dev.some(d => d.device_type === 'ftl_beacon' && d.location === 'ANNA-1')); assert.deepEqual(flights(w), []);
});

test('Cargo Vessel: a replicant that is about to move in does so before the flight, but a refusal does not hold it up', async () => {
  const play = async noCopy => {
    const u = world({ dev: [cargo(), device('survey_drone', B), device('survey_drone', B), device('replicant_matrix', null, { stowed_in_device_code: SHIP, status: 'stowed' })] }); u.w.noCopy = noCopy; await u.tell('deliver 2 survey drones to anna'); for (let i = 0; i < 150 && u.w.dev.filter(d => d.stowed_in_device_code === CARGO).length < 2; i++) await u.run(1);
    u.w.dev.push(device('empty_replicant_matrix', B)); u.planner.p.clone = { goal: null, want: 'cargo_vessel', since: u.w.t }; await u.run(90); const l = u.w.post.map(x => x[0] + ' ' + x[1]), copy = l.indexOf('replicant_matrix replicate'), flight = l.indexOf('cargo_vessel travel'); assert.ok(copy >= 0 && flight >= 0); return [u, copy < flight];
  };
  const [u, first] = await play(false); assert.ok(first, 'first the copy'); assert.equal(u.planner.p.clone, null); assert.deepEqual(u.on(Z), ['survey_drone', 'survey_drone']); const [v] = await play(true); assert.deepEqual(v.on(Z), ['survey_drone', 'survey_drone']);
});
test('Cargo Vessel: takes over a running order as soon as it is there, and the transporter goes back on its plate', async () => {
  const u = world(), { planner, tell, run, on: at, dev } = u; await tell('deliver 4 survey drones to anna'); await run(45); assert.equal(dev(HAUL).attached_to_device_code, null, 'the plate is on duty');
  u.w.dev.push(cargo()); await run(200); assert.deepEqual(at(Z), Array(4).fill('survey_drone')); assert.ok(flights(u).includes(Z)); assert.equal(dev(HAUL).attached_to_device_code, PLATE); assert.equal(planner.p.delivery, null); assert.equal(dev(CARGO).location, B); assert.deepEqual(complaints(u), []);
});

test('Cargo Vessel: fetches existing drones from another system, all at once', async () => {
  const busy = () => device('mining_drone', Z, { status: 'mining (conductive)', mining: { resource_type: 'conductive' } }), u = world({ dev: [cargo(), busy(), busy(), busy()] });
  u.w.sites = { [Z]: [{ designation: Z + '-SITE-1', resources: { conductive: { remaining: 9000 } } }] }; assert.match((await u.tell('deliver 2 mining drones from anna to home')).text, /Cargo Vessel FFFFFFFF picks up Mining Drone \w+, Mining Drone \w+ in ANNA and takes them to HOME-BELT-1\./);
  await u.run(80); assert.deepEqual(flights(u), [Z, B]); assert.equal(u.on(B).length, 2); assert.equal(u.planner.p.delivery, null); assert.deepEqual(complaints(u), []);
});

test('Cargo Vessel: waits for a print of its own instead of trying to fly, and loads meanwhile', async () => {
  const u = world({ dev: [cargo(B, { status: 'printing (propulsor)', printing: { device_type: 'propulsor' } })] }), l = thrusters(u, 3); u.planner.p.delivery.carrier = CARGO; u.planner.p.grounded = { [CARGO]: 2 }; await u.run(20);
  assert.deepEqual(flights(u), []); assert.ok(l.every(d => d.stowed_in_device_code === CARGO)); assert.match((await u.planner.snapshot()).delivery.text, /^Cargo Vessel FFFFFFFF leaves as soon as the Propulsor in it is printed/); assert.deepEqual(u.planner.p.grounded, {}, 'refusals because of a print do not count'); assert.ok(onlyPrints(new Error('Cannot cruise while autofactory is printing')) && !onlyPrints(new Error('No replicant aboard'))); assert.deepEqual(complaints(u), []);
  Object.assign(u.dev(CARGO), { status: 'idle', printing: null }); await u.run(80); assert.deepEqual(flights(u), [ROCK, B]); assert.equal(u.planner.p.delivery, null);
});
// Propulsors against an asteroid: a plate takes one, the Cargo Vessel all of them
const ROCK = 'ANNA-OBJ-1', thrusters = (u, n, more = {}) => { const l = Array.from({ length: n }, () => device('propulsor', B, { features: ['cruise', 'stow'], ...more })); u.w.dev.push(...l); u.planner.p.delivery = { star: ROCK, goal: ROCK, home: B, beacon: true, what: 'propulsor', open: { propulsor: n }, fetch: Object.fromEntries(l.map(d => [d.device_code, 'propulsor'])), delivered: {}, carrier: null, borrowed: [], since: u.w.t }; return l; };
test('Cargo Vessel: takes several Propulsors to an asteroid in one flight, a single one goes on a Surge Plate', async () => {
  const u = world({ dev: [cargo()] }); thrusters(u, 4); await u.run(70); assert.deepEqual(flights(u), [ROCK, B]); assert.equal(u.w.dev.filter(d => d.device_type === 'propulsor' && d.location === ROCK).length, 4); assert.deepEqual(plateMoves(u), []); assert.equal(u.planner.p.delivery, null); assert.deepEqual(complaints(u), []);
  const v = world({ dev: [cargo()] }); thrusters(v, 1); await v.run(70); assert.deepEqual(flights(v), []); assert.equal(v.w.dev.filter(d => d.device_type === 'propulsor' && d.location === ROCK).length, 1); assert.equal(v.dev(HAUL).attached_to_device_code, PLATE); assert.deepEqual(complaints(v), []);
});
test('Cargo Vessel: takes over Propulsors while the empty plate is still flying home, but not while it carries one there', async () => {
  const u = world(); thrusters(u, 4); await u.run(5); assert.ok(u.dev(PLATE).travel, 'the plate flies with the first one'); u.w.dev.push(cargo()); await u.run(3); assert.equal(u.planner.p.delivery.carrier, PLATE); assert.deepEqual(flights(u), []);
  for (let i = 0; i < 60 && !(u.dev(PLATE).travel && u.dev(PLATE).travel.destination === B); i++) await u.run(1); await u.run(1); assert.equal(u.planner.p.delivery.carrier, CARGO, 'it does not wait for the plate'); assert.ok(u.dev(PLATE).travel);
  await u.run(80); assert.deepEqual(flights(u), [ROCK, B]); assert.equal(u.w.dev.filter(d => d.device_type === 'propulsor' && d.location === ROCK).length, 4); assert.equal(u.dev(PLATE).location, B); assert.equal(u.dev(HAUL).attached_to_device_code, PLATE); assert.equal(u.planner.p.delivery, null); assert.deepEqual(complaints(u), []);
});
test('Cargo Vessel: with Propulsors it only waits for one that is about to be printed', async () => {
  const s = left => ({ now: T0, printer: [{ code: 'F' }], running: [{ code: 'F', type: 'propulsor', until: T0 + left }], remote: [], devices: [cargo(B), ...[1, 2].map(() => device('propulsor', B, { delivery: ROCK }))] }), p = { pinned: {}, freight: {}, transports: [], delivery: { star: ROCK, goal: ROCK, home: B, beacon: true, what: 'propulsor', open: { propulsor: 3 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: T0 } };
  assert.match(nextDelivery(p, s(2 * 60000)).text, /waits for the Propulsor that is being printed/); assert.match(nextDelivery(p, s(10 * 60000)).text, /^next: take Propulsor \w+ aboard Cargo Vessel/);
});

const bots = (u, o) => u.w.dev.filter(d => d.device_type === 'maintenance_drone' && star(d.location) === o), printed = u => u.w.post.filter(x => x[0] === 'print').map(x => x[1]);
test('auto maintenance: every system gets exactly one, before the Mining Drones, on patrol away from the base', async () => {
  const u = world(), { planner, tell, run } = u; await tell('print 2 mining drones'); assert.match((await tell('auto maintenance on')).text, /^On: Every system with a foothold gets a Maintenance Drone/); await run(1);
  assert.deepEqual(planner.p.prints, ['maintenance_drone', 'maintenance_drone', 'mining_drone', 'mining_drone']); assert.ok(planner.p.log.some(x => /^A Maintenance Drone will go to ANNA$/.test(x.text)));
  await run(450); assert.equal(bots(u, 'HOME').length, 1); assert.equal(bots(u, 'ANNA').length, 1); assert.equal(bots(u, 'ANNA')[0].ami_directive.name, 'patrol'); assert.ok(!bots(u, 'HOME')[0].ami_directive, 'the one at the base stays free for repairs'); assert.deepEqual(printed(u), ['maintenance_drone', 'maintenance_drone', 'mining_drone', 'mining_drone']); assert.equal(planner.p.delivery, null); assert.deepEqual(complaints(u), []);
});
test('auto maintenance: calling the delivery off counts, switching it on again orders anew, and one with nothing to do goes on patrol', async () => {
  const u = world({ dev: [device('maintenance_drone', B)] }), { planner, tell, run } = u; await tell('auto maintenance on'); await run(1); assert.equal(planner.p.delivery.star, 'ANNA'); await tell('cancel delivery to ANNA'); await tell('remove maintenance drone'); await run(20); assert.equal(planner.p.delivery, null, 'not ordered again');
  await tell('auto maintenance on'); await run(1); assert.equal(planner.p.delivery.star, 'ANNA');
  const v = world({ dev: [device('maintenance_drone', B), device('maintenance_drone', 'ANNA-2')] }); await v.tell('auto maintenance on'); await v.run(3); assert.equal(v.planner.p.delivery, null); assert.deepEqual(v.w.post, [['maintenance_drone', 'set_directive', '']]); assert.equal(bots(v, 'ANNA')[0].ami_directive.name, 'patrol');
});
test('Maintenance Drones fly before Mining Drones, within an order and between orders', async () => {
  const u = world({ dev: [device('maintenance_drone', B)] }), { planner, tell, run } = u; await tell('deliver 1 mining drone and 1 maintenance drone to anna'); planner.p.prints = []; u.w.dev.push(device('mining_drone', B, { created_at: iso(u.w.t + 1000) }), device('maintenance_drone', B, { created_at: iso(u.w.t + 2000) })); u.w.t += 5000; await run(5);
  assert.deepEqual(u.w.post.filter(x => x[1] === 'attach').map(x => x[2]), ['maintenance_drone']);
  const d = (t, o) => ({ ...device(t, B), delivery: o }), order = (s, t) => ({ star: s, open: { [t]: 1 }, carrier: null }), p = { delivery: order('X', 'mining_drone'), deliveries: [order('Y', 'survey_drone'), order('Z', 'maintenance_drone')] }, s = { devices: [d('mining_drone', 'X'), d('survey_drone', 'Y'), d('maintenance_drone', 'Z')], remote: [] };
  rotate(p, s); assert.equal(p.delivery.star, 'Z'); rotate(p, s); assert.equal(p.delivery.star, 'Z', 'stays until it is done');
});

test('a Maintenance Drone that “auto maintenance” already put on patrol does not hold up the next order', async () => {
  const u = world(), { planner, tell, run } = u; planner.p.auto = { guard: true }; await tell('deliver 1 maintenance drone and 1 mining drone to anna'); planner.p.prints = ['maintenance_drone', 'maintenance_drone']; await run(130);
  assert.equal(bots(u, 'ANNA')[0].ami_directive.name, 'patrol'); assert.equal(planner.p.delivery.star, 'ANNA', 'its Mining Drone is still missing'); assert.deepEqual(planner.p.delivery.patrol, []);
  planner.p.prints = []; planner.p.deliveries = [{ star: 'BEN', goal: 'BEN-BELT-1', home: B, open: { maintenance_drone: 1 }, delivered: {}, carrier: null, borrowed: [], since: u.w.t }]; u.w.dev.push(device('maintenance_drone', B, { created_at: iso(u.w.t + 1000) })); await run(60);
  assert.equal(bots(u, 'BEN').length, 1); assert.equal(bots(u, 'BEN')[0].ami_directive.name, 'patrol'); assert.equal(planner.p.delivery.star, 'ANNA', 'then it is the turn of the first order again'); assert.equal(planner.p.delivery.open.mining_drone, 1); assert.deepEqual(complaints(u), []);
});

test('a delivery of existing drones leaves the minimum in their system', async () => {
  const u = world({ dev: [1, 2, 3].map(() => device('mining_drone', 'ANNA-BELT-1')) }), { w, planner, tell } = u; planner.p.minimum = { mining_drone: 2 };
  assert.match((await tell('deliver 2 mining drones from anna to home')).text, /picks up Mining Drone \w+ in ANNA .* More are not free there\. Every system keeps at least 2 Mining Drones\./); assert.equal(planner.p.delivery.open.mining_drone, 1);
  await tell('cancel delivery'); w.dev.splice(w.dev.findIndex(d => d.device_type === 'mining_drone'), 1); assert.match((await tell('deliver 2 mining drones from anna to home')).text, /^I find no free Mining Drone in ANNA\. Every system keeps/);
});
test('from: Survey Drones that search or keep a site open come along only after a yes, the latest search first, and stop once the plate is there', async () => {
  const A = 'ANNA-BELT-1', busy = (min, more = {}) => device('survey_drone', A, { status: 'searching', scan: { started_at: iso(T0 - min * 60000), completes_at: iso(T0 + 9e6), target: A }, ...more }), u = world({ dev: [busy(50), busy(5), busy(30), device('survey_drone', A, { status: 'tracking', tracking_site: A + '-SITE-1' }), busy(20)] }), { w, planner, tell, run, on: at } = u, c = w.dev.filter(d => d.location === A).map(d => d.device_code); planner.p.minimum = { survey_drone: 2 };
  const a = await tell('deliver 2 survey drones from ANNA to HOME'); assert.equal(a.question, 'Take them'); assert.equal((await tell('Collect 2 survey drones from ANNA and bring them back to Home')).text, a.text); assert.equal(isFreeText('Collect 2 survey drones from ANNA and bring them back to Home'), false); assert.match(a.text, new RegExp(c[1] + ', Survey Drone ' + c[4] + ' from ANNA to HOME-BELT-1\\. .*2 searches are given up, once the Surge Plate has come for them')); assert.equal(planner.p.delivery, null);
  await tell('deliver 2 survey drones from ANNA to HOME', true); assert.deepEqual(Object.keys(planner.p.delivery.fetch), [c[1], c[4]]); await run(6); assert.equal(w.dev.find(d => d.device_code === c[1]).status, 'searching', 'searches on while the plate is on its way'); await run(200);
  assert.equal(at(B).length, 2); assert.equal(at(A).length, 3); assert.equal(planner.p.delivery, null); assert.deepEqual(complaints(u), []); assert.equal(w.post.filter(x => x[1] === 'deactivate').length, 2);
  assert.match((await tell('deliver 3 survey drones from ANNA to HOME')).text, new RegExp(c[2] + ' from ANNA .* one search is given up')); w.dev.splice(w.dev.findIndex(d => d.device_code === c[2]), 1); assert.match((await tell('deliver 1 survey drone from ANNA to HOME')).text, /^I find no free Survey Drone in ANNA/, 'the minimum stays');
  planner.p.minimum = {}; assert.match((await tell('deliver 2 survey drones from ANNA to HOME')).text, /one search is given up, one open site closes/);
});
test('from: drones a foothold has picked already are not taken', async () => {
  const A = 'ANNA-BELT-1', u = world({ dev: [1, 2, 3, 4, 5, 6].map(() => device('mining_drone', A)) }), { w, planner, tell } = u, c = w.dev.filter(d => d.location === A).map(d => d.device_code); planner.p.minimum = { mining_drone: 2 }; planner.p.foothold = { star: 'CARLA', kit: { mining_drone: 2 }, fetch: [c[0], c[3]], print: {}, visited: [], refused: {}, since: T0 };
  assert.match((await tell('deliver 4 mining drones from ANNA to HOME')).text, /More are not free there/); const l = Object.keys(planner.p.delivery.fetch); assert.equal(l.length, 2); assert.ok(!l.includes(c[0]) && !l.includes(c[3]));
});
test('auto beacons: every populated planet in reach gets exactly one, printed next, the others none', async () => {
  const u = world({ dev: [device('ftl_beacon', 'HOME-2', { status: 'monitoring' })] }), { w, planner, tell, run } = u, beacons = () => w.dev.filter(d => d.device_type === 'ftl_beacon').map(d => d.location).sort();
  planner.p.scans = { 'HOME-1': { t: T0, level: 'microbial' }, 'HOME-2': { t: T0, level: 'intelligent' }, 'ANNA-1': { t: T0, level: 'spacefaring' }, 'ANNA-2': { t: T0, level: 'complex' }, 'CARLA-1': { t: T0, level: 'intelligent' } };
  await tell('print mining drone'); assert.match((await tell('auto beacons on')).text, /^On: Every populated planet in reach/); await run(3); assert.deepEqual(planner.p.prints.filter(x => x === 'ftl_beacon'), [], 'only after a minute without one'); await run(8);
  assert.ok(planner.p.log.some(x => /^An FTL Beacon will go to ANNA-1$/.test(x.text))); await run(250); assert.deepEqual(beacons(), ['ANNA-1', 'HOME-2']); assert.deepEqual(printed(u).filter(x => x === 'ftl_beacon'), ['ftl_beacon']); assert.equal(planner.p.delivery, null); assert.deepEqual(complaints(u), []);
  planner.p.scans['HOME-1'].level = 'intelligent'; await run(150); assert.deepEqual(beacons(), ['ANNA-1', 'HOME-1', 'HOME-2'], 'a planet found later gets one too');
});
test('auto beacons: calling one off counts, a leftover goes along, and all can be ordered at once', async () => {
  const u = world(), { w, planner, tell, run } = u; planner.p.scans = { 'ANNA-1': { t: T0, level: 'spacefaring' } }; await tell('auto beacons on'); await run(9); assert.equal(planner.p.delivery.star, 'ANNA-1'); await tell('cancel delivery to ANNA-1'); await tell('remove ftl beacon'); const n = printed(u).length; await run(60); assert.equal(planner.p.delivery, null); assert.equal(planner.p.log.filter(x => /^An FTL Beacon will go/.test(x.text)).length, 1, 'not ordered again'); assert.equal(printed(u).length, n);
  const ask = 'Send FTL Beacons to all populated planets'; assert.equal(isFreeText(ask), false); w.dev = w.dev.filter(d => d.device_type !== 'ftl_beacon'); w.dev.push(device('ftl_beacon', B)); planner.p.scans['CARLA-1'] = { t: T0, level: 'intelligent' }; const before = printed(u).length, a = await tell(ask); assert.match(a.text, /takes it to ANNA-1 before any other delivery/); assert.match(a.text, /Out of reach until you have a foothold there: CARLA-1\./); assert.deepEqual(planner.p.prints, []); assert.deepEqual(planner.p.noBeacon, []);
  const relays = [device('ftl_relay', 'ANNA-2-L4', { status: 'relaying' })], sp = { d: { responses: {} } }, p = { scans: { 'ANNA-1': { level: 'spacefaring' } } }; assert.deepEqual(beaconless(p, { present: false, devices: [], remote: relays }, sp), ['ANNA-1'], 'also while the vessel flies'); assert.deepEqual(beaconless(p, { present: true, devices: [], remote: relays }, sp), [], 'a relay without a link does not count');
  await run(90); assert.equal(printed(u).length, before); assert.deepEqual(w.dev.filter(d => d.device_type === 'ftl_beacon').map(d => d.location), ['ANNA-1']); assert.match((await tell(ask)).text, /^Every populated planet in reach has an FTL Beacon or gets one already\. Out of reach/); assert.match((await world().tell(ask)).text, /No populated planet is known yet/);
});
test('auto mining drones: a foothold without one gets a spare one, otherwise a new one, and never two', async () => {
  const miners = (u, s) => u.w.dev.filter(d => d.device_type === 'mining_drone' && star(d.location) === s).length, l = n => Array.from({ length: n }, () => device('mining_drone', B));
  const u = world({ dev: l(3) }); u.planner.p.minimum = { mining_drone: 2 }; assert.match((await u.tell('auto mining drones on')).text, /^On: Every system with a foothold always has at least one Mining Drone/); await u.run(3); assert.equal(u.planner.p.delivery, null, 'only after a minute without one'); await u.run(120); assert.equal(miners(u, 'ANNA'), 1); assert.equal(miners(u, 'HOME'), 2); assert.deepEqual(printed(u), []); assert.equal(u.planner.p.delivery, null); assert.ok(u.planner.p.log.some(x => /^A Mining Drone will go to ANNA, \w{8} from HOME$/.test(x.text)));
  const v = world({ dev: l(2) }); v.planner.p.minimum = { mining_drone: 2 }; await v.tell('auto mining drones on'); await v.run(200); assert.equal(miners(v, 'ANNA'), 1); assert.equal(miners(v, 'HOME'), 2); assert.deepEqual(printed(v), ['mining_drone']); assert.deepEqual(complaints(v), []);
  const x = world({ dev: l(1) }); await x.tell('auto mining drones on'); await x.run(9); assert.equal(x.planner.p.delivery.star, 'ANNA'); await x.tell('cancel delivery to ANNA'); await x.tell('remove mining drone'); await x.run(30); assert.equal(x.planner.p.delivery, null, 'called off stays off'); await x.tell('auto mining drones on'); await x.run(9); assert.equal(x.planner.p.delivery.star, 'ANNA');
  const z = world({ dev: l(1) }); await z.tell('auto mining drones on'); await z.run(200); assert.equal(miners(z, 'HOME'), 1, 'the last one stays'); assert.equal(miners(z, 'ANNA'), 1); assert.deepEqual(printed(z), ['mining_drone']);
  const y = world({ dev: l(1) }); y.planner.p.minimum = { mining_drone: 0 }; await y.tell('auto mining drones on'); await y.run(30); assert.equal(y.planner.p.delivery, null, 'the user wants none');
});
// Several deliveries at once (the user's wish since 2027-01-01)
const P2 = 'C2C2C2C2', P3 = 'C3C3C3C3', plateAt = (c, place = B, more = {}) => device('surge_plate', place, { device_code: c, features: ['surge', 'cruise', 'attach'], attach_capacity: 1, ...more }), LINKS = ['CARLA', 'BEN'].map(x => device('ftl_relay', x + '-2-L4', { status: 'relaying' }));
const placed = (u, t, o) => u.w.dev.filter(d => d.device_type === t && star(d.location) === o).length, flying = u => u.w.dev.filter(d => d.travel && /^surge|cargo_vessel/.test(d.device_type) && u.w.dev.some(x => x.attached_to_device_code === d.device_code || x.stowed_in_device_code === d.device_code)).map(d => star(d.travel.destination)).sort();
const ordered = async (u, ...stars) => { for (const x of stars) await u.tell('deliver 1 survey drone to ' + x); u.planner.p.prints = []; for (const _ of stars) u.w.dev.push(device('survey_drone', B, { created_at: iso(u.w.t + 1000) })); u.w.t += 5000; };
test('several deliveries fly at the same time, each with a carrier of its own', async () => {
  const u = world({ dev: [plateAt(P2), plateAt(P3), ...LINKS] }), { planner, run, dev } = u; await ordered(u, 'ANNA', 'CARLA', 'BEN'); let most = []; for (let i = 0; i < 40; i++) { await run(1); if (flying(u).length > most.length) most = flying(u); const c = [planner.p.delivery, ...planner.p.deliveries].filter(Boolean).map(a => a.carrier).filter(Boolean); assert.equal(new Set(c).size, c.length, 'no carrier twice'); }
  assert.deepEqual(most, ['ANNA', 'BEN', 'CARLA']); await run(60); for (const x of ['ANNA', 'CARLA', 'BEN']) assert.equal(placed(u, 'survey_drone', x), 1, x); assert.equal(planner.p.delivery, null); assert.deepEqual(planner.p.deliveries, []); for (const c of [PLATE, P2, P3]) assert.equal(dev(c).location, B, c + ' is home again'); assert.ok(dev(HAUL).attached_to_device_code); assert.deepEqual(complaints(u), []);
});
test('a free plate that stands elsewhere is called, each only by one delivery, and a Cargo Vessel takes one of them', async () => {
  const u = world({ plate: 0, dev: [plateAt(P2, 'BEN-2'), plateAt(P3, 'CARLA-2'), ...LINKS] }), { planner, run, dev } = u; await ordered(u, 'ANNA', 'CARLA', 'BEN'); await run(3); assert.deepEqual([P2, P3].map(c => dev(c).travel.destination), [B, B]); assert.equal(new Set([planner.p.delivery, ...planner.p.deliveries].map(a => a.carrier)).size, 3, 'one still has none');
  u.w.dev.push(cargo()); await run(5); assert.deepEqual(flights(u), ['BEN-BELT-1']); await run(150); for (const x of ['ANNA', 'CARLA', 'BEN']) assert.equal(placed(u, 'survey_drone', x), 1, x); assert.equal(planner.p.delivery, null); assert.deepEqual(planner.p.deliveries, []); assert.deepEqual(complaints(u), []);
});
test('only one delivery at a time takes a plate from its transporter, the others wait for a free one', async () => {
  const H2 = 'D2D2D2D2', u = world({ dev: [plateAt(P2), device('transport_hauler', B, { device_code: H2, features: ['cruise', 'transport'], cargo_capacity: 80, cargo_used: 0, attached_to_device_code: P2 }), ...LINKS] }), { planner, run, dev } = u; await ordered(u, 'ANNA', 'CARLA');
  await run(6); assert.equal(flying(u).length, 1); assert.equal([HAUL, H2].filter(c => dev(c).attached_to_device_code).length, 1, 'one hauler keeps its plate'); assert.match((await planner.snapshot()).deliveries[1].text, /waits for a free Surge Plate, 1 Survey Drone to go/);
  await run(130); assert.equal(placed(u, 'survey_drone', 'ANNA') + placed(u, 'survey_drone', 'CARLA'), 2); assert.ok(dev(HAUL).attached_to_device_code && dev(H2).attached_to_device_code); assert.deepEqual(complaints(u), []);
});
test('with one free plate the asteroid that hits first gets it, then beacons, then drones', async () => {
  const order = (goal, t, more = {}) => ({ star: goal, goal, home: B, beacon: true, open: { [t]: 1 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: 0, ...more }), u = world({ plate: 0, dev: [device('surge_plate', null, { device_code: PLATE, features: ['surge', 'cruise', 'attach'], attach_capacity: 1, status: 'travelling', travel: { destination: 'ANNA-1', arrives_at: iso(T0 + 9e6) } }), device('survey_drone', null, { attached_to_device_code: PLATE, status: 'travelling' }), plateAt(P2)] }), { planner, run } = u;
  for (const t of ['ftl_beacon', 'propulsor', 'propulsor', 'survey_drone']) u.w.dev.push(device(t, B)); const p = planner.p; p.delivery = order('ANNA-1', 'survey_drone', { carrier: PLATE }); p.deliveries = [order('BEN-1', 'ftl_beacon'), order('CARLA-OBJ-1', 'propulsor', { what: 'propulsor', until: T0 + 9e7 }), order('BEN-OBJ-1', 'propulsor', { what: 'propulsor', until: T0 + 6e7 })];
  await run(4); assert.deepEqual(flying(u), ['ANNA', 'BEN']); assert.equal(p.deliveries.find(a => a.carrier).star, 'BEN-OBJ-1'); await run(150); const done = u.w.post.filter(x => x[1] === 'travel' && x[2] !== B).map(x => x[2]); assert.deepEqual(done, ['BEN-OBJ-1', 'CARLA-OBJ-1', 'BEN-1']); assert.deepEqual(complaints(u), []);
});
test('what one delivery can’t do does not hold up the others, and steering or calling off one leaves them alone', async () => {
  const u = world({ dev: [plateAt(P2), plateAt(P3), ...LINKS] }), { planner, tell, run, sp, dev } = u, post = sp.source.post; await ordered(u, 'ANNA', 'CARLA', 'BEN'); sp.source.post = (x, b) => x === '/devices/' + P2 && b.command === 'travel' ? Promise.reject(Object.assign(new Error('Not now'), { status: 400 })) : post(x, b);
  await run(8); assert.equal(flying(u).length, 2, 'two fly, one is refused'); assert.match(complaints(u).join(), /The delivery to \w+ had a problem .*Not now/); sp.source.post = post; await run(8); assert.equal(flying(u).length, 3);
  const [a, b] = planner.p.deliveries, c = a.carrier; planner.manual('/devices/' + b.carrier, { command: 'travel', destination: B }); assert.deepEqual(planner.p.deliveries, [a]); assert.ok(planner.p.delivery, 'the others go on'); assert.match((await tell('cancel delivery to ' + a.star)).text, new RegExp('delivery to ' + a.star + ' is called off. What is on the way still arrives')); await run(80); assert.equal(placed(u, 'survey_drone', a.star), 1); assert.equal(planner.p.delivery, null); assert.deepEqual(planner.p.deliveries, []); assert.equal(dev(c).location, B, 'its plate is home again');
});
test('a delivery that waits for its next print gives its free plate back', async () => {
  const u = world({ dev: [plateAt(P2), plateAt(P3), ...LINKS] }), { planner, tell, run, dev } = u; await ordered(u, 'ANNA', 'CARLA', 'BEN'); await run(5); const a = planner.p.deliveries[0], c = a.carrier; assert.ok(c); a.open.survey_drone = 2; await run(70);
  assert.equal(a.open.survey_drone, 1); assert.equal(dev(c).location, B); assert.ok([planner.p.delivery, ...planner.p.deliveries].filter(Boolean).every(x => !x.carrier || x === planner.p.delivery)); assert.match((await tell('deliveries')).text, /waits until the next drone is printed, 1 Survey Drone to go/);
});
test('what is between the stars counts for its delivery: nothing is taken from another one, and nothing is printed twice', () => {
  const far = { location: null, in_control_range: false, travel: { destination: Z }, attached_to_device_code: P2 }, drone = (c, more = {}) => ({ ...device('maintenance_drone', B), device_code: c, ...more }), order = (x, more = {}) => ({ star: x, goal: x + '-BELT-1', home: B, open: { maintenance_drone: 1 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: 0, ...more });
  const p = { delivery: order('ANNA', { carrier: P2 }), deliveries: [order('BEN')], pinned: {}, repairs: [], prints: [] }, flies = drone('F1', far), here = drone('F2'); assert.deepEqual([...assignedDevices(p, [flies, here])], [['F2', 'BEN']]);
  const s = { devices: [{ ...here, delivery: 'BEN' }], remote: [flies] }; assert.equal(owed(p, everyDevice(s), 'maintenance_drone'), 0); assert.equal(owed(p, s.devices, 'maintenance_drone'), 1, 'only all devices tell the truth');
});
test('a worn plate that waits for its repair is nobody’s carrier until then', () => {
  const p = { place: B, delivery: null, deliveries: ['ANNA', 'BEN'].map(x => ({ star: x, goal: x + '-BELT-1', home: B, open: { survey_drone: 1 }, fetch: {}, delivered: {}, carrier: null, borrowed: [], since: 0 })), pinned: {}, repairs: [], freight: {}, prints: [] }, s = { now: 0, running: [], printer: [], remote: [], devices: [plateAt(P2, B, { worn: true, status: 'waits for repair' }), { ...device('survey_drone', B), delivery: 'ANNA' }, { ...device('survey_drone', B), delivery: 'BEN' }] };
  for (const a of p.deliveries) { const n = nextDelivery(p, s, a); assert.equal(n.text, 'waits for a free Surge Plate, 1 Survey Drone to go'); assert.equal(n.carrier, undefined); } Object.assign(s.devices[0], { worn: false, status: 'idle' }); assert.equal(nextDelivery(p, s, p.deliveries[0]).carrier, P2);
});
