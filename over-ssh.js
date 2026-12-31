// Reads the Control Room in Home Assistant and gives it orders over SSH, through its mailbox (mailbox.js):
//   node over-ssh.js get /state/plan [tour,jobs,world]     the whole plan or only some parts of it; /state/status, /state/summary, /state/leaderboards, /v1/stations …
//   node over-ssh.js say "station tour" [--yes]            like the prompt box, --yes answers its question
// How to get there stands in state/ssh.json and never comes into the repository: { "host": "user@address", "key": "/path/to/the/key", "folder": "/addon_configs/SLUG" }
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const wayIn = ({ host, key, folder } = {}) => { if (!/^[\w.-]+@[\w.:-]+$/.test(host || '') || !/^\/[^\0\n]+$/.test(key || '') || !/^(\/[\w.-]+)+$/.test(folder || '')) throw new Error('state/ssh.json needs host, key and folder, see over-ssh.js'); return { host, key, folder }; };
// What runs over there: put the letter in, wait a minute for the answer
export const errand = (folder, id) => `d=${folder}; umask 077; cat > $d/in/${id}.tmp && mv $d/in/${id}.tmp $d/in/${id}.json || exit 73; n=0; while [ $n -lt 240 ]; do [ -f $d/out/${id}.json ] && { cat $d/out/${id}.json; exit 0; }; sleep .25; n=$((n+1)); done; rm -f $d/in/${id}.json; exit 75`;
const OPTIONS = ['-F', '/dev/null', '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8'], WHY = { 73: 'The mailbox can’t be written to, or this version of the Control Room has none', 75: 'The Control Room didn’t answer within a minute', 255: 'Home Assistant can’t be reached over SSH' };

export const post = (letter, way, run = spawn) => new Promise((ok, no) => {
  const p = run('ssh', [...OPTIONS, '-i', way.key, way.host, errand(way.folder, randomBytes(8).toString('hex'))], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''; p.stdout.setEncoding('utf8').on('data', x => { out += x; }); p.on('error', no); p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify(letter));
  p.on('close', c => { if (c) return no(new Error(WHY[c] || 'SSH ended with ' + c)); try { ok(JSON.parse(out)); } catch { no(new Error('The answer is no JSON')); } });
});
export async function errands([what, text, parts], yes, send) {
  if (what === 'get' && text) return send({ get: text, ...(parts ? { pick: parts.split(',') } : {}) }); if (what !== 'say' || !text) throw new Error('node over-ssh.js get /state/plan [tour,jobs] | say "station tour" [--yes]');
  const a = await send({ say: text }); return yes && a.question ? send({ say: text, ok: true }) : a;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), file = join(dirname(fileURLToPath(import.meta.url)), 'state', 'ssh.json');
  try { const way = wayIn(JSON.parse(readFileSync(file, 'utf8'))), a = await errands(args.filter(x => x !== '--yes'), args.includes('--yes'), x => post(x, way)); if (a.error) throw new Error(a.error); console.log(args[0] === 'say' || (typeof a.text === 'string' && Object.keys(a).length === 1) ? a.text + (a.question ? '\n[' + a.question + '? Repeat with --yes]' : '') : JSON.stringify(a, null, 1)); }
  catch (e) { console.error(e.code === 'ENOENT' ? 'state/ssh.json is missing, see over-ssh.js' : e.message); process.exitCode = 1; }
}
