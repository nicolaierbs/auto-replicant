// Trip to Sol: only with a second replicant at home that may act there and a Maintenance Drone for the slingshot, every shot exactly once, and back again
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';
import { isFreeText } from '../advisor.js';
import { permitted } from '../control.js';

const ME = 'AAAAAAAA', TWO = 'EEEEEEEE', SHIP = 'BBBBBBBB', FAR = 'BBBBBBB2', HUB = 'CCCCCCCC', SLING = 'FD000001', BACK = 'FD000002', MATRIX = 'AB000001', EMPTY = 'AB000002', B1 = 'F0000001', B2 = 'F0000002', B = 'HOME-BELT-1', iso = t => new Date(t).toISOString(), star = o => String(o || '').split('-')[0];
function world({ second = true, shared = true, bots = [B1, B2], backLink = MATRIX, solBot = false } = {}) {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], place: B, host: SHIP, flight: null, jump: null, print: null, shared, second, refused: null, lost: null, scans: 0, repair: true, late: false };
  const d = (device_code, device_type, x = {}) => ({ device_code, device_type, replicant_code: ME, status: 'idle', location: B, stowed_in_device_code: null, attached_to_device_code: null, operational_capacity: 100, features: [], ...x }), aboard = (ship, x) => ({ stowed_in_device_code: ship, location: null, status: 'stowed', ...x });
  w.dev = [d(SHIP, 'heaven_vessel', { features: ['print', 'surge', 'cradle'] }), d(MATRIX, 'replicant_matrix', aboard(SHIP)), d(SLING, 'ftl_slingshot', aboard(SHIP, { link: EMPTY })), d(HUB, 'system_hub', { location: 'HOME-2-L5', status: 'active', features: ['cradle', 'relay'] }), d('FA000001', 'ftl_relay', { location: 'HOME-2-L4', status: 'relaying' }), ...bots.map(c => d(c, 'maintenance_drone')),
    d(FAR, 'heaven_vessel', { location: 'SOL-OORT', features: ['print', 'surge', 'cradle'] }), d(EMPTY, 'empty_replicant_matrix', aboard(FAR)), d(BACK, 'ftl_slingshot', aboard(FAR, { link: backLink })), ...(solBot ? [d('F0000009', 'maintenance_drone', aboard(FAR))] : [])];
  const dev = c => w.dev.find(x => x.device_code === c), sys = n => ({ system_scanned: n !== 'SOL' || w.scans > 0, star: { designation: n, position: { x: n === 'SOL' ? 281 : n === 'ANNA' ? 5 : 0, y: 0, z: 0 } }, entry_point: n + '-2-L4', planets: [1, 2].map(i => ({ designation: n + '-' + i, type: 'dwarf', orbital_distance_au: i, scanned: true })), asteroid_belt: { belts: [{ designation: n + '-BELT-1', inner_radius_au: 3, outer_radius_au: 4, resources: { conductive: 'rich' } }] }, outer_system: {} });
  const where = x => x.location || (dev(x.stowed_in_device_code) || {}).location, visible = x => star(where(x)) === star(w.place) && (!w.jump || w.late);
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicant_cooperation: w.shared ? 'shared' : 'individual', replicants: [{ replicant_code: ME, current_star: star(w.place) }, ...(w.second ? [{ replicant_code: TWO, current_star: 'HOME' }] : [])] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'maintenance_drone', print_time: 900, resources: { conductive: 80 } }, { device_type: 'survey_drone', print_time: 300, resources: { conductive: 30 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { conductive: 500 } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p.includes('/stars')) return { replicant_position: { x: 0, y: 0, z: 0 }, stars: ['HOME', 'ANNA', 'SOL'].map(n => ({ designation: n, position: sys(n).star.position, explored: true, distance_from_replicant: sys(n).star.position.x })) };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]); if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: p.includes(TWO) ? [] : structuredClone(w.dev.filter(visible)).map(({ link, ...x }) => x) }; // the list does not show links
    if (p.startsWith('/devices/')) { const x = dev(p.slice(9)); return { ...x, linked_device: x.link || null }; }
    if (p === '/replicants/' + TWO) return { name: 'T-2', location: 'HOME-2-L5', hosted_device_code: HUB };
    if (w.jump && !w.late) throw Object.assign(new Error('Replicant is offline'), { status: 409 });
    return { name: 'T-1', location: w.flight ? null : w.place, travel: w.flight, hosted_device_code: w.host, printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => {
    const [, kind, c, what] = p.split('/'), x = kind === 'devices' ? dev(c) : null; if (w.refused && w.refused(b, what)) throw new Error('refused'); w.post.push([x ? c : what, b.command || b.destination || b.target || b.device_type || ''].join(' ').trim());
    if (what === 'print') { assert.ok(!w.print); w.print = { device_type: b.device_type, started_at: iso(w.t), completes_at: iso(w.t + 300000) }; }
    if (what === 'travel') { assert.ok(!w.print); w.flight = { destination: b.destination, arrives_at: iso(w.t + 20000) }; }
    if (what === 'scan') { assert.equal(w.place, 'SOL-OORT'); w.scans++; return sys('SOL'); }
    if (what === 'teleport') { const g = dev(b.target), m = dev(g.link), ship = dev(m.stowed_in_device_code); assert.equal(g.location, w.place, 'not set up here'); assert.ok(g.operational_capacity >= 80, 'worn'); assert.ok(!w.print); assert.ok(!w.jump, 'fired twice'); if (!w.late) g.operational_capacity = 5; const old = w.dev.find(q => q.device_type === 'replicant_matrix'); old.device_type = 'empty_replicant_matrix'; m.device_type = 'replicant_matrix'; w.jump = { until: w.t + 30000, place: ship.location, host: ship.device_code, worn: g }; }
    if (x) { assert.ok(visible(x), 'out of range'); if (b.command === 'deploy') Object.assign(x, { stowed_in_device_code: null, location: w.place, status: 'idle' }); if (b.command === 'set_directive') Object.assign(x, { status: 'coordinating', ami_directive: { name: b.directive } }); }
    if (w.lost === what) { w.lost = null; throw new Error('timeout'); } return {};
  };
  const patch = async (p, b) => { w.post.push('PATCH ' + p + ' ' + JSON.stringify(b)); w.shared = b.replicant_cooperation === 'shared'; return {}; };
  const sp = new Store({ get, post, patch, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'sol-')), 'state.json'), () => w.t); sp.live = true;
  const planner = new Planner(sp); planner.p.auto = {}; Object.assign(planner.p, { on: true, place: B }); const old = () => { for (const a of Object.values(sp.d.responses)) a.t = 0; }, tell = (t, ok) => { old(); return runCommand(t, { sp, planner, ok }); };
  const run = async n => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.jump && w.jump.until <= w.t) { w.place = w.jump.place; w.host = w.jump.host; w.jump.worn.operational_capacity = 5; w.jump = null; } if (w.flight && Date.parse(w.flight.arrives_at) <= w.t) { w.place = dev(w.host).location = w.flight.destination; w.flight = null; }
    if (w.print && Date.parse(w.print.completes_at) <= w.t) { w.dev.push(d((0xD0000000 + w.dev.length).toString(16).toUpperCase(), w.print.device_type)); w.print = null; }
    if (w.repair) for (const g of w.dev) if (g.device_type === 'ftl_slingshot' && g.location && w.dev.some(q => q.ami_directive && star(q.location) === star(g.location))) g.operational_capacity = Math.min(100, g.operational_capacity + 5); old(); await planner.tick(); } };
  return { w, sp, planner, tell, run, dev, text: async () => { old(); return ((await planner.snapshot()).sol || {}).text; } };
}
const TRIP = [B2 + ' set_directive', SLING + ' deploy', 'teleport ' + SLING, 'scan', BACK + ' deploy', 'teleport ' + BACK];

