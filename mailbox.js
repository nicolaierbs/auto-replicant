// The mailbox: questions and orders without a browser, for whoever may write into the config folder of the app in Home Assistant, over SSH for example (over-ssh.js).
// A letter is a file in/ID.json, { "get": "/state/plan", "pick": ["tour"] } or { "say": "station tour", "ok": true }, and its answer lies in out/ID.json for a few minutes. Nothing is written without a letter, which spares an SD card.
// The service may read more than whoever writes the letters. So links are never followed, nothing waits for a pipe, and only the service can write into the folder of the answers.
import { chmodSync, chownSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LETTER = /^([\w-]{1,40})\.json$/, MIN = 60000, LATE = 2 * MIN, KEEP = 5 * MIN, ROUND = 5, SIZE = 10000, READ = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

export function mailbox(folder, reply, { user = null, now = Date.now, every = 1000 } = {}) {
  const IN = join(folder, 'in'), OUT = join(folder, 'out'), left = new Set(); let busy = false;
  for (const [d, mode, owner] of [[IN, 0o700, [user, user]], [OUT, 0o750, [0, user]]]) { mkdirSync(d, { recursive: true }); if (!lstatSync(d).isDirectory()) throw new Error(d + ' is no folder'); if (user !== null) chownSync(d, ...owner); chmodSync(d, mode); }
  const age = f => { try { return now() - lstatSync(f).mtimeMs; } catch { return 0; } };
  const open = f => {
    const h = openSync(f, READ); try { const s = fstatSync(h); if (!s.isFile()) throw new Error('A letter has to be a file'); if (s.size > SIZE) return { error: 'The letter is too long' }; if (now() - s.mtimeMs > LATE) return { error: 'The letter lay here for more than two minutes and is not carried out any more' }; try { return { letter: JSON.parse(readFileSync(h, 'utf8')) }; } catch { return { error: 'The letter is no JSON' }; } } finally { closeSync(h); }
  };
  const send = (id, x) => { const f = join(OUT, id + '.json'), draft = f + '.tmp'; rmSync(draft, { force: true }); writeFileSync(draft, JSON.stringify(x), { flag: 'wx', mode: 0o640 }); if (user !== null) chownSync(draft, 0, user); renameSync(draft, f); };
  async function round() {
    if (busy) return; busy = true;
    try {
      const names = readdirSync(IN); for (const n of names) if (n.endsWith('.tmp') && age(join(IN, n)) > KEEP) rmSync(join(IN, n), { force: true }); for (const n of readdirSync(OUT)) if (age(join(OUT, n)) > KEEP) rmSync(join(OUT, n), { force: true });
      for (const n of names.filter(n => LETTER.test(n) && !left.has(n)).slice(0, ROUND)) {
        const id = LETTER.exec(n)[1], f = join(IN, n); let x; try { x = open(f); } catch (e) { x = { error: e.code === 'ELOOP' ? 'Links are not followed' : 'The letter can’t be read' }; } try { rmSync(f); } catch { left.add(n); } // read once, whatever becomes of it
        send(id, x.error ? { error: x.error } : await Promise.resolve(x.letter).then(reply).catch(e => ({ error: e.message, status: e.status })));
      }
      for (const n of left) if (!names.includes(n)) left.delete(n);
    } finally { busy = false; }
  }
  const timer = setInterval(() => round().catch(e => console.error('Mailbox: ' + e.message)), every); return { round, end: () => clearInterval(timer) };
}

// What a letter may ask for. look(address) reads like the dashboard does, order(text, ok) is the prompt box.
// Account data stays out. A yes only counts right after the question it answers, so nothing that needs one happens with a single letter.
export function clerk(look, order, now = Date.now) {
  const asked = new Map();
  return async x => {
    if (x && typeof x.get === 'string') { if (/accounts/i.test(x.get)) throw new Error('Account data is not given out here'); const a = await look(x.get); if (a === undefined) throw new Error('This can’t be read here: ' + x.get.slice(0, 80)); return a && Array.isArray(x.pick) ? Object.fromEntries(x.pick.filter(k => typeof k === 'string' && Object.hasOwn(a, k)).map(k => [k, a[k]])) : a; }
    if (!x || typeof x.say !== 'string' || !x.say.trim()) throw new Error('Send {"get":"/state/plan"} or {"say":"plan"}');
    const text = x.say.trim().slice(0, 1000), ok = x.ok === true && now() - (asked.get(text) ?? -Infinity) < 15 * MIN; asked.delete(text); const a = await order(text, ok); if (a.question && !ok) asked.set(text, now()); return a;
  };
}
