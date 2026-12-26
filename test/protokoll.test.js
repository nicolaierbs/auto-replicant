import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Protokoll, als, findeDuckdb } from '../protokoll.js';
import { Speicher } from '../speicher.js';
import { Planer } from '../planer.js';
import { befehl } from '../befehle.js';

const neu = (finde = () => null) => { const ordner = mkdtempSync(join(tmpdir(), 'log-')); return new Protokoll({ ordner, finde }); };
const zeilen = p => existsSync(p.journal) ? readFileSync(p.journal, 'utf8').split('\n').filter(Boolean).map(z => JSON.parse(z)) : [];
const S = 'TESTA', B = S + '-BELT-1', D1 = 'D0000001', D2 = 'D0000002', BOT = 'F0000001', T1 = 'C0000001', SU = 'E0000001';

function welt() {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), nein: null, print: null }, d = (device_code, device_type, x = {}) => ({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
  w.dev = [d('5A1B0001', 'heaven_vessel'), d(D1, 'mining_drone', { operational_capacity: 80 }), d(D2, 'mining_drone'), d(BOT, 'maintenance_drone'), d(SU, 'survey_drone'), d(T1, 'transport_drone', { features: ['transport'], cargo_used: 0, cargo_capacity: 20 })];
  const get = async p => {
    if (p === '/accounts/me') return { name: 'T', timezone: 'UTC', replicants: [{ replicant_code: 'AAAA0001', current_star: S }] };
    if (p === '/blueprints') return { blueprints: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100 } }, { device_type: 'survey_drone', print_time: 300, resources: { carbon: 10 } }] };
    if (p.startsWith('/inventory')) return { locations: [{ location: B, items: { structural: 20, carbon: 50 } }, { location: S + '-1', items: { rares: 40 } }] };
    if (p === '/tutorials') return { tutorials: [] };
    if (p === '/locations/' + S) return { system_scanned: true, star: { designation: S }, planets: [{ designation: S + '-1', scanned: false, orbital_distance_au: 1 }], asteroid_belt: { belts: [{ designation: B, inner_radius_au: 2, outer_radius_au: 3, resources: {} }] } };
    if (p === '/locations/' + B) return { resource_sites: [{ designation: B + '-SITE-1', resources_remaining_pct: { structural: 100, conductive: 100, silicates: 100, carbon: 100, volatiles: 100, rares: 100 } }] };
    if (p.startsWith('/devices?')) return { devices: structuredClone(w.dev) };
    return { name: 'T-1', location: B, hosted_device_code: '5A1B0001', printing: w.print, print_queue: [] };
  };
  const post = async (p, b) => { if (w.nein) throw new Error(w.nein); const x = w.dev.find(q => p === '/devices/' + q.device_code); if (x && b.resource_type) x.mining = { resource_type: b.resource_type }; if (x) x.status = b.command; return { status: 'ok', arrives_at: '2026-01-01T10:05:00Z' }; };
  const sp = new Speicher({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'plan-')), 'stand.json'), () => w.t); sp.live = true; sp.protokoll = neu();
  const planer = new Planer(sp); return { w, sp, planer, sag: (t, ok) => befehl(t, { sp, planer, ok }), log: () => zeilen(sp.protokoll), vor: async ms => { w.t += ms; for (const a of Object.values(sp.d.antworten)) a.t = 0; await planer.takt(); } };
}

