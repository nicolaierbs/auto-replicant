// Entscheidungsprotokoll: wer hat wann was entschieden, warum, und was kam heraus.
// Jede Entscheidung landet sofort als Zeile im Journal. Von dort lädt sie der Dienst alle paar Sekunden in DuckDB.
// Ist DuckDB gesperrt oder nicht installiert, bleibt das Journal liegen und wird später nachgeladen.
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Zusammenhang, in dem gehandelt wird: { quelle, automatik, grund }. Er folgt allen Aufrufen, auch über await hinweg.
const lage = new AsyncLocalStorage();
export const als = (x, tun) => lage.run({ ...(lage.getStore() || {}), ...x }, tun);

export const findeDuckdb = () => ['/opt/homebrew/bin/duckdb', '/usr/local/bin/duckdb', join(homedir(), '.duckdb/cli/latest/duckdb')].find(existsSync) || null;
const SPALTEN = { id: 'VARCHAR', at: 'TIMESTAMPTZ', source: 'VARCHAR', automation: 'VARCHAR', kind: 'VARCHAR', device: 'VARCHAR', command: 'VARCHAR', target: 'VARCHAR', reason: 'VARCHAR', result: 'VARCHAR', ok: 'BOOLEAN', details: 'JSON' };
const spalte = k => k === 'at' ? 'decided_at' : k; // „at“ ist in DuckDB ein reserviertes Wort, im Journal heißt das Feld weiter so
const q = s => "'" + String(s).replaceAll("'", "''") + "'";
const kurz = (s, n = 1000) => s == null ? null : String(s).slice(0, n);

export class Protokoll {
  constructor({ ordner, finde = findeDuckdb, jetzt = Date.now }) { this.journal = join(ordner, 'entscheidungen.jsonl'); this.laden = this.journal + '.laden'; this.datei = join(ordner, 'entscheidungen.duckdb'); this.finde = finde; this.jetzt = jetzt; this.kette = Promise.resolve(); this.klage = null; mkdirSync(ordner, { recursive: true }); }

  notieren(e) {
    const l = lage.getStore() || {}, z = { id: randomUUID(), at: new Date(this.jetzt()).toISOString(), source: l.quelle || 'plan', automation: l.automatik || null, kind: 'note', device: null, command: null, target: null, reason: l.grund || null, result: null, ok: true, details: null, ...e };
    for (const k of ['command', 'target', 'reason', 'result']) z[k] = kurz(z[k]);
    if (l.taten) l.taten.zahl++;
    try { appendFileSync(this.journal, '\n' + JSON.stringify(z) + '\n'); } catch (x) { console.error('Decision log: ' + x.message); } // Protokollieren darf nie das Spiel aufhalten. Der Umbruch davor trennt von einer nach einem Absturz halben Zeile
  }
  // Ein Befehl an den Spielserver
  handlung(methode, pfad, b, grund, antwort, fehler) {
    const [, art, code, rest, id] = pfad.split('/'), x = b || {}, r = antwort || {};
    const wann = r.arrives_at || r.completes_at, befehl = art === 'devices' && !rest ? x.command : art === 'locations' && rest === 'events' ? 'complete' : (methode === 'DELETE' ? 'cancel ' : '') + (rest || art);
    const { command, ...details } = x; void command;
    this.notieren({ kind: 'action', device: art === 'locations' ? null : code, command: befehl, target: x.destination || x.target || x.resource_type || x.device_type || (art === 'locations' ? id : null) || null, ...(grund ? { reason: grund } : {}), ok: !fehler, result: fehler ? 'Refused: ' + fehler.message : 'Accepted' + (wann ? ', until ' + wann : ''), details: Object.keys(details).length ? details : null });
  }
  // Eine Eingabe: nur festhalten, wenn sie etwas verändert, angestoßen oder eine Rückfrage ausgelöst hat
  async auftrag(text, ok, abdruck, tun) {
    const taten = { zahl: 0 }, l = lage.getStore() || {}, quelle = l.quelle || 'you', vorher = abdruck();
    const fest = x => als({ quelle, grund: l.anlass ? 'You asked: ' + l.anlass : null }, () => this.notieren({ kind: 'order', command: text, details: ok ? { confirmed: true } : null, ...x }));
    try {
      const a = await als({ quelle, taten, grund: (l.anlass ? 'You asked: ' + l.anlass : 'Ordered: ' + text) }, tun);
      if (taten.zahl || a.frage || abdruck() !== vorher) fest({ result: (a.frage ? 'Waits for your confirmation: ' : '') + a.text }); return a;
    } catch (e) { fest({ ok: false, result: 'Failed: ' + e.message }); throw e; }
  }

