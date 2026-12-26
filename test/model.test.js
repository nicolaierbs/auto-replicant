import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../dashboard/model.js';
import * as A from '../dashboard/api.js';

test('calculations and command filter', () => {
// Stocks in both documented forms
assert.deepEqual(M.items({ carbon: 25 }), { carbon: 25 });
assert.deepEqual(M.items([{ resource_type: 'carbon', quantity: 25 }]), { carbon: 25 });
// Stops
const sys = { star: { designation: 'X', habitable_zone: { inner_au: .1, outer_au: 1 } }, planets: [{ designation: 'X-1', orbital_distance_au: .2 }, { designation: 'X-10', orbital_distance_au: 9 }], asteroid_belt: { belts: [{ designation: 'X-BELT-1', inner_radius_au: 1, outer_radius_au: 2 }] }, outer_system: { kuiper: { designation: 'X-KUIPER', distance_au: 30 } } };
const st = M.stations(sys);
assert.deepEqual(st.map(s => s.code), ['X', 'X-1', 'X-BELT-1', 'X-10', 'X-KUIPER']);
assert.equal(st[M.stationOf(st, 'X-1-L4')].code, 'X-1'); assert.equal(st[M.stationOf(st, 'X-10-2')].code, 'X-10'); assert.equal(M.stationOf(st, 'Y-1'), -1);
// Rate: 60 in 60 s = 60/min, a withdrawal does not count as negative
const h = [{ t: 0, inv: { L: { carbon: 0 } } }, { t: 30000, inv: { L: { carbon: 40 } } }, { t: 60000, inv: { L: { carbon: 10 } } }, { t: 90000, inv: { L: { carbon: 60 } } }];
assert.equal(Math.round(M.rates(h, 'L').carbon), 60); assert.equal(M.rates(h.slice(0, 1), 'L'), null);
assert.equal(M.eta({ carbon: 120 }, { carbon: 60 }), 2); assert.equal(M.eta({ rares: 1 }, { carbon: 60 }), null); assert.equal(M.eta({}, null), 0);
// Distribution: the biggest shortage gets the most drones, those that fit stay
const D = ['a', 'b', 'c', 'd'].map((c, i) => ({ device_code: c, mining: { resource_type: i ? 'structural' : 'carbon' } }));
const p = M.distribute(D, { conductive: 300, carbon: 100 }, { conductive: 'moderate', carbon: 'moderate' });
assert.equal(p.filter(x => x.to === 'conductive').length, 3); assert.ok(!p.some(x => x.d.device_code === 'a'));
assert.deepEqual(M.distribute([], { carbon: 1 }), []);
// SSE
assert.equal(A.parseFrame('id: 5-0\nevent: a.b\ndata: {"event":"a.b"}').data.id, '5-0'); assert.equal(A.parseFrame(': keepalive').data, null);
const all = ['change_owner', 'deactivate', 'decommission', 'deploy', 'recall', 'retarget', 'start_mining', 'stow', 'travel'];
assert.deepEqual(M.commands({ device_type: 'mining_drone', stowed_in_device_code: 'S', available_commands: all }), ['deploy']);
assert.ok(!M.commands({ device_type: 'mining_drone', stowed_in_device_code: null, available_commands: all }).includes('deploy'));
assert.deepEqual(M.commands({ device_type: 'replicant_matrix', stowed_in_device_code: 'S', available_commands: ['deploy', 'replicate', 'stow'] }), ['replicate']);
const flight = M.fleet([], { hosted_device_code: 'S', status: 'travelling', stowed_devices: [{ device_code: 'A', device_type: 'mining_drone' }] });
assert.deepEqual(flight.map(d => d.device_code), ['S', 'A']); assert.deepEqual(M.commands(flight[1]), []); assert.deepEqual(M.fleet([{ device_code: 'X' }], { hosted_device_code: 'S' }), [{ device_code: 'X' }]);
const start = [{ t: 0, inv: {} }, { t: 540000, inv: {} }, { t: 600000, inv: { L: { carbon: 5 } } }, { t: 660000, inv: { L: { carbon: 10 } } }];
assert.equal(Math.round(M.rates(start, 'L').carbon * 10) / 10, 5); assert.equal(M.rates(start.slice(0, 2), 'L'), null);
// Switch: the new resource counts from its first yield on, the old one leaves the window
const switched = Array.from({ length: 16 }, (_, k) => ({ t: k * 60000, inv: { L: { carbon: Math.min(k, 6) * 5, silicates: Math.max(0, k - 13) * 7 } } }));
assert.equal(M.rates(switched, 'L').silicates, 7); assert.equal(M.rates(switched, 'L').carbon, 0);
});
test('stock in total: per resource over all places, and everything as one number', () => {
  const inv = M.inventory({ locations: [{ location: 'A-BELT-1', items: [{ resource_type: 'structural', quantity: 100 }, { resource_type: 'rares', quantity: 5 }] }, { location: 'B-1', items: { structural: 20.7, volatiles: 3 } }] });
  assert.deepEqual(M.everywhere(inv), { structural: 120, conductive: 0, silicates: 0, carbon: 0, volatiles: 3, rares: 5 }); assert.equal(M.total(M.everywhere(inv)), 128); assert.equal(M.total(inv['A-BELT-1']), 105); assert.equal(M.total(undefined), 0); assert.equal(M.total(M.everywhere({})), 0);
});