test('jede selbsttätige Handlung trägt Urheber und Grund', async () => {
  const { sag, log, vor } = welt(); await sag('print mining drone'); await sag('transport 20 rares from planet 1 to belt'); await vor(10000); await vor(100000);
  const taten = log().filter(z => z.kind === 'action'); assert.ok(taten.length >= 5); for (const z of taten) { assert.ok(z.reason, JSON.stringify(z)); assert.ok(['plan', 'automation'].includes(z.source)); assert.equal(z.ok, true); }
  const zu = c => taten.find(z => z.device === c); assert.match(zu(D2).reason, /print list still needs 80 Structural/); assert.match(taten.find(z => z.command === 'repair').reason, /80%/); assert.equal(zu(SU).automation, 'explore'); assert.equal(zu(SU).target, S + '-1'); assert.match(zu(T1).reason, /Transport from TESTA-1/);
  assert.match(log().find(z => z.automation === 'auto repair').reason, /limit is 90%/); assert.equal(new Set(log().map(z => z.id)).size, log().length);
});
test('Eingaben: Aufträge mit Ergebnis, reine Fragen nicht, Claude bleibt erkennbar', async () => {
  const { sag, log, sp, planer } = welt(); for (const f of ['status', 'plan', 'devices', 'help', 'decisions', 'remove mining drone']) await sag(f); assert.deepEqual(log(), []);
  await sag('print survey drone'); await sag('auto repair off'); await sag('pause'); assert.deepEqual(log().filter(z => z.kind === 'order').map(z => [z.source, z.command]), [['you', 'print survey drone'], ['you', 'auto repair off'], ['you', 'pause']]); assert.match(log().find(z => z.command === 'print survey drone').result, /added to the print list/);
  assert.equal(log().find(z => z.command === 'Plan paused').reason, 'you asked for it'); await sag('travel to planet 1'); assert.match(log().at(-1).result, /^Waits for your confirmation/); assert.match((await sag('decisions')).text, /travel to planet 1 \(only asked, not confirmed\)/);
  await als({ quelle: 'Claude', anlass: 'get me more carbon' }, () => befehl('mine carbon with ' + D2, { sp, planer })); const c = log().slice(-2); assert.deepEqual(c.map(z => [z.source, z.kind, z.reason]), [['Claude', 'action', 'You asked: get me more carbon'], ['Claude', 'order', 'You asked: get me more carbon']]);
});
test('abgelehnte Befehle stehen mit dem Grund des Servers im Protokoll', async () => { const { w, sag, log } = welt(); w.nein = 'Already mining'; await assert.rejects(sag('mine carbon with ' + D2)); assert.deepEqual(log().map(z => [z.kind, z.ok, z.result]), [['action', false, 'Refused: Already mining'], ['order', false, 'Failed: Already mining']]); });
test('Abfrage im Eingabefeld: jüngste zuerst, auch zu einem Gerät', async () => {
  const { w, sag, vor } = welt(); assert.match((await sag('decisions')).text, /No decision/); await sag('mine carbon with ' + D2); await sag('auto repair off'); const t = (await sag('last 5 decisions')).text.split('\n'); assert.ok(t.length >= 3); assert.match((await sag('why ' + D2)).text, /D0000002 start_mining carbon/); assert.ok(!/auto repair/.test((await sag('why ' + D2)).text));
});
// Ein falsches „duckdb“ scheitert, solange die Datei „zu“ da ist
function attrappe() { const o = mkdtempSync(join(tmpdir(), 'duck-')), pfad = join(o, 'duckdb'); writeFileSync(pfad, `#!/bin/sh\n[ -e '${o}/zu' ] && { echo 'IO Error: Could not set lock on file' >&2; exit 1; }\ncat >> '${o}/sql'\n`); chmodSync(pfad, 0o755); return { o, pfad }; }
test('Laden: gesperrte Datenbank verliert nichts, danach wird nachgeladen', async () => {
  const { o, pfad } = attrappe(), p = neu(() => pfad), stumm = console.error; console.error = () => {}; writeFileSync(join(o, 'zu'), ''); p.notieren({ command: 'eins' }); assert.equal(await p.leeren(), false); p.notieren({ command: 'zwei' }); assert.equal(await p.leeren(), false); console.error = stumm;
  assert.match(readFileSync(p.laden, 'utf8'), /eins/); assert.match(readFileSync(p.journal, 'utf8'), /zwei/); const { unlinkSync } = await import('node:fs'); unlinkSync(join(o, 'zu')); assert.equal(await p.leeren(), true); assert.equal(await p.leeren(), true); assert.ok(!existsSync(p.laden) && !existsSync(p.journal)); assert.equal(readFileSync(join(o, 'sql'), 'utf8').match(/INSERT INTO/g).length, 2);
});
test('ohne DuckDB bleibt alles im Journal lesbar', async () => { const p = neu(); p.notieren({ command: 'a' }); assert.equal(await p.leeren(), false); assert.equal((await p.letzte()).length, 1); await assert.rejects(p.letzte({ geraet: "x' OR 1=1" })); });

// Mit echtem DuckDB, sobald es installiert ist
test('echtes DuckDB: laden, nichts doppelt, abfragen, kein Zugriff auf andere Dateien', { skip: !findeDuckdb() && 'DuckDB ist nicht installiert' }, async () => {
  const p = neu(findeDuckdb); p.notieren({ kind: 'action', device: D1, command: 'repair', reason: "it's worn", details: { target: 'x' } }); const alt = readFileSync(p.journal, 'utf8'); assert.equal(await p.leeren(), true); appendFileSync(p.journal, alt + '{"halbe Zeile'); p.notieren({ command: 'zwei', ok: false }); assert.equal(await p.leeren(), true);
  const l = await p.letzte(); assert.deepEqual(l.map(z => [z.command, z.ok]), [['zwei', false], ['repair', true]]); assert.deepEqual(typeof l[1].details === 'string' ? JSON.parse(l[1].details) : l[1].details, { target: 'x' }); assert.equal((await p.letzte({ geraet: D1 }))[0].reason, "it's worn"); assert.equal(l[0].at.slice(0, 10), new Date().toISOString().slice(0, 10)); assert.match(await p.sql('SELECT count(*) AS n FROM decisions'), /2/);
  const geheim = join(mkdtempSync(join(tmpdir(), 'env-')), '.env'); writeFileSync(geheim, 'GEHEIM'); await assert.rejects(p.sql(`SELECT content FROM read_text('${geheim}')`)); await assert.rejects(p.sql('DELETE FROM decisions'));
});
