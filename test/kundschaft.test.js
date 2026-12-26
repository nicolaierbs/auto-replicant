// Erkundungsflug: kürzester Weg, jeder Stern genau einmal, Drucke und Zusagen gehen vor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Speicher } from '../speicher.js';
import { Planer } from '../planer.js';
import { befehl } from '../befehle.js';
import { istFrei } from '../berater.js';
import { route, befund } from '../kundschaft.js';

const ME = 'AAAAAAAA', SHIP = 'BBBBBBBB', D1 = 'D0000001', S = 'HOME', B = 'HOME-BELT-1', iso = t => new Date(t).toISOString();
const ORTE = { HOME: [0, 0, 0], ANNA: [1, 0, 0], BERTA: [2, 0, 0], CARLA: [3, 0, 0] };
function welt() {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), post: [], ort: B, flug: null, print: null, gescannt: new Set([S]), dev: [], lager: { [B]: { structural: 500 } }, nein: null, verloren: null, ausser: new Set() };
  w.dev = [{ device_code: SHIP, device_type: 'heaven_vessel', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [] }, { device_code: D1, device_type: 'mining_drone', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [] }];
  const pos = n => { const [x, y, z] = ORTE[n]; return { x, y, z }; }, stern = () => String(w.ort || S).split('-')[0];
  const sys = n => ({ system_scanned: w.gescannt.has(n), star: { designation: n, position: pos(n) }, planets: [{ designation: n + '-1', type: 'dwarf', orbital_distance_au: 1, scanned: false }], asteroid_belt: n === 'BERTA' || n === S ? { belts: [{ designation: n + '-BELT-1', inner_radius_au: 2, outer_radius_au: 3, resources: { structural: 'low', conductive: n === S ? 'low' : 'high' } }] } : { present: false }, outer_system: {} });
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: ME, current_star: stern() }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100 } }] };
    if (p.startsWith('/inventory')) return { locations: Object.entries(w.lager).map(([location, items]) => ({ location, items: { ...items } })) };
    if (p === '/tutorials') return { tutorials: [] };
    if (p.includes('/stars')) return { replicant_position: pos(stern()), stars: Object.keys(ORTE).map(n => ({ designation: n, position: pos(n), explored: w.gescannt.has(n), distance_from_replicant: ORTE[n][0] })) };
    const o = p.match(/^\/locations\/([^/-]+)$/); if (o) return sys(o[1]);
    if (p.startsWith('/locations/')) return { resource_sites: [] };
    if (p.startsWith('/devices?')) return { devices: w.flug ? [] : structuredClone(w.dev).filter(d => !w.ausser.has(stern()) || d.device_code === SHIP || d.stowed_in_device_code === SHIP || (d.location || '').startsWith(stern() + '-')) };
    return { name: 'T-1', location: w.flug ? null : w.ort, travel: w.flug, hosted_device_code: SHIP, printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => {
    const was = p.split('/').pop(); if (b.dry_run) return { total_time_seconds: 60 }; if (w.nein && w.nein(was, b)) throw new Error('refused'); w.post.push([was, b.destination || b.command || '']);
    if (p.startsWith('/replicants/') && was === 'travel') { assert.ok(!w.flug && !w.print, 'fliegt schon oder druckt'); w.flug = { destination: b.destination, arrives_at: iso(w.t + 30000) }; }
    if (p.startsWith('/replicants/') && was === 'scan') { assert.ok(!w.flug); w.gescannt.add(stern()); if (w.verloren !== 'scan') return { ...sys(stern()) }; }
    if (w.verloren === was) { w.verloren = null; throw new Error('timeout'); } return {};
  };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'kund-')), 'stand.json'), () => w.t); sp.live = true;
  const planer = new Planer(sp); planer.p.auto = {}; const alt = () => { for (const a of Object.values(sp.d.antworten)) a.t = 0; }, sag = (t, ok) => { alt(); return befehl(t, { sp, planer, ok }); };
  const lauf = async (n, frisch = true) => { for (let i = 0; i < n; i++) { w.t += 10000; if (w.flug && Date.parse(w.flug.arrives_at) <= w.t) { const z = w.flug.destination; w.ort = z.includes('-') ? z : z + '-OORT'; w.flug = null; w.dev[0].location = w.ort; } if (w.print && Date.parse(w.print.completes_at) <= w.t) w.print = null; if (frisch) alt(); await planer.takt(); } };
  return { w, sp, planer, sag, lauf, zuege: () => w.post.map(x => x.join(' ').trim()) };
}
const TOUR = ['travel ANNA', 'scan', 'travel BERTA', 'scan', 'travel CARLA', 'scan', 'travel ' + B];