test('there and back: slingshot set up, scanned once, back again, and done once the slingshot is repaired', async () => {
  const u = world(), { w, planner, tell, run, text, dev } = u, ask = 'set a course for Sol'; assert.equal(isFreeText(ask), false);
  const a = await tell(ask); assert.equal(a.question, 'Travel to Sol'); assert.match(a.text, /releases your account into the wider game for good/); assert.match(a.text, /Maintenance Drone is on patrol/); assert.equal(planner.p.sol, null);
  assert.match((await tell(ask, true)).text, /Now: it will assign Maintenance Drone F0000002 to the slingshot\. Type “cancel trip to Sol”/); assert.match((await tell('travel to sol')).text, /ordered already/); assert.match((await tell('plan')).text, /Trip to Sol: next: assign/);
  await run(4); assert.deepEqual(w.post, TRIP.slice(0, 3)); assert.match(await text().catch(() => 'teleported'), /teleported/); await run(3); assert.equal(w.place, 'SOL-OORT'); await run(7); assert.deepEqual(w.post, TRIP); assert.equal(w.place, B); assert.equal(w.host, SHIP); assert.equal(w.scans, 1);
  assert.match(await text(), /T-1 is back\. FTL Slingshot FD000001 is at \d+% and gets repaired by Maintenance Drone F0000002/); assert.ok(planner.hasWork); await run(20); assert.equal(planner.p.sol, null); assert.ok(dev(SLING).operational_capacity >= 80); assert.deepEqual(w.post, TRIP, 'nothing twice');
  assert.ok(planner.p.on); assert.ok(planner.p.log.some(x => /The trip to Sol is finished, the slingshot is at 80% again/.test(x.text))); assert.match((await tell('travel to Sol')).text, /Careful: the slingshot at Sol was used on your last trip/);
});
test('nobody at home, no trip: second replicant, active hub and shared devices first', async () => {
  const u = world({ second: false, shared: false }), { w, planner, tell, run, text, dev } = u; await tell('travel to Sol', true); await run(3); assert.match(await text(), /^waits until a second replicant lives in HOME, type “replicate”/); assert.equal(planner.hasWork, false, 'waiting alone keeps no Mac awake');
  w.second = true; dev(HUB).status = 'idle'; await run(2); assert.match(await text(), /waits until the System Hub in HOME is active/); planner.p.hubMove = { goal: 'HOME-2-L5', hub: HUB, finished: false }; assert.match(await text(), /active at HOME-2-L5/); planner.p.hubMove = null; dev(HUB).status = 'active';
  await run(2); assert.match(await text(), /waits until T-2 may use the devices of T-1, type “share devices”/); assert.deepEqual(w.post, []);
  const a = await tell('share devices'); assert.equal(a.question, 'Share devices'); assert.match(a.text, /setting of your account.*other players get no access/); assert.deepEqual(w.post, []); assert.match((await tell('share devices', true)).text, /now share all devices/); assert.deepEqual(w.post, ['PATCH /accounts/me {"replicant_cooperation":"shared"}']); assert.match((await tell('share devices')).text, /already/);
  await run(20); assert.equal(w.scans, 1); assert.equal(w.place, B); assert.equal(permitted('PATCH', '/accounts/me'), false, 'the browser still cannot change the account');
});
test('orders of the vessel come first, and no new print holds it up afterwards', async () => {
  const u = world(), { w, planner, tell, run, text } = u; await tell('travel to Sol', true); planner.p.footholdQueue = [{ star: 'ANNA', needs: 'copy', kit: '' }]; planner.p.departure = B; assert.match(await text(), /comes after the foothold at ANNA/); planner.p.footholdQueue = []; planner.p.departure = null; planner.p.clone = { since: 0 }; assert.match(await text(), /comes after the copy/); planner.p.clone = null;
  w.print = { device_type: 'survey_drone', started_at: iso(w.t), completes_at: iso(w.t + 60000) }; planner.p.prints = ['survey_drone', 'survey_drone']; await run(3); assert.match(await text(), /leaves once your vessel has finished printing/); await run(30); assert.ok(w.post.includes('teleport ' + SLING)); assert.ok(w.post.indexOf('teleport ' + BACK) < (w.post.findIndex(x => /^print/.test(x)) + 1 || Infinity), 'prints again only once it is back'); assert.ok(w.post.some(x => x === 'print survey_drone'));
});
test('the base keeps its Maintenance Drone: with only one, a second is printed first', async () => {
  const u = world({ bots: [B1] }), { w, planner, tell, run } = u; await tell('travel to Sol', true); await run(2); assert.deepEqual(w.post, ['print maintenance_drone']); assert.ok(planner.p.log.some(x => /Maintenance Drone added to the print list/.test(x.text))); await run(60);
  assert.equal(w.post.filter(x => /^print/.test(x)).length, 1); assert.equal(w.scans, 1); assert.equal(w.place, B); assert.ok(!w.post.includes(B1 + ' set_directive'));
});
test('a lost reply does not fire twice, and three refusals end the order before it has left', async () => {
  const u = world(); u.w.lost = 'teleport'; await u.tell('travel to Sol', true); await u.run(40); assert.deepEqual(u.w.post, TRIP); assert.equal(u.planner.p.sol, null);
  const l = world(); l.w.late = true; await l.tell('travel to Sol', true); await l.run(40); assert.deepEqual(l.w.post, TRIP, 'also while the server still reports the old place'); assert.equal(l.w.place, B);
  const v = world(); v.w.refused = (b, what) => what === 'teleport'; await v.tell('travel to Sol', true); await v.run(80); assert.equal(v.planner.p.sol, null); assert.equal(v.w.place, B); assert.ok(v.planner.p.log.some(x => /The trip to Sol is called off/.test(x.text))); assert.ok(v.planner.p.on);
});
test('a slingshot at Sol that leads elsewhere is not used by itself, and home goes on meanwhile', async () => {
  const u = world({ backLink: 'AB0000FF' }), { w, planner, tell, run, text, dev } = u; w.dev.push({ ...dev(EMPTY), device_code: 'AB0000FF', stowed_in_device_code: 'BBBBBBB3' }, { ...dev(FAR), device_code: 'BBBBBBB3', location: 'ELSE-1' });
  await tell('travel to Sol', true); await run(30); assert.equal(w.place, 'SOL-OORT'); assert.equal(w.scans, 1); assert.match(await text(), /does not seem to lead to the vessel at home\. Type “come back from Sol” to use it anyway/); assert.ok(planner.p.on); assert.match((await tell('foothold ANNA')).text, /is at Sol, and its vessel at home stands empty/); assert.match((await tell('scout')).text, /is at Sol/);
  assert.equal(planner.p.log.filter(x => /does not seem to lead/.test(x.text)).length, 1, 'one message is enough'); dev(BACK).link = MATRIX; await tell('come back from Sol', true); await run(10); assert.equal(w.place, B);
});
test('staying: nothing is ordered for the empty vessel until it comes back; a Maintenance Drone that is at Sol stays with the slingshot', async () => {
  const u = world({ solBot: true }), { w, planner, tell, run, text } = u; assert.match((await tell('travel to Sol and stay')).text, /stays there until you type/); await tell('travel to Sol and stay', true); await run(20); assert.equal(w.place, 'SOL-OORT'); assert.match(await text(), /stays there until you type “come back from Sol”/); assert.equal(planner.hasWork, false);
  const n = w.post.length; planner.p.departure = B; planner.p.foothold = { star: 'ANNA', point: 'ANNA-2-L4', belt: null, home: B, kit: { survey_drone: 1 }, fetch: [], print: { survey_drone: 1 }, visited: [], refused: {}, since: w.t }; planner.p.prints = ['survey_drone']; await run(5); assert.equal(w.post.length, n); planner.p.departure = null; await run(3); assert.equal(w.post.length, n); planner.p.foothold = null; planner.p.prints = [];
  await tell('come back from Sol', true); await run(20); assert.equal(w.place, B); assert.ok(w.post.includes('F0000009 deploy'));
  const v = world({ solBot: true }); await v.tell('travel to Sol', true); await v.run(20); assert.equal(v.w.place, B); const m = v.w.post; assert.ok(m.indexOf('F0000009 deploy') > m.indexOf('scan') && m.indexOf('F0000009 set_directive') < m.indexOf('teleport ' + BACK));
});
test('called off: by command, by staying and by steering yourself, and the chart ignores stars across the galaxy', async () => {
  const u = world({ second: false }), { planner, tell, run } = u, order = () => tell('travel to Sol', true); await order(); assert.match((await tell('cancel trip to Sol')).text, /called off/); assert.equal(planner.p.sol, null); assert.match((await tell('cancel trip to Sol')).text, /No trip/); assert.match((await tell('come back from Sol')).text, /not at Sol/);
  await order(); await tell('stay'); assert.equal(planner.p.sol, null); await order(); planner.manual('/replicants/' + ME + '/travel', { destination: B }); assert.equal(planner.p.sol, null);
  await u.sp.get('/locations/HOME'); await u.sp.get('/locations/ANNA'); await u.sp.get('/replicants/' + ME + '/stars?per_page=50'); await run(1); assert.deepEqual((await planner.snapshot()).chart.stars.map(x => x.star).sort(), ['ANNA', 'HOME']);
});
