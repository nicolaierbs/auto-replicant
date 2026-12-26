import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DecisionLog, runAs, findDuckdb } from '../decisions.js';
import { Store } from '../store.js';
import { Planner } from '../planner.js';
import { runCommand } from '../commands.js';

const fresh = (lookup = () => null) => { const folder = mkdtempSync(join(tmpdir(), 'log-')); return new DecisionLog({ folder, lookup }); };
const lines = p => existsSync(p.journal) ? readFileSync(p.journal, 'utf8').split('\n').filter(Boolean).map(z => JSON.parse(z)) : [];
const S = 'TESTA', B = S + '-BELT-1', D1 = 'D0000001', D2 = 'D0000002', BOT = 'F0000001', T1 = 'C0000001', SU = 'E0000001';

function world() {
  const w = { t: Date.parse('2026-01-01T10:00:00Z'), refused: null, print: null }, d = (device_code, device_type, x = {}) => ({ device_code, device_type, status: 'idle', location: B, stowed_in_device_code: null, operational_capacity: 100, features: [], ...x });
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
  const post = async (p, b) => { if (w.refused) throw new Error(w.refused); const x = w.dev.find(q => p === '/devices/' + q.device_code); if (x && b.resource_type) x.mining = { resource_type: b.resource_type }; if (x) x.status = b.command; return { status: 'ok', arrives_at: '2026-01-01T10:05:00Z' }; };
  const sp = new Store({ get, post, stream: () => () => {} }, join(mkdtempSync(join(tmpdir(), 'plan-')), 'state.json'), () => w.t); sp.live = true; sp.decisionLog = fresh();
  const planner = new Planner(sp); return { w, sp, planner, tell: (t, ok) => runCommand(t, { sp, planner, ok }), log: () => lines(sp.decisionLog), advance: async ms => { w.t += ms; for (const a of Object.values(sp.d.responses)) a.t = 0; await planner.tick(); } };
}

