// Two replicants on one account: T-1 with the vessel, T-2 as a clone in a System Hub
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, summaryText } from '../store.js';
import { Planner, distribute } from '../planner.js';
import { runCommand, describe } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { needsConsent } from '../control.js';
import * as M from '../dashboard/model.js';
import { waitsFor } from '../replicate.js';
import { withWhole } from './stand-in/whole.js';

const S = 'TESTA', B = S + '-BELT-1', L5 = S + '-2-L5', A = 'AAAA0001', K = 'BBBB0002', SHIP = '5A1B0001', HUB = '5B0B0001', D1 = 'D0000001', D2 = 'D0000002', D3 = 'D0000003', BOT = 'F0000001';
function world({ clone = true } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], place: B, hubPlace: L5, account: 'individual', free: 'private', supplies: { structural: 500, conductive: 20, carbon: 200, volatiles: 5 }, sites: { [B + '-SITE-1']: { structural: 100, conductive: 100, carbon: 100, volatiles: 100 } } };
  const d = (device_code, device_type, replicant_code, x = {}) => ({ device_code, device_type, replicant_code, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x });
  w.dev = [d(SHIP, 'heaven_vessel', A, { features: ['print', 'cruise', 'surge', 'cradle'] }), d(D1, 'mining_drone', A), d(D2, 'mining_drone', A), ...(clone ? [d(HUB, 'system_hub', A, { features: ['cruise', 'cradle', 'relay'], location: L5, status: 'active' }), d(D3, 'mining_drone', K)] : [])];
  const sys = { system_scanned: true, star: { designation: S }, planets: [{ designation: S + '-2', type: 'ocean', orbital_distance_au: 1, scanned: true, moon_count: 0 }], asteroid_belt: { belts: [{ designation: B, resources: { structural: 'high', conductive: 'moderate', silicates: 'high', carbon: 'moderate', volatiles: 'moderate', rares: 'low' } }] } };
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: w.account, replicants: [...(clone ? [{ replicant_code: K, current_star: S }] : []), { replicant_code: A, current_star: M.starOf(w.place) }] }; // the clone comes first on purpose
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100, conductive: 10 } }, { device_type: 'system_hub', print_time: 57600, resources: { structural: 3000, conductive: 1500, carbon: 600, volatiles: 400 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { ...w.supplies } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return structuredClone(sys);
    if (p === '/locations/' + B) return { resource_sites: Object.entries(w.sites).map(([designation, x]) => ({ designation, resources_remaining_pct: { ...x } })) };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.filter(x => p.includes('replicant_code=' + x.replicant_code))) };
    if (p === '/replicants/' + A) return { name: 'T-1', location: w.place, hosted_device_code: SHIP, printing: null, print_queue: [], cohort_permission: w.free };
    if (p === '/replicants/' + K) return { name: 'T-2', location: w.hubPlace, hosted_device_code: HUB, cohort_permission: w.free };
    throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    w.post.push([p, b]); if (b.dry_run) return { total_time_seconds: 60 }; const g = w.dev.find(q => p === '/devices/' + q.device_code); if (!g) return {};
    if (b.command === 'change_owner') { if (w.strict === g.device_code) throw new Error('Device is busy'); g.replicant_code = b.target; }
    if (b.command === 'start_mining' || b.command === 'retarget') { g.mining = { resource_type: b.resource_type }; g.status = 'mining'; } if (b.command === 'deactivate') { g.mining = null; g.status = 'idle'; } return {};
  };
  const sp = new Store({ get: withWhole(get), post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'clone-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); return { w, sp, planner, tell: (t, ok) => runCommand(t, { sp, planner, ok }), advance: async (ms = 80000) => { w.t += ms; for (const a of Object.values(sp.d.responses)) a.t = 0; await planner.tick(); } };
}
const moves = (w, c) => w.post.filter(([p]) => p === '/devices/' + c).map(([, b]) => b);

test('The plan stays with the first replicant, even if the clone comes first in the account', async () => {
  const { w, planner, sp } = world({ clone: false }); await planner.state(); assert.equal(planner.p.replicant, A);
  const along = world(); along.planner.p.replicant = A; await along.tell('print mining drone'); await along.advance();
  assert.deepEqual(along.w.post.find(([p]) => /print$/.test(p)), ['/replicants/' + A + '/print', { device_type: 'mining_drone' }]); assert.equal(w.post.length, 0); assert.ok(sp);
});
test('Devices of both replicants work for the same plan, the most important first', async () => {
  const { w, planner, tell, advance } = world(); planner.p.replicant = A; await tell('print system hub'); await advance();
  assert.deepEqual([D1, D2, D3].map(c => moves(w, c)[0].resource_type), ['volatiles', 'volatiles', 'volatiles'], 'this is the lowest in stock');
  const b = await planner.snapshot(); assert.deepEqual(b.replicants.map(r => [r.name, r.plan, r.devices]), [['T-1', true, 4], ['T-2', false, 1]]); assert.equal(b.devices.filter(d => d.code === HUB).length, 1, 'the hub is there only once');
  assert.equal(b.devices.find(d => d.code === D3).from, 'T-2'); assert.equal(b.devices.find(d => d.code === HUB).inhabited, 'T-2');
});
test('If the vessel leaves, the clone keeps things running, but only with devices in range', async () => {
  const { w, planner, tell, advance } = world(); planner.p.replicant = A; await tell('print system hub'); w.place = 'OTHER-1'; w.dev.find(d => d.device_code === D1).in_control_range = false; await advance();
  assert.equal(moves(w, D1).length, 0); assert.equal(moves(w, D2).length, 1); assert.equal(moves(w, D3).length, 1); assert.equal(planner.p.failures, 0);
  assert.equal((await planner.snapshot()).devices.find(d => d.code === D1).now.text.replace(/^.*, /, ''), 'out of control range'); assert.match((await tell('mine carbon with ' + D1)).text, /out of control range/);
  const without = world({ clone: false }); await without.tell('print system hub'); without.w.place = 'OTHER-1'; for (const d of without.w.dev) d.in_control_range = false; await without.advance(); assert.equal(without.w.post.length, 0, 'without a relay nothing can be reached');
  for (const d of without.w.dev) d.in_control_range = true; await without.advance(); assert.ok(without.w.post.length > 0, 'a relay keeps the base in range');
});
test('A clone without devices of its own gets no invented vessel, and its hub has no printer', async () => {
  const { w, sp } = world(); w.dev = w.dev.filter(d => d.device_code !== D3); const L = await sp.situation(), k = L.units.find(e => e.code === K), text = summaryText(L, sp);
  assert.deepEqual([k.devices, k.host.device_type, k.isPrinting], [[], 'system_hub', false]); assert.match(text, /T-2 \(BBBB0002\)[\s\S]*lives in System Hub 5B0B0001, no printer/); assert.equal(M.isPrinting(null), true); assert.equal(M.isPrinting({ device_type: 'matrix_container', features: ['cradle'] }), false);
});
test('Repair only what the Maintenance Drone may', async () => {
  const { w, planner, tell, advance } = world(); planner.p.replicant = A; w.dev.push({ ...w.dev[1], device_code: BOT, device_type: 'maintenance_drone' }); for (const c of [D1, D3]) w.dev.find(d => d.device_code === c).operational_capacity = 80;
  assert.match((await tell('repair ' + D3)).text, /belongs to T-2/); planner.p.on = true; planner.p.place = B; await advance(); assert.deepEqual(moves(w, BOT), [{ command: 'repair', target: D1 }]); assert.deepEqual(planner.p.repairs, []);
  for (const x of [{ account: 'shared' }, { free: 'public' }]) { const e = world(); e.planner.p.replicant = A; Object.assign(e.w, x); e.w.dev.push({ ...e.w.dev[1], device_code: BOT, device_type: 'maintenance_drone' }); e.w.dev.find(d => d.device_code === D3).operational_capacity = 80; await e.tell('repair ' + D3); await e.advance(); assert.deepEqual(moves(e.w, BOT), [{ command: 'repair', target: D3 }]); }
});
test('Calling replicants by name', async () => {
  const { w, planner, tell } = world(); planner.p.replicant = A; const all = (await planner.state()).all;
  for (const t of ['T-2: travel to planet 2', 'travel T-2 to planet 2', 'travel to planet 2 with t-2', K + ' travel to planet 2']) { const n = describe(t, all); assert.deepEqual([n.who.code, n.rest], [K, 'travel to planet 2'], t); }
  assert.equal(describe('mine carbon with ' + D1, all).who, null); assert.equal(describe('travel to TT-2', all).who, null);
  assert.match((await tell('replicants')).text, /T-1 \(AAAA0001\): at TESTA-BELT-1, lives in HEAVEN Vessel.*\nT-2 \(BBBB0002\): at TESTA-2-L5, lives in System Hub 5B0B0001, owns 1 device$/); assert.match((await tell('status T-2')).text, /^T-2/); assert.match((await tell('T-2')).text, /^T-2/); assert.match((await tell('status')).text, /\nT-2/);
  await tell('T-2: scan system'); assert.equal(w.post.at(-1)[0], '/replicants/' + K + '/scan'); await tell('scan system'); assert.equal(w.post.at(-1)[0], '/replicants/' + A + '/scan');
  w.post.length = 0; const f = await tell('T-2: travel to belt'); assert.equal(f.question, 'Depart'); assert.match(f.text, /stops protecting/); assert.equal(w.post.length, 0); await tell('T-2: travel to belt', true); assert.deepEqual(w.post, [['/devices/' + HUB, { command: 'travel', destination: B }]]);
  w.post.length = 0; assert.equal((await tell('travel to planet 2')).question, 'Depart'); assert.equal(w.post[0][0], '/replicants/' + A + '/travel');
});
test('Handing over asks first and leaves occupied devices where they are', async () => {
  const { w, planner, tell } = world(); planner.p.replicant = A;
  const f = await tell('give all mining drones to T-2'); assert.equal(f.question, 'Hand over'); assert.match(f.text, /D0000001, Mining Drone D0000002\?/); assert.match(f.text, /only repairs devices of its own replicant/); assert.equal(w.post.length, 0);
  await tell('give all mining drones to T-2', true); assert.deepEqual(w.post.map(([p, b]) => [p, b.command, b.target]), [D1, D2].map(c => ['/devices/' + c, 'change_owner', K]));
  for (const a of Object.values((planner.sp.d.responses))) a.t = 0; assert.match((await tell('give everything to T-1')).text, /Mining Drone D0000001, Mining Drone D0000002, Mining Drone D0000003\?/);
  assert.match((await tell('give ' + SHIP + ' to T-2')).text, /nothing to hand over/i); assert.equal((await tell('give ' + HUB + ' to T-2')).question, 'Hand over', 'to the occupant itself it works'); assert.match((await tell('give ' + D1 + ' to Bob')).text, /T-1 and T-2/);
  assert.match((await tell('give something to T-2')).text, /Which devices/); const alone = world({ clone: false }); assert.match((await alone.tell('give ' + D1 + ' to T-2')).text, /only one replicant/);
  const z = world(); z.planner.p.replicant = A; z.w.strict = D2; const r = await z.tell('give all mining drones to T-2', true); assert.match(r.text, /1 of 2 handed over to T-2, then it stopped at Mining Drone D0000002: Device is busy/);
  assert.equal(isFreeText('give all mining drones at the belt to T-2'), false); assert.equal(needsConsent('change_owner', false), true);
});
test('Mining Drones: first whatever is lowest in stock, without back and forth', async () => {
  const e = Object.fromEntries(M.RES.map(r => [r, 5])), n = { structural: 500, conductive: 500, silicates: 0, carbon: 500, volatiles: 500, rares: 0 }, rest = { structural: 100, conductive: 100, silicates: 100, carbon: 100, volatiles: 8, rares: 100 }, supplies = { structural: 900, conductive: 275, carbon: 360, volatiles: 137 };
  const z = (l, v = supplies) => distribute(l, null, n, rest, e, undefined, v).map(x => [x.code, x.to]);
  assert.deepEqual(z(['a', 'b', 'c'].map(code => ({ code, r: null }))), [['a', 'volatiles'], ['b', 'volatiles'], ['c', 'conductive']], 'two drones are enough for 8 units');
  assert.deepEqual(z([{ code: 'a', r: 'carbon' }], { ...supplies, volatiles: 200 }), [], 'no switch because of small differences'); assert.deepEqual(z([{ code: 'a', r: 'structural' }]), [['a', 'volatiles']]);
  assert.deepEqual(z([{ code: 'a', r: 'structural', pinned: true }]), [], 'set by hand stays'); assert.deepEqual(z(['a', 'b', 'c'].map(code => ({ code, r: 'volatiles' }))), [['a', 'conductive']], 'one too many moves on');
  // Even without any order none stands around
  const { w, planner, advance } = world(); Object.assign(planner.p, { replicant: A, on: true, place: B }); planner.sp.d.goal = null; await advance(); assert.deepEqual([D1, D2, D3].map(c => moves(w, c).map(b => b.resource_type)), [['volatiles'], ['volatiles'], ['volatiles']]);
  w.sites[B + '-SITE-1'].volatiles = 0; for (const c of [D1, D2, D3]) Object.assign(w.dev.find(d => d.device_code === c), { mining: null, status: 'idle' }); await advance(200000); assert.deepEqual([D1, D2, D3].map(c => moves(w, c).at(-1).resource_type), ['conductive', 'conductive', 'conductive']);
  w.sites = {}; for (const c of [D1, D2, D3]) Object.assign(w.dev.find(d => d.device_code === c), { mining: null, status: 'idle' }); const soFar = w.post.length; await advance(200000); assert.equal(w.post.length, soFar, 'without an open site the server refuses, so no attempt');
});

// Replicating: the order waits for matrix and hub, stows, copies exactly once and then stops
const Q = '4A7B0001', LM = '4A7B0002', AF = 'AF000001';
function cloneWorld(HOST = HUB) {
  const u = world({ clone: false }), { w, sp } = u, g = sp.source.get, po = sp.source.post, d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.dev.push(d(Q, 'replicant_matrix', { status: 'stowed', location: null, stowed_in_device_code: SHIP })); w.fresh = false; w.lost = false; w.refused = null;
  sp.source.get = async p => {
    if (p === '/blueprints') { const b = await g(p); b.blueprints.push({ device_type: 'empty_replicant_matrix', print_time: 14400, resources: { conductive: 400 } }, { device_type: 'heaven_vessel', print_time: 28800, resources: { conductive: 1000 } }); return b; }
    if (w.fresh && p === '/accounts/me') { const a = await g(p); a.replicants.unshift({ replicant_code: K, current_star: S }); return a; }
    if (p === '/replicants/' + K) return { name: 'T-2', location: dev(HOST).location, hosted_device_code: HOST };
    if (p === '/replicants/' + A) return { ...(await g(p)), print_queue: ['system_hub'].map(device_type => ({ device_type })) }; // the printer waits, so that nothing else happens here
    return g(p);
  };
  sp.source.post = async (p, b) => {
    if (w.refused && w.refused === b.command) { await po(p, b); throw new Error('Not right now'); } const r = await po(p, b), x = dev(p.split('/').pop());
    if (b.command === 'stow') { assert.equal(x.device_type, 'empty_replicant_matrix'); assert.equal(dev(b.target).location, x.location); x.stowed_in_device_code = b.target; x.location = null; x.status = 'stowed'; dev(b.target).stowed_devices = [{ device_code: x.device_code, device_type: x.device_type }]; }
    if (b.command === 'replicate') { const m = dev(b.target); assert.equal(x.device_code, Q); if (m.device_type !== 'empty_replicant_matrix') throw new Error('Target is not empty'); assert.equal(m.stowed_in_device_code, HOST); Object.assign(m, { device_type: 'replicant_matrix', replicant_code: K }); dev(HOST).hosting_replicant = { name: 'T-2' }; dev(HOST).stowed_devices[0].device_type = 'replicant_matrix'; w.fresh = true; if (w.lost) throw new Error('timeout'); return { status: 'replicated', new_replicant_code: K, new_replicant_name: 'T-2' }; }
    return r;
  };
  const commands = () => w.post.filter(([, b]) => /stow|replicate|activate|compact|travel/.test(b.command || '')).map(([p, b]) => p.slice(9) + ' ' + b.command + ' ' + b.target);
  return { ...u, dev, commands, matrix: x => w.dev.push(d(LM, 'empty_replicant_matrix', x)), hub: x => w.dev.push(d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'], stowed_devices: [], ...x })) };
}
test('Replicating: waits for matrix and hub, stows, copies exactly once and does not touch the hub afterwards', async () => {
  const u = cloneWorld(), { tell, advance, planner, commands } = u; assert.match((await tell('replicate')).text, /takes a new Empty Replicant Matrix and a new System Hub/); assert.equal(planner.p.clone, null);
  await tell('print empty replicant matrix'); await tell('print system hub'); assert.equal((await tell('replicate')).question, 'Replicate'); assert.equal(planner.p.clone, null); assert.match((await tell('replicate', true)).text, /T-1 will be copied into the System Hub, once the Empty Replicant Matrix and the System Hub are printed/);
  assert.match((await tell('plan')).text, /Copy of T-1 into the System Hub, once the/); assert.match((await planner.snapshot()).clone, /are printed/); await advance(); u.matrix(); await advance(); assert.match((await planner.snapshot()).clone, /once the System Hub is printed/); assert.deepEqual(commands(), []);
  u.hub(); await advance(); assert.deepEqual(commands(), [LM + ' stow ' + HUB]); await advance(); assert.deepEqual(commands(), [LM + ' stow ' + HUB, Q + ' replicate ' + LM]); assert.equal(planner.p.clone, null); assert.match(planner.p.log.map(l => l.text).join('\n'), /Replicated: T-2 \(BBBB0002\) now lives in System Hub 5B0B0001/);
  for (let i = 0; i < 5; i++) await advance(); assert.equal(commands().length, 2, 'over afterwards'); const b = await planner.snapshot(); assert.deepEqual(b.replicants.map(r => [r.name, r.plan]), [['T-1', true], ['T-2', false]]); assert.match((await tell('replicate in ' + HUB, true)).text, /already lives/);
});
test('Replicating: only where the vessel is, not into a compacted or occupied hub, and it can be taken back', async () => {
  const u = cloneWorld(), { w, tell, advance, planner, commands, dev } = u; u.matrix(); u.hub({ status: 'compacted' }); await tell('replicate', true); await advance(); dev(HUB).status = 'unfurling'; await advance(); assert.deepEqual(commands(), []); assert.match((await planner.snapshot()).clone, /unfolded hub are in the same place/);
  Object.assign(dev(HUB), { status: 'idle', location: S + '-2-L5' }); await advance(); Object.assign(dev(HUB), { location: B, travel: { destination: L5, arrives_at: new Date(w.t + 9e8).toISOString() } }); await advance(); delete dev(HUB).travel; dev(HUB).hosting_replicant = { name: 'X' }; await advance(); assert.deepEqual(commands(), []);
  delete dev(HUB).hosting_replicant; assert.match((await tell('cancel replicate')).text, /will not be copied/); await advance(); assert.deepEqual(commands(), []); assert.match((await tell('replicate in ' + D1, true)).text, /can’t house a replicant/); assert.match((await tell('replicate in ' + SHIP, true)).text, /already lives/); await tell('replicate in ' + HUB, true); await advance(); await advance(); assert.equal(commands().length, 2);
});
test('Replicating: a refusal by the server is tried again later, a lost reply makes no second clone', async () => {
  const u = cloneWorld(), { w, tell, advance, planner, commands } = u; u.matrix(); u.hub(); await tell('replicate', true); w.refused = 'stow'; await advance(); await advance(); assert.equal(commands().length, 1); assert.equal(planner.p.on, true); assert.match(planner.p.log.map(l => l.text).join('\n'), /Replicating had a problem/); w.refused = null; await advance(300000); assert.equal(commands().length, 2);
  w.lost = true; await advance(); assert.equal(commands().filter(x => /replicate/.test(x)).length, 1); assert.ok(planner.p.clone); await advance(300000); await advance(); assert.equal(planner.p.clone, null); assert.equal(commands().filter(x => /replicate/.test(x)).length, 1); assert.match(planner.p.log.map(l => l.text).join('\n'), /Replicated: T-2/);
});
test('Replicating into a new vessel: not into the spare one far away, waits for the original at the base, copies once', async () => {
  const NEW = '5B0B0002', FAR = '5B0B0003', FM = '4A7B0003', u = cloneWorld(NEW), { w, tell, advance, planner, commands, dev } = u, text = 'Add a replicant to the new heaven vessel which is currently printed', vessel = (c, x) => u.hub({ device_code: c, device_type: 'heaven_vessel', features: ['print', 'cradle', 'surge'], ...x });
  vessel(FAR, { location: 'FARAWAY-2-L4', status: 'out_of_range' }); u.matrix({ device_code: FM, location: null, status: 'stowed', stowed_in_device_code: FAR }); assert.equal(isFreeText(text), false); assert.equal(isFreeText('Is there a reason why my replicant does not fly to the vessel'), true);
  assert.match((await tell(text)).text, /takes a new Empty Replicant Matrix and a new HEAVEN Vessel/, 'what stands far away does not count'); await tell('print heaven vessel'); await tell('print empty replicant matrix'); const a = await tell(text); assert.equal(a.question, 'Replicate'); assert.match(a.text, /Copy T-1 into the new HEAVEN Vessel\?/); assert.equal(planner.p.clone, null);
  assert.match((await tell('replicate into the new HEAVEN Vessel', true)).text, /into the new HEAVEN Vessel, once the Empty Replicant Matrix and the HEAVEN Vessel are printed/); await advance(); assert.deepEqual(commands(), []); u.matrix(); await advance(); assert.match((await planner.snapshot()).clone, /once the HEAVEN Vessel is printed/); assert.equal((await planner.snapshot()).cloneInto, 'the new HEAVEN Vessel');
  vessel(NEW, { hosting_replicant: { name: 'X' } }); await advance(); assert.deepEqual(commands(), [], 'somebody lives there'); assert.match((await planner.snapshot()).clone, /once the HEAVEN Vessel is printed/); delete dev(NEW).hosting_replicant; dev(NEW).location = S + '-2-L4'; await advance(); assert.deepEqual(commands(), [NEW + ' travel undefined'], 'comes to the base by itself'); w.post.length = 0; delete dev(NEW).travel;
  dev(NEW).location = B; await advance(); assert.deepEqual(commands(), [LM + ' stow ' + NEW]); await advance(); assert.deepEqual(commands(), [LM + ' stow ' + NEW, Q + ' replicate ' + LM]); assert.equal(planner.p.clone, null); assert.match(planner.p.log.map(l => l.text).join('\n'), /Replicated: T-2 \(BBBB0002\) now lives in HEAVEN Vessel 5B0B0002/); for (let i = 0; i < 4; i++) await advance(); assert.equal(commands().length, 2);
});
// While the original of the plan is away, the replicant in the System Hub is copied instead. The empty vessel flies to it.
function hubWorld() {
  const NEW = '5B0B0002', KQ = '4A7B0009', T3 = 'CCCC0003', w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], away: true, refused: null, third: false, shared: true }, d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x });
  w.dev = [d(SHIP, 'heaven_vessel', { location: null, in_control_range: false }), d(Q, 'replicant_matrix', { location: null, stowed_in_device_code: SHIP, in_control_range: false }), d(HUB, 'system_hub', { replicant_code: K, location: L5, status: 'active' }), d(KQ, 'replicant_matrix', { replicant_code: K, location: null, stowed_in_device_code: HUB, status: 'stowed' }), d(NEW, 'heaven_vessel', { features: ['print', 'cradle', 'surge'] }), d(LM, 'empty_replicant_matrix')];
  const dev = c => w.dev.find(x => x.device_code === c), sys = { system_scanned: true, star: { designation: S }, planets: [], asteroid_belt: { belts: [{ designation: B, resources: {} }] }, outer_system: {} };
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: w.shared ? 'shared' : 'individual', replicants: [A, K, ...(w.third ? [T3] : [])].map(replicant_code => ({ replicant_code, current_star: S })) };
    if (p === '/blueprints') return { blueprints: w.blueprints || [] }; if (p.startsWith('/inventory')) return { locations: [] }; if (p === '/tutorials') return { tutorials: [] }; if (p === '/locations/' + S) return sys; if (p.startsWith('/locations/')) return { resource_sites: [] };
    const who = [A, K, T3].find(c => p.includes(c)); if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev.filter(x => x.replicant_code === who)).map(x => x.device_code === SHIP || x.device_code === Q ? { ...x, in_control_range: !w.away, location: x.device_code === SHIP && !w.away ? B : null } : x) }; if (p.includes('/stars')) return { stars: [] };
    if (who === K) return { name: 'T-2', location: L5, hosted_device_code: HUB }; if (who === T3) return { name: 'T-3', location: dev(NEW).location, hosted_device_code: NEW };
    return { name: 'T-1', location: w.away ? null : B, travel: w.away ? { destination: 'FAR-1', arrives_at: new Date(w.t + 9e8).toISOString() } : null, hosted_device_code: SHIP, print_queue: [] };
  };
  const post = async (p, b) => {
    if (p === '/replicants/' + T3 + '/travel') { w.post.push('T-3 travel ' + b.destination); dev(NEW).location = b.destination; return {}; }
    const x = dev(p.split('/').pop()); if (w.refused === b.command) { w.post.push(b.command + ' refused'); throw Object.assign(new Error('No replicant aboard'), { status: 400 }); } w.post.push([x.device_type, b.command, b.target || b.destination].join(' '));
    if (b.command === 'stow') { assert.equal(dev(b.target).location, x.location); Object.assign(x, { stowed_in_device_code: b.target, location: null }); } if (b.command === 'travel') x.location = b.destination; if (b.command === 'change_owner') x.replicant_code = b.target;
    if (b.command === 'replicate') { const m = dev(b.target); assert.equal(dev(m.stowed_in_device_code).location, x.device_code === Q ? w.away ? null : B : L5, 'cradle and original have to be at the same place'); Object.assign(m, { device_type: 'replicant_matrix', replicant_code: T3 }); w.third = true; return w.silent ? {} : { new_replicant_code: T3, new_replicant_name: 'T-3' }; } return {};
  };
  const sp = new Store({ get: withWhole(get), post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'copy-')), 'state.json'), () => w.t); sp.live = true; const planner = new Planner(sp); planner.p.auto = {}; Object.assign(planner.p, { on: true, place: B, replicant: A });
  const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); }, advance = async (n = 1, ms = 10000) => { for (let i = 0; i < n; i++) { w.t += ms; old(); await planner.tick(); } };
  return { w, sp, planner, tell, advance, dev, NEW, KQ };
}
const COPY = ['empty_replicant_matrix stow 5B0B0002', 'heaven_vessel travel ' + L5, 'replicant_matrix replicate ' + LM];
test('Replicating into a new vessel: while T-1 is away, T-2 in the System Hub is copied, and the third one can fly', async () => {
  const u = hubWorld(), { w, planner, tell, advance, dev, NEW } = u; await tell('replicate into the new HEAVEN Vessel', true); assert.match((await planner.snapshot()).clone, /now, T-2 is the original/); await advance(); assert.match((await planner.snapshot()).clone, /once the new vessel has flown to TESTA-2-L5/); await advance(6);
  assert.deepEqual(w.post, COPY); assert.equal(planner.p.clone, null); assert.match(planner.p.log.map(l => l.text).join('\n'), /Replicated: T-3 \(CCCC0003\) now lives in HEAVEN Vessel 5B0B0002/); assert.equal(dev(NEW).location, L5); assert.deepEqual((await planner.snapshot()).replicants.map(r => r.name), ['T-1', 'T-2', 'T-3']);
});
test('Replicating into a new vessel: T-1 is the original if it is at the base, and without shared devices always', async () => {
  const u = hubWorld(), { w, tell, advance } = u; w.away = false; await tell('replicate into the new HEAVEN Vessel', true); await advance(5); assert.deepEqual(w.post, [COPY[0], COPY[2]], 'nobody has to fly'); assert.equal(u.planner.p.clone, null);
  const v = hubWorld(); v.w.shared = false; await v.tell('replicate into the new HEAVEN Vessel', true); await v.advance(5); assert.deepEqual(v.w.post, []); assert.match((await v.planner.snapshot()).clone, /once T-1 is at the base/);
});
test('Replicating into a new vessel: if the empty vessel may not fly, it waits for T-1 after three refusals', async () => {
  const u = hubWorld(), { w, planner, tell, advance } = u; w.refused = 'travel'; await tell('replicate into the new HEAVEN Vessel', true); await advance(12, 301000); assert.deepEqual(w.post, [COPY[0], 'travel refused', 'travel refused', 'travel refused']); assert.match((await planner.snapshot()).clone, /once T-1 is at the base/); assert.equal(planner.p.on, true); w.refused = null; w.away = false; await advance(3); assert.equal(w.post.at(-1), COPY[2]);
  const v = hubWorld(); v.w.refused = 'replicate'; await v.tell('replicate into the new HEAVEN Vessel', true); await v.advance(12, 301000); assert.equal(v.dev(v.NEW).location, B, 'the vessel comes back to where T-1 will be'); v.w.refused = null; v.w.away = false; await v.advance(3); assert.equal(v.planner.p.clone, null);
});

