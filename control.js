// Aufruf:  node control.js                       Kurzlage zeigen (nutzt den laufenden Dienst, sonst direkt)
//          node control.js dienst                Dienst mit Leitstand auf http://localhost:4173 starten
//          node control.js scan EINHEIT | reise EINHEIT ORT [--probe] | druck EINHEIT TYP
//          node control.js geraet CODE BEFEHL ['{"json":1}'] | ziel TYP | hol PFAD
//          node control.js sql "SELECT source, count(*) FROM decisions GROUP BY 1"   Entscheidungen auswerten (nur lesend, DuckDB)
//          node control.js sag "print survey drone next" [--sicher]   wie das Eingabefeld, braucht den laufenden Dienst
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createApi, ApiError } from './dashboard/api.js';
import { Speicher } from './store.js';
import { Planer } from './planner.js';
import { befehl } from './commands.js';
import { Berater, istFrei } from './advisor.js';
import { Protokoll, als } from './decisions.js';

const HIER = dirname(fileURLToPath(import.meta.url)), DATEI = join(HIER, 'state', 'state.json');
export const PORT = Number(process.env.LEITSTAND_PORT) || 4173;
const ARTEN = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const SEITEN = new Set(['index.html', 'style.css', 'app.js', 'api.js', 'model.js', 'demo.js']);

function schluessel() {
  let k = null;
  try { k = (readFileSync(join(HIER, '.env'), 'utf8').match(/^REPLICANT_API_KEY=(\S+)/m) || [])[1]; } catch { /* fehlt */ }
  if (!k) { console.error('No API key in .env. Please run ./set-key.sh.'); process.exit(1); }
  return k;
}

// Was der Dienst weiterreicht. Kontoverwaltung, Löschen und Öffentliches bleiben draußen.
export function erlaubt(methode, pfad) {
  const p = pfad.split('?')[0];
  if (!/^\/[\w\-/]+$/.test(p) || /^\/admin/.test(p)) return false;
  if (methode === 'GET') return !/^\/accounts\/(webhook|verify)/.test(p) && p !== '/events/stream';
  if (methode === 'DELETE') return /^\/replicants\/\w+\/(travel|mine)$/.test(p);
  if (methode === 'POST') return /^\/replicants\/\w+\/(scan|travel|print|mine|teleport)$/.test(p) || /^\/devices\/\w+(\/(retrieve|research\/\w+|trades(\/\w+)?))?$/.test(p) || /^\/(messages\/read|locations\/[\w-]+\/(contribute|events\/[\w-]+)|jobs\/\w+\/(accept|complete))$/.test(p);
  return methode === 'PATCH' && /^\/devices\/\w+$/.test(p);
}
// Fremde Webseiten dürfen den Dienst nicht fernsteuern: nur eigener Host, eigener Ursprung und eigener Kopfzeileneintrag.
export function eigen(h, port) {
  const orte = ['localhost:' + port, '127.0.0.1:' + port];
  return orte.includes(h.host) && (!h.origin || orte.some(o => h.origin === 'http://' + o));
}

// Verstrich zwischen zwei Takten viel mehr Zeit als geplant, hat der Rechner geschlafen
export const geschlafen = (vorher, jetzt, takt = 10000) => jetzt - vorher > takt * 6;

