// Star chart: the data comes from memory alone, and the picture keeps names readable
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartData } from '../stars.js';
import { plane, layout, systems, brief } from '../dashboard/star-chart.js';

const at = (x, y, z) => ({ x, y, z }), relay = (location, more = {}) => ({ device_code: 'F' + location, device_type: 'ftl_relay', status: 'relaying', location, ...more });
const system = (n, position, belt = true) => ['/locations/' + n, { t: 5, data: { system_scanned: true, star: { designation: n, position, color: 'Red', spectral_type: 'M1' }, planets: [{ designation: n + '-1', type: 'dwarf', orbital_distance_au: 1 }], asteroid_belt: belt ? { belts: [{ designation: n + '-BELT-1', inner_radius_au: 2, outer_radius_au: 3, resources: {} }] } : { present: false }, outer_system: {}, life_detected: n === 'ANNA' } }];
const listed = (n, position, explored) => ({ designation: n, position, color: 'Yellow', spectral_type: 'G2', explored });
function situation({ devices = [relay('HOME-1-L4'), relay('ANNA-1-L4')], rep = { name: 'T-1', location: 'HOME-BELT-1' }, plan = {}, remote = [] } = {}) {
  const sp = { d: { responses: Object.fromEntries([system('HOME', at(0, 0, 0)), system('ANNA', at(5, 0, 0)), system('BERTA', at(0, 9, 0), false),
    ['/replicants/A/stars?per_page=50', { t: 9, data: { stars: [listed('HOME', at(0, 0, 0), true), listed('CARLA', at(-4, 3, 6), false)] } }], ['/replicants/A/stars?per_page=12', { t: 1, data: { stars: [listed('CARLA', at(1, 1, 1), true)] } }]]) }, get: () => assert.fail('asked the server') };
  return [{ place: 'HOME-BELT-1', ...plan }, { here: 'HOME-BELT-1', devices, remote, all: [{ rep }] }, sp];
}

