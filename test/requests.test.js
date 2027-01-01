// The game server allows 120 reads a minute. With 46 footholds the plan had come close to that, so an hour as busy as a real one is played through here, second by second, and counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { Store } = await import(process.env.STORE || '../store.js');

const MIN = 60000, SIZES = { AAAA0001: 269, AAAA0002: 10, AAAA0003: 204, AAAA0004: 29, AAAA0005: 5, AAAA0006: 60, AAAA0007: 3 }, CODES = Object.keys(SIZES), SYSTEMS = 64, star = i => 'S' + String.fromCharCode(65 + i % 26, 65 + Math.floor(i / 26)), belt = i => star(i % SYSTEMS) + '-BELT-1';
const TYPES = ['heaven_vessel', 'mining_drone', 'survey_drone', 'mining_drone', 'propulsor', 'mining_drone', 'surge_plate', 'maintenance_drone', 'mining_drone'], FLEET = CODES.flatMap((owner, k) => Array.from({ length: SIZES[owner] }, (_, i) => { const device_type = TYPES[i % TYPES.length] === 'heaven_vessel' && i ? 'survey_drone' : TYPES[i % TYPES.length]; return { device_code: 'D' + k + String(i).padStart(3, '0'), replicant_code: owner, device_type, location: belt(i * 7 + k), ...(device_type === 'mining_drone' && i % 5 ? { status: 'mining (carbon)', mining: { resource_type: 'carbon' } } : { status: 'idle' }) }; }));
export function world() {
  const w = { asked: {}, now: 1.8e12, total: 0, commands: 0, sites: {} }; w.at = o => w.sites[o] ||= [1, 2, 3, 4, 5];
  const answer = p => {
    const q = new URL('http://x' + p), kind = q.pathname.replace(/^\/(\w+)\/?.*$/, '$1') + (/BELT/.test(p) ? ' belt' : ''); w.asked[kind] = (w.asked[kind] || 0) + 1; w.total++;
    if (p === '/accounts/me') return { name: 'T', replicants: CODES.map(c => ({ replicant_code: c, current_star: star(0) })) };
    if (q.pathname === '/devices') { const who = q.searchParams.get('replicant_code'), l = FLEET.filter(d => !who || d.replicant_code === who), from = Number(q.searchParams.get('cursor') || 0), n = Math.min(200, Number(q.searchParams.get('limit'))); return { devices: structuredClone(l.slice(from, from + n)), next_cursor: from + n < l.length ? from + n : null }; }
    if (q.pathname === '/inventory') return { locations: [{ location: belt(0), items: [] }], next_cursor: null }; if (p === '/tutorials') return { graduated: true, tutorials: [] }; if (p === '/blueprints') return { blueprints: [] };
    if (/^\/replicants\/\w+$/.test(p)) return { replicant_code: p.slice(12), location: belt(0), hosted_device_code: 'D' + CODES.indexOf(p.slice(12)) + '000' };
    if (/BELT/.test(p)) return { location_type: 'belt', resource_sites: w.at(p.slice(11)).map(i => ({ designation: p.slice(11) + '-SITE-' + i, resources_remaining_pct: { carbon: 80, rares: 20, volatiles: 50 } })) }; return { star: { designation: p.slice(11) }, planets: [], system_scanned: true };
  };
  w.sp = new Store({ get: async p => answer(p), post: async () => { w.commands++; return {}; } }, join(mkdtempSync(join(tmpdir(), 'busy-')), 'state.json'), () => w.now, 1e9); w.sp.live = true; clearTimeout(w.sp.timer); w.sp.save = () => {}; return w;
}
// The mix of the evening of 2027-01-01, when 578 devices in 64 systems made 30 events and 9 orders a minute and the Control Room asked 58 times a minute
const KINDS = ['mining.started', 'mining.resource_depleted', 'mining.stopped', 'mining.started', 'device.stowed', 'mining.started', 'mining.resource_depleted', 'mining.stopped', 'travel.departed', 'mining.started', 'mining.relocated', 'search.completed', 'mining.resource_depleted', 'mining.stopped', 'mining.started', 'experience.gained', 'mining.started', 'mining.resource_depleted', 'mining.stopped', 'travel.arrived', 'mining.started', 'site.depleted', 'mining.started', 'device.changed_owner', 'mining.resource_depleted', 'mining.stopped', 'mining.started', 'search.started', 'print.completed', 'transport.delivered'];
const ORDERS = ['start_mining', 'travel', 'start_mining', 'start_mining', 'stow', 'start_mining', 'search', 'start_mining', 'deposit_resources', 'start_mining', 'deactivate', 'start_mining', 'start_mining', 'travel', 'collect_resources', 'start_mining', 'start_mining', 'enqueue_print'];
export async function hour(w, minutes = 60, refreshes = !!process.env.STORE) { // refreshes: until 1.17.1 the status report was written anew 2.5 s after every event
  let n = 0, k = 0, refresh = Infinity; const of = t => FLEET.filter(d => d.device_type === t), miners = of('mining_drone'), searchers = of('survey_drone'), plates = of('surge_plate'), mined = [...new Set(miners.map(d => d.location))];
  for (let s = 0; s < minutes * 60; s++) {
    w.now += 1000;
    if (s % 2 === 0) { const event = KINDS[n % KINDS.length], area = event.split('.')[0], d = (area === 'search' ? searchers : area === 'travel' ? plates : miners)[n * 13 % 27], place = event === 'search.completed' && w.empty || d.location, sites = w.at(place), site = event === 'search.completed' ? Math.max(0, ...sites) + 1 : sites[n % sites.length]; if (event === 'site.depleted') { w.sites[place] = sites.filter(x => x !== site); w.empty = place; } if (event === 'search.completed') sites.push(site); w.sp.applyEvent({ id: 'e' + n, event, category: area, created_at: new Date(w.now).toISOString(), ...(area === 'experience' ? {} : { device_code: d.device_code, device_type: area === 'print' ? 'autofactory' : d.device_type }), replicant_code: d.replicant_code, location: place, star: place.split('-')[0], payload: area === 'experience' ? { amount: 5 } : { location: place, resource_type: 'carbon', site: place + '-SITE-' + site } }); n++; refresh = Math.min(refresh, w.now + 2500); }
    if (s % 10 === 0) { await w.sp.situation(); for (const o of mined) await w.sp.get('/locations/' + o); }
    if (s % 20 === 1) for (let i = 0; i < 3; i++) { const command = ORDERS[k++ % ORDERS.length], d = (/mining|deactivate/.test(command) ? miners : command === 'search' ? searchers : plates)[k * 7 % 30]; await w.sp.act('POST', '/devices/' + d.device_code, { command, ...(command === 'start_mining' ? { resource_type: 'rares' } : {}) }); }
    if (refreshes && w.now >= refresh) { refresh = Infinity; await w.sp.situation(); }
  }
  return w;
}

