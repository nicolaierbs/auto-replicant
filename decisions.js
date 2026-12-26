// Decision log: who decided what and when, why, and what came of it.
// Every decision goes into the journal as a line at once. From there the service loads it into DuckDB every few seconds.
// If DuckDB is locked or not installed, the journal stays and is loaded later.
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Context in which something is done: { source, automation, reason }. It follows all calls, across await too.
const context = new AsyncLocalStorage();
export const runAs = (x, act) => context.run({ ...(context.getStore() || {}), ...x }, act);

export const findDuckdb = () => ['/opt/homebrew/bin/duckdb', '/usr/local/bin/duckdb', join(homedir(), '.duckdb/cli/latest/duckdb')].find(existsSync) || null;
const COLUMNS = { id: 'VARCHAR', at: 'TIMESTAMPTZ', source: 'VARCHAR', automation: 'VARCHAR', kind: 'VARCHAR', device: 'VARCHAR', command: 'VARCHAR', target: 'VARCHAR', reason: 'VARCHAR', result: 'VARCHAR', ok: 'BOOLEAN', details: 'JSON' };
const column = k => k === 'at' ? 'decided_at' : k; // “at” is a reserved word in DuckDB, in the journal the field keeps that name
const q = s => "'" + String(s).replaceAll("'", "''") + "'";
const clip = (s, n = 1000) => s == null ? null : String(s).slice(0, n);

export class DecisionLog {
  constructor({ folder, lookup = findDuckdb, now = Date.now }) { this.journal = join(folder, 'decisions.jsonl'); this.loading = this.journal + '.loading'; this.file = join(folder, 'decisions.duckdb'); this.lookup = lookup; this.now = now; this.chain = Promise.resolve(); this.complaints = null; mkdirSync(folder, { recursive: true }); }

  record(e) {
    const l = context.getStore() || {}, z = { id: randomUUID(), at: new Date(this.now()).toISOString(), source: l.source || 'plan', automation: l.automation || null, kind: 'note', device: null, command: null, target: null, reason: l.reason || null, result: null, ok: true, details: null, ...e };
    for (const k of ['command', 'target', 'reason', 'result']) z[k] = clip(z[k]);
    if (l.actions) l.actions.count++;
    try { appendFileSync(this.journal, '\n' + JSON.stringify(z) + '\n'); } catch (x) { console.error('Decision log: ' + x.message); } // Logging must never hold up the game. The line break in front separates it from a line cut short by a crash
  }
  // A command to the game server
  action(method, path, b, reason, reply, failed) {
    const [, kind, code, rest, id] = path.split('/'), x = b || {}, r = reply || {};
    const when = r.arrives_at || r.completes_at, runCommand = kind === 'devices' && !rest ? x.command : kind === 'locations' && rest === 'events' ? 'complete' : (method === 'DELETE' ? 'cancel ' : '') + (rest || kind);
    const { command, ...details } = x; void command;
    this.record({ kind: 'action', device: kind === 'locations' ? null : code, command: runCommand, target: x.destination || x.target || x.resource_type || x.device_type || (kind === 'locations' ? id : null) || null, ...(reason ? { reason: reason } : {}), ok: !failed, result: failed ? 'Refused: ' + failed.message : 'Accepted' + (when ? ', until ' + when : ''), details: Object.keys(details).length ? details : null });
  }
  // An input: only recorded if it changed or started something or led to a question back
  async order(text, ok, fingerprint, act) {
    const actions = { count: 0 }, l = context.getStore() || {}, source = l.source || 'you', before = fingerprint();
    const pinned = x => runAs({ source, reason: l.trigger ? 'You asked: ' + l.trigger : null }, () => this.record({ kind: 'order', command: text, details: ok ? { confirmed: true } : null, ...x }));
    try {
      const a = await runAs({ source, actions, reason: (l.trigger ? 'You asked: ' + l.trigger : 'Ordered: ' + text) }, act);
      if (actions.count || a.question || fingerprint() !== before) pinned({ result: (a.question ? 'Waits for your confirmation: ' : '') + a.text }); return a;
    } catch (e) { pinned({ ok: false, result: 'Failed: ' + e.message }); throw e; }
  }

