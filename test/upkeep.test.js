// Automation “auto upkeep”: supplies at the place of the System Hub and a Maintenance Drone on patrol
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { fromDevice } from '../upkeep.js';
import * as M from '../dashboard/model.js';

const B = 'TESTA-BELT-1', FB = 'OTHER-BELT-1', L5 = 'OTHER-3-L5', A = 'AAAA0001', SHIP = '5A1B0001', HUB = '5B0B0001', FR = 'CF000001', BOT = 'F0000001', FBOT = 'F0000002';
function world({ inv = {}, bots = [[FBOT, FB]], hub = {} } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], get: [], inv: { [B]: { structural: 900, carbon: 900 }, [FB]: { structural: 600, carbon: 600 }, ...inv }, detail: {} };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: A, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], in_control_range: true, ...x }), dev = c => w.dev.find(x => x.device_code === c);
  w.dev = [d(SHIP, 'heaven_vessel', { features: ['print', 'cruise', 'surge', 'cradle'] }), d(FR, 'cargo_freighter', { features: ['surge', 'cruise', 'transport'], cargo_capacity: 500, cargo_used: 0 }), d(HUB, 'system_hub', { features: ['cruise', 'cradle', 'relay', 'modular'], location: L5, status: 'active', ...hub }), ...bots.map(([c, location]) => d(c, 'maintenance_drone', { features: ['cruise', 'repair', 'ami'], location, ami_directive: null, ami_directive_status: null }))];
  const start = () => { for (const x of w.dev) if (x.travel && Date.parse(x.travel.arrives_at) <= w.t) { x.location = x.travel.destination; delete x.travel; } }, system = (star, belt) => ({ system_scanned: true, star: { designation: star }, planets: [{ designation: star + '-3', type: 'ocean', orbital_distance_au: 3, scanned: true, moon_count: 0 }], asteroid_belt: { belts: [{ designation: belt, resources: { structural: 'high' } }] } });
  const get = async p => {
    start(); w.get.push(p); if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: 'individual', replicants: [{ replicant_code: A, current_star: 'TESTA' }] }; if (p === '/blueprints') return { blueprints: [{ device_type: 'maintenance_drone', print_time: 900, resources: { structural: 150 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.inv).map(([location, items]) => ({ location, items: { ...items } })) }; if (p === '/tutorials') return { tutorials: [] }; if (p === '/locations/TESTA') return system('TESTA', B); if (p === '/locations/OTHER') return system('OTHER', FB); if (/BELT/.test(p)) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) }; if (p === '/devices/' + HUB) return { ...structuredClone(dev(HUB)), ...w.detail }; if (p === '/replicants/' + A) return { name: 'T-1', location: B, hosted_device_code: SHIP, printing: null, print_queue: [] }; throw Object.assign(new Error('Not found ' + p), { status: 404 });
  };
  const post = async (p, b) => {
    start(); const x = dev(p.split('/').pop()); w.post.push([x.device_code, b.command, b.destination || b.directive || (b.resources && JSON.stringify(b.resources)) || null].filter(Boolean).join(' '));
    if (b.command === 'travel') x.travel = { destination: b.destination, arrives_at: new Date(w.t + 60000).toISOString() }; if (b.command === 'set_directive') Object.assign(x, { ami_directive: { name: b.directive }, ami_directive_status: 'active', status: 'coordinating' });
    if (b.command === 'collect_resources') { x.cargo = b.resources; x.cargo_used = Object.values(b.resources).reduce((a, n) => a + n, 0); for (const r in b.resources) { w.inv[x.location][r] -= b.resources[r]; assert.ok(w.inv[x.location][r] >= 0); } } if (b.command === 'deposit_resources') { const i = w.inv[x.location] ||= {}; for (const r in x.cargo) i[r] = (i[r] || 0) + x.cargo[r]; x.cargo_used = 0; } return {};
  };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'upkeep-')), 'state.json'), () => w.t); sp.live = true; const planner = new Planner(sp); Object.assign(planner.p, { replicant: A, on: true, place: B }); Object.assign(planner.p.auto, { guard: false, gather: false }); planner.sp.d.goal = null;
  return { w, sp, planner, dev, tell: (t, ok) => runCommand(t, { sp, planner, ok }), advance: async (n = 1, ms = 70000) => { for (let i = 0; i < n; i++) { w.t += ms; for (const a of Object.values(sp.d.responses)) if (a.kind !== 'blueprints') a.t = 0; await planner.tick(); } }, maintenance: (m, cap = 100) => { for (const r in m) w.inv[L5][r] -= m[r]; sp.applyEvent({ id: 'e' + w.t + Math.random(), event: 'hub.maintained', device_code: HUB, location: L5, created_at: new Date(w.t).toISOString(), payload: { resources_consumed: m, capacity: cap } }); }, tips: async () => (await planner.snapshot()).recommendations.map(e => e.text).join('\n') };
}