test('Replicating into the Cargo Vessel: it comes home for it, a replicant at the same place is the original, and steering that replicant pins the vessel', async () => {
  const u = hubWorld(), { w, planner, tell, advance, dev, NEW } = u; Object.assign(dev(NEW), { device_type: 'cargo_vessel', features: ['surge', 'cradle', 'print', 'transport'], stow_capacity: 50, cargo_capacity: 200, cargo_used: 0, location: 'BERTA-BELT-1' }); planner.p.grounded = { [NEW]: 3 };
  const a = await tell('Equip the cargo vessel with a replicant and let it do transports'); assert.equal(a.question, 'Replicate'); assert.match(a.text, /^Copy T-2 into the Cargo Vessel\?/, 'T-1 is far away'); w.away = false; assert.match((await tell('replicate into the cargo vessel')).text, /^Copy T-1 /); w.away = true; assert.match((await tell('replicate into the cargo vessel', true)).text, /into the Cargo Vessel, once the Cargo Vessel has flown to TESTA-BELT-1/);
  await advance(6); assert.deepEqual(w.post, ['cargo_vessel travel ' + B, 'empty_replicant_matrix stow ' + NEW, 'cargo_vessel travel ' + L5, 'replicant_matrix replicate ' + LM]); assert.equal(planner.p.clone, null); assert.equal(planner.p.grounded[NEW], undefined, 'now it may try again'); assert.match(planner.p.log.map(l => l.text).join('\n'), /T-3 \(CCCC0003\) now lives in Cargo Vessel/);
  assert.match((await tell('T-3: foothold BERTA')).text, /T-3 lives in a Cargo Vessel, and that is kept for drones and materials/); planner.manual('/replicants/CCCC0003/travel', { destination: B }); assert.equal(planner.p.pinned[NEW], 'manual');
  const x = hubWorld(); Object.assign(x.dev(x.NEW), { device_type: 'cargo_vessel', cargo_used: 0 }); await x.tell('replicate into the cargo vessel', true); const s = await x.planner.state(), ship = s.devices.find(d => d.device_code === x.NEW), out = { ...s, devices: s.devices.filter(d => d !== ship && d.device_type !== 'empty_replicant_matrix'), remote: [{ ...ship, location: null, travel: { destination: 'BERTA' } }] };
  assert.equal(waitsFor(x.planner.p, out), 'once the Empty Replicant Matrix is printed', 'it is flying, not missing'); assert.match(waitsFor(x.planner.p, { ...out, remote: [] }), /Matrix and the Cargo Vessel are printed/);
  const v = hubWorld(); assert.match((await v.tell('replicate into the cargo vessel')).text, /takes a new Cargo Vessel/); Object.assign(v.dev(v.NEW), { device_type: 'cargo_vessel', cargo_used: 40 }); await v.tell('replicate into the cargo vessel', true); await v.advance(3); assert.deepEqual(v.w.post, [], 'first it delivers');
});

