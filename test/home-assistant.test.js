// The Control Room as an app in Home Assistant: who gets in, moving the memory, and the way through its login
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INGRESS, importMemory, keyFromOptions } from '../home-assistant.js';
import { admits, service, settle } from '../control.js';
import { createApi } from '../dashboard/api.js';
import { Planner } from '../planner.js';
import { Store } from '../store.js';

const folder = () => mkdtempSync(join(tmpdir(), 'home-')), put = (d, f, x) => writeFileSync(join(d, f), typeof x === 'string' ? x : JSON.stringify(x)), read = (d, f) => readFileSync(join(d, f), 'utf8');
const calls = [], silent = { outage: () => null, stream: () => () => {}, get: async p => { calls.push('GET ' + p); throw new Error('Nothing here'); }, post: async p => { calls.push('POST ' + p); return {}; } };

test('only the login of Home Assistant gets in from outside', () => {
  const own = { host: 'localhost:8099' }, from = (address, h, ingress = INGRESS) => admits(address, h, 8099, ingress);
  assert.ok(from(INGRESS, { host: 'home:8123' })); assert.ok(from('::ffff:' + INGRESS, { host: 'home:8123' }), 'the same address in the longer spelling');
  for (const a of ['172.30.32.1', '172.30.33.5', '192.168.1.20', '10.0.0.1', '', undefined]) assert.ok(!from(a, own), String(a));
  assert.ok(from(INGRESS, { host: 'x', 'sec-fetch-site': 'same-origin' })); for (const s of ['cross-site', 'same-site']) assert.ok(!from(INGRESS, { host: 'x', 'sec-fetch-site': s }), 'sent by another website');
  assert.ok(from('127.0.0.1', own), 'the command line inside the app'); assert.ok(!from('127.0.0.1', { host: 'evil.example' })); assert.ok(!from(INGRESS, own, null) && !from('192.168.1.20', own, null), 'without Home Assistant only this computer');
});
test('the key comes from the configuration of the app', () => {
  const d = folder(); assert.equal(keyFromOptions(d), null); put(d, 'options.json', { api_key: null }); assert.equal(keyFromOptions(d), null); put(d, 'options.json', { api_key: ' abc ' }); assert.equal(keyFromOptions(d), 'abc');
});
test('the memory moves in once, and the old one is kept', () => {
  const from = folder(), to = join(folder(), 'data'), when = t => utimesSync(join(from, 'state.json'), t, t); assert.equal(importMemory(from, to), null, 'nothing there'); assert.equal(importMemory(join(from, 'missing'), to), null);
  put(from, 'state.json', { version: 1, goal: 'A' }); put(from, 'decisions.duckdb', 'db'); when(1000); const mark = importMemory(from, to); assert.ok(mark); assert.equal(JSON.parse(read(to, 'state.json')).goal, 'A'); assert.equal(read(to, 'decisions.duckdb'), 'db');
  put(to, 'state.json', { version: 1, goal: 'B', imported: mark }); put(to, 'decisions.jsonl', 'later'); assert.equal(importMemory(from, to), null, 'the same files do not replace what came after'); assert.equal(JSON.parse(read(to, 'state.json')).goal, 'B');
  put(from, 'state.json', { version: 1, goal: 'C' }); when(2000); assert.ok(importMemory(from, to)); assert.equal(JSON.parse(read(to, 'state.json')).goal, 'C'); assert.equal(JSON.parse(read(to, 'state.json.before')).goal, 'B'); assert.ok(!existsSync(join(to, 'decisions.jsonl')), 'entries of the old memory do not mix with the new one'); assert.equal(read(to, 'decisions.jsonl.before'), 'later');
  put(from, 'state.json', '{"version": 1, "goa'); when(3000); assert.throws(() => importMemory(from, to), /Copy it again/); assert.equal(JSON.parse(read(to, 'state.json')).goal, 'C', 'half a file changes nothing');
});
test('a memory from another computer waits for “resume”, at home the plan goes on', () => {
  const at = (home, d) => { const sp = new Store(silent, join(folder(), 'state.json')); Object.assign(sp.d, d); const planner = new Planner(sp); planner.p.on = true; settle(sp, planner, home); return [planner.p.on, sp.d.home, planner.p.reason]; };
  assert.deepEqual(at('computer', {}), [true, 'computer', '']); assert.deepEqual(at('home-assistant', { home: 'home-assistant' }), [true, 'home-assistant', '']);
  for (const [home, d] of [['home-assistant', {}], ['home-assistant', { home: 'computer' }], ['computer', { home: 'home-assistant' }]]) { const [on, now, why] = at(home, d); assert.equal(on, false); assert.equal(now, home); assert.match(why, /another computer/); }
});
test('the memory can be written rarely, but a command is saved at once', async () => {
  const file = join(folder(), 'state.json'), sp = new Store(silent, file, Date.now, 60000); sp.d.plan = { on: true }; const { end } = await service(sp, 41974, { path: null }, false, { ingress: '127.0.0.9', home: 'home-assistant' }), headers = { 'x-control-room': '1' };
  try { assert.equal(sp.d.plan.on, false, 'a memory that has just moved in does not start the plan'); const foreign = await new Promise(ok => http.get({ host: '127.0.0.1', port: 41974, path: '/state/status', headers: { ...headers, host: 'evil.example' } }, a => { a.resume(); ok(a.statusCode); })); assert.equal(foreign, 403); sp.save(); await new Promise(r => setTimeout(r, 500)); assert.ok(!existsSync(file)); await fetch('http://localhost:41974/state/goal', { method: 'POST', headers, body: '{"device_type":"survey_drone"}' }); assert.equal(JSON.parse(readFileSync(file, 'utf8')).goal, 'survey_drone'); } finally { end(); }
});