export function dienst(sp, port = PORT, berater = new Berater(), wachhalten = process.env.LEITSTAND_WACH === '1') {
  const zuhoerer = new Set(), planer = new Planer(sp);
  const rufe = e => { for (const r of zuhoerer) r.write((e.id ? 'id: ' + e.id + '\n' : '') + 'data: ' + JSON.stringify(e) + '\n\n'); };
  let wach = null;
  const auffrischen = (ms = 2500) => { clearTimeout(wach); wach = setTimeout(() => sp.kurz().catch(e => console.error('Status: ' + e.message)), ms); };
  const strom = () => ({ event: 'stand.strom', payload: { state: sp.live ? 'live' : 'offline' } });
  const stroemen = () => sp.quelle.stream(e => { if (sp.ereignis(e)) { rufe(e); auffrischen(); } }, s => { sp.live = s === 'live'; rufe(strom()); }, sp.d.cursor);
  let stop = stroemen(), zuletzt = Date.now(), wacht = null;
  planer.wachhalten = wachhalten;
  const wecker = () => { // caffeinate hält nur den Ruhezustand auf, nicht den Bildschirm, und endet spätestens mit dem Dienst
    if (wachhalten && planer.arbeit && !wacht) { wacht = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }); wacht.on('error', () => { wacht = null; }); wacht.on('exit', () => { wacht = null; }); }
    else if (!planer.arbeit && wacht) wacht.kill();
  };
  const buch = setInterval(() => { if (sp.protokoll) sp.protokoll.leeren(); }, 15000);
  const plan = setInterval(async () => {
    const jetzt = Date.now(); if (geschlafen(zuletzt, jetzt)) { stop(); sp.veralten(); stop = stroemen(); } zuletzt = jetzt; // alte Verbindung ist nach dem Aufwachen tot
    await planer.takt(); wecker();
  }, 10000), takt = setInterval(() => auffrischen(0), 60000), puls = setInterval(() => { for (const r of zuhoerer) r.write(': da\n\n'); }, 15000);

  const srv = http.createServer(async (q, r) => {
    const json = (c, x) => { r.writeHead(c, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); r.end(JSON.stringify(x)); };
    try {
      if (!eigen(q.headers, port)) return json(403, { error: 'Only from this computer' });
      const url = q.url;
      if (url.startsWith('/v1/') || url.startsWith('/stand/')) {
        if (q.headers['x-leitstand'] !== '1') return json(403, { error: 'Header missing' });
        if (url === '/stand/status') return json(200, { dienst: 'leitstand', live: sp.live, ziel: sp.d.ziel, anfragen: sp.d.anfragen.length });
        if (url === '/stand/plan') return json(200, await planer.bild());
        if (url === '/stand/kurz') return json(200, { text: await sp.kurz() });
        if (url.startsWith('/v1/events/stream')) { r.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }); r.write('data: ' + JSON.stringify(strom()) + '\n\n'); zuhoerer.add(r); q.on('close', () => zuhoerer.delete(r)); return; }
        const quelle = q.headers['x-leitstand-von'] === 'cli' ? 'command line' : 'you'; let body = '';
        for await (const c of q) { body += c; if (body.length > 1e5) return json(413, { error: 'Too large' }); }
        const inhalt = body ? JSON.parse(body) : {};
        if (url === '/stand/ziel' && q.method === 'POST') { planer.setzeZiele(inhalt.device_type ? [String(inhalt.device_type)] : []); if (sp.protokoll) als({ quelle }, () => sp.protokoll.notieren({ kind: 'order', command: 'goal', target: sp.d.ziel })); auffrischen(0); return json(200, { ziel: sp.d.ziel }); }
        if (url === '/stand/prompt' && q.method === 'POST') {
          const text = String(inhalt.text || '').trim().slice(0, 1000), ok = inhalt.ok === true, k = { sp, planer };
          let a = !ok && berater.pfad && istFrei(text) ? { unbekannt: true } : await als({ quelle }, () => befehl(text, { ...k, ok })).catch(e => ({ text: 'That did not work: ' + e.message, fehler: true }));
          if (!a.still && !ok) planer.notiz(text, 'you');
          if (a.unbekannt && berater.pfad) a = await als({ quelle: 'Claude', anlass: text }, () => berater.frage(text, k));
          if (!a.still) planer.notiz(a.text, 'room');
          planer.takt(); auffrischen(); return json(200, a);
        }
        const pfad = url.slice(3);
        if (!url.startsWith('/v1/') || !erlaubt(q.method, pfad)) return json(403, { error: 'Control Room does not forward this: ' + q.method + ' ' + pfad.split('?')[0] });
        if (q.method === 'GET') {
          const a = await sp.get(pfad), c = (pfad.match(/^\/devices\?limit=100&replicant_code=(\w+)$/) || [])[1]; return json(200, c && a.devices && !a.next_cursor ? { ...a, devices: sp.flotte(c, await sp.get('/replicants/' + c), a.devices) } : a); // samt der Geräte außer Reichweite
        }
        const antwort = await als({ quelle }, () => sp.tun(q.method, pfad, inhalt, quelle === 'you' ? 'Button in the Control Room' : null)); if (!inhalt.dry_run) { planer.vonHand(pfad, inhalt); auffrischen(); } return json(200, antwort);
      }
      const name = url.split('?')[0].slice(1) || 'index.html';
      if (q.method !== 'GET' || !SEITEN.has(name)) return json(404, { error: 'Not found' });
      r.writeHead(200, { 'Content-Type': ARTEN[name.split('.').pop()], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN' });
      r.end(readFileSync(join(HIER, 'dashboard', name)));
    } catch (e) { if (!r.headersSent) json(e instanceof SyntaxError ? 400 : e.status || 502, { error: e.message }); else r.end(); }
  });
  auffrischen(0);
  const ende = () => { stop(); clearInterval(plan); clearInterval(buch); clearInterval(takt); clearInterval(puls); clearTimeout(wach); if (wacht) wacht.kill(); for (const r of zuhoerer) r.end(); srv.close(); sp.schreiben(); };
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(port, '127.0.0.1', () => ok({ srv, ende })); });
}