test('chart data: known stars, footholds, links in reach and new stars, without asking the server', () => {
  const c = chartData(...situation()), star = n => c.stars.find(x => x.star === n); assert.equal(c.stars.length, 4);
  assert.deepEqual([star('HOME').kind, star('ANNA').kind, star('BERTA').kind, star('CARLA').kind], ['base', 'foothold', null, null]); assert.deepEqual([star('ANNA').ly, star('ANNA').belt, star('ANNA').life, star('BERTA').belt], [5, true, true, false]);
  assert.equal(star('CARLA').explored, false); assert.deepEqual(star('CARLA').position, [-4, 3, 6], 'the newest list counts'); assert.deepEqual(c.links, [['HOME', 'ANNA']]); assert.deepEqual(c.vessels, [{ name: 'T-1', at: 'HOME' }]); assert.deepEqual([c.searches, c.observatories], [[], []]);
  const far = devices => chartData(...situation({ devices })).links; assert.deepEqual(far([relay('HOME-1-L4'), relay('BERTA-1-L4')]), [], '9 light years are too far for relays'); assert.deepEqual(far([relay('HOME-1-L4', { device_type: 'system_hub', status: 'active' }), relay('BERTA-1-L4')]), [['HOME', 'BERTA']]); assert.deepEqual(far([relay('HOME-1-L4'), relay('ANNA-1-L4', { status: 'inactive' })]), []);
  assert.equal(chartData(...situation({ plan: { foothold: { star: 'CARLA' } } })).stars.find(x => x.star === 'CARLA').kind, 'planned');
});
test('chart data: what flies between two stars, with its load and its place in the picture', () => {
  const start = Date.parse('2026-01-01T10:00:00Z'), travel = { origin: 'HOME-BELT-1', destination: 'ANNA-1-L4', final_destination: 'ANNA-BELT-1', departed_at: '2026-01-01T10:00:00Z', arrives_at: '2026-01-01T10:02:00Z', final_arrives_at: '2026-01-01T10:04:00Z' }, fly = (code, type, more) => ({ device_code: code, device_type: type, status: 'in_transit', location: null, travel, ...more });
  const flights = (devices, plan, rep) => chartData(...situation({ devices: [relay('HOME-1-L4'), ...devices], plan, rep })).traffic, plate = fly('P1', 'surge_plate'), drone = c => ({ device_code: c, device_type: 'mining_drone', status: 'stowed', attached_to_device_code: 'P1' });
  assert.deepEqual(flights([plate, drone('M1'), drone('M2')]), [{ code: 'P1', type: 'surge_plate', from: 'HOME', to: 'ANNA', goal: 'ANNA-BELT-1', start, end: start + 240000, load: '2 Mining Drones' }]);
  assert.equal(flights([fly('F1', 'cargo_freighter')])[0].load, ''); assert.match(flights([fly('F1', 'cargo_freighter')], { freight: { F1: { l: { rares: 40 } } } })[0].load, /40 Rares/);
  assert.deepEqual(flights([fly('M1', 'survey_drone', { travel: { ...travel, final_destination: 'HOME-2' } })]), [], 'inside a system it is not on the chart'); assert.deepEqual(flights([fly('V1', 'heaven_vessel')], {}, { name: 'T-1', location: null, hosted_device_code: 'V1' }), [], 'the vessel of a replicant has a sign of its own');
  const stars = [[0, 0, 0], [10, 0, 0], [5, 0, 6]].map((position, i) => ({ star: 'S' + i, position, explored: true, kind: i ? null : 'base' })), way = { code: 'F1', from: 'S0', to: 'S1', start: 0, end: 100, load: '' }, m = (now, v = way) => layout({ stars, traffic: [v] }, { now }).traffic, s = n => layout({ stars }).stars.find(x => x.star === n);
  const near = (a, b) => assert.ok(Math.abs(a - b) < .01, a + ' is not ' + b); near(m(50)[0].x, (s('S0').x + s('S1').x) / 2); near(m(500)[0].y, s('S1').y); near(m(-5)[0].x, s('S0').x); assert.deepEqual(m(50, { ...way, to: 'AWAY' }), []);
});
test('chart data: a vessel between two stars, and where the Observatory looks', () => {
  const travel = { origin: 'HOME-1-L4', destination: 'ANNA-1-L4', departed_at: '2026-01-01T10:00:00Z', arrives_at: '2026-01-01T10:04:00Z' }, start = Date.parse(travel.departed_at);
  assert.deepEqual(chartData(...situation({ rep: { name: 'T-1', location: null, travel } })).vessels, [{ name: 'T-1', at: null, from: 'HOME', to: 'ANNA', start, end: start + 240000 }]);
  assert.deepEqual(chartData(...situation({ rep: { name: 'T-1', location: null, travel: { ...travel, destination: 'HOME-2' } } })).vessels, [{ name: 'T-1', at: 'HOME' }], 'inside a system it stays at the star');
  const scope = { device_code: 'C1', device_type: 'galactic_observatory', status: 'prospecting', location: 'HOME-BELT-1' }, look = more => chartData(...situation({ devices: [relay('HOME-1-L4'), scope], plan: { observatories: [{ hub: 'C1', goal: 'ANNA-1-L5', look: { star: 'HOME', until: 7, ...more } }] } })).searches[0];
  assert.deepEqual(look({ direction: [0, 0, 1] }), { star: 'HOME', direction: [0, 0, 1], until: 7 }); assert.equal(look({ direction: null }), undefined, 'the server chose the direction itself'); const d = look({}).direction; assert.ok(Math.abs(Math.hypot(...d) - 1) < .01); assert.ok(d[1] < 0, 'away from the known stars');
});