  // --- DuckDB ---
  duck(args, sql, deadline = 20000) {
    const path = this.lookup(); if (!path) return Promise.reject(new Error('DuckDB is not installed'));
    return new Promise((ok, no) => {
      const p = spawn(path, ['-no-init', '-batch', '-bail', ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: { HOME: homedir(), PATH: '/usr/bin:/bin', TZ: process.env.TZ || '' } }); let out = '', err = '';
      const clock = setTimeout(() => { p.kill(); no(new Error('DuckDB took too long')); }, deadline);
      p.stdout.on('data', c => { out += c; }); p.stderr.on('data', c => { err += c; }); p.stdin.on('error', () => {}); p.on('error', e => { clearTimeout(clock); no(e); });
      p.on('close', c => { clearTimeout(clock); c === 0 && !/^\s*\w*\s*Error:/m.test(err) ? ok(out) : no(new Error(err.trim().split('\n')[0] || 'DuckDB ended with code ' + c)); }); p.stdin.end(sql);
    });
  }
  enqueue(act) { const r = this.chain.then(act); this.chain = r.catch(() => {}); return r; } // only one access at a time
  drain() {
    return this.enqueue(async () => {
      if (!this.lookup()) return false;
      if (!existsSync(this.loading)) { if (!existsSync(this.journal) || !statSync(this.journal).size) return true; renameSync(this.journal, this.loading); } // new lines go to a fresh journal from now on
      const s = Object.entries(COLUMNS), sql = `CREATE TABLE IF NOT EXISTS decisions (${s.map(([k, t]) => column(k) + ' ' + t + (k === 'id' ? ' PRIMARY KEY' : '')).join(', ')});\nINSERT INTO decisions SELECT ${s.map(([k]) => `"${k}"`).join(', ')} FROM read_json(${q(this.loading)}, format = 'newline_delimited', ignore_errors = true, columns = {${s.map(([k, t]) => `"${k}": ` + q(t)).join(', ')}}) WHERE id IS NOT NULL ON CONFLICT DO NOTHING;\n`;
      try { await this.duck([this.file], sql); rmSync(this.loading); this.complaints = null; return true; } // id is the key: loading twice duplicates nothing
      catch (e) { if (this.complaints !== e.message) console.error('Decision log: ' + e.message); this.complaints = e.message; return false; }
    });
  }
  // The latest decisions, optionally for one device. Without DuckDB from the journal.
  async latest({ device = null, howMany = 15 } = {}) {
    if (device && !/^[0-9A-F]{8}$/.test(device)) throw new Error('Invalid device code');
    const n = Math.min(200, Math.max(1, Math.floor(howMany) || 15)), fits = z => !device || z.device === device || (z.command || '').includes(device) || (z.result || '').includes(device);
    await this.drain(); let db = [];
    if (this.lookup() && existsSync(this.file)) db = JSON.parse(await this.enqueue(() => this.duck(['-readonly', '-json', this.file], `SELECT * EXCLUDE (decided_at), strftime(decided_at AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%S.%gZ') AS "at" FROM decisions ${device ? `WHERE device = ${q(device)} OR contains(command, ${q(device)}) OR contains(result, ${q(device)})` : ''} ORDER BY decided_at DESC LIMIT ${n};`)) || '[]');
    const open = [this.loading, this.journal].filter(existsSync).flatMap(f => readFileSync(f, 'utf8').split('\n')).flatMap(z => { try { return z ? [JSON.parse(z)] : []; } catch { return []; } }).filter(fits);
    return [...new Map([...db, ...open].map(z => [z.id, z])).values()].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, n);
  }
  // Free queries only from the command line: read only and without access to other files
  sql(text) { return this.enqueue(() => this.duck(['-readonly', '-box', this.file], 'SET enable_external_access = false; SET lock_configuration = true;\n' + text.replace(/;?\s*$/, ';') + '\n', 60000)); }
}
