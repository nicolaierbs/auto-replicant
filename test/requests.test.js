// The game server allows 120 reads a minute. With 46 footholds the plan had come close to that, so an hour as busy as a real one is played through here, second by second, and counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { Store } = await import(process.env.STORE || '../store.js');

const MIN = 60000, SIZES = { AAAA0001: 159, AAAA0002: 2, AAAA0003: 176, AAAA0004: 9, AAAA0005: 10 }, CODES = Object.keys(SIZES), star = i => 'S' + String.fromCharCode(65 + i % 26, 65 + Math.floor(i / 26)), belt = i => star(i % 46) + '-BELT-1';
const FLEET = CODES.flatMap((owner, k) => Array.from({ length: SIZES[owner] }, (_, i) => ({ device_code: 'D' + k + String(i).padStart(3, '0'), replicant_code: owner, device_type: i ? i % 3 ? 'mining_drone' : 'survey_drone' : 'heaven_vessel', location: belt(i * 7 + k), status: i % 3 === 1 && i % 2 ? 'mining' : 'idle' })));
export function world() {
  const w = { asked: {}, now: 1.8e12, total: 0 };
  const answer = p => {
    const q = new URL('http://x' + p), kind = q.pathname.replace(/^\/(\w+)\/?.*$/, '$1') + (/BELT/.test(p) ? ' belt' : ''); w.asked[kind] = (w.asked[kind] || 0) + 1; w.total++;
    if (p === '/accounts/me') return { name: 'T', replicants: CODES.map(c => ({ replicant_code: c, current_star: star(0) })) };
    if (q.pathname === '/devices') { const l = FLEET.filter(d => d.replicant_code === q.searchParams.get('replicant_code')), from = Number(q.searchParams.get('cursor') || 0), n = Math.min(200, Number(q.searchParams.get('limit'))); return { devices: l.slice(from, from + n), next_cursor: from + n < l.length ? from + n : null }; }
    if (q.pathname === '/inventory') return { locations: [{ location: belt(0), items: [] }], next_cursor: null }; if (p === '/tutorials') return { graduated: true, tutorials: [] }; if (p === '/blueprints') return { blueprints: [] };
    if (/^\/replicants\/\w+$/.test(p)) return { replicant_code: p.slice(12), location: belt(0), hosted_device_code: 'D' + CODES.indexOf(p.slice(12)) + '000' };
    if (/BELT/.test(p)) return { location_type: 'belt', resource_sites: [] }; return { star: { designation: p.slice(11) }, planets: [], system_scanned: true };
  };
  w.sp = new Store({ get: async p => answer(p), post: async () => ({}) }, join(mkdtempSync(join(tmpdir(), 'busy-')), 'state.json'), () => w.now, 1e9); w.sp.live = true; clearTimeout(w.sp.timer); w.sp.save = () => {}; return w;
}
export async function hour(w, minutes = 60) {
  let n = 0, refresh = Infinity; const miners = FLEET.filter(d => d.device_type === 'mining_drone'), searchers = FLEET.filter(d => d.device_type === 'survey_drone'), mined = [...new Set(FLEET.filter(d => d.status === 'mining').map(d => d.location))];
  const KINDS = ['mining.started', 'mining.relocated', 'mining.resource_depleted', 'mining.started', 'travel.departed', 'mining.stopped', 'site.depleted', 'travel.arrived', 'mining.started', 'mining.resource_depleted', 'search.started', 'mining.relocated', 'search.completed', 'mining.started', 'repair.completed']; // the mix of 2026-12-30: 15 a minute
  for (let s = 0; s < minutes * 60; s++) {
    w.now += 1000;
    if (s % 4 === 0) { const event = KINDS[n % KINDS.length], d = (/^search/.test(event) ? searchers : miners)[n * 13 % 100], place = d.location; w.sp.applyEvent({ id: 'e' + n++, event, category: event.split('.')[0], device_code: d.device_code, device_type: d.device_type, replicant_code: d.replicant_code, location: place, star: place.split('-')[0], payload: { location: place, site: place + '-SITE-1' } }); refresh = Math.min(refresh, w.now + 2500); }
    if (s % 10 === 0) { await w.sp.situation(); for (const o of mined) await w.sp.get('/locations/' + o); }
    if (s % 40 === 5) { const d = miners[s % 90]; await w.sp.act('POST', '/devices/' + d.device_code, { command: 'start_mining', resource_type: 'rares' }); } // 4 to 5 orders of the plan a minute
    if (w.now >= refresh) { refresh = Infinity; await w.sp.situation(); }
  }
  return w;
}

