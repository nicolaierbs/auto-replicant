// A second vessel flies the footholds, so that the first stays free. The world is strict: a replicant only reaches what a relay links or what is where it is, and a load without a target goes into the vessel of the owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';

const ONE = 'AAAAAAAA', TWO = 'BBBB0002', SHIP = { [ONE]: '5A000001', [TWO]: '5A000002' }, AF = 'AF000001', B = 'HOME-BELT-1', Z = 'BERTA', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
const POS = { HOME: 0, BERTA: 7, DORA: 9, FAR: 900 }, COST = { ftl_relay: [800, 120], survey_drone: [300, 30], mining_drone: [600, 50], maintenance_drone: [500, 80] };
function world({ dev = [], shared = true, two = B } = {}) {
  let nr = 0; const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], refused: null, stars: [], scanned: new Set(['HOME', 'BERTA']), conductive: 5000, shared, unit: { [ONE]: { name: 'T-1', place: B, flight: null }, [TWO]: { name: 'T-2', place: two, flight: null } } };
  const device = (device_type, location, more = {}) => ({ device_code: (0xC0000000 + ++nr).toString(16).toUpperCase(), device_type, status: device_type === 'ftl_relay' ? 'inactive' : 'idle', location, stowed_in_device_code: null, attached_to_device_code: null, controller_device_code: null, operational_capacity: 100, replicant_code: ONE, features: [], created_at: iso(w.t - 9e8), ...more });
  w.dev = [...[ONE, TWO].map(c => device('heaven_vessel', B, { device_code: SHIP[c], stow_capacity: 10, features: ['print', 'cradle', 'surge'] })), device('ftl_relay', 'HOME-2-L4', { status: 'relaying' }), device('autofactory', B, { device_code: AF, features: ['print'], print_queue: [] }), ...dev.map(x => device(...x))];
  const byShip = c => Object.keys(SHIP).find(k => SHIP[k] === c), pos = d => byShip(d.device_code) ? w.unit[byShip(d.device_code)].flight ? null : w.unit[byShip(d.device_code)].place : d.stowed_in_device_code ? pos(w.dev.find(x => x.device_code === d.stowed_in_device_code)) : d.location;
  const linked = s => s && w.dev.some(d => d.status === 'relaying' && star(d.location) === s), reach = d => { const s = star(pos(d)), u = w.unit[d.replicant_code]; return !!s && (linked(s) || (!u.flight && star(u.place) === s)); };
  const sys = n => ({ system_scanned: w.scanned.has(n), star: { designation: n, position: { x: POS[n], y: 0, z: 0 } }, entry_point: n + '-2-L4', ...(w.scanned.has(n) ? { planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })) } : {}), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'low' } }] }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: w.shared ? 'shared' : 'individual', replicants: Object.keys(w.unit).map(c => ({ replicant_code: c, current_star: star(w.unit[c].place) })) };
    if (p === '/blueprints') return { blueprints: Object.entries(COST).map(([device_type, [print_time, conductive]]) => ({ device_type, print_time, resources: { conductive } })) };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { conductive: w.conductive } }] }; if (p === '/tutorials') return { tutorials: [] };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: [] };
    const who = Object.keys(w.unit).find(c => p.includes(c)), u = w.unit[who];
    if (p.includes('/stars')) return { replicant_position: { x: POS[star(u.place)], y: 0, z: 0 }, stars: ['HOME', ...w.stars].map(n => ({ designation: n, position: { x: POS[n], y: 0, z: 0 }, explored: w.scanned.has(n), distance_from_replicant: Math.abs(POS[n] - POS[star(u.place)]) })) };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.filter(d => d.replicant_code === who).map(d => ({ ...d, location: d.stowed_in_device_code ? null : pos(d), in_control_range: reach(d), stow_used: w.dev.filter(x => x.stowed_in_device_code === d.device_code).length }))) };
    return { name: u.name, location: u.flight ? null : u.place, travel: u.flight, hosted_device_code: SHIP[who], printing: null, print_queue: [] };
  };
  const post = async (p, b) => {
    const [, kind, c, what] = p.split('/'), d = kind === 'devices' ? w.dev.find(x => x.device_code === c) : null, u = w.unit[c]; if (w.refused && w.refused(b, d)) throw Object.assign(new Error('refused'), { status: 400 });
    if (b.dry_run) return { total_time_seconds: 60 }; w.post.push([u ? u.name : d.device_type, b.command || (what === 'travel' ? b.destination : what), b.target || ''].join(' ').trim());
    if (what === 'travel') { assert.ok(!u.flight, 'flying already'); u.flight = { destination: b.destination, arrives_at: iso(w.t + 30000) }; } if (what === 'scan') { w.scanned.add(star(u.place)); return sys(star(u.place)); }
    if (!d) return {}; assert.ok(reach(d), 'out of range: ' + d.device_type + ' ' + b.command);
    if (b.command === 'enqueue_print') { d.printing = { device_type: b.device_type, started_at: iso(w.t), completes_at: iso(w.t + COST[b.device_type][0] * 1000) }; w.conductive -= COST[b.device_type][1]; }
    if (b.command === 'change_owner') { assert.ok(!d.stowed_in_device_code); d.replicant_code = b.target; }
    if (b.command === 'stow') { const into = b.target || SHIP[d.replicant_code], pilot = byShip(into); assert.ok(d.replicant_code === pilot || w.shared, 'not shared'); assert.equal(d.location, w.unit[pilot].place, 'the vessel is elsewhere'); assert.ok(!w.unit[pilot].flight); Object.assign(d, { stowed_in_device_code: into, location: null, status: 'stowed' }); }
    if (b.command === 'deploy') Object.assign(d, { location: pos(d), stowed_in_device_code: null, status: d.device_type === 'ftl_relay' ? 'inactive' : 'idle' });
    if (b.command === 'activate') d.status = 'relaying'; if (b.command === 'set_directive') Object.assign(d, { status: 'coordinating', ami_directive: { name: b.directive } });
    if (b.command === 'search') Object.assign(d, { status: 'searching', search: { completes_at: iso(w.t + 6e7) } });
    return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'pilots-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; planner.p.minimum = {}; Object.assign(planner.p, { on: true, place: B, replicant: ONE });
  const old = () => { for (const [k, a] of Object.entries(sp.d.responses)) if (!/^\/locations\/[^/-]+$/.test(k) || !w.scanned.has(k.slice(11))) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) { w.t += 10000; for (const u of Object.values(w.unit)) if (u.flight && Date.parse(u.flight.arrives_at) <= w.t) { u.place = u.flight.destination.includes('-') ? u.flight.destination : u.flight.destination + '-2-L4'; u.flight = null; } for (const d of w.dev.slice()) if (d.printing && Date.parse(d.printing.completes_at) <= w.t) { w.dev.push(device(d.printing.device_type, B, { created_at: iso(w.t) })); d.printing = null; } old(); await planner.tick(); } };
  const flights = n => w.post.filter(x => x.startsWith(n + ' ') && !/ (scan|print)$/.test(x)).map(x => x.slice(n.length + 1)), there = s => w.dev.filter(d => star(d.location) === s && !/vessel/.test(d.device_type)).map(d => d.device_type + ' ' + d.replicant_code).sort(), trail = () => { planner.p.trail = { home: B, since: 1, started: 1, logs: [], next: 'FAR', choice: null, open: [], ended: null, over: false, finished: null }; Object.assign(w.unit[ONE], { flight: { destination: 'FAR', arrives_at: iso(w.t + 9e8) } }); };
  return { w, sp, planner, tell, run, flights, there, trail, know: async (...l) => { for (const n of l) await sp.get('/locations/' + n); } };
}
const KIT = [['ftl_relay', B], ['survey_drone', B], ['survey_drone', B], ['mining_drone', B], ['maintenance_drone', B]], OWN = t => t + ' ' + TWO;