test('A simulation for a replicant that is yet to be copied: it starts with the copy, and fetches its Compute Cores at the base', async () => {
  for (const silent of [false, true]) {
    const u = hubWorld(), { w, planner, tell, advance, dev, NEW } = u, core = c => ({ ...structuredClone(dev(LM)), device_code: c, device_type: 'compute_core' }), text = 'run Mining Sprint with the new replicant'; w.silent = silent; assert.match((await tell(text)).text, /No new replicant is ordered/);
    await tell('replicate into the new HEAVEN Vessel', true); assert.match((await tell(text)).text, /don’t know their blueprint/); w.blueprints = [{ device_type: 'compute_core', print_time: 60, resources: { conductive: 1 } }]; w.dev.push(core('C04E0001'), core('C04E0002'));
    const a = await tell(text); assert.equal(a.question, 'Run them'); assert.match(a.text, /plays Mining Sprint\. That uses up 2 Compute Cores/); assert.ok(!planner.p.clone.sim); assert.match((await tell('the new replicant: run Mining Sprint', true)).text, /It gets copied now, T-2 is the original/); assert.equal(planner.p.sim, null);
    assert.match((await planner.snapshot()).clone, /, then it plays Mining Sprint$/); assert.match((await tell('simulations')).text, /^The new replicant plays Mining Sprint\. It gets copied/); assert.match((await tell('cancel simulations')).text, /It still gets copied/); assert.ok(planner.p.clone && !planner.p.clone.sim); await tell(text, true);
    for (let i = 0; i < 12 && !planner.p.sim; i++) await advance(); assert.deepEqual([planner.p.sim.who, planner.p.sim.name, planner.p.sim.list, planner.p.sim.home], ['CCCC0003', 'T-3', ['mining_sprint'], B]); assert.equal(planner.p.clone, null); assert.match(planner.p.log.map(l => l.text).join('\n'), /T-3 \(CCCC0003\) now lives in HEAVEN Vessel 5B0B0002 and plays Mining Sprint next/);
    await advance(12); assert.deepEqual(w.post.slice(0, 4), [...COPY, 'T-3 travel ' + B]); assert.deepEqual(w.post.slice(4, -1).sort(), [...Array(2).fill('compute_core change_owner CCCC0003'), ...Array(2).fill('compute_core stow ' + NEW)]); assert.equal(w.post.at(-1), 'T-3 travel MIRFAKA-OBJ-1'); assert.deepEqual(planner.p.prints, [], 'no more cores than it takes');
  }
});