// --- Befehlszeile ---
const HEIKEL = new Set(['decommission', 'detonate', 'change_owner', 'message', 'comment', 'replicate', 'withdraw', 'compact']);
export const brauchtZustimmung = (befehl, sicher) => HEIKEL.has(befehl) && !sicher;
const KOPF = { 'X-Leitstand': '1', 'X-Leitstand-Von': 'cli' }, mitProtokoll = sp => { sp.protokoll = new Protokoll({ ordner: dirname(DATEI) }); return sp; };
async function verbinden() {
  const lokal = createApi(null, { base: 'http://127.0.0.1:' + PORT, headers: KOPF });
  try { const r = await fetch('http://127.0.0.1:' + PORT + '/stand/status', { headers: { 'X-Leitstand': '1' }, signal: AbortSignal.timeout(1500) }); if (r.ok && (await r.json()).dienst === 'leitstand') return { get: lokal.get, tun: (m, p, b) => lokal[m === 'DELETE' ? 'del' : 'post'](p, b), kurz: async () => (await (await fetch('http://127.0.0.1:' + PORT + '/stand/kurz', { headers: { 'X-Leitstand': '1' } })).json()).text, ziel: t => fetch('http://127.0.0.1:' + PORT + '/stand/ziel', { method: 'POST', headers: KOPF, body: JSON.stringify({ device_type: t }) }) }; } catch { /* kein Dienst */ }
  const sp = mitProtokoll(new Speicher(createApi(schluessel()), DATEI));
  return { get: p => sp.get(p), tun: (m, p, b) => als({ quelle: 'command line' }, () => sp.tun(m, p, b)), kurz: () => sp.kurz(), ziel: async t => { sp.d.ziel = t; sp.sichern(); } };
}
async function main([was, ...a]) {
  const sicher = a.includes('--sicher'), probe = a.includes('--probe'); a = a.filter(x => !x.startsWith('--'));
  if (was === 'dienst') {
    const { ende } = await dienst(mitProtokoll(new Speicher(createApi(schluessel()), DATEI))).catch(e => { console.error(e.code === 'EADDRINUSE' ? 'Port ' + PORT + ' is in use, Control Room is probably already running.' : e.message); process.exit(1); });
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { ende(); process.exit(0); });
    console.log('Control Room is running: http://localhost:' + PORT); return;
  }
  if (was === 'sql') { if (!a.length) throw new Error('For example: node control.js sql "SELECT * FROM decisions ORDER BY decided_at DESC LIMIT 20"'); return console.log(await new Protokoll({ ordner: dirname(DATEI) }).sql(a.join(' '))); }
  if (was === 'sag') {
    const r = await fetch('http://127.0.0.1:' + PORT + '/stand/prompt', { method: 'POST', headers: KOPF, body: JSON.stringify({ text: a.join(' '), ok: sicher }) }).catch(() => null);
    if (!r) throw new Error('Control Room is not running. Start it with: node control.js dienst');
    const x = await r.json(); return console.log((x.text || x.error) + (x.frage ? '\n[' + x.frage + '? Repeat with --sicher]' : ''));
  }
  const v = await verbinden(), zeig = x => { const t = JSON.stringify(x, null, 1); console.log(t.length > 6000 ? t.slice(0, 6000) + '\n… truncated' : t); };
  if (!was) return console.log(await v.kurz());
  if (was === 'hol') return zeig(await v.get(a[0]));
  if (was === 'ziel') { await v.ziel(a[0]); return console.log(await v.kurz()); }
  const zug = { scan: () => ['/replicants/' + a[0] + '/scan', {}], reise: () => ['/replicants/' + a[0] + '/travel', { destination: a[1], ...(probe ? { dry_run: true } : {}) }], druck: () => ['/replicants/' + a[0] + '/print', { device_type: a[1] }], geraet: () => ['/devices/' + a[0], { command: a[1], ...(a[2] ? JSON.parse(a[2]) : {}) }] }[was];
  if (!zug || !a[0] || (was !== 'scan' && !a[1])) { console.error('Unknown or incomplete command. Available: scan, reise, druck, geraet, ziel, hol, sag, sql, dienst'); process.exit(1); }
  if (was === 'geraet' && brauchtZustimmung(a[1], sicher)) { console.error(a[1] + ' cannot be undone or is visible to others. Only with explicit consent, using --sicher.'); process.exit(1); }
  const [p, b] = zug(); if (!erlaubt('POST', p)) { console.error('Invalid arguments'); process.exit(1); }
  zeig(await v.tun('POST', p, b)); if (!probe) console.log('\n' + await v.kurz());
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch(e => { console.error(e instanceof ApiError ? 'Game server: ' + e.message : e.message); process.exitCode = 1; });