test('every automatic action names who did it and why', async () => {
  const { tell, log, advance } = world(); await tell('print mining drone'); await tell('transport 20 rares from planet 1 to belt'); await advance(10000); await advance(100000);
  const actions = log().filter(z => z.kind === 'action'); assert.ok(actions.length >= 5); for (const z of actions) { assert.ok(z.reason, JSON.stringify(z)); assert.ok(['plan', 'automation'].includes(z.source)); assert.equal(z.ok, true); }
  const decisionFor = c => actions.find(z => z.device === c); assert.match(decisionFor(D2).reason, /print list still needs 80 Structural/); assert.match(actions.find(z => z.command === 'repair').reason, /80%/); assert.equal(decisionFor(SU).automation, 'explore'); assert.equal(decisionFor(SU).target, S + '-1'); assert.match(decisionFor(T1).reason, /Transport from TESTA-1/);
  assert.match(log().find(z => z.automation === 'auto repair').reason, /limit is 90%/); assert.equal(new Set(log().map(z => z.id)).size, log().length);
});
test('inputs: orders with their result, not plain questions, and Claude stays recognisable', async () => {
  const { tell, log, sp, planner } = world(); for (const f of ['status', 'plan', 'devices', 'help', 'decisions', 'remove mining drone']) await tell(f); assert.deepEqual(log(), []);
  await tell('print survey drone'); await tell('auto repair off'); await tell('pause'); assert.deepEqual(log().filter(z => z.kind === 'order').map(z => [z.source, z.command]), [['you', 'print survey drone'], ['you', 'auto repair off'], ['you', 'pause']]); assert.match(log().find(z => z.command === 'print survey drone').result, /added to the print list/);
  assert.equal(log().find(z => z.command === 'Plan paused').reason, 'you asked for it'); await tell('travel to planet 1'); assert.match(log().at(-1).result, /^Waits for your confirmation/); assert.match((await tell('decisions')).text, /travel to planet 1 \(only asked, not confirmed\)/);
  await runAs({ source: 'Claude', trigger: 'get me more carbon' }, () => runCommand('mine carbon with ' + D2, { sp, planner })); const c = log().slice(-2); assert.deepEqual(c.map(z => [z.source, z.kind, z.reason]), [['Claude', 'action', 'You asked: get me more carbon'], ['Claude', 'order', 'You asked: get me more carbon']]);
});
test('refused commands are logged with the reason given by the server', async () => { const { w, tell, log } = world(); w.refused = 'Already mining'; await assert.rejects(tell('mine carbon with ' + D2)); assert.deepEqual(log().map(z => [z.kind, z.ok, z.result]), [['action', false, 'Refused: Already mining'], ['order', false, 'Failed: Already mining']]); });
test('query in the prompt box: latest first, also for one device', async () => {
  const { w, tell, advance } = world(); assert.match((await tell('decisions')).text, /No decision/); await tell('mine carbon with ' + D2); await tell('auto repair off'); const t = (await tell('last 5 decisions')).text.split('\n'); assert.ok(t.length >= 3); assert.match((await tell('why ' + D2)).text, /D0000002 start_mining carbon/); assert.ok(!/auto repair/.test((await tell('why ' + D2)).text));
});
// A fake “duckdb” fails while the file “locked” exists
function dummy() { const o = mkdtempSync(join(tmpdir(), 'duck-')), path = join(o, 'duckdb'); writeFileSync(path, `#!/bin/sh\n[ -e '${o}/locked' ] && { echo 'IO Error: Could not set lock on file' >&2; exit 1; }\ncat >> '${o}/sql'\n`); chmodSync(path, 0o755); return { o, path }; }
test('loading: a locked database loses nothing, it is loaded later', async () => {
  const { o, path } = dummy(), p = fresh(() => path), mute = console.error; console.error = () => {}; writeFileSync(join(o, 'locked'), ''); p.record({ command: 'one' }); assert.equal(await p.drain(), false); p.record({ command: 'two' }); assert.equal(await p.drain(), false); console.error = mute;
  assert.match(readFileSync(p.loading, 'utf8'), /one/); assert.match(readFileSync(p.journal, 'utf8'), /two/); const { unlinkSync } = await import('node:fs'); unlinkSync(join(o, 'locked')); assert.equal(await p.drain(), true); assert.equal(await p.drain(), true); assert.ok(!existsSync(p.loading) && !existsSync(p.journal)); assert.equal(readFileSync(join(o, 'sql'), 'utf8').match(/INSERT INTO/g).length, 2);
});
test('without DuckDB everything stays readable in the journal', async () => { const p = fresh(); p.record({ command: 'a' }); assert.equal(await p.drain(), false); assert.equal((await p.latest()).length, 1); await assert.rejects(p.latest({ device: "x' OR 1=1" })); });

// With the real DuckDB, once it is installed
test('real DuckDB: load, nothing twice, query, no access to other files', { skip: !findDuckdb() && 'DuckDB is not installed' }, async () => {
  const p = fresh(findDuckdb); p.record({ kind: 'action', device: D1, command: 'repair', reason: "it's worn", details: { target: 'x' } }); const old = readFileSync(p.journal, 'utf8'); assert.equal(await p.drain(), true); appendFileSync(p.journal, old + '{"half a line'); p.record({ command: 'two', ok: false }); assert.equal(await p.drain(), true);
  const l = await p.latest(); assert.deepEqual(l.map(z => [z.command, z.ok]), [['two', false], ['repair', true]]); assert.deepEqual(typeof l[1].details === 'string' ? JSON.parse(l[1].details) : l[1].details, { target: 'x' }); assert.equal((await p.latest({ device: D1 }))[0].reason, "it's worn"); assert.equal(l[0].at.slice(0, 10), new Date().toISOString().slice(0, 10)); assert.match(await p.sql('SELECT count(*) AS n FROM decisions'), /2/);
  const secret = join(mkdtempSync(join(tmpdir(), 'env-')), '.env'); writeFileSync(secret, 'GEHEIM'); await assert.rejects(p.sql(`SELECT content FROM read_text('${secret}')`)); await assert.rejects(p.sql('DELETE FROM decisions'));
});