test('requests: an hour with 580 devices, 64 systems and 30 events a minute stays far below the limit', async () => {
  const w = await hour(world()), perMinute = w.total / 60; if (process.env.STORE || process.env.SHOW) console.log(Math.round(perMinute * 10) / 10, 'a minute', w.asked, w.commands, 'orders');
  assert.ok(perMinute < 25, Math.round(perMinute) + ' reads a minute: ' + JSON.stringify(w.asked));
});

const A = CODES[0], C = CODES[2], list = c => '/devices?limit=200&replicant_code=' + c, freshLists = w => CODES.filter(c => w.sp.isFresh(list(c)));
test('requests: what a drone does only renews the list of its owner, a carrier those of everyone, and only after a while', async () => {
  const w = world(), event = (id, event, x) => w.sp.applyEvent({ id, event, category: event.split('.')[0], ...x }); await w.sp.situation(); w.now += 20000; assert.equal(freshLists(w).length, 7);
  event('1', 'search.started', { device_code: 'D2002', device_type: 'survey_drone', replicant_code: C }); w.now += 1000; assert.equal(freshLists(w).length, 7, 'that can wait'); w.now += 5000; assert.deepEqual(freshLists(w), CODES.filter(c => c !== C)); await w.sp.situation(); w.now += 30000; assert.equal(freshLists(w).length, 7);
  for (const [i, x] of [['travel.arrived', { device_type: 'surge_plate' }], ['device.stowed', { device_type: 'mining_drone' }], ['print.completed', { device_type: 'autofactory' }], ['repair.completed', { device_type: 'maintenance_drone' }], ['search.started', { device_type: undefined }]].entries()) { event('x' + i, x[0], { device_code: 'D0009', replicant_code: A, ...x[1] }); w.now += 1000; assert.equal(freshLists(w).length, 0, x[0]); await w.sp.situation(); w.now += 30000; }
  assert.equal(freshLists(w).length, 7); event('2', 'print.started', { device_code: 'D0009', device_type: 'autofactory', replicant_code: A }); assert.ok(w.sp.isFresh('/replicants/' + A), 'nobody lives in an Autofactory'); event('3', 'print.started', { device_type: undefined, device_code: null, replicant_code: A }); w.now += 9000; assert.ok(!w.sp.isFresh('/replicants/' + A));
});
test('requests: an order to a drone renews one list, everything else all that may have changed', async () => {
  const w = world(), hosts = () => CODES.filter(c => !w.sp.isFresh('/replicants/' + c)), stock = '/inventory?limit=50', act = (code, command) => w.sp.act('POST', '/devices/' + code, { command }), settle = async () => { w.now += 1000; await w.sp.situation(); w.now += 1000; }; await w.sp.situation(); w.now += 1000;
  await act('D2001', 'deactivate'); assert.deepEqual(freshLists(w), CODES.filter(c => c !== C), 'at once, without waiting for the event'); assert.ok(w.sp.isFresh(stock)); assert.deepEqual(hosts(), []); await settle();
  await act('D2001', 'stow'); assert.equal(freshLists(w).length, 0, 'the vessel may belong to another replicant'); assert.deepEqual(hosts(), []); assert.ok(w.sp.isFresh(stock)); await settle(); await act('D9999', 'travel'); assert.deepEqual(hosts(), CODES, 'an unknown device may be anything'); await settle();
  await act('D2000', 'travel'); assert.deepEqual(hosts(), [C], 'a replicant lives in this vessel'); await settle(); await act('D2000', 'enqueue_print'); assert.ok(!w.sp.isFresh(stock)); await settle();
  await w.sp.act('POST', '/replicants/' + A + '/travel', { destination: 'X' }); assert.deepEqual(hosts(), [A]); assert.equal(freshLists(w).length, 0); assert.ok(w.sp.isFresh(stock)); await settle();
  const post = w.sp.source.post; w.sp.source.post = async () => { throw Object.assign(new Error('no'), { status: 409 }); }; await assert.rejects(act('D2001', 'start_mining')); assert.deepEqual(freshLists(w), CODES.filter(c => c !== C), 'after a refusal the next try looks first'); w.sp.source.post = post; await settle();
  w.sp.live = false; await act('D2001', 'start_mining'); assert.equal(freshLists(w).length, 0, 'without the event stream nothing is certain'); assert.deepEqual(hosts(), CODES);
});
test('requests: what a drone mines goes straight into the memory, unless its list was just asked for', async () => {
  const w = world(), drone = () => w.sp.devices().find(d => d.device_code === 'D2001'), event = (id, event, payload, x = {}) => w.sp.applyEvent({ id, event, category: 'mining', device_code: 'D2001', device_type: 'mining_drone', replicant_code: C, created_at: new Date(w.now).toISOString(), payload: { location: 'P-BELT-1', ...payload }, ...x }); await w.sp.situation(); w.now += 30000; const before = w.total;
  event('1', 'mining.stopped', { resource_type: 'carbon', quantity_mined: 6 }); assert.equal(drone().status, 'idle'); assert.ok(!drone().mining); await w.sp.act('POST', '/devices/D2001', { command: 'start_mining', resource_type: 'rares' }); assert.equal(drone().status, 'mining (rares)', 'the plan must not take it for a free one until the event comes');
  event('2', 'mining.started', { resource_type: 'rares', availability: 'low', site: 'P-BELT-1-SITE-1' }); assert.deepEqual([drone().mining.resource_type, drone().mining.availability, drone().mining.belt], ['rares', 'low', 'P-BELT-1']); event('3', 'mining.retargeted', { old_resource: 'rares', new_resource: 'carbon' }); assert.equal(drone().mining.resource_type, 'carbon'); event('4', 'mining.resource_depleted', { resource: 'carbon' }); assert.equal(freshLists(w).length, 7); assert.equal(w.total, before);
  event('5', 'mining.stopped', {}, { device_code: 'D2999' }); w.now += 1000; assert.deepEqual(freshLists(w), CODES.filter(c => c !== C), 'an unknown drone has to be looked up'); await w.sp.situation(); w.now += 1000; event('6', 'mining.stopped', {}); assert.equal(drone().status, 'mining (carbon)', 'nobody knows whether the list already has it'); w.now += 25000; assert.ok(!freshLists(w).includes(C));
});
test('requests: a site that ran out is noted without asking for the place again, and the drone that kept it open is free', async () => {
  const w = world(), P = belt(2), path = '/locations/' + P, rest = i => (w.sp.d.responses[path].data.resource_sites.find(x => x.designation === P + '-SITE-' + i) || {}).resources_remaining_pct, event = (id, event, payload) => w.sp.applyEvent({ id, event, category: event.split('.')[0], device_code: 'D2001', device_type: 'mining_drone', replicant_code: C, payload }); await w.sp.situation(); await w.sp.get(path); w.now += 30000; w.sp.devices().find(d => d.device_code === 'D0002').tracking_site = P + '-SITE-1';
  event('1', 'mining.resource_depleted', { location: P, site: P + '-SITE-1', resource: 'carbon' }); assert.deepEqual(rest(1), { carbon: 0, rares: 20, volatiles: 50 }); event('2', 'mining.relocated', { location: P, old_site: P + '-SITE-2', new_site: P + '-SITE-3', resource_type: 'rares' }); assert.equal(rest(2).rares, 0); assert.equal(rest(3).rares, 20); assert.ok(freshLists(w).includes(A));
  event('3', 'site.depleted', { site: P + '-SITE-1' }); assert.equal(rest(1), undefined); w.now += 1000; assert.ok(w.sp.isFresh(path)); assert.ok(!freshLists(w).includes(A)); event('4', 'mining.resource_depleted', { location: P, site: P + '-SITE-9', resource: 'carbon' }); w.now += 1000; assert.ok(!w.sp.isFresh(path), 'a site nobody knew');
});
test('requests: what one event adds to the list of what is out of date does not count for the next ones', async () => {
  const w = world(), P = belt(2), place = '/locations/' + P, map = '/locations/S1AA', event = (id, event, x) => w.sp.applyEvent({ id, event, category: event.split('.')[0], ...x }); for (const p of [place, map]) await w.sp.get(p); w.now += 1000;
  event('1', 'mining.resource_depleted', { payload: { location: P, site: P + '-SITE-1', resource: 'carbon' } }); event('2', 'mining.stopped', { payload: { location: P } }); w.now += 1000; assert.ok(w.sp.isFresh(place), 'until 1.17.1 every stop renewed its belt after the first depleted site');
  event('3', 'system.object_detected', { star: 'S1BB', payload: { object_designation: 'S1BB-OBJ-1' } }); w.now += 1000; assert.ok(w.sp.isFresh(map)); event('4', 'system.scanned', { star: 'S1AA' }); w.now += 1000; assert.ok(!w.sp.isFresh(map), 'an asteroid elsewhere before it changes nothing about that');
});
test('requests: the lists of all replicants come in one go if that takes fewer requests', async () => {
  const w = world(), lists = () => w.sp.d.responses, count = async () => { const n = w.asked.devices || 0; const s = await w.sp.situation(); return [(w.asked.devices || 0) - n, s.units.map(e => e.devices.length)]; }, sizes = Object.values(SIZES); assert.deepEqual(await count(), [3, sizes], 'instead of nine'); w.now += 1000;
  w.sp.outdate('devices', C); assert.deepEqual(await count(), [2, sizes], 'one list alone is asked for by itself'); assert.ok(lists()[list(C) + '&cursor=200']); w.now += 1000; w.sp.outdate('devices'); assert.deepEqual(await count(), [3, sizes]); assert.ok(!lists()[list(C) + '&cursor=200'], 'the second page is part of the first now');
  w.now += 1000; w.sp.outdate('devices'); const get = w.sp.source.get; w.sp.source.get = async p => { if (/^\/devices\?limit=200(&cursor|$)/.test(p)) throw Object.assign(new Error('no'), { status: 400 }); return get(p); }; assert.deepEqual((await count())[1], sizes, 'if the server refuses, each list by itself'); w.sp.source.get = get;
  w.now += 1000; w.sp.outdate('devices'); let once = true; w.sp.source.get = async p => { const a = await get(p); if (p.startsWith('/devices?') && once) { once = false; w.sp.outdate('devices', A); } return a; }; const asked = w.asked.devices; await w.sp.get(list(C)); assert.equal(w.asked.devices - asked, 4, 'a command in between may not be in the answer yet'); assert.ok(w.sp.isFresh(list(C))); assert.ok(!w.sp.isFresh(list(A))); w.sp.source.get = get;
});
test('requests: a scan renews the map of its own system only, and the report says what was asked', async () => {
  const w = world(), [P, Q] = ['/locations/S1AA', '/locations/S1BB']; for (const p of [P, Q]) await w.sp.get(p); w.now += 1000; w.sp.applyEvent({ id: '1', event: 'scan.completed', category: 'scan', device_code: 'D0001', device_type: 'survey_drone', replicant_code: A, star: 'S1AA', payload: { scan_target: 'S1AA-2' } }); assert.deepEqual([P, Q].map(p => w.sp.isFresh(p)), [false, true]);
  w.sp.applyEvent({ id: '2', event: 'scan.completed', category: 'scan', payload: {} }); assert.ok(!w.sp.isFresh(Q), 'without a place it may be any'); await w.sp.act('POST', '/devices/D0001', { command: 'scan' }); assert.deepEqual(w.sp.requests(), { total: 3, kinds: { system: 2, commands: 1 } }); assert.match(await w.sp.summary(), /requests in the last hour \(\d+ /);
  w.now += 30 * MIN; assert.ok(w.sp.requests().total > 3); w.now += 31 * MIN; assert.deepEqual(w.sp.requests(), { total: 0, kinds: {} });
});
test('requests: the lists of the older version with 100 devices per page are gone after the update', () => {
  const w = world(); w.sp.d.responses['/devices?limit=100&replicant_code=' + A] = { kind: 'devices', t: w.now, data: { devices: [{ device_code: 'GONE', mining: {} }] } }; w.sp.d.requestTimes = [1, 2]; w.sp.writeOut(); const again = new Store({}, w.sp.file, () => w.now);
  assert.equal(again.devices().length, 0); assert.ok(!('requestTimes' in again.d));
});