// Like the two stations a request passes in Home Assistant: the cookie of the login has to be there, the longer address is cut off, the rest goes on
const gate = (port, to, prefix) => new Promise(ok => { const s = http.createServer((q, r) => {
  if (!q.url.startsWith(prefix)) { r.writeHead(404); return r.end(); } if (!/ingress_session=yes/.test(q.headers.cookie || '')) { r.writeHead(401); return r.end(); }
  const p = http.request({ host: '127.0.0.1', port: to, path: q.url.slice(prefix.length - 1), method: q.method, headers: { ...q.headers, 'x-ingress-path': prefix.slice(0, -1) } }, a => { r.writeHead(a.statusCode, a.headers); r.flushHeaders(); a.pipe(r); }); p.on('error', () => r.destroy()); r.on('close', () => p.destroy()); q.pipe(p);
}); s.listen(port, '127.0.0.1', () => ok(s)); });
test('page, commands and live events arrive through the login, and nothing without it', async () => {
  const source = { ...silent, stream: (e, s) => { setTimeout(() => s('live'), 100); return () => {}; } }, sp = new Store(source, join(folder(), 'state.json')), prefix = '/api/hassio_ingress/abc-DEF_1/', { end } = await service(sp, 41975, { path: null }, false, { ingress: '127.0.0.1', home: 'home-assistant' }), s = await gate(41976, 41975, prefix);
  const root = 'http://localhost:41976' + prefix, h = { cookie: 'ingress_session=yes', 'x-control-room': '1' };
  try {
    const page = await (await fetch(root, { headers: h })).text(); assert.match(page, /<title>Control Room/); for (const [, x] of page.matchAll(/(?:src|href)="([^":]+)"/g)) { assert.ok(!x.startsWith('/'), x); assert.equal((await fetch(new URL(x, root), { headers: h })).status, 200, x); }
    assert.equal((await (await fetch(root + 'state/status', { headers: h })).json()).service, 'control-room'); assert.equal((await fetch(root + 'state/status', { headers: { 'x-control-room': '1' } })).status, 401); assert.equal((await fetch(root + 'state/status', { headers: { cookie: h.cookie } })).status, 403, 'a link or form of another website lacks our header');
    assert.equal((await fetch(root + 'state/prompt', { method: 'POST', headers: h, body: '{"text":"help me"}' })).status, 200); assert.ok(sp.d.plan.log.some(x => x.who === 'you' && x.text === 'help me'));
    const states = []; const stop = createApi(null, { base: root.slice(0, -1), headers: h }).stream(e => states.push(e.payload.state), () => {}); for (let i = 0; i < 40 && !states.length; i++) await new Promise(r => setTimeout(r, 50)); stop(); assert.ok(states.length, 'events come at once');
  } finally { s.closeAllConnections(); s.close(); end(); }
});
test('the dashboard sends the cookie of the login only to our own service, and never the way it is on the Mac', async () => {
  const seen = [], real = globalThis.fetch; globalThis.fetch = async (url, x) => { seen.push([url, x.credentials]); return new Response('{}'); };
  try { await createApi(null, { base: 'http://home/api/hassio_ingress/x' }).get('/overview'); await createApi('key').get('/overview'); } finally { globalThis.fetch = real; }
  assert.deepEqual(seen, [['http://home/api/hassio_ingress/x/v1/overview', 'same-origin'], ['https://api.replicant.space/v1/overview', 'omit']]);
  for (const f of readdirSync('dashboard')) assert.doesNotMatch(readFileSync(join('dashboard', f), 'utf8'), /fetch\('\/|location\.origin/, f + ' has an address that only works on the Mac');
});
test('a login that has run out is not taken for a wrong key, and the live events come back', async () => {
  const real = globalThis.fetch, answers = []; let calls = 0; globalThis.fetch = async () => { calls++; const [body, status] = answers.shift() || ['401: Unauthorized', 401]; return new Response(body, { status }); };
  try {
    const home = createApi(null, { base: 'http://home/x' }), caught = p => p.then(() => null, e => [e.status, e.locked]); assert.deepEqual(await caught(home.get('/overview')), [401, true]); answers.push(['{"error":"Invalid API key"}', 401]); assert.deepEqual(await caught(home.get('/overview')), [401, false], 'the game server refused the key');
    assert.deepEqual(await caught(createApi('key').get('/overview')), [401, false], 'nothing but the key can be wrong there');
    const states = [], follow = async (a, until) => { states.length = 0; let end; const done = new Promise(r => { end = r; }), stop = a.stream(() => {}, s => { states.push(s); if (s === until) end(); }); await done; stop(); return [...states]; };
    calls = 0; answers.push(['401: Unauthorized', 401], ['data: {}\n\n', 200]); assert.deepEqual(await follow(home, 'live'), ['offline', 'live']); assert.equal(calls, 2); assert.deepEqual(await follow(createApi('key'), 'off'), ['off'], 'with a wrong key it gives up');
  } finally { globalThis.fetch = real; }
});
test('the app holds every file the service needs, and nothing private', () => {
  const docker = readFileSync('Dockerfile', 'utf8'), ignore = readFileSync('.dockerignore', 'utf8').trim().split('\n'), config = readFileSync('config.yaml', 'utf8'); assert.equal(ignore[0], '*'); for (const x of ignore.slice(1)) assert.match(x, /^!(\*\.js|LICENSE|package\.json|dashboard)$/);
  assert.match(docker, new RegExp('CONTROL_ROOM_INGRESS=' + INGRESS.replaceAll('.', '\\.') + ' ')); assert.equal((docker.match(/CONTROL_ROOM_PORT=(\d+)/) || [])[1], (config.match(/ingress_port: (\d+)/) || [])[1]); assert.doesNotMatch(config, /^(ports|host_network|full_access|privileged|hassio_api):/m);
  for (const f of readdirSync('.').filter(f => f.endsWith('.js'))) for (const [, x] of readFileSync(f, 'utf8').matchAll(/from '\.\/([^']+)'/g)) assert.ok(statSync(x).isFile() && /^(dashboard\/)?[\w-]+\.js$/.test(x), f + ' needs ' + x);
});

test('a time without a zone means UTC, wherever the Control Room runs', async () => { // the waiting time of the station jobs, seen on 2026-12-31
  const real = globalThis.fetch; globalThis.fetch = async () => new Response('{"next":"2026-12-31T11:31:44.751111","own":"2026-12-31T11:31:44Z","east":"2026-12-31T12:31:44+01:00","text":"at 2026-12-31T11:31:44 sharp","day":"2026-12-31"}');
  try { assert.deepEqual(await createApi('key').get('/jobs'), { next: '2026-12-31T11:31:44.751111Z', own: '2026-12-31T11:31:44Z', east: '2026-12-31T12:31:44+01:00', text: 'at 2026-12-31T11:31:44 sharp', day: '2026-12-31' }); } finally { globalThis.fetch = real; }
});
