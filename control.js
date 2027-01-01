// Usage:  node control.js                       show the status report (uses the running service, otherwise direct)
//         node control.js serve                 start the service with the Control Room at http://localhost:4173
//         node control.js scan UNIT | travel UNIT PLACE [GATE] [--dry-run] | print UNIT TYPE
//         node control.js device CODE COMMAND ['{"json":1}'] | goal TYPE | get PATH
//         node control.js sql "SELECT source, count(*) FROM decisions GROUP BY 1"   query the decisions (read only, DuckDB)
//         node control.js say "print survey drone next" [--yes]   like the prompt box, needs the running service
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createApi, ApiError } from './dashboard/api.js';
import { Store } from './store.js';
import { Planner } from './planner.js';
import { runCommand } from './commands.js';
import { Advisor, isFreeText } from './advisor.js';
import { DecisionLog, runAs } from './decisions.js';
import { Catalogue } from './catalogue.js';
import { unpack } from './dashboard/space.js';
import { leaderboards } from './leaderboards.js';
import { mailbox, clerk } from './mailbox.js';
import { importMemory, isIngress, isLoopback, isSameSite, keyFromOptions } from './home-assistant.js';

const HERE = dirname(fileURLToPath(import.meta.url)), FOLDER = process.env.CONTROL_ROOM_DATA || join(HERE, 'state'), FILE = join(FOLDER, 'state.json');
export const PORT = Number(process.env.CONTROL_ROOM_PORT) || 4173;
const KINDS = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const PAGES = new Set(['index.html', 'style.css', 'app.js', 'api.js', 'model.js', 'star-chart.js', 'space.js', 'fleet-view.js', 'world-view.js', 'demo.js']);

function apiKey() {
  let k = null;
  try { k = (readFileSync(join(HERE, '.env'), 'utf8').match(/^REPLICANT_API_KEY=(\S+)/m) || [])[1]; } catch { /* missing */ }
  if (!k && process.env.CONTROL_ROOM_DATA) { k = keyFromOptions(FOLDER); if (!k) { console.error('No API key. Enter it in the configuration of this app and start it again.'); process.exit(1); } }
  if (!k) { console.error('No API key in .env. Please run ./set-key.sh.'); process.exit(1); }
  return k;
}

// What the service passes on. Account management, deleting and anything public stay out.
export function permitted(method, path) {
  const p = path.split('?')[0];
  if (!/^\/[\w\-/]+$/.test(p) || /^\/admin/.test(p)) return false;
  if (method === 'GET') return !/^\/accounts\/(webhook|verify)/.test(p) && p !== '/events/stream';
  if (method === 'DELETE') return /^\/replicants\/\w+\/(travel|mine)$/.test(p);
  if (method === 'POST') return /^\/replicants\/\w+\/(scan|travel|print|mine|teleport)$/.test(p) || /^\/devices\/\w+(\/(retrieve|research\/\w+|trades(\/\w+)?))?$/.test(p) || /^\/(messages\/read|locations\/[\w-]+\/(contribute|events\/[\w-]+)|jobs\/\w+\/(accept|complete))$/.test(p);
  return method === 'PATCH' && /^\/devices\/\w+$/.test(p);
}
// Other websites must not steer the service: only our own host, our own origin and our own header.
export function own(h, port) {
  const places = ['localhost:' + port, '127.0.0.1:' + port];
  return places.includes(h.host) && (!h.origin || places.some(o => h.origin === 'http://' + o));
}

// Who gets in: this computer, and with an ingress address whoever Home Assistant has signed in
export const admits = (address, h, port, ingress = null) => ingress && isIngress(address, ingress) ? isSameSite(h) : isLoopback(address) && own(h, port);
// Only one Control Room may run the plan. After the memory has moved to another computer the plan waits until the user says that the old one is off.
export function settle(sp, planner, home) {
  if ((sp.d.home || 'computer') !== home) planner.halt('the memory came from another computer. Stop the Control Room there first, two at once would get in each other’s way'); sp.d.home = home;
}

// If far more time than planned passed between two ticks, the computer was asleep
export const slept = (before, now, tick = 10000) => now - before > tick * 6;

