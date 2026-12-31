// The mailbox: letters in the config folder of the app instead of a browser, and what must not come of one
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clerk, mailbox } from '../mailbox.js';
import { errand, errands, post, wayIn } from '../over-ssh.js';
import { service } from '../control.js';
import { Store } from '../store.js';

const folder = () => mkdtempSync(join(tmpdir(), 'mail-')), put = (d, id, x) => writeFileSync(join(d, 'in', id + '.json'), typeof x === 'string' ? x : JSON.stringify(x)), answer = (d, id) => { const f = join(d, 'out', id + '.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const silent = { outage: () => null, stream: () => () => {}, get: async () => { throw new Error('Nothing here'); }, post: async () => ({}) };

test('a letter is answered once and leaves nothing behind', async () => {
  const d = folder(), seen = []; let t = Date.now(); const m = mailbox(d, async x => { seen.push(x); if (x.bad) throw Object.assign(new Error('No'), { status: 404 }); return { got: x.get }; }, { now: () => t, every: 1e6 });
  try {
    assert.equal(statSync(join(d, 'in')).mode & 0o777, 0o700); assert.equal(statSync(join(d, 'out')).mode & 0o777, 0o750, 'nobody else writes answers'); put(d, 'a1', { get: '/x' }); put(d, 'b2', { bad: true }); await m.round(); assert.deepEqual(answer(d, 'a1'), { got: '/x' }); assert.deepEqual(answer(d, 'b2'), { error: 'No', status: 404 }); assert.deepEqual(readdirSync(join(d, 'in')), []); await m.round(); assert.equal(seen.length, 2);
    for (let i = 0; i < 7; i++) put(d, 'n' + i, { get: '/n' }); await m.round(); assert.equal(seen.length, 7, 'five a round'); await m.round(); assert.equal(seen.length, 9); assert.ok(!readdirSync(join(d, 'out')).some(f => f.endsWith('.tmp')));
    writeFileSync(join(d, 'in', 'half.tmp'), '{'); t += 6 * 60000; await m.round(); assert.deepEqual([readdirSync(join(d, 'in')), readdirSync(join(d, 'out'))], [[], []], 'cleared away after a few minutes');
  } finally { m.end(); }
});

test('what is no proper letter does nothing, and an old order is not carried out', async () => {
  const d = folder(), secret = join(folder(), 'options.json'), seen = []; writeFileSync(secret, '{"get":"/secret","api_key":"abc"}'); const m = mailbox(d, async x => { seen.push(x); return {}; }, { every: 1e6 });
  try {
    symlinkSync(secret, join(d, 'in', 'link.json')); execFileSync('mkfifo', [join(d, 'in', 'pipe.json')]); mkdirSync(join(d, 'in', 'folder.json')); mkdirSync(join(d, 'in', 'folder.json', 'x')); put(d, 'odd', 'say this'); put(d, 'long', { say: 'x'.repeat(20000) }); put(d, 'late', { say: 'replicate' }); utimesSync(join(d, 'in', 'late.json'), 1000, 1000); writeFileSync(join(d, 'in', 'a b;c.json'), '{"say":"x"}'); writeFileSync(join(d, 'in', '..json'), '{}');
    for (let i = 0; i < 4; i++) await m.round(); assert.deepEqual(seen, []); assert.match(answer(d, 'link').error, /not followed/); assert.match(answer(d, 'pipe').error, /can’t be read/); assert.match(answer(d, 'folder').error, /can’t be read/); assert.match(answer(d, 'odd').error, /no JSON/); assert.match(answer(d, 'long').error, /too long/); assert.match(answer(d, 'late').error, /two minutes/);
    assert.ok(existsSync(secret)); assert.ok(!readdirSync(join(d, 'out')).some(f => /abc/.test(readFileSync(join(d, 'out', f), 'utf8')))); const at = statSync(join(d, 'out', 'folder.json')).mtimeMs; await new Promise(r => setTimeout(r, 20)); await m.round(); assert.equal(statSync(join(d, 'out', 'folder.json')).mtimeMs, at, 'said once');
  } finally { m.end(); }
  const e = folder(); symlinkSync(folder(), join(e, 'out')); assert.throws(() => mailbox(e, async () => ({})), /no folder/, 'the folder of the answers can’t be somewhere else');
});

test('a yes only counts after the question, and account data stays inside', async () => {
  const orders = [], reads = []; let t = 0; const c = clerk(async p => { reads.push(p); return p === '/state/plan' ? { tour: { of: 12 }, jobs: null, log: [1] } : undefined; }, async (text, ok) => { orders.push([text, ok]); return text === 'plan' || ok ? { text: 'Done' } : { text: 'Really?', question: 'Do it' }; }, () => t);
  assert.deepEqual(await c({ get: '/state/plan', pick: ['tour', 'jobs', 'constructor'] }), { tour: { of: 12 }, jobs: null }); assert.deepEqual((await c({ get: '/state/plan' })).log, [1]); await assert.rejects(c({ get: '/state/prompt' }), /can’t be read/); reads.length = 0;
  for (const p of ['/v1/accounts/me', '/v1/accounts', '/v1//accounts/me', '/v1/Accounts/me']) await assert.rejects(c({ get: p }), /not given out/, p); assert.deepEqual(reads, []); for (const x of [null, 7, {}, { say: ' ' }, { say: 7 }, { get: 7 }]) await assert.rejects(c(x), /Send/);
  assert.equal((await c({ say: 'replicate', ok: true })).question, 'Do it', 'not with a single letter'); assert.equal((await c({ say: 'replicate', ok: true })).text, 'Done'); assert.equal((await c({ say: 'replicate', ok: true })).question, 'Do it', 'one yes, one time'); t += 16 * 60000; assert.equal((await c({ say: 'replicate', ok: true })).question, 'Do it', 'not a quarter of an hour later'); assert.equal((await c({ say: 'other', ok: true })).question, 'Do it'); assert.deepEqual(orders.filter(x => x[1]), [['replicate', true]]);
});

test('the helper on this computer puts a letter in and gets the answer', async () => {
  const d = folder(), way = { host: 'hassio@home', key: '/k', folder: d }, sp = new Store(silent, join(folder(), 'state.json')); let used = null; const local = (cmd, args, o) => { used = [cmd, args]; return spawn('sh', ['-c', args.at(-1)], o); }; const { end } = await service(sp, 41977, { path: null }, false, { mail: { folder: d } });
  try {
    const send = x => post(x, way, local); assert.equal((await errands(['get', '/state/status'], false, send)).service, 'control-room'); assert.deepEqual(await errands(['get', '/state/status', 'service,live,none'], false, send), { service: 'control-room', live: false }); assert.equal(used[0], 'ssh'); assert.deepEqual(used[1].slice(-4, -1), ['-i', '/k', 'hassio@home']);
    assert.match((await errands(['say', 'help'], false, send)).text, /That did not work: Nothing here/, 'the prompt box answered, without a game server'); assert.ok(sp.d.plan.log.some(x => x.text === 'help')); assert.match((await send({ get: '/v1/accounts/me' })).error, /not given out/); assert.match((await send({ get: '/v1/devices/X' })).error, /Nothing here/); assert.deepEqual(readdirSync(join(d, 'in')), []);
  } finally { end(); }
  assert.throws(() => wayIn({}), /ssh.json/); for (const f of ['/a;rm', '/a b', '/a/$(x)', 'a']) assert.throws(() => wayIn({ host: 'a@b', key: '/k', folder: f }), /ssh.json/, f); assert.throws(() => wayIn({ host: '-oProxyCommand=x', key: '/k', folder: '/a' }), /ssh.json/); assert.match(errand('/a', 'id'), /^d=\/a;/);
  await assert.rejects(post({}, { ...way, folder: join(d, 'missing') }, local), /has none/); const sent = []; await errands(['say', 'x'], true, async x => { sent.push(x); return x.ok ? {} : { text: '?', question: 'Q' }; }); assert.deepEqual(sent, [{ say: 'x' }, { say: 'x', ok: true }]); sent.length = 0; await errands(['say', 'x'], true, async x => { sent.push(x); return { text: 'done' }; }); assert.equal(sent.length, 1, 'what needs no yes happens once'); await assert.rejects(errands(['say'], false), /over-ssh/);
});
