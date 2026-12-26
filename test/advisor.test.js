import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Advisor, isFreeText } from '../advisor.js';
import { Planner } from '../planner.js';

// A fake “claude” records how it was called and returns a prepared answer
function dummy(reply) {
  const o = mkdtempSync(join(tmpdir(), 'claude-')), path = join(o, 'claude');
  writeFileSync(join(o, 'reply'), typeof reply === 'string' ? reply : JSON.stringify(reply));
  writeFileSync(path, `#!${process.execPath}\nconst fs=require('fs');fs.writeFileSync('${o}/call',JSON.stringify({args:process.argv.slice(2),env:process.env,cwd:process.cwd(),input:fs.readFileSync(0,'utf8')}));process.stdout.write(fs.readFileSync('${o}/reply'));`);
  chmodSync(path, 0o755); return { path, call: () => JSON.parse(readFileSync(join(o, 'call'), 'utf8')) };
}
const good = (answer, commands = []) => ({ type: 'result', is_error: false, structured_output: { answer, commands } });
const D = 'D0000001', SU = 'E0000001';
function environment() {
  const withMining = u => { u.planner.sp = u.sp; u.planner.startMining = Planner.prototype.startMining; return u; };
  const post = [], p = { on: true, prints: [], printer: {}, repairs: [], running: null, pinned: {}, log: [], dismissed: [], transports: [], freight: {}, helpRequests: {}, clearing: {}, finds: {}, salvage: null, auto: {} };
  const devices = [{ device_code: D, device_type: 'mining_drone', location: 'T-BELT-1', status: 'mining', mining: { resource_type: 'carbon' }, operational_capacity: 100 }, { device_code: SU, device_type: 'survey_drone', location: 'T-BELT-1', status: 'tracking', tracking_site: 'T-BELT-1-SITE-1', operational_capacity: 100 }];
  const L = { plans: [{ device_type: 'mining_drone', print_time: 600, resources: { structural: 100 } }], account: { timezone: 'UTC' }, inv: {} }, E = { code: 'A', devices, rep: { name: 'T-1' }, host: null, isPrinting: true }, s = { L, E, all: [E], system: null, present: true, may: () => true, remote: [], devices, place: 'T-BELT-1', here: 'T-BELT-1', belt: {}, stock: {}, printer: [], running: [], drones: [{ code: D, r: 'carbon' }] };
  return withMining({ post, sp: { d: {}, situation: async () => L, summary: async () => 'SUMMARY', save() {}, act: async (m, pf, b) => { post.push([pf, b]); return {}; } }, planner: { p, state: async () => s, snapshot: async () => ({ ongoing: [], prints: [], devices: [], recommendations: [], transports: [], deliveries: [] }) } });
}

test('Claude runs without tools, without the project folder and without keys in the environment', async () => {
  process.env.ANTHROPIC_API_KEY = 'x'; process.env.REPLICANT_API_KEY = 'y'; const a = dummy(good('Hi')), u = environment();
  try { assert.equal((await new Advisor({ path: a.path }).question('how are we doing overall today my friend', u)).text, 'Hi'); } finally { delete process.env.ANTHROPIC_API_KEY; delete process.env.REPLICANT_API_KEY; }
  const r = a.call(); assert.equal(r.args[r.args.indexOf('--tools') + 1], ''); assert.ok(r.args.includes('--safe-mode')); assert.ok(!r.cwd.includes('bobiverse')); assert.ok(!('ANTHROPIC_API_KEY' in r.env) && !('REPLICANT_API_KEY' in r.env)); assert.match(r.input, /SUMMARY/); assert.equal(u.post.length, 0);
});
test('requested commands run, sensitive ones stop for the question back', async () => {
  const a = dummy(good('On it.', ['mine structural with ' + D, 'travel ' + SU + ' to T-2', 'mine rares with ' + D])), u = environment(), r = await new Advisor({ path: a.path }).question('x', u);
  assert.deepEqual(u.post, [['/devices/' + D, { command: 'retarget', resource_type: 'structural' }]]); assert.equal(r.question, 'Move anyway'); assert.equal(r.command, 'travel ' + SU + ' to T-2');
});
test('invented commands are not run', async () => { const u = environment(), r = await new Advisor({ path: dummy(good('Ok', ['decommission ' + D, 'mine rares with ' + D])).path }).question('x', u); assert.equal(u.post.length, 0); assert.match(r.text, /Not run/); });
test('errors are reported in plain words', async () => {
  const f = async x => (await new Advisor({ path: dummy(x).path }).question('x', environment())).text;
  assert.match(await f({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }), /not signed in/); assert.match(await f({ type: 'result', is_error: true, result: 'Overloaded' }), /could not answer: Overloaded/); assert.match(await f(''), /no reply/);
});
test('short commands stay fixed, whole sentences go to Claude', () => { for (const t of ['print survey drone next', 'repair AD4828C7 84D2E291 D4406ED9 B7A07841 BE60EF8B', 'travel 7FC3A741 to planet 2', 'what should I do next?', 'print 2 mining drones on the vessel']) assert.ok(!isFreeText(t), t); assert.ok(isFreeText('print whatever gets us to the autofactory the fastest')); });

test('a list of goals runs without a detour through Claude', () => { assert.equal(isFreeText('goal autofactory, then heaven vessel, then empty replicant matrix'), false); });