export function service(sp, port = PORT, advisor = new Advisor(), keepAwake = process.env.CONTROL_ROOM_AWAKE === '1', { ingress = null, home = 'computer', mail = null } = {}) {
  const listeners = new Set(), planner = new Planner(sp), catalogue = new Catalogue(sp, join(dirname(sp.file), 'stars.bin')), atOnce = () => { if (sp.every > 1000) sp.writeOut(); }; settle(sp, planner, home); planner.sky = async after => { const f = await catalogue.get(after); return unpack(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); }; // what the user orders is never lost, even if the file is written rarely
  const calls = e => { for (const r of listeners) r.write((e.id ? 'id: ' + e.id + '\n' : '') + 'data: ' + JSON.stringify(e) + '\n\n'); };
  let refreshTimer = null;
  // The status report is written once a minute and after every order. Until 1.17.1 each event wrote it anew, and with 30 events a minute that asked the game server almost as often as the plan.
  const refresh = (ms = 2500) => { clearTimeout(refreshTimer); refreshTimer = setTimeout(() => sp.summary().catch(e => console.error('Status: ' + e.message)), ms); };
  const feed = () => ({ event: 'state.stream', payload: { state: sp.live ? 'live' : 'offline' } });
  const openFeed = () => sp.source.stream(e => { if (sp.applyEvent(e)) calls(e); }, s => { sp.live = s === 'live'; calls(feed()); }, sp.d.cursor);
  let stop = openFeed(), lastTick = Date.now(), guard = null;
  planner.keepAwake = keepAwake;
  const alarm = () => { // caffeinate only prevents sleep, not the display from turning off, and ends with the service at the latest
    if (keepAwake && planner.hasWork && !guard) { guard = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }); guard.on('error', () => { guard = null; }); guard.on('exit', () => { guard = null; }); }
    else if (!planner.hasWork && guard) guard.kill();
  };
  const logTimer = setInterval(() => { if (sp.decisionLog) sp.decisionLog.drain(); }, Math.max(15000, (sp.every || 0) * 5));
  const plan = setInterval(async () => {
    const now = Date.now(); if (slept(lastTick, now)) { stop(); sp.expire(); stop = openFeed(); } lastTick = now; // the old connection is dead after waking up
    await planner.tick(); alarm();
  }, 10000), game = setInterval(() => planner.play(), 5000), tick = setInterval(() => refresh(0), 60000), pulse = setInterval(() => { for (const r of listeners) r.write(': here\n\n'); }, 15000);

  // Reading and ordering, for the dashboard and for the mailbox. undefined: this can't be read here
  const look = async url => {
    if (url === '/state/status') return { service: 'control-room', live: sp.live, goal: sp.d.goal, requests: sp.requests() }; if (url === '/state/plan') return planner.snapshot(); if (url === '/state/leaderboards') return leaderboards(sp); if (url === '/state/summary') return { text: await sp.summary() };
    const path = url.slice(3); if (!url.startsWith('/v1/') || !permitted('GET', path)) return undefined; const a = await sp.get(path), c = (path.match(/^\/devices\?limit=200&replicant_code=(\w+)$/) || [])[1];
    return c && a && a.devices && !a.next_cursor ? { ...a, devices: sp.fleet(c, await sp.get('/replicants/' + c), a.devices) } : a; // including devices out of range
  };
  const order = async (said, ok, source) => {
    const text = String(said || '').trim().slice(0, 1000), k = { sp, planner };
    let a = !ok && advisor.path && isFreeText(text) ? { unknown: true } : await runAs({ source }, () => runCommand(text, { ...k, ok })).catch(e => ({ text: 'That did not work: ' + e.message, failed: true }));
    if (!a.silent && !ok) planner.note(text, 'you');
    if (a.unknown && advisor.path) a = await runAs({ source: 'Claude', trigger: text }, () => advisor.question(text, k));
    if (!a.silent) planner.note(a.text, 'room');
    planner.tick(); refresh(); atOnce(); return a;
  };
  let post = null; if (mail) try { post = mailbox(mail.folder, clerk(look, (text, ok) => order(text, ok, 'command line')), { user: mail.user ?? null }); } catch (e) { console.error('No mailbox: ' + e.message); } // the plan does not depend on it

  const srv = http.createServer(async (q, r) => {
    const json = (c, x) => { r.writeHead(c, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); r.end(JSON.stringify(x)); };
    try {
      if (!admits(q.socket.remoteAddress, q.headers, port, ingress)) return json(403, { error: ingress ? 'Only through Home Assistant' : 'Only from this computer' });
      const url = q.url;
      if (url.startsWith('/v1/') || url.startsWith('/state/')) {
        if (q.headers['x-control-room'] !== '1') return json(403, { error: 'Header missing' });
        if (url === '/state/stars' && q.method === 'GET') { const file = await catalogue.get(); r.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': file.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return r.end(file); }
        if (url.startsWith('/v1/events/stream')) { r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); r.write('data: ' + JSON.stringify(feed()) + '\n\n'); listeners.add(r); q.on('close', () => listeners.delete(r)); return; }
        if (q.method === 'GET') { const a = await look(url); if (a !== undefined) return json(200, a); }
        const source = q.headers['x-control-room-from'] === 'cli' ? 'command line' : 'you'; let body = '';
        for await (const c of q) { body += c; if (body.length > 1e5) return json(413, { error: 'Too large' }); }
        const content = body ? JSON.parse(body) : {};
        if (url === '/state/goal' && q.method === 'POST') { planner.setGoals(content.device_type ? [String(content.device_type)] : []); if (sp.decisionLog) runAs({ source }, () => sp.decisionLog.record({ kind: 'order', command: 'goal', target: sp.d.goal })); refresh(0); atOnce(); return json(200, { goal: sp.d.goal }); }
        if (url === '/state/prompt' && q.method === 'POST') return json(200, await order(content.text, content.ok === true, source));
        const path = url.slice(3);
        if (!url.startsWith('/v1/') || !permitted(q.method, path)) return json(403, { error: 'Control Room does not forward this: ' + q.method + ' ' + path.split('?')[0] });
        const reply = await runAs({ source }, () => sp.act(q.method, path, content, source === 'you' ? 'Button in the Control Room' : null)); if (!content.dry_run) { planner.manual(path, content); refresh(); atOnce(); } return json(200, reply);
      }
      const name = url.split('?')[0].slice(1) || 'index.html';
      if (q.method !== 'GET' || !PAGES.has(name)) return json(404, { error: 'Not found' });
      r.writeHead(200, { 'Content-Type': KINDS[name.split('.').pop()], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN' });
      r.end(readFileSync(join(HERE, 'dashboard', name)));
    } catch (e) { if (!r.headersSent) json(e instanceof SyntaxError ? 400 : e.status || 502, { error: e.message }); else r.end(); }
  });
  refresh(0);
  const end = () => { stop(); if (post) post.end(); clearInterval(plan); clearInterval(game); clearInterval(logTimer); clearInterval(tick); clearInterval(pulse); clearTimeout(refreshTimer); if (guard) guard.kill(); for (const r of listeners) r.end(); srv.close(); sp.writeOut(); };
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(port, ingress && !isLoopback(ingress) ? '0.0.0.0' : '127.0.0.1', () => ok({ srv, end })); });
}