test('a foothold goes to the second vessel, also while the first is far away, and the devices change owner before they come aboard', async () => {
  const u = world({ dev: KIT }), { w, planner, tell, run, flights, there, trail, know } = u; trail(); await know(Z); planner.p.trail.next = 'FAR';
  const a = await tell('foothold BERTA with 2 survey drones and 1 mining drone'); assert.equal(a.question, 'Set it up'); assert.match(a.text, /^T-2’s vessel takes 1 FTL Relay, 2 Survey Drones, 1 Maintenance Drone, 1 Mining Drone to BERTA/); await tell('foothold BERTA with 2 survey drones and 1 mining drone', true); assert.equal(planner.p.foothold.who, TWO);
  await run(2); assert.match((await tell('plan')).text, /Foothold at BERTA, set up by T-2: /); assert.equal((await planner.snapshot()).foothold.by, 'T-2'); await run(120);
  assert.deepEqual(flights('T-1'), [], 'the first vessel stays out of it'); assert.deepEqual(flights('T-2'), ['BERTA-2-L4', 'BERTA-BELT-1', B]); assert.equal(planner.p.foothold, null); assert.equal(w.unit[TWO].place, B); assert.deepEqual(there(Z), ['ftl_relay', 'maintenance_drone', 'mining_drone', 'survey_drone', 'survey_drone'].map(OWN));
  const load = w.post.filter(x => / stow| change_owner/.test(x)); assert.equal(load.filter(x => x.endsWith('change_owner ' + TWO)).length, 5); assert.equal(load.filter(x => x.endsWith('stow ' + SHIP[TWO])).length, 5); assert.ok(planner.p.log.some(x => /T-2’s vessel flies to BERTA-2-L4/.test(x.text)));
});
test('the automation goes on while the first vessel follows the trail, and the first is not kept from anything', async () => {
  const u = world(), { w, planner, tell, run, flights, there, trail, know } = u; planner.p.minimum = { survey_drone: 2, mining_drone: 2 }; await know(Z); trail(); w.unit[ONE].place = 'FAR-2-L4'; w.stars = ['DORA']; await tell('auto footholds on'); await run(1); assert.deepEqual([planner.p.foothold.star, planner.p.foothold.who], [Z, TWO]); await run(1500);
  assert.deepEqual(flights('T-1'), []); assert.equal(there(Z).filter(x => /mining/.test(x)).length, 2); assert.equal(there('DORA').filter(x => /mining/.test(x)).length, 2, 'T-2 scouted it and went on there'); assert.ok(w.post.includes('T-2 scan')); assert.equal(planner.p.foothold, null); assert.match((await planner.snapshot()).nextFoothold, /^waits for new stars/);
});
test('orders of the first vessel do not wait for the second, and steering one leaves the other alone', async () => {
  const u = world({ dev: KIT.slice(1) }), { w, planner, tell, run, flights, know } = u, p = planner.p; await know(Z); await tell('foothold BERTA', true); assert.equal(p.foothold.who, TWO); await run(1); p.trail = { home: B, since: 1, started: null, logs: [{ star: 'HOME', code: 'X', text: 'NEXT LOG ▸ DORA system', t: 1 }], next: 'DORA', choice: null, open: [], ended: null, over: false, finished: null };
  await run(1); assert.deepEqual(flights('T-1'), ['DORA'], 'the trail starts'); assert.ok(p.foothold); await run(5); await tell('travel to HOME-2', true); assert.ok(p.trail.finished); assert.equal((p.foothold || {}).who, TWO); planner.manual('/replicants/' + ONE + '/travel', { destination: B }); assert.ok(p.foothold);
  await tell('T-2: travel to HOME-1', true); assert.equal(p.foothold, null, 'its own pilot is steered by hand'); assert.match(p.log.map(x => x.text).join('\n'), /The foothold at BERTA is called off, because you steer its vessel yourself/);
});
test('the user can name the pilot, and without shared devices only the vessel of the plan flies', async () => {
  const u = world({ dev: KIT }), { w, planner, tell, run, flights, there, know } = u; await know(Z); assert.equal(isFreeText('T-1: foothold BERTA with 2 survey drones and 1 mining drone'), false); assert.equal(isFreeText('T-1: why does your vessel not fly to BERTA right now'), true); assert.match((await tell('T-1: foothold BERTA with 2 survey drones and 1 mining drone')).text, /^Your vessel takes/); await tell('T-1: foothold BERTA with 2 survey drones and 1 mining drone', true); assert.equal(planner.p.foothold.who, undefined); await run(120); assert.deepEqual(flights('T-2'), []); assert.equal(there(Z).length, 5); assert.ok(w.post.includes('ftl_relay stow'), 'its own devices need no target'); assert.ok(!w.post.some(x => /change_owner/.test(x)));
  const v = world({ dev: KIT, shared: false }); await v.know(Z); assert.match((await v.tell('T-2: foothold BERTA')).text, /T-2 may not use the devices of T-1\. Type “share devices” first/); assert.match((await v.tell('foothold BERTA')).text, /^Your vessel takes/); await v.tell('auto footholds on'); await v.run(1); assert.equal(v.planner.p.foothold.who, undefined);
});
test('a named pilot also counts for a foothold that waits its turn', async () => {
  const u = world({ dev: KIT }), { w, planner, tell, run, know } = u; w.scanned.add('DORA'); await know(Z, 'DORA'); await tell('foothold BERTA with 2 survey drones and 1 mining drone', true); await tell('T-2: foothold DORA with 1 survey drone and 1 mining drone', true); assert.equal(planner.p.footholdQueue[0].who, TWO); let n = 0; while ((planner.p.foothold || {}).star !== 'DORA' && n++ < 200) await run(1); assert.equal(planner.p.foothold.who, TWO, 'the first vessel is free earlier, but it was not named'); assert.equal(w.unit[TWO].place, B);
});
test('if a device can’t change owner, it still comes aboard the right vessel', async () => {
  const u = world({ dev: KIT }), { w, planner, tell, run, flights, know } = u; w.refused = b => b.command === 'change_owner'; await know(Z); await tell('foothold BERTA with 2 survey drones and 1 mining drone', true); await run(90); assert.ok(w.post.filter(x => x.endsWith('stow ' + SHIP[TWO])).length >= 5, 'each once, with the target'); assert.equal(flights('T-2')[0], 'BERTA-2-L4'); assert.ok(planner.p.on);
});
test('the first vessel takes over if the second is elsewhere, and a tour of the second keeps nobody waiting', async () => {
  const u = world({ dev: KIT, two: 'FAR-2-L4' }), { w, planner, tell, run, know } = u; await know(Z); await tell('auto footholds on'); await run(1); assert.equal(planner.p.foothold.who, undefined);
  const v = world({ dev: KIT }); v.w.stars = ['DORA']; await v.know('HOME'); await v.tell('scout DORA', true); assert.equal(v.planner.p.scouting.who, TWO); assert.match((await v.planner.snapshot()).scouting, /^T-2 flies, /); await v.run(1); assert.deepEqual(v.flights('T-2'), ['DORA']); await v.know(Z); await v.tell('foothold BERTA', true); assert.equal(v.planner.p.foothold.who, undefined, 'the first is free'); await v.run(20); assert.deepEqual(v.flights('T-2'), ['DORA', B]); assert.equal(v.planner.p.scouting, null); assert.ok(v.w.scanned.has('DORA'));
  assert.match((await v.tell('stay')).text, /^Your vessel stays here/); await tell('foothold BERTA', true);
});