let seed = 3; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, NAMES = ['HALPHA', 'BELSHOR', 'CERK', 'PARUEEOR', 'KRYWOR', 'ALUBI', 'PHEHEL', 'UROPNI', 'EDRILY', 'EELDUN', 'ARAEL', 'GALCRES'];
const sky = () => NAMES.map((star, i) => ({ star, position: [200 + rand() * 14, -150 + rand() * 10, 135 + rand() * 9], explored: true, kind: i === 0 ? 'base' : i % 3 === 0 ? 'foothold' : null }));
const overlap = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
test('the picture shows the widest side of space and does not depend on the order', () => {
  const l = [[0, 0, 0], [10, 0, 0], [5, .1, 4], [2, -.1, -3]], a = plane(l), b = plane([...l].reverse()); assert.ok(Math.abs(a.axes[0][0]) > .95 && Math.abs(a.axes[1][2]) > .95, JSON.stringify(a.axes)); for (let i = 0; i < 2; i++) for (let k = 0; k < 3; k++) assert.ok(Math.abs(a.axes[i][k] - b.axes[i][k]) < 1e-6);
  assert.equal(layout({ stars: [] }), null); for (const n of [1, 2]) for (const x of layout({ stars: sky().slice(0, n) }).stars) assert.ok(Number.isFinite(x.x + x.y + x.label.tx), n + ' stars');
});
test('all stars and names stay in the picture, and names hardly ever cover each other or a star', () => {
  let covered = 0; const rounds = 40; for (let i = 0; i < rounds; i++) {
    const m = layout({ stars: sky(), links: [['HALPHA', 'PARUEEOR'], ['HALPHA', 'PHEHEL']], vessels: [{ name: 'T-1', at: 'HALPHA' }, { name: 'T-2', at: 'HALPHA' }] });
    for (const x of m.stars) { assert.ok(x.x - x.ring >= 0 && x.x + x.ring <= m.width && x.y - x.ring >= 0 && x.y + x.ring <= m.height); assert.ok(x.label.x >= 0 && x.label.x + x.label.w <= m.width && x.label.y >= 0 && x.label.y + x.label.h <= m.height, x.star); }
    assert.deepEqual(m.vessels.map(v => v.text), ['T-1, T-2'], 'one sign for both'); assert.equal(m.links.length, 2);
    for (const x of m.stars) covered += m.stars.filter(q => q !== x && (overlap(x.label, q.label) || overlap(x.label, { x: q.x - q.ring, y: q.y - q.ring, w: 2 * q.ring, h: 2 * q.ring }))).length;
  } assert.ok(covered / (rounds * NAMES.length) < .06, covered + ' covered');
});
test('a vessel under way is on the line between its stars, and the arrow points where the Observatory looks', () => {
  const stars = [[0, 0, 0], [10, 0, 0], [5, 0, 6], [5, 0, -6]].map((position, i) => ({ star: 'S' + i, position, explored: true, kind: i ? null : 'base' })), m = layout({ stars, vessels: [{ name: 'T-1', at: null, from: 'S0', to: 'S1', start: 0, end: 100 }], searches: [{ star: 'S0', direction: [0, 0, 1], until: 5 }, { star: 'S1', direction: [0, 0, -1], until: 9 }] }, { now: 25 }), [a, b, up] = m.stars;
  assert.ok(Math.abs(m.vessels[0].x - (a.x + (b.x - a.x) / 4)) < .01 && Math.abs(m.vessels[0].y - (a.y + (b.y - a.y) / 4)) < .01); const [s, z] = m.searches; assert.equal(z.until, 9); assert.ok(Math.sign(z.y2 - z.y1) === -Math.sign(s.y2 - s.y1), 'each search has an arrow of its own'); assert.ok(((s.x2 - s.x1) * (up.x - (a.x + b.x) / 2) + (s.y2 - s.y1) * (up.y - (a.y + b.y) / 2)) > 0, 'same side as S2');
  assert.deepEqual(layout({ stars, searches: [{ star: 'S0', direction: [0, 1, 0], until: 5 }] }).searches, [], 'straight out of the picture there is nothing to draw');
});
test('what is known about a system comes together, and the most urgent thing stands below its name', () => {
  const span = t => 'in ' + t, l = systems({ footholds: [{ star: 'HOME', base: true }, { star: 'ANNA' }, { star: 'BERTA', planned: 'printing' }, { star: 'CARLA' }, { star: 'DORA' }], deposits: { places: [{ place: 'HOME-BELT-1', sites: [1, 2], searching: 1 }, { place: 'HOME-3-1', sites: [1], searching: 0 }, { place: 'CARLA-BELT-1', sites: [], searching: 2 }] }, diverts: [{ object: 'ANNA-OBJ-2', until: 9 }, { object: 'ANNA-OBJ-1', until: 4 }], requests: [{ place: 'ANNA-1', title: 'A' }], helps: [{ place: 'HOME-2', title: 'B' }], chart: { observatories: [{ code: 'C1', star: 'DORA', text: 'rests' }] } }), what = n => brief(l.get(n), span);
  assert.deepEqual([l.get('HOME').sites, l.get('HOME').searching, l.get('ANNA').asteroids.map(x => x.until), l.get('DORA').observatories[0].text], [3, 1, [4, 9], 'rests']); assert.deepEqual(['HOME', 'ANNA', 'BERTA', 'CARLA', 'DORA', 'NOWHERE'].map(what), ['asks for help', 'asteroid in 4', 'being set up', 'searching', '', '']); l.get('HOME').requests = []; assert.equal(what('HOME'), '3 sites'); assert.equal(systems(null).size, 0);
});
test('a full chart: numbers and signs stay readable, on a phone too', () => {
  for (const [width, height, small] of [[770, 650, false], [343, 463, true]]) for (let i = 0; i < 10; i++) {
    const stars = [0, 1, 2].flatMap(k => sky().map(x => ({ ...x, star: x.star + k, kind: k || x.kind !== 'base' ? (x.kind && k ? 'foothold' : null) : 'base', sub: k === 1 ? 'asteroid in 9 h' : '' }))), m = layout({ stars, vessels: [{ name: 'T-1', at: 'HALPHA0' }, { name: 'T-2', from: 'HALPHA0', to: 'CERK1', start: 0, end: 10 }], observatories: [{ star: 'HALPHA0' }, { star: 'HALPHA0' }] }, { width, height, small, now: 5 }), big = m.stars.filter(x => x.kind);
    for (const [k, a] of big.entries()) for (const b of big.slice(k + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * .8, a.star + ' covers ' + b.star); assert.deepEqual(m.vessels.map(v => v.text), ['T-1', 'T-2', '2 Observatories']); for (const [k, v] of m.vessels.entries()) { assert.ok(v.box.x >= -1 && v.box.x + v.box.w <= width + 1 && v.box.y >= -1 && v.box.y + v.box.h <= height + 1); for (const o of m.vessels.slice(k + 1)) assert.ok(!overlap(v.box, o.box), 'signs cover each other'); }
  }
});
test('chart data: the Observatory is shown where it stands, with what it does next', () => {
  const scope = { device_code: 'C1', device_type: 'galactic_observatory', status: 'idle', location: 'HOME-1-L5' }, seat = (more, plan) => { const [p, s, sp] = situation({ devices: [relay('HOME-1-L4'), { ...scope, ...more }], plan: { auto: { observatory: true }, ...plan } }); return chartData(p, s, sp, 5).observatories[0] || null; };
  assert.deepEqual(seat({}, {}), { code: 'C1', star: 'HOME', text: 'HOME is next' }); assert.match(seat({}, { watched: { HOME: { t: 1 } } }).text, /has searched from every foothold/); assert.equal(seat({}, { auto: {} }).text, 'has nothing to do'); assert.equal(seat({ travel: { destination: 'ANNA' }, location: null }, {}), null);
});