test('requests: an hour with 356 devices, 46 systems and 15 events a minute stays far below the limit', async () => {
  const w = await hour(world()), perMinute = w.total / 60; if (process.env.STORE || process.env.SHOW) console.log(Math.round(perMinute), 'a minute', w.asked);
  assert.ok(perMinute < 30, Math.round(perMinute) + ' reads a minute: ' + JSON.stringify(w.asked));
});

const A = CODES[0], C = CODES[2], list = c => '/devices?limit=200&replicant_code=' + c, freshLists = w => CODES.filter(c => w.sp.isFresh(list(c)));
test('requests: what a drone does only renews the list of its owner, a carrier those of everyone', async () => {
  const w = world(), event = (id, event, x) => w.sp.applyEvent({ id, event, category: event.split('.')[0], ...x }); await w.sp.situation(); w.now += 10000; assert.equal(freshLists(w).length, 5);
  event('1', 'mining.started', { device_code: 'D2001', device_type: 'mining_drone', replicant_code: C }); w.now += 1000; assert.deepEqual(freshLists(w), CODES.filter(c => c !== C)); await w.sp.situation(); w.now += 10000; assert.equal(freshLists(w).length, 5);
  for (const [i, x] of [['travel.arrived', { device_type: 'surge_plate' }], ['device.stowed', { device_type: 'mining_drone' }], ['print.completed', { device_type: 'autofactory' }], ['repair.completed', { device_type: 'maintenance_drone' }], ['mining.started', { device_type: undefined }]].entries()) { event('x' + i, x[0], { device_code: 'D0009', replicant_code: A, ...x[1] }); w.now += 1000; assert.equal(freshLists(w).length, 0, x[0]); await w.sp.situation(); w.now += 10000; }
  assert.equal(freshLists(w).length, 5); event('2', 'print.started', { device_code: 'D0009', device_type: 'autofactory', replicant_code: A }); assert.ok(w.sp.isFresh('/replicants/' + A), 'nobody lives in an Autofactory'); event('3', 'print.started', { device_type: undefined, device_code: null, replicant_code: A }); w.now += 9000; assert.ok(!w.sp.isFresh('/replicants/' + A));
});
test('requests: an order to a drone renews one list, everything else all that may have changed', async () => {
  const w = world(), hosts = () => CODES.filter(c => w.sp.isFresh('/replicants/' + c)).length, stock = '/inventory?limit=50', act = (code, command) => w.sp.act('POST', '/devices/' + code, { command }), settle = async () => { w.now += 1000; await w.sp.situation(); w.now += 1000; }; await w.sp.situation(); w.now += 1000;
  await act('D2001', 'start_mining'); assert.deepEqual(freshLists(w), CODES.filter(c => c !== C), 'at once, without waiting for the event'); assert.ok(w.sp.isFresh(stock)); assert.equal(hosts(), 5); await settle();
  await act('D2001', 'stow'); assert.equal(freshLists(w).length, 0); assert.equal(hosts(), 0); assert.ok(!w.sp.isFresh(stock)); await settle(); await act('D9999', 'travel'); assert.equal(hosts(), 0, 'an unknown device may be anything'); await settle();
  await act('D2000', 'travel'); assert.equal(hosts(), 0, 'a replicant lives in this vessel'); await settle(); w.sp.live = false; await act('D2001', 'start_mining'); assert.equal(freshLists(w).length + hosts(), 0, 'without the event stream nothing is certain');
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