test('kürzester Weg, auch mit anderem Ziel als Start', () => {
  const s = [[3, 0], [1, 0], [2, 1]].map(([x, y], i) => ({ name: 'abc'[i], pos: { x, y, z: 0 } })); assert.deepEqual(route({ x: 0, y: 0, z: 0 }, s, { x: 4, y: 0, z: 0 }).namen, ['b', 'c', 'a']);
  let r = 7; const zufall = () => (r = (r * 16807) % 2147483647) / 2147483647, viele = Array.from({ length: 6 }, (_, i) => ({ name: String(i), pos: { x: zufall(), y: zufall(), z: zufall() } })), d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), o = { x: 0, y: 0, z: 0 };
  const alle = l => l.length ? l.flatMap((x, i) => alle(l.filter((_, j) => j !== i)).map(q => [x, ...q])) : [[]], best = Math.min(...alle(viele).map(q => [o, ...q.map(x => x.pos), o].reduce((n, x, i, a) => i ? n + d(a[i - 1], x) : 0, 0))); assert.ok(Math.abs(route(o, viele, o).ly - best) < 1e-9);
  assert.equal(route(o, Array.from({ length: 12 }, (_, i) => ({ name: 'n' + i, pos: { x: i, y: 0, z: 0 } })), o).namen.length, 12);
});
test('scout fragt nach, fliegt alle unerforschten Sterne ab, scannt jeden einmal und kommt zurück', async () => {
  const { w, planer, sag, lauf, zuege } = welt(), a = await sag('scout'); assert.equal(a.frage, 'Start the tour'); assert.match(a.text, /3 systems: ANNA, BERTA, CARLA\. Then it returns to HOME-BELT-1/); assert.equal(planer.p.kundschaft, null); await lauf(2); assert.deepEqual(zuege(), []);
  assert.match((await sag('scout', true)).text, /next is ANNA, then 2 more/); await lauf(1); assert.equal(planer.arbeit, true, 'der Rechner bleibt wach'); assert.match((await planer.bild()).kundschaft, /on the way to ANNA, then 2 more/); await lauf(3); assert.match((await sag('plan')).text, /Scouting tour: 1 of 3 scanned, on the way to BERTA, then 1 more/); await lauf(20);
  assert.deepEqual(zuege(), TOUR); assert.equal(planer.p.kundschaft, null); assert.equal(w.ort, B); assert.ok(planer.p.log.some(x => /BERTA scanned: 1 planet; belt with Conductive high, Structural low/.test(x.text)));
  assert.match((await sag('systems')).text, /^BERTA, 2 light years from HOME: .*\nHOME: /); assert.match((await sag('scout')).text, /explored already/);
});
test('nur genannte Sterne oder die nächsten', async () => {
  const { planer, sag } = welt(); assert.match((await sag('scout CARLA and ANNA')).text, /2 systems: ANNA, CARLA\./); assert.match((await sag('scout 1')).text, /1 system: ANNA\./); assert.match((await sag('scout DORA')).text, /don’t know a star called DORA/); assert.match((await sag('scout all unexplored systems')).text, /3 systems/); assert.equal(planer.p.kundschaft, null);
  assert.equal(istFrei('scout ANNA, BERTA, CARLA, DORA, EMMA, FRIDA and GERDA'), false);
});
test('Drucke, bestellter Abflug und zugesagte Übergabe gehen vor', async () => {
  const { w, sp, planer, sag, lauf, zuege } = welt(); w.print = { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 60000) };
  sp.ereignis({ id: '1', event: 'event.discovered', category: 'event', created_at: iso(w.t), payload: { designation: 'HOME-1-EVT-1', location: 'HOME-1', title: 'Boom', criteria: [{ devices: [], resources: { structural: 400 } }], rewards: { xp: 5 } } });
  assert.match((await sag('travel to HOME-1', true)).text, /departs to HOME-1/); const c = await sag('complete HOME-1'); assert.match(c.text, /still needs 400 Structural/); assert.equal(c.frage, 'Hand over then'); await sag('complete HOME-1', true); assert.match((await sag('scout', true)).text, /starts with ANNA, then 2 more, once “Boom” is completed/);
  await lauf(5); assert.deepEqual(zuege(), []); await lauf(6); assert.deepEqual(zuege(), ['travel HOME-1'], 'das Material fehlt noch'); w.lager['HOME-1'] = { structural: 400 }; planer.p.abgelegt = ['HOME-1']; await lauf(30);
  assert.deepEqual(zuege(), ['travel HOME-1', 'HOME-1-EVT-1', ...TOUR]); assert.equal(planer.p.helfen, null); assert.deepEqual(planer.p.abgelegt, []);
});
test('verlorene Antworten: nichts fliegt doppelt, kein Stern fehlt', async () => {
  for (const was of ['travel', 'scan']) { const { w, planer, sag, lauf, zuege } = welt(); await sag('scout', true); w.verloren = was; await lauf(1, false); await lauf(12, false); await lauf(50); assert.deepEqual(zuege().filter((x, i, l) => x !== l[i - 1]), TOUR, was); assert.equal(planer.p.kundschaft, null); }
});
test('ein abgelehnter Stern wird nach drei Versuchen ausgelassen, ein Ausfall des Servers zählt nicht', async () => {
  const { w, planer, sag, lauf, zuege } = welt(); await sag('scout', true); w.nein = (was, b) => b.destination === 'BERTA'; await lauf(70); assert.deepEqual(zuege(), TOUR.filter((_, i) => i !== 2 && i !== 3)); assert.ok(planer.p.log.some(x => /BERTA is left out/.test(x.text))); assert.equal(planer.p.kundschaft, null); assert.equal(planer.p.an, true);
});
test('abbrechen und von Hand steuern beenden die Tour', async () => {
  let u = welt(); await u.sag('scout', true); await u.lauf(1); assert.match((await u.sag('cancel scouting')).text, /still finishes its flight to ANNA\. Type “travel to HOME-BELT-1”/); await u.lauf(10); assert.deepEqual(u.zuege(), ['travel ANNA']);
  u = welt(); await u.sag('scout', true); await u.lauf(1); await u.lauf(2); u.planer.vonHand('/replicants/' + ME + '/travel', {}); assert.equal(u.planer.p.kundschaft, null);
  u = welt(); u.w.print = { device_type: 'mining_drone', started_at: iso(u.w.t), completes_at: iso(u.w.t + 60000) }; await u.sag('scout', true); assert.match((await u.sag('travel to HOME-1', true)).text, /The scouting tour is cancelled/); assert.equal(u.planer.p.kundschaft, null);
});
test('Bergung läuft weiter, wenn die Drohnen während der Tour außer Reichweite sind', async () => {
  const { w, sp, planer, sag, lauf } = welt(); sp.ereignis({ id: '9', event: 'salvage.discovered', category: 'salvage', created_at: iso(w.t), payload: { designation: 'HOME-1-SAL-1', location: 'HOME-1', name: 'P', resources: { rares: 9 } } });
  Object.assign(w.dev[1], { location: 'HOME-1', status: 'mining', mining: { resource_type: 'rares' } }); planer.p.bergung = { ort: 'HOME-1', codes: [D1], heim: B, zurueck: false }; Object.assign(planer.p, { an: true, ort: B }); for (const n of ['ANNA', 'BERTA', 'CARLA']) w.ausser.add(n);
  await sag('scout', true); await lauf(8); assert.notEqual(w.ort, B); assert.deepEqual((planer.p.bergung || {}).codes, [D1]);
});
test('Befund in einem Satz', () => { assert.equal(befund({ planets: [{}, {}], asteroid_belt: { present: false }, life_detected: true, active_location_events: [{}] }), '2 planets; no belt; life detected; 1 open request or event'); });
test('im Flug zwischen den Sternen bleibt die Flotte sichtbar, bekommt aber keine Befehle', async () => {
  const { w, sp, planer, sag, lauf, zuege } = welt(), FAB = 'F0000001', T = 'C0000001', d = (device_code, device_type, x) => w.dev.push({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  d(FAB, 'autofactory', { features: ['print'], status: 'printing', printing: { device_type: 'mining_drone', started_at: iso(w.t), completes_at: iso(w.t + 3600000) } }); d(T, 'survey_drone', { status: 'searching', search: { completes_at: iso(w.t + 25000) } }); Object.assign(w.dev[1], { status: 'mining', mining: { resource_type: 'structural' } });
  await sag('print mining drone'); await lauf(1); await sag('scout', true); await lauf(1); w.t += 20000; assert.ok(w.flug); for (const a of Object.values(sp.d.antworten)) a.t = 0; const n = w.post.length, b = await planer.bild(), z = c => b.geraete.find(x => x.code === c).jetzt.text;
  assert.equal(z(D1), 'Mining Structural at ' + B + ', out of control range'); assert.equal(z(FAB), 'Printing Mining Drone, out of control range'); assert.equal(z(T), 'Idle at ' + B + ', out of control range', 'die Suche ist inzwischen vorbei'); assert.equal(z(SHIP), 'Travelling to ANNA');
  assert.equal(b.wartet, ''); assert.deepEqual(b.laufende.map(x => [x.typ, x.wo]), [['mining_drone', 'Autofactory']]); assert.match((await sag('mine carbon with ' + D1)).text, /out of control range/); await planer.takt(); assert.equal(w.post.length, n);
  await lauf(25); assert.equal(w.ort, B); assert.equal((await planer.bild()).geraete.find(x => x.code === D1).jetzt.text.includes('out of control'), false, 'nach der Ankunft wieder erreichbar'); assert.ok(zuege().includes('scan'));
});
test('in einem System ohne Relay fehlt der Rest der Flotte in der Liste: Stand und Ladung bleiben bekannt', async () => {
  const { w, sp, planer, sag, lauf } = welt(), F = 'C0000009', W = 'E0000009'; w.dev.push({ device_code: 'F0000009', device_type: 'replicant_matrix', status: 'stowed', location: null, stowed_in_device_code: SHIP, operational_capacity: 100, features: [] }, { device_code: F, device_type: 'cargo_freighter', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: ['surge', 'cruise', 'transport'], cargo: [], cargo_used: 0, cargo_capacity: 500 }, { device_code: W, device_type: 'system_ward', status: 'warding', location: 'ANNA-OORT', stowed_in_device_code: null, operational_capacity: 100, features: [] });
  Object.assign(planer.p, { an: true, ort: B, fracht: { [F]: { job: 7, l: { structural: 5 } } }, transporte: [{ id: 7, von: B, nach: 'HOME-1', offen: {}, geliefert: {}, codes: [F] }] }); for (const n of ['ANNA', 'BERTA', 'CARLA']) w.ausser.add(n); await sp.lage();
  Object.assign(w, { ort: 'ANNA-OORT' }); w.dev[0].location = w.ort; await lauf(80); const b = await planer.bild(), z = c => (b.geraete.find(x => x.code === c) || { jetzt: {} }).jetzt.text; assert.match(z(F), /out of control range/); assert.match(z(D1), /out of control range/); assert.doesNotMatch(z(W), /out of control/); assert.deepEqual(planer.p.fracht[F].l, { structural: 5 }, 'auch nach 13 Minuten');
  w.ort = 'BERTA-OORT'; w.dev[0].location = w.ort; await lauf(1); assert.match((await planer.bild()).geraete.find(x => x.code === W).jetzt.text, /Warding at ANNA-OORT, out of control range/); w.ausser.delete('CARLA'); w.flug = { destination: B, arrives_at: iso(w.t + 25000) }; await lauf(2);
  w.dev = w.dev.filter(d => d.device_code !== D1); w.ort = B; w.dev[0].location = B; await lauf(1); const c = (await planer.bild()).geraete.map(x => x.code); assert.ok(!c.includes(D1), 'in Reichweite und nicht mehr da: vergessen'); assert.ok(c.includes(F)); assert.ok(c.includes(W), 'ein Ward in der Ferne bleibt bekannt');
  w.dev.push({ device_code: D1, device_type: 'mining_drone', status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [] }); await lauf(1); assert.equal((await planer.bild()).geraete.filter(x => x.code === D1).length, 1);
});
