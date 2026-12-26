import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { ApiError, createApi } from '../dashboard/api.js';
import { Planer } from '../planner.js';
import { Speicher, vorschlaege } from '../store.js';
import { dienst, erlaubt, eigen, brauchtZustimmung } from '../control.js';

const S = 'TESTA', B = S + '-BELT-1';
function welt() {
  const w = { rufe: [], kaputt: false, gescannt: false, ort: S + '-KUIPER', reise: null, vorrat: {}, abbau: null, sende: null };
  const drohne = c => ({ device_code: c, device_type: 'mining_drone', status: w.abbau ? 'mining' : 'stowed', location: w.abbau ? B : null, stowed_in_device_code: w.abbau ? null : 'SHIP0001', mining: w.abbau ? { resource_type: w.abbau } : null });
  const sys = { star: { designation: S, spectral_type: 'K1' }, planets: [{ designation: S + '-1', type: 'Barren', orbital_distance_au: 1 }], asteroid_belt: { belts: [{ designation: B, inner_radius_au: 2, outer_radius_au: 3, resources: { structural: 'high', conductive: 'low', silicates: 'low', carbon: 'low', volatiles: 'low', rares: 'scarce' } }] }, outer_system: {} };
  const antwort = (m, p) => {
    w.rufe.push(m + ' ' + p); if (w.kaputt) throw new ApiError(503, 'Wartung');
    if (p === '/accounts/me') return { name: 'T', email: 'geheim@example.test', timezone: 'Europe/Berlin', experience_points_total: 1, replicants: [{ replicant_code: 'AAAA0001', current_star: S }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', resources: { structural: 100, conductive: 50 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: Object.entries(w.vorrat).map(([resource_type, quantity]) => ({ resource_type, quantity })) }], next_cursor: null };
    if (p === '/tutorials') return { tutorials: [{ slug: 'x', order: 1, completed: false, available: true }] };
    if (p === '/tutorials/x') return { name: 'X', steps: [{ key: 'eins', current: true }] };
    if (p === '/locations/' + S) return w.gescannt ? { system_scanned: true, ...sys } : { system_scanned: false, star: sys.star, planets: [] };
    if (p.startsWith('/devices?')) return { devices: [drohne('D0000001'), drohne('D0000002')], next_cursor: null };
    if (m === 'POST' && p.endsWith('/scan')) { w.gescannt = true; return sys; }
    if (m === 'POST') return { status: 'ok' };
    if (p === '/replicants/AAAA0001') return { name: 'T-1', location: w.reise ? null : w.ort, travel: w.reise, print_queue: [] };
    throw new ApiError(404, 'unbekannt ' + p);
  };
  w.quelle = { get: async p => antwort('GET', p), post: async p => antwort('POST', p), patch: async p => antwort('PATCH', p), del: async p => antwort('DELETE', p), stream(f, z) { w.sende = f; z('live'); return () => {}; } };
  return w;
}
const neu = (w, uhr) => { const s = new Speicher(w.quelle, join(mkdtempSync(join(tmpdir(), 'stand-')), 'state.json'), uhr); s.live = true; return s; };

test('zweite Kurzlage braucht keine einzige Anfrage', async () => {
  const w = welt(), s = neu(w); await s.kurz(); const n = w.rufe.length; assert.equal(n, 8, 'jeder der acht Teile genau einmal');
  await s.kurz(); assert.equal(w.rufe.length, n);
});
test('ein Ereignis erneuert nur, was es betrifft', async () => {
  let t = 1e12; const w = welt(), s = neu(w, () => t); await s.kurz(); w.rufe.length = 0; t += 20000;
  s.ereignis({ id: '1', event: 'mining.started', category: 'mining', created_at: '2026-01-01T00:00:00Z' }); t += 10; await s.kurz();
  assert.deepEqual(w.rufe.map(r => r.split('?')[0]).sort(), ['GET /devices', 'GET /inventory']);
  assert.equal(s.ereignis({ id: '1', event: 'mining.started' }), false, 'doppelte Ereignisse zählen nicht');
});
test('Ankunftszeit löst genau einmal eine Nachfrage aus', async () => {
  let t = 1e12; const w = welt(), s = neu(w, () => t); w.reise = { destination: B, departed_at: new Date(t).toISOString(), arrives_at: new Date(t + 40000).toISOString() };
  await s.kurz(); w.rufe.length = 0; t += 30000; await s.get('/replicants/AAAA0001'); assert.equal(w.rufe.length, 0);
  t += 12000; w.reise = null; w.ort = B; assert.equal((await s.get('/replicants/AAAA0001')).location, B); await s.get('/replicants/AAAA0001'); assert.equal(w.rufe.length, 1);
});
test('Scan wird sofort gemerkt und eigene Befehle erneuern den Stand', async () => {
  const w = welt(), s = neu(w); assert.match(await s.kurz(), /not scanned/); await s.tun('POST', '/replicants/AAAA0001/scan', {}); w.rufe.length = 0;
  const k = await s.kurz(); assert.match(k, /belt \(/); assert.match(k, /reise AAAA0001 TESTA-BELT-1/); assert.ok(!w.rufe.includes('GET /locations/' + S));
});
test('Probeflug lässt den Speicher unberührt', async () => { const w = welt(), s = neu(w); await s.kurz(); w.rufe.length = 0; await s.tun('POST', '/replicants/AAAA0001/travel', { destination: B, dry_run: true }); await s.kurz(); assert.equal(w.rufe.length, 1); });
test('ohne Ereignisstrom gilt nichts Veränderliches länger als eine Minute', async () => { let t = 1e12; const w = welt(), s = neu(w, () => t); await s.kurz(); s.live = false; w.rufe.length = 0; t += 61000; await s.kurz(); assert.ok(w.rufe.includes('GET /replicants/AAAA0001')); assert.ok(!w.rufe.includes('GET /blueprints')); });
test('fällt der Server aus, bleibt der letzte Stand lesbar', async () => { let t = 1e12; const w = welt(), s = neu(w, () => t); await s.kurz(); w.kaputt = true; t += 3600000; assert.match(await s.kurz(), /T-1/); });
test('Serverausfall: eine Anfrage je Pause, wachsende Abstände, danach geht es normal weiter', async t => {
  let uhr = 1e12, n = 0, status = 503; t.mock.method(Date, 'now', () => uhr); t.mock.method(globalThis, 'fetch', async () => { n++; return new Response(status === 200 ? '{"a":1}' : '', { status }); });
  const api = createApi('schluessel'), frag = () => Promise.all(['/a', '/b', '/c'].map(p => api.get(p).then(() => 'ok', e => e.status)));
  assert.equal(api.stoerung(), null); await frag(); n = 0; const wann = [];
  for (let s = 0; s < 1800; s += 10) { uhr += 10000; const v = n; await frag(); assert.ok(n - v <= 1, 'nur eine fühlt vor'); if (n > v) wann.push(s + 10); }
  assert.deepEqual(wann.slice(0, 5), [30, 90, 210, 510, 810]); assert.ok(n <= 9, n + ' Anfragen in einer halben Stunde'); await assert.rejects(api.post('/x'), /not available, next try in/);
  status = 200; uhr += 300000; await api.get('/a'); assert.equal(api.stoerung(), null); assert.deepEqual(await frag(), ['ok', 'ok', 'ok']);
});
test('Retry-After gilt, eine Ablehnung ist kein Ausfall, und der Weg zum lokalen Dienst wird nie gesperrt', async t => {
  let uhr = 1e12, kopf = { 'Retry-After': '400' }, status = 503; t.mock.method(Date, 'now', () => uhr); t.mock.method(globalThis, 'fetch', async () => new Response('', { status, headers: kopf }));
  const api = createApi('schluessel'), lokal = createApi(null, { base: 'http://127.0.0.1:1' }); await assert.rejects(api.get('/a')); assert.equal(api.stoerung().warten, 400000);
  await assert.rejects(lokal.get('/a')); assert.equal(lokal.stoerung(), null); status = 400; uhr += 400001; await assert.rejects(api.get('/a')); assert.equal(api.stoerung(), null);
});
test('Ausfall: gespeicherter Stand ohne Anfrage, der Plan wartet und bleibt an', async () => {
  let t = 1e12, aus = null; const w = welt(), s = neu(w, () => t); w.quelle.stoerung = () => aus; await s.kurz(); const p = new Planer(s); p.p.an = true; w.rufe.length = 0; const zahl = s.d.anfragen.length;
  aus = { warten: 120000 }; t += 600000; for (let i = 0; i < 20; i++) await p.takt(); assert.match(await s.kurz(), /not available, this is the last known state\. Next try in 2 min/);
  assert.equal(w.rufe.length, 0); assert.equal(s.d.anfragen.length, zahl); assert.ok(p.p.an); assert.equal(p.p.log.filter(l => /not available/.test(l.text)).length, 1);
  aus = null; await p.takt(); assert.ok(w.rufe.length > 0); assert.match(p.p.log.map(l => l.text).join('|'), /is back/);
});
test('Ereignisse erneuern nur den betroffenen Ort und nicht das Konto', async () => {
  let t = 1e12; const w = welt(), s = neu(w, () => t), P = '/locations/' + S + '-1', Q = '/locations/' + S + '-2'; w.ort = B; await s.kurz();
  s.merken(P, { moons: [] }); s.merken(Q, { moons: [] }); w.rufe.length = 0; t += 20000;
  s.ereignis({ id: '1', event: 'travel.arrived', category: 'travel', device_code: 'D0000001', payload: { origin: S + '-1', destination: B } }); t += 10; await s.kurz(); assert.deepEqual(w.rufe.map(r => r.split('?')[0]), ['GET /devices']);
  s.ereignis({ id: '2', event: 'scan.completed', category: 'scan', device_code: 'D0000001', payload: { scan_target: S + '-1-2' } }); t += 10; assert.ok(!s.frisch(P), 'der Planet kennt seine Monde'); assert.ok(s.frisch(Q));
  s.ereignis({ id: '3', event: 'mining.resource_depleted', category: 'mining', payload: { location: S + '-2', site: S + '-2-SAL-1' } }); t += 10; assert.ok(!s.frisch(Q));
});
test('Vorrat eines Ortes kommt aus der Liste aller Lager', async () => {
  const w = welt(), s = neu(w); w.vorrat = { carbon: 7 }; await s.kurz(); w.rufe.length = 0;
  assert.deepEqual((await s.get('/locations/' + B + '/inventory')).items, [{ resource_type: 'carbon', quantity: 7 }]); assert.deepEqual((await s.get('/locations/' + S + '-1/inventory')).items, []); assert.equal(w.rufe.length, 0);
});
test('Neustart: Wissen bleibt, Veränderliches wird geprüft, keine Mailadresse gespeichert', async () => {
  const w = welt(), s = neu(w); await s.tun('POST', '/replicants/AAAA0001/scan', {}); await s.kurz(); s.schreiben();
  const roh = readFileSync(s.datei, 'utf8'); assert.ok(!roh.includes('geheim@')); assert.ok(existsSync(s.datei.replace('state.json', 'summary.md')));
  const w2 = welt(), s2 = new Speicher(w2.quelle, s.datei); s2.live = true; await s2.kurz(); assert.ok(!w2.rufe.includes('GET /blueprints')); assert.ok(!w2.rufe.includes('GET /locations/' + S)); assert.ok(w2.rufe.includes('GET /replicants/AAAA0001'));
});
test('Vorschläge folgen dem Engpass', async () => {
  const w = welt(), s = neu(w); w.ort = B; w.abbau = 'structural'; w.vorrat = { structural: 200 }; await s.tun('POST', '/replicants/AAAA0001/scan', {});
  const L = await s.lage(), v = vorschlaege(L, L.einheiten[0]).map(x => x[1]); assert.equal(v.length, 2); assert.ok(v.every(x => x.includes('retarget') && x.includes('conductive')));
  w.vorrat = { structural: 200, conductive: 60 }; for (const a of Object.values(s.d.antworten)) if (a.art === 'vorrat') a.t = 0;
  const L2 = await s.lage(); assert.match(vorschlaege(L2, L2.einheiten[0])[0][1], /^druck AAAA0001 mining_drone/);
});
test('Freigabeliste', () => {
  for (const [m, p] of [['GET', '/overview'], ['POST', '/devices/AB12'], ['POST', '/replicants/AB12/travel'], ['DELETE', '/replicants/AB12/travel'], ['POST', '/messages/read']]) assert.ok(erlaubt(m, p), m + p);
  for (const [m, p] of [['DELETE', '/accounts/me'], ['POST', '/accounts'], ['PATCH', '/accounts/me'], ['GET', '/accounts/webhook'], ['POST', '/admin/message'], ['POST', '/blog'], ['POST', '/replicants/AB12/message'], ['GET', '/../x'], ['GET', '/a%2e%2e/b']]) assert.ok(!erlaubt(m, p), m + p);
  assert.ok(eigen({ host: 'localhost:4173', origin: 'http://localhost:4173' }, 4173)); assert.ok(!eigen({ host: 'localhost:4173', origin: 'https://boese.example' }, 4173)); assert.ok(!eigen({ host: 'boese.example:4173' }, 4173));
});
test('Dienst: Speicher, Schutz und Dateien', async () => {
  const w = welt(), s = neu(w), port = 41973, { ende } = await dienst(s, port);
  const ruf = (path, headers = {}, method = 'GET', body = '') => new Promise((ok, no) => { const r = request({ host: '127.0.0.1', port, path, method, headers: { host: 'localhost:' + port, ...headers } }, a => { let t = ''; a.on('data', c => t += c); a.on('end', () => ok({ c: a.statusCode, t })); }); r.on('error', no); r.end(body); });
  const ich = { 'x-leitstand': '1' };
  try {
    assert.equal((await ruf('/')).c, 200); assert.equal((await ruf('/app.js')).c, 200);
    for (const p of ['/.env', '/../.env', '/%2e%2e/.env', '/state.json', '/start.command']) assert.equal((await ruf(p)).c, 404, p);
    assert.equal((await ruf('/v1/accounts/me')).c, 403, 'ohne Kopfzeile'); assert.equal((await ruf('/v1/accounts/me', { ...ich, origin: 'https://boese.example' })).c, 403); assert.equal((await ruf('/v1/accounts/me', { ...ich, host: 'boese.example' })).c, 403);
    assert.equal((await ruf('/v1/accounts/me', ich)).c, 200); assert.equal((await ruf('/v1/accounts/me', ich, 'DELETE')).c, 403);
    assert.equal((await ruf('/stand/ziel', ich, 'POST', '{"device_type":"survey_drone"}')).c, 200); assert.match((await ruf('/stand/kurz', ich)).t, /T-1/); assert.equal(s.d.ziel, 'survey_drone');
    assert.equal((await ruf('/v1/devices/D0000001', ich, 'POST', '{kaputt')).c, 400);
  } finally { ende(); }
});
test('heikle Befehle brauchen Zustimmung', () => { assert.ok(brauchtZustimmung('decommission', false)); assert.ok(brauchtZustimmung('replicate', false)); assert.ok(!brauchtZustimmung('decommission', true)); assert.ok(!brauchtZustimmung('deploy', false)); });
