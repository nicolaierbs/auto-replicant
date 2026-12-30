// The Fleet tab: every device once, sorted into systems or kinds, with what is aboard below its carrier
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { devices, groups, isIn, matches, WAY } from '../dashboard/fleet-view.js';

const job = (code, type, text, more = {}) => ({ code, type, at: null, capacity: 100, afterwards: [], now: { text }, ...more }), names = g => g.map(x => x.key), codes = g => g.list.map(x => x.code);
const plan = [job('M1', 'mining_drone', 'Mining Rares', { at: 'ANNA-BELT-1' }), job('M2', 'mining_drone', 'Idle', { at: 'HOME-BELT-1', capacity: 40 }), job('S1', 'survey_drone', 'Keeps Site 3 open', { at: 'HOME-BELT-1', from: 'T-2' }),
  job('V1', 'cargo_vessel', 'Travelling', { to: 'ANNA-BELT-1' }), job('M3', 'mining_drone', 'On board', { aboard: 'V1' }), job('M4', 'mining_drone', 'On board, out of control range', { aboard: 'V1' }), job('X1', 'heaven_vessel', 'Out of control range')];
const own = [{ device_code: 'M2', device_type: 'mining_drone', status: 'idle', location: 'HOME-BELT-1', operational_capacity: 40 }];

test('fleet: devices of the replicant and of the plan are merged, and what is aboard is where its carrier is', () => {
  const l = devices(own, plan), x = c => l.find(d => d.code === c); assert.equal(l.length, 7, 'every device once'); assert.equal(x('M2').d, own[0]); assert.equal(x('M1').d, null, 'only own ones can be given commands');
  assert.deepEqual(['M1', 'M2', 'S1', 'V1', 'M3', 'M4', 'X1'].map(c => x(c).group), ['work', 'idle', 'work', 'way', 'aboard', 'lost', 'lost']); assert.deepEqual([x('M1').star, x('V1').star, x('M3').star, x('X1').star], ['ANNA', WAY, WAY, 'Unknown']); assert.equal(x('M3').carrier.code, 'V1');
  const alone = devices([{ device_code: 'T1', device_type: 'surge_plate', status: 'in_transit', location: null, operational_capacity: 90, travel: { destination: 'ANNA-1', final_destination: 'BERTA-1' } }]); assert.deepEqual([alone[0].to, alone[0].group, alone[0].star], ['BERTA-1', 'way', WAY], 'without a plan the server’s own words are enough');
});
test('fleet by system: the base first, then what is on the way, and what is aboard below its carrier', () => {
  const l = devices(own, plan), g = groups(l, { base: 'HOME' }); assert.deepEqual(names(g), ['HOME', WAY, 'ANNA', 'Unknown']); assert.equal(g[0].text, '1 working, 1 idle'); assert.equal(g[0].worn, 1);
  assert.deepEqual(g[1].list.map(x => [x.code, x.depth]), [['V1', 0], ['M3', 1], ['M4', 1]]); assert.equal(g.reduce((n, x) => n + x.list.length, 0), 7, 'none twice, none missing');
  const k = groups(l, { by: 'kind' }); assert.equal(k[0].title, 'Mining Drone'); assert.equal(k[0].list.length, 4); assert.match(k[0].text, /1 mining/); assert.ok(k[0].list.every(x => x.depth === 0), 'the carrier is not in this group');
});
test('fleet: the filter wants every word, wherever it stands, and the states narrow it down', () => {
  const l = devices(own, plan), found = o => groups(l, { base: 'HOME', ...o }).flatMap(codes).sort(); assert.deepEqual(found({ find: 'mining home' }), ['M2']); assert.deepEqual(found({ find: 't-2' }), ['S1']); assert.deepEqual(found({ find: 'm3' }), ['M3'], 'also without its carrier'); assert.deepEqual(found({ find: 'nowhere' }), []);
  assert.deepEqual(found({ state: 'worn' }), ['M2']); assert.deepEqual(found({ state: 'aboard' }), ['M3']); assert.deepEqual(found({ state: 'lost', find: 'heaven' }), ['X1']); assert.ok(matches(l[0], '')); assert.ok(isIn(l[0], null));
});
test('fleet: devices that name each other as carrier neither loop nor disappear', () => {
  const l = devices([], [job('A', 'surge_plate', 'On board', { aboard: 'B' }), job('B', 'surge_plate', 'On board', { aboard: 'A' }), job('C', 'mining_drone', 'On board', { aboard: 'GONE' })]); assert.deepEqual(groups(l).flatMap(codes).sort(), ['A', 'B', 'C']);
});
