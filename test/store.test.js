import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { ApiError, createApi } from '../dashboard/api.js';
import { Planner } from '../planner.js';
import { Store, suggestions } from '../store.js';
import { service, permitted, own, needsConsent } from '../control.js';

const S = 'TESTA', B = S + '-BELT-1';
test('what an event has made out of date stays so after a restart', async () => {
  let t = 1e12; const file = join(mkdtempSync(join(tmpdir(), 'store-')), 'state.json'), source = { get: async () => ({ resource_sites: [] }) }, s = new Store(source, file, () => t), P = '/locations/' + B, Q = '/locations/' + S + '-2'; s.live = true;
  await s.get(P); await s.get(Q); t += 5000; s.applyEvent({ id: '1', event: 'site.depleted', category: 'site', payload: { site: B + '-SITE-3' } }); s.writeOut(); t += 1000;
  const again = new Store(source, file, () => t); again.live = true; assert.ok(!again.isFresh(P), 'the closed site has to go'); assert.ok(again.isFresh(Q), 'other places stay as they are');
  await again.get(P); t += 1000; assert.ok(again.isFresh(P));
  source.post = async () => { throw new ApiError(409, 'Resource site is depleted or removed'); }; await assert.rejects(again.act('POST', '/devices/D0000001', { command: 'start_mining', target: B + '-SITE-4' })); assert.ok(!again.isFresh(P), 'a refusal shows that the memory is wrong'); assert.ok(again.isFresh(Q)); clearTimeout(again.timer);
});
function world() {
  const w = { calls: [], broken: false, scanned: false, place: S + '-KUIPER', travel: null, supplies: {}, minedBy: null, send: null };
  const drone = c => ({ device_code: c, device_type: 'mining_drone', status: w.minedBy ? 'mining' : 'stowed', location: w.minedBy ? B : null, stowed_in_device_code: w.minedBy ? null : 'SHIP0001', mining: w.minedBy ? { resource_type: w.minedBy } : null });
  const sys = { star: { designation: S, spectral_type: 'K1' }, planets: [{ designation: S + '-1', type: 'Barren', orbital_distance_au: 1 }], asteroid_belt: { belts: [{ designation: B, inner_radius_au: 2, outer_radius_au: 3, resources: { structural: 'high', conductive: 'low', silicates: 'low', carbon: 'low', volatiles: 'low', rares: 'scarce' } }] }, outer_system: {} };
  const reply = (m, p) => {
    w.calls.push(m + ' ' + p); if (w.broken) throw new ApiError(503, 'Wartung');
    if (p === '/accounts/me') return { name: 'T', email: 'secret@example.test', timezone: 'Europe/Berlin', experience_points_total: 1, replicants: [{ replicant_code: 'AAAA0001', current_star: S }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', resources: { structural: 100, conductive: 50 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: Object.entries(w.supplies).map(([resource_type, quantity]) => ({ resource_type, quantity })) }], next_cursor: null };
    if (p === '/tutorials') return { tutorials: [{ slug: 'x', order: 1, completed: false, available: true }] };
    if (p === '/tutorials/x') return { name: 'X', steps: [{ key: 'one', current: true }] };
    if (p === '/locations/' + S) return w.scanned ? { system_scanned: true, ...sys } : { system_scanned: false, star: sys.star, planets: [] };
    if (p.startsWith('/devices?')) return { devices: [drone('D0000001'), drone('D0000002')], next_cursor: null };
    if (m === 'POST' && p.endsWith('/scan')) { w.scanned = true; return sys; }
    if (m === 'POST') return { status: 'ok' };
    if (p === '/replicants/AAAA0001') return { name: 'T-1', location: w.travel ? null : w.place, travel: w.travel, print_queue: [] };
    throw new ApiError(404, 'unbekannt ' + p);
  };
  w.source = { get: async p => reply('GET', p), post: async p => reply('POST', p), patch: async p => reply('PATCH', p), del: async p => reply('DELETE', p), stream(f, z) { w.send = f; z('live'); return () => {}; } };
  return w;
}
const fresh = (w, clock) => { const s = new Store(w.source, join(mkdtempSync(join(tmpdir(), 'store-')), 'state.json'), clock); s.live = true; return s; };

test('a second status report needs no request at all', async () => {
  const w = world(), s = fresh(w); await s.summary(); const n = w.calls.length; assert.equal(n, 8, 'each of the eight parts exactly once');
  await s.summary(); assert.equal(w.calls.length, n);
});
test('an event only renews what it concerns', async () => {
  let t = 1e12; const w = world(), s = fresh(w, () => t); await s.summary(); w.calls.length = 0; t += 30000;
  s.applyEvent({ id: '1', event: 'mining.started', category: 'mining', created_at: '2026-01-01T00:00:00Z' }); t += 10; await s.summary();
  assert.deepEqual(w.calls.map(r => r.split('?')[0]), ['GET /devices'], 'the stock is the same when mining starts'); w.calls.length = 0; t += 61000;
  s.applyEvent({ id: '2', event: 'mining.stopped', category: 'mining' }); t += 10; await s.summary(); assert.deepEqual(w.calls.map(r => r.split('?')[0]).sort(), ['GET /devices', 'GET /inventory']);
  assert.equal(s.applyEvent({ id: '1', event: 'mining.started' }), false, 'duplicate events do not count');
});
test('an arrival time triggers exactly one new request, and only if the event about it stays away', async () => {
  let t = 1e12; const w = world(), s = fresh(w, () => t); w.travel = { destination: B, departed_at: new Date(t).toISOString(), arrives_at: new Date(t + 40000).toISOString() };
  await s.summary(); w.calls.length = 0; t += 30000; await s.get('/replicants/AAAA0001'); assert.equal(w.calls.length, 0);
  t += 12000; await s.get('/replicants/AAAA0001'); assert.equal(w.calls.length, 0, 'the event is due any moment'); t += 14000; w.travel = null; w.place = B; assert.equal((await s.get('/replicants/AAAA0001')).location, B); await s.get('/replicants/AAAA0001'); assert.equal(w.calls.length, 1);
});
test('a scan is remembered at once and our own commands renew the state', async () => {
  const w = world(), s = fresh(w); assert.match(await s.summary(), /not scanned/); await s.act('POST', '/replicants/AAAA0001/scan', {}); w.calls.length = 0;
  const k = await s.summary(); assert.match(k, /belt \(/); assert.match(k, /travel AAAA0001 TESTA-BELT-1/); assert.ok(!w.calls.includes('GET /locations/' + S));
});
test('a dry run leaves the store untouched', async () => { const w = world(), s = fresh(w); await s.summary(); w.calls.length = 0; await s.act('POST', '/replicants/AAAA0001/travel', { destination: B, dry_run: true }); await s.summary(); assert.equal(w.calls.length, 1); });
test('without the event stream nothing changeable counts for longer than a minute', async () => { let t = 1e12; const w = world(), s = fresh(w, () => t); await s.summary(); s.live = false; w.calls.length = 0; t += 61000; await s.summary(); assert.ok(w.calls.includes('GET /replicants/AAAA0001')); assert.ok(!w.calls.includes('GET /blueprints')); });
test('if the server fails, the last state stays readable', async () => { let t = 1e12; const w = world(), s = fresh(w, () => t); await s.summary(); w.broken = true; t += 3600000; assert.match(await s.summary(), /T-1/); });
test('outage: one request per pause, growing intervals, then it goes on as usual', async t => {
  let clock = 1e12, n = 0, status = 503; t.mock.method(Date, 'now', () => clock); t.mock.method(globalThis, 'fetch', async () => { n++; return new Response(status === 200 ? '{"a":1}' : '', { status }); });
  const api = createApi('key'), query = () => Promise.all(['/a', '/b', '/c'].map(p => api.get(p).then(() => 'ok', e => e.status)));
  assert.equal(api.outage(), null); await query(); n = 0; const when = [];
  for (let s = 0; s < 1800; s += 10) { clock += 10000; const v = n; await query(); assert.ok(n - v <= 1, 'only one probes'); if (n > v) when.push(s + 10); }
  assert.deepEqual(when.slice(0, 5), [30, 90, 210, 510, 810]); assert.ok(n <= 9, n + ' requests in half an hour'); await assert.rejects(api.post('/x'), /not available, next try in/);
  status = 200; clock += 300000; await api.get('/a'); assert.equal(api.outage(), null); assert.deepEqual(await query(), ['ok', 'ok', 'ok']);
});
test('Retry-After counts, a refusal is not an outage, and the way to the local service is never blocked', async t => {
  let clock = 1e12, head = { 'Retry-After': '400' }, status = 503; t.mock.method(Date, 'now', () => clock); t.mock.method(globalThis, 'fetch', async () => new Response('', { status, headers: head }));
  const api = createApi('key'), local = createApi(null, { base: 'http://127.0.0.1:1' }); await assert.rejects(api.get('/a')); assert.equal(api.outage().wait, 400000);
  await assert.rejects(local.get('/a')); assert.equal(local.outage(), null); status = 400; clock += 400001; await assert.rejects(api.get('/a')); assert.equal(api.outage(), null);
});
test('outage: saved state without a request, the plan waits and stays on', async () => {
  let t = 1e12, out = null; const w = world(), s = fresh(w, () => t); w.source.outage = () => out; await s.summary(); const p = new Planner(s); p.p.on = true; w.calls.length = 0; const count = s.requests().total;
  out = { wait: 120000 }; t += 600000; for (let i = 0; i < 20; i++) await p.tick(); assert.match(await s.summary(), /not available, this is the last known state\. Next try in 2 min/);
  assert.equal(w.calls.length, 0); assert.equal(s.requests().total, count); assert.ok(p.p.on); assert.equal(p.p.log.filter(l => /not available/.test(l.text)).length, 1);
  out = null; await p.tick(); assert.ok(w.calls.length > 0); assert.match(p.p.log.map(l => l.text).join('|'), /is back/);
});
test('events only renew the place they concern and not the account', async () => {
  let t = 1e12; const w = world(), s = fresh(w, () => t), P = '/locations/' + S + '-1', Q = '/locations/' + S + '-2'; w.place = B; await s.summary();
  s.remember(P, { moons: [] }); s.remember(Q, { moons: [] }); w.calls.length = 0; t += 30000;
  s.applyEvent({ id: '1', event: 'travel.arrived', category: 'travel', device_code: 'D0000001', payload: { origin: S + '-1', destination: B } }); t += 10; await s.summary(); assert.deepEqual(w.calls.map(r => r.split('?')[0]), ['GET /devices']);
  s.applyEvent({ id: '2', event: 'scan.completed', category: 'scan', device_code: 'D0000001', payload: { scan_target: S + '-1-2' } }); t += 10; assert.ok(!s.isFresh(P), 'the planet knows its moons'); assert.ok(s.isFresh(Q));
  s.applyEvent({ id: '3', event: 'mining.resource_depleted', category: 'mining', payload: { location: S + '-2', site: S + '-2-SAL-1' } }); t += 10; assert.ok(!s.isFresh(Q));
});
test('the stock of a place comes from the list of all storages', async () => {
  const w = world(), s = fresh(w); w.supplies = { carbon: 7 }; await s.summary(); w.calls.length = 0;
  assert.deepEqual((await s.get('/locations/' + B + '/inventory')).items, [{ resource_type: 'carbon', quantity: 7 }]); assert.deepEqual((await s.get('/locations/' + S + '-1/inventory')).items, []); assert.equal(w.calls.length, 0);
});
test('restart: knowledge stays, changeable things are checked, no mail address saved', async () => {
  const w = world(), s = fresh(w); await s.act('POST', '/replicants/AAAA0001/scan', {}); await s.summary(); s.writeOut();
  const raw = readFileSync(s.file, 'utf8'); assert.ok(!raw.includes('secret@')); assert.ok(existsSync(s.file.replace('state.json', 'summary.md')));
  const w2 = world(), s2 = new Store(w2.source, s.file); s2.live = true; await s2.summary(); assert.ok(!w2.calls.includes('GET /blueprints')); assert.ok(!w2.calls.includes('GET /locations/' + S)); assert.ok(w2.calls.includes('GET /replicants/AAAA0001'));
});
test('suggestions follow the bottleneck', async () => {
  const w = world(), s = fresh(w); w.place = B; w.minedBy = 'structural'; w.supplies = { structural: 200 }; await s.act('POST', '/replicants/AAAA0001/scan', {});
  const L = await s.situation(), v = suggestions(L, L.units[0]).map(x => x[1]); assert.equal(v.length, 2); assert.ok(v.every(x => x.includes('retarget') && x.includes('conductive')));
  w.supplies = { structural: 200, conductive: 60 }; for (const a of Object.values(s.d.responses)) if (a.kind === 'supplies') a.t = 0;
  const L2 = await s.situation(); assert.match(suggestions(L2, L2.units[0])[0][1], /^print AAAA0001 mining_drone/);
});
test('Freigabeliste', () => {
  for (const [m, p] of [['GET', '/overview'], ['POST', '/devices/AB12'], ['POST', '/replicants/AB12/travel'], ['DELETE', '/replicants/AB12/travel'], ['POST', '/messages/read']]) assert.ok(permitted(m, p), m + p);
  for (const [m, p] of [['DELETE', '/accounts/me'], ['POST', '/accounts'], ['PATCH', '/accounts/me'], ['GET', '/accounts/webhook'], ['POST', '/admin/message'], ['POST', '/blog'], ['POST', '/replicants/AB12/message'], ['GET', '/../x'], ['GET', '/a%2e%2e/b']]) assert.ok(!permitted(m, p), m + p);
  assert.ok(own({ host: 'localhost:4173', origin: 'http://localhost:4173' }, 4173)); assert.ok(!own({ host: 'localhost:4173', origin: 'https://evil.example' }, 4173)); assert.ok(!own({ host: 'evil.example:4173' }, 4173));
});
test('service: store, protection and files', async () => {
  const w = world(), s = fresh(w), port = 41973, { end } = await service(s, port);
  const call = (path, headers = {}, method = 'GET', body = '') => new Promise((ok, no) => { const r = request({ host: '127.0.0.1', port, path, method, headers: { host: 'localhost:' + port, ...headers } }, a => { let t = ''; a.on('data', c => t += c); a.on('end', () => ok({ c: a.statusCode, t })); }); r.on('error', no); r.end(body); });
  const ownHeaders = { 'x-control-room': '1' };
  try {
    assert.equal((await call('/')).c, 200); assert.equal((await call('/app.js')).c, 200);
    for (const p of ['/.env', '/../.env', '/%2e%2e/.env', '/state.json', '/start.command']) assert.equal((await call(p)).c, 404, p);
    assert.equal((await call('/v1/accounts/me')).c, 403, 'without the header'); assert.equal((await call('/v1/accounts/me', { ...ownHeaders, origin: 'https://evil.example' })).c, 403); assert.equal((await call('/v1/accounts/me', { ...ownHeaders, host: 'evil.example' })).c, 403);
    assert.equal((await call('/v1/accounts/me', ownHeaders)).c, 200); assert.equal((await call('/v1/accounts/me', ownHeaders, 'DELETE')).c, 403);
    assert.equal((await call('/state/goal', ownHeaders, 'POST', '{"device_type":"survey_drone"}')).c, 200); assert.match((await call('/state/summary', ownHeaders)).t, /T-1/); assert.equal(s.d.goal, 'survey_drone');
    assert.equal((await call('/v1/devices/D0000001', ownHeaders, 'POST', '{broken')).c, 400);
  } finally { end(); }
});
test('heikle Befehle brauchen Zustimmung', () => { assert.ok(needsConsent('decommission', false)); assert.ok(needsConsent('replicate', false)); assert.ok(!needsConsent('decommission', true)); assert.ok(!needsConsent('deploy', false)); });
