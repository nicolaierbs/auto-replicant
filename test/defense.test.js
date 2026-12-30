// The Defense tab: asteroids, the push they get, and the Propulsors, all from memory
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defense, clearAt } from '../defense.js';

const H = 3600000, NOW = 100 * H, T = 'propulsor', iso = t => new Date(t).toISOString(), rock = (designation, hours, more = {}) => ({ designation, object_type: 'incoming_asteroid', status: 'active', impact_target: designation.replace(/OBJ.*/, '2'), impact_eta: iso(NOW + hours * H), impact_likelihood: 100, required_strength: 24, current_thrust_per_hour: 0, active_propulsors: 0, mass_class: 'small', composition: 'ice', ...more });
const map = (star, ...system_objects) => ['/locations/' + star, { t: NOW - H, data: { system_objects } }], push = (code, location, status = 'thrusting', more = {}) => ({ device_code: code, device_type: T, status, location, features: ['stow', 'thrust'], in_control_range: true, ...more }), relay = star => ({ device_code: 'R' + star, device_type: 'ftl_relay', status: 'relaying', location: star + '-1-L4' });
const order = (object, hours, count, more = {}) => ({ object, target: object.replace(/OBJ.*/, '2'), star: object.split('-')[0], eta: NOW + hours * H, count, tries: [], since: NOW, on: {}, likelihood: 100, ...more });
function view({ p = {}, devices = [], remote = [], maps = [], running = [] } = {}) {
  const s = { here: 'HOME-BELT-1', present: true, devices: [...['HOME', 'ANNA', 'BERTA'].map(relay), ...devices], remote, all: [], running, stock: { structural: 1000, conductive: 200, rares: 500 }, costs: { [T]: { structural: 80, conductive: 40, rares: 10 } }, duration: { [T]: 780 }, printer: [], L: { plans: [], inv: {}, units: [] } };
  return defense({ place: 'HOME-BELT-1', prints: [], deliveries: [], delivery: null, divert: null, diverts: [], noDivert: [], tooLate: [], pinned: {}, printer: {}, auto: { divert: true }, ...p }, s, Object.fromEntries(maps), NOW);
}

test('defense: the next impact first, with who pushes, who is on the way and who is missing', () => {
  const v = view({ p: { divert: order('ANNA-OBJ-1', 5, 4), diverts: [order('BERTA-OBJ-1', 9, 3)], prints: [T, 'mining_drone', T], reserve: { n: 6 } }, devices: [push('P1', 'ANNA-OBJ-1'), push('P2', 'ANNA-OBJ-1', 'idle'), push('P3', null, 'travelling', { travel: { destination: 'ANNA-OBJ-1' } }), push('P4', 'HOME-BELT-1', 'idle'), push('P5', 'HOME-BELT-1', 'idle')],
    maps: [map('BERTA', rock('BERTA-OBJ-1', 9)), map('ANNA', rock('ANNA-OBJ-1', 5, { impact_likelihood: 60, current_thrust_per_hour: 6, active_propulsors: 1 }))], running: [{ type: T, until: NOW + H }] });
  assert.deepEqual(v.coming.map(o => [o.object, o.state, o.likely, o.pushing, o.there, o.coming, o.open]), [['ANNA-OBJ-1', 'pushed', 60, 1, 2, 1, 1], ['BERTA-OBJ-1', 'pushed', 100, 0, 0, 0, 3]]); assert.equal(v.coming[1].clear, null, 'nobody pushes');
  assert.deepEqual(v.propulsors, { total: 5, pushing: 1, there: 1, going: 1, base: 2, printing: 1, listed: 2 }); assert.equal(v.each.affordable, 5, 'the scarcest material counts'); assert.equal(v.reserve.n, 6); assert.deepEqual([v.coming[0].size, v.coming[0].made, v.coming[0].target], ['small', 'ice', 'ANNA-2']);
});
test('defense: an asteroid nobody pushes says why, and one that is over is part of the record', () => {
  const maps = [map('ANNA', rock('ANNA-OBJ-1', 3), rock('ANNA-OBJ-2', 4), rock('ANNA-OBJ-3', 6), rock('ANNA-OBJ-4', 8, { status: 'off_target', impact_likelihood: 0 }), rock('ANNA-OBJ-5', -30, { status: 'diverted' }), rock('ANNA-OBJ-6', -5, { status: 'impacted' }), rock('ANNA-OBJ-7', -2)), map('FAR', rock('FAR-OBJ-1', 7), rock('FAR-OBJ-2', -9, { status: 'impacted' })), ['/locations/ANNA-1', { t: 1, data: {} }], ['/devices?limit=100', { t: 1, data: { devices: [] } }]];
  const v = view({ p: { tooLate: ['ANNA-OBJ-1'], noDivert: ['ANNA-OBJ-2'] }, maps }), text = Object.fromEntries(v.coming.map(o => [o.object, o.text])); assert.deepEqual(Object.keys(text), ['ANNA-OBJ-1', 'ANNA-OBJ-2', 'ANNA-OBJ-3', 'FAR-OBJ-1', 'ANNA-OBJ-4'], 'one whose time is over is gone unless it is being followed');
  assert.match(text['ANNA-OBJ-1'], /in time/); assert.match(text['ANNA-OBJ-2'], /leave it alone/); assert.match(text['ANNA-OBJ-3'], /in a moment/); assert.match(text['FAR-OBJ-1'], /no FTL Relay/); assert.deepEqual(v.coming.map(o => o.state), ['open', 'open', 'open', 'far', 'safe']); assert.equal(v.coming.at(-1).state, 'safe'); assert.deepEqual(v.past.map(o => [o.object, o.hit]), [['ANNA-OBJ-6', true], ['ANNA-OBJ-5', false]], 'the latest first, and what hits elsewhere is not your loss');
  assert.match(view({ p: { auto: { divert: false } }, maps: [map('ANNA', rock('ANNA-OBJ-3', 6))] }).coming[0].text, /is off/); assert.deepEqual([view().coming, view().past], [[], []]);
  const late = view({ p: { divert: order('ANNA-OBJ-7', -2, 2) }, maps }).coming; assert.equal(late[0].object, 'ANNA-OBJ-7', 'overdue, but still followed'); assert.equal(view({ p: { divert: order('ANNA-OBJ-9', 2, 2) } }).coming[0].object, 'ANNA-OBJ-9', 'also without a star map');
});
test('defense: the newer reading counts, and the forecast is as careful as the plan', () => {
  const maps = [map('ANNA', rock('ANNA-OBJ-1', 10)), ['/locations/ANNA-OBJ-1', { t: NOW, data: { object: rock('ANNA-OBJ-1', 10, { impact_likelihood: 50, current_thrust_per_hour: 5, active_propulsors: 5 }) } }]], [o] = view({ p: { divert: order('ANNA-OBJ-1', 10, 5) }, maps }).coming; assert.equal(o.likely, 50); assert.equal(o.clear, NOW + 4 * H, '12 of 24 are left, at 60% of 5 an hour');
  const r = x => ({ required_strength: 24, impact_likelihood: 100, current_thrust_per_hour: 4, t: NOW, eta: NOW + 20 * H, ...x }); assert.equal(clearAt(r(), NOW), NOW + 10 * H); assert.equal(clearAt(r({ eta: NOW + 9 * H }), NOW), null, 'too late'); assert.equal(clearAt(r({ current_thrust_per_hour: 0 }), NOW), null); assert.ok(clearAt(r({ t: NOW - H }), NOW) < NOW + 10 * H, 'they have pushed since the reading');
});
