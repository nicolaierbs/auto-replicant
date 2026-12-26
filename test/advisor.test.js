import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Berater, istFrei } from '../advisor.js';
import { Planer } from '../planner.js';

// Ein falsches „claude“ hält fest, womit es aufgerufen wurde, und gibt eine vorbereitete Antwort
function attrappe(antwort) {
  const o = mkdtempSync(join(tmpdir(), 'claude-')), pfad = join(o, 'claude');
  writeFileSync(join(o, 'antwort'), typeof antwort === 'string' ? antwort : JSON.stringify(antwort));
  writeFileSync(pfad, `#!${process.execPath}\nconst fs=require('fs');fs.writeFileSync('${o}/ruf',JSON.stringify({args:process.argv.slice(2),env:process.env,cwd:process.cwd(),ein:fs.readFileSync(0,'utf8')}));process.stdout.write(fs.readFileSync('${o}/antwort'));`);
  chmodSync(pfad, 0o755); return { pfad, ruf: () => JSON.parse(readFileSync(join(o, 'ruf'), 'utf8')) };
}
const gut = (answer, commands = []) => ({ type: 'result', is_error: false, structured_output: { answer, commands } });
const D = 'D0000001', SU = 'E0000001';
function umgebung() {
  const mitAbbau = u => { u.planer.sp = u.sp; u.planer.abbauen = Planer.prototype.abbauen; return u; };
  const post = [], p = { an: true, drucke: [], drucker: {}, reparaturen: [], laeuft: null, fest: {}, log: [], weg: [], transporte: [], fracht: {}, hilfe: {}, raeumt: {}, funde: {}, bergung: null, auto: {} };
  const geraete = [{ device_code: D, device_type: 'mining_drone', location: 'T-BELT-1', status: 'mining', mining: { resource_type: 'carbon' }, operational_capacity: 100 }, { device_code: SU, device_type: 'survey_drone', location: 'T-BELT-1', status: 'tracking', tracking_site: 'T-BELT-1-SITE-1', operational_capacity: 100 }];
  const L = { plaene: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100 } }], konto: { timezone: 'UTC' }, inv: {} }, E = { code: 'A', geraete, rep: { name: 'T-1' }, wirt: null, druckt: true }, s = { L, E, alle: [E], system: null, da: true, darf: () => true, fern: [], geraete, ort: 'T-BELT-1', hier: 'T-BELT-1', guertel: {}, stock: {}, drucker: [], laeuft: [], drohnen: [{ code: D, r: 'carbon' }] };
  return mitAbbau({ post, sp: { d: {}, lage: async () => L, kurz: async () => 'KURZLAGE', sichern() {}, tun: async (m, pf, b) => { post.push([pf, b]); return {}; } }, planer: { p, stand: async () => s, bild: async () => ({ laufende: [], drucke: [], geraete: [], empfehlungen: [], transporte: [] }) } });
}

test('Claude läuft ohne Werkzeuge, ohne Projektordner und ohne Schlüssel in der Umgebung', async () => {
  process.env.ANTHROPIC_API_KEY = 'x'; process.env.REPLICANT_API_KEY = 'y'; const a = attrappe(gut('Hi')), u = umgebung();
  try { assert.equal((await new Berater({ pfad: a.pfad }).frage('how are we doing overall today my friend', u)).text, 'Hi'); } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.REPLICANT_API_KEY; }
  const r = a.ruf(); assert.equal(r.args[r.args.indexOf('--tools') + 1], ''); assert.ok(r.args.includes('--safe-mode')); assert.ok(!r.cwd.includes('bobiverse')); assert.ok(!('ANTHROPIC_API_KEY' in r.env) && !('REPLICANT_API_KEY' in r.env)); assert.match(r.ein, /KURZLAGE/); assert.equal(u.post.length, 0);
});
test('gewünschte Befehle laufen, heikle halten für die Rückfrage an', async () => {
  const a = attrappe(gut('On it.', ['mine structural with ' + D, 'travel ' + SU + ' to T-2', 'mine rares with ' + D])), u = umgebung(), r = await new Berater({ pfad: a.pfad }).frage('x', u);
  assert.deepEqual(u.post, [['/devices/' + D, { command: 'retarget', resource_type: 'structural' }]]); assert.equal(r.frage, 'Move anyway'); assert.equal(r.befehl, 'travel ' + SU + ' to T-2');
});
test('erfundene Befehle werden nicht ausgeführt', async () => { const u = umgebung(), r = await new Berater({ pfad: attrappe(gut('Ok', ['decommission ' + D, 'mine rares with ' + D])).pfad }).frage('x', u); assert.equal(u.post.length, 0); assert.match(r.text, /Not run/); });
test('Fehler werden verständlich gemeldet', async () => {
  const f = async x => (await new Berater({ pfad: attrappe(x).pfad }).frage('x', umgebung())).text;
  assert.match(await f({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }), /not signed in/); assert.match(await f({ type: 'result', is_error: true, result: 'Overloaded' }), /could not answer: Overloaded/); assert.match(await f(''), /no reply/);
});
test('kurze Befehle bleiben fest, ganze Sätze gehen an Claude', () => { for (const t of ['print survey drone next', 'repair AD4828C7 84D2E291 D4406ED9 B7A07841 BE60EF8B', 'travel 7FC3A741 to planet 2', 'what should I do next?', 'print 2 mining drones on the vessel']) assert.ok(!istFrei(t), t); assert.ok(istFrei('print whatever gets us to the autofactory the fastest')); });

test('eine Liste von Zielen läuft ohne Umweg über Claude', () => { assert.equal(istFrei('goal autofactory, then heaven vessel, then empty replicant matrix'), false); });