// --- Command line ---
const SENSITIVE = new Set(['decommission', 'detonate', 'change_owner', 'message', 'comment', 'replicate', 'withdraw', 'compact']);
export const needsConsent = (runCommand, confirmed) => SENSITIVE.has(runCommand) && !confirmed;
const HEADER = { 'X-Control-Room': '1', 'X-Control-Room-From': 'cli' }, withLog = sp => { sp.decisionLog = new DecisionLog({ folder: dirname(FILE) }); return sp; };
async function connectFeed() {
  const local = createApi(null, { base: 'http://127.0.0.1:' + PORT, headers: HEADER });
  try { const r = await fetch('http://127.0.0.1:' + PORT + '/state/status', { headers: { 'X-Control-Room': '1' }, signal: AbortSignal.timeout(1500) }); if (r.ok && (await r.json()).service === 'control-room') return { get: local.get, act: (m, p, b) => local[m === 'DELETE' ? 'del' : 'post'](p, b), summary: async () => (await (await fetch('http://127.0.0.1:' + PORT + '/state/summary', { headers: { 'X-Control-Room': '1' } })).json()).text, goal: t => fetch('http://127.0.0.1:' + PORT + '/state/goal', { method: 'POST', headers: HEADER, body: JSON.stringify({ device_type: t }) }) }; } catch { /* no service */ }
  const sp = withLog(new Store(createApi(apiKey()), FILE));
  return { get: p => sp.get(p), act: (m, p, b) => runAs({ source: 'command line' }, () => sp.act(m, p, b)), summary: () => sp.summary(), goal: async t => { sp.d.goal = t; sp.save(); } };
}
async function main([what, ...a]) {
  const confirmed = a.includes('--yes'), dryRun = a.includes('--dry-run'), full = a.includes('--full'); a = a.filter(x => !x.startsWith('--'));
  if (what === 'serve') {
    const key = apiKey(), { CONTROL_ROOM_INGRESS: ingress, CONTROL_ROOM_HOME: home, CONTROL_ROOM_IMPORT: from, CONTROL_ROOM_SAVE_SECONDS: seconds, CONTROL_ROOM_MAILBOX: folder, CONTROL_ROOM_MAILBOX_USER: user } = process.env, mark = from ? importMemory(from, FOLDER) : null;
    const sp = withLog(new Store(createApi(key), FILE, Date.now, Number(seconds) * 1000 || undefined)); if (mark) { sp.d.imported = mark; console.log('The memory from the shared folder is in place. The plan waits until you type “resume”.'); }
    const { end } = await service(sp, PORT, undefined, undefined, { ingress: ingress || null, home: home || 'computer', mail: folder ? { folder, user: user ? Number(user) : null } : null }).catch(e => { console.error(e.code === 'EADDRINUSE' ? 'Port ' + PORT + ' is in use, Control Room is probably already running.' : e.message); process.exit(1); });
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { end(); process.exit(0); });
    console.log('Control Room is running: ' + (ingress ? 'open it from the sidebar of Home Assistant' : 'http://localhost:' + PORT)); return;
  }
  if (what === 'sql') { if (!a.length) throw new Error('For example: node control.js sql "SELECT * FROM decisions ORDER BY decided_at DESC LIMIT 20"'); return console.log(await new DecisionLog({ folder: dirname(FILE) }).sql(a.join(' '))); }
  if (what === 'say') {
    const r = await fetch('http://127.0.0.1:' + PORT + '/state/prompt', { method: 'POST', headers: HEADER, body: JSON.stringify({ text: a.join(' '), ok: confirmed }) }).catch(() => null);
    if (!r) throw new Error('Control Room is not running. Start it with: node control.js serve');
    const x = await r.json(); return console.log((x.text || x.error) + (x.question ? '\n[' + x.question + '? Repeat with --yes]' : ''));
  }
  const v = await connectFeed(), show = x => { const t = JSON.stringify(x, null, 1); console.log(t.length > 6000 && !full ? t.slice(0, 6000) + '\n… truncated' : t); };
  if (!what) return console.log(await v.summary());
  if (what === 'get') return show(await v.get(a[0]));
  if (what === 'goal') { await v.goal(a[0]); return console.log(await v.summary()); }
  const move = { scan: () => ['/replicants/' + a[0] + '/scan', {}], travel: () => ['/replicants/' + a[0] + '/travel', { destination: a[1], ...(a[2] ? { via: a.slice(2) } : {}), ...(dryRun ? { dry_run: true } : {}) }], print: () => ['/replicants/' + a[0] + '/print', { device_type: a[1] }], device: () => ['/devices/' + a[0], { command: a[1], ...(a[2] ? JSON.parse(a[2]) : {}) }] }[what];
  if (!move || !a[0] || (what !== 'scan' && !a[1])) { console.error('Unknown or incomplete command. Available: scan, travel, print, device, goal, get, say, sql, serve'); process.exit(1); }
  if (what === 'device' && needsConsent(a[1], confirmed)) { console.error(a[1] + ' cannot be undone or is visible to others. Only with explicit consent, using --yes.'); process.exit(1); }
  const [p, b] = move(); if (!permitted('POST', p)) { console.error('Invalid arguments'); process.exit(1); }
  show(await v.act('POST', p, b)); if (!dryRun) console.log('\n' + await v.summary());
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e => { console.error(e instanceof ApiError ? 'Game server: ' + e.message : e.message); process.exitCode = 1; });