  // --- DuckDB ---
  duck(args, sql, frist = 20000) {
    const pfad = this.finde(); if (!pfad) return Promise.reject(new Error('DuckDB is not installed'));
    return new Promise((ok, no) => {
      const p = spawn(pfad, ['-no-init', '-batch', '-bail', ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: { HOME: homedir(), PATH: '/usr/bin:/bin', TZ: process.env.TZ || '' } }); let aus = '', err = '';
      const uhr = setTimeout(() => { p.kill(); no(new Error('DuckDB took too long')); }, frist);
      p.stdout.on('data', c => { aus += c; }); p.stderr.on('data', c => { err += c; }); p.stdin.on('error', () => {}); p.on('error', e => { clearTimeout(uhr); no(e); });
      p.on('close', c => { clearTimeout(uhr); c === 0 && !/^\s*\w*\s*Error:/m.test(err) ? ok(aus) : no(new Error(err.trim().split('\n')[0] || 'DuckDB ended with code ' + c)); }); p.stdin.end(sql);
    });
  }
  reihe(tun) { const r = this.kette.then(tun); this.kette = r.catch(() => {}); return r; } // immer nur ein Zugriff zugleich
  leeren() {
    return this.reihe(async () => {
      if (!this.finde()) return false;
      if (!existsSync(this.laden)) { if (!existsSync(this.journal) || !statSync(this.journal).size) return true; renameSync(this.journal, this.laden); } // neue Zeilen landen ab jetzt in einem frischen Journal
      const s = Object.entries(SPALTEN), sql = `CREATE TABLE IF NOT EXISTS decisions (${s.map(([k, t]) => spalte(k) + ' ' + t + (k === 'id' ? ' PRIMARY KEY' : '')).join(', ')});\nINSERT INTO decisions SELECT ${s.map(([k]) => `"${k}"`).join(', ')} FROM read_json(${q(this.laden)}, format = 'newline_delimited', ignore_errors = true, columns = {${s.map(([k, t]) => `"${k}": ` + q(t)).join(', ')}}) WHERE id IS NOT NULL ON CONFLICT DO NOTHING;\n`;
      try { await this.duck([this.datei], sql); rmSync(this.laden); this.klage = null; return true; } // Schlüssel id: ein zweites Laden verdoppelt nichts
      catch (e) { if (this.klage !== e.message) console.error('Decision log: ' + e.message); this.klage = e.message; return false; }
    });
  }
  // Die jüngsten Entscheidungen, wahlweise zu einem Gerät. Ohne DuckDB aus dem Journal.
  async letzte({ geraet = null, anzahl = 15 } = {}) {
    if (geraet && !/^[0-9A-F]{8}$/.test(geraet)) throw new Error('Invalid device code');
    const n = Math.min(200, Math.max(1, Math.floor(anzahl) || 15)), passt = z => !geraet || z.device === geraet || (z.command || '').includes(geraet) || (z.result || '').includes(geraet);
    await this.leeren(); let db = [];
    if (this.finde() && existsSync(this.datei)) db = JSON.parse(await this.reihe(() => this.duck(['-readonly', '-json', this.datei], `SELECT * EXCLUDE (decided_at), strftime(decided_at AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%S.%gZ') AS "at" FROM decisions ${geraet ? `WHERE device = ${q(geraet)} OR contains(command, ${q(geraet)}) OR contains(result, ${q(geraet)})` : ''} ORDER BY decided_at DESC LIMIT ${n};`)) || '[]');
    const offen = [this.laden, this.journal].filter(existsSync).flatMap(f => readFileSync(f, 'utf8').split('\n')).flatMap(z => { try { return z ? [JSON.parse(z)] : []; } catch { return []; } }).filter(passt);
    return [...new Map([...db, ...offen].map(z => [z.id, z])).values()].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, n);
  }
  // Freie Abfragen nur von der Befehlszeile: lesend und ohne Zugriff auf andere Dateien
  sql(text) { return this.reihe(() => this.duck(['-readonly', '-box', this.datei], 'SET enable_external_access = false; SET lock_configuration = true;\n' + text.replace(/;?\s*$/, ';') + '\n', 60000)); }
}
