// The Control Room as an app (add-on) in Home Assistant: its login, its folders and the move of the memory there. See DOCS.md.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Home Assistant checks who is signed in and then passes requests on from this address. Every other address has to stay out (developer docs, “Ingress”).
export const INGRESS = '172.30.32.2';
const plain = address => String(address || '').replace(/^::ffff:/, '');
export const isLoopback = address => /^127\./.test(plain(address)) || address === '::1';
export const isIngress = (address, ingress = INGRESS) => plain(address) === ingress;
// Which name Home Assistant is opened under is not known here. Browsers say themselves whether another website sent a request, where the connection is encrypted; elsewhere our own header is enough, because other websites can't add it.
export const isSameSite = h => !h['sec-fetch-site'] || ['same-origin', 'none'].includes(h['sec-fetch-site']);

// The key the user entered in the configuration of the app
export function keyFromOptions(folder) {
  try { return String(JSON.parse(readFileSync(join(folder, 'options.json'), 'utf8')).api_key || '').trim() || null; } catch { return null; }
}

// Memory from another computer: whatever is new in the shared folder replaces the memory here, once. The old one is kept next to it.
export function importMemory(from, to) {
  const source = join(from, 'state.json'), target = join(to, 'state.json'); if (!existsSync(source)) return null;
  const seen = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }, mark = String(Math.round(statSync(source).mtimeMs)), old = seen(target), fresh = seen(source);
  if (old && old.imported === mark) return null;
  if (!fresh || fresh.version !== 1) throw new Error('The state.json in the shared folder can’t be read. Copy it again, after the Control Room on the other computer has stopped.');
  mkdirSync(to, { recursive: true });
  for (const f of ['state.json', 'decisions.duckdb', 'decisions.duckdb.wal', 'decisions.jsonl']) { if (existsSync(join(to, f))) renameSync(join(to, f), join(to, f + '.before')); if (existsSync(join(from, f))) copyFileSync(join(from, f), join(to, f)); }
  return mark;
}