test('hub upkeep: brings supplies for four services from its own system, sends a drone on patrol and then stops', async () => {
  const u = world(), { w, advance, planner } = u; await advance(8); assert.deepEqual(w.post, [FBOT + ' set_directive patrol', FR + ' travel ' + FB, FR + ' collect_resources {"structural":200,"carbon":100}', FR + ' travel ' + L5, FR + ' deposit_resources']); assert.deepEqual(w.inv[L5], { structural: 200, carbon: 100 }); assert.equal(planner.p.failures, 0); assert.equal(planner.p.transports.length, 0);
  const b = await planner.snapshot(); assert.equal(b.devices.find(d => d.code === HUB).afterwards[0].text, 'Upkeep stock for 4 services'); assert.doesNotMatch(await u.tips(), /Hub/); assert.equal(w.get.filter(p => p === '/devices/' + HUB).length, 1, 'the cost is asked for at most once a day');
  u.maintenance({ structural: 50, carbon: 25 }); await advance(3); assert.equal(w.post.length, 5, 'three services are still enough'); u.maintenance({ structural: 50, carbon: 25 }); u.maintenance({ structural: 50, carbon: 25 }); await advance(6); assert.deepEqual(w.inv[L5], { structural: 200, carbon: 100 });
});
test('hub upkeep: learns the real cost from the device or from the first report', async () => {
  const u = world(); u.w.detail = { upkeep: { resources: { structural: 120, carbon: 60 } } }; await u.advance(8); await u.advance(12); assert.ok(u.w.inv[L5].structural >= 240 && u.w.inv[L5].carbon >= 120);
  const e = world(); await e.advance(8); e.maintenance({ structural: 80, carbon: 60 }); assert.deepEqual(e.w.inv[L5], { structural: 120, carbon: 40 }); await e.advance(8); assert.deepEqual(e.w.inv[L5], { structural: 320, carbon: 240 });
  assert.deepEqual(fromDevice({ maintenance_requirements: [{ resource_type: 'structural', quantity: 7 }, { resource_type: 'carbon', quantity: 3 }] }), { structural: 7, carbon: 3 }); assert.equal(fromDevice({ operational_capacity: 5, cargo: { carbon: 3 } }), null); assert.equal(fromDevice(null), null);
});
test('hub upkeep: without supplies nearby they come from the base, and auto supply does not empty the hub', async () => {
  const u = world({ inv: { [FB]: {}, [L5]: { structural: 5000, carbon: 5000 } } }), { w } = u; u.sp.d.goal = 'maintenance_drone'; w.inv[B] = { structural: 0, carbon: 900 }; await u.advance(5); assert.ok(!w.post.some(x => x.startsWith(FR)), 'what lies at the hub stays there');
  const b = world({ inv: { [FB]: { carbon: 3 } } }); await b.advance(6); assert.deepEqual(b.w.post.filter(x => x.startsWith(FR)), [FR + ' collect_resources {"structural":200,"carbon":100}', FR + ' travel ' + L5, FR + ' deposit_resources']);
  const l = world({ inv: { [B]: {}, [FB]: { structural: 60 } } }); await l.advance(8); assert.deepEqual(l.w.inv[L5], { structural: 60 }, 'in an emergency a little is fine too'); assert.match(await l.tips(), /System Hub 5B0B0001 at OTHER-3-L5 has too little for its upkeep\. One service takes about 50 Structural, 25 Carbon/);
});
test('hub upkeep: not under way, not compacted, not before the move, and it can be switched off', async () => {
  for (const hub of [{ status: 'compacted' }, { status: 'unfurling' }, { location: B }, { travel: { destination: 'OTHER-9-L4', arrives_at: '2027-01-01T00:00:00Z' } }]) { const u = world({ hub }); await u.advance(3); assert.deepEqual(u.w.post, [], JSON.stringify(hub)); }
  const z = world({ hub: { location: 'TESTA-3-L4', status: 'idle' } }); z.planner.p.hubMove = { goal: L5, hub: HUB, since: 0 }; await z.advance(1); assert.ok(!z.w.post.some(x => /collect|patrol/.test(x)));
  const u = world(); assert.match((await u.tell('auto upkeep off')).text, /^Off: /); await u.advance(3); assert.deepEqual(u.w.post, []); assert.match(await u.tips(), /needs a Maintenance Drone on patrol in OTHER\.\n?/); await u.tell('auto upkeep on'); await u.advance(2); assert.ok(u.w.post.includes(FBOT + ' set_directive patrol'));
  await u.tell('plan').then(r => assert.match(r.text, /Hub upkeep from OTHER-BELT-1 to OTHER-3-L5/)); assert.match((await u.tell('stop transport')).text, /Only automatic trips/);
});
test('hub upkeep: the drone of the base stays free for repairs, only a second one goes on patrol', async () => {
  const u = world({ bots: [[BOT, B]], hub: { location: 'TESTA-3-L5' } }); await u.advance(3); assert.ok(!u.w.post.some(x => /patrol/.test(x))); assert.match(await u.tips(), /needs a Maintenance Drone on patrol in TESTA\. The one at your base repairs what the plan asks for/);
  u.w.dev.push({ ...u.dev(BOT), device_code: FBOT }); await u.advance(3); assert.deepEqual(u.w.post.filter(x => /patrol/.test(x)), [FBOT + ' set_directive patrol']); assert.equal((await u.planner.state()).bot.device_code, BOT);
  const f = world({ bots: [] }); await f.advance(2); assert.match(await f.tips(), /patrol in OTHER\. Take one there on board your vessel/); assert.equal(M.starOf(L5), 'OTHER');
});
