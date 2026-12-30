// The tutorials are public and promise two things: every link works, and nothing gets given away
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const D = fileURLToPath(new URL('../tutorials/', import.meta.url)), files = readdirSync(D).filter(f => f.endsWith('.md')), readText = f => readFileSync(join(D, f), 'utf8');
test('tutorials: every link leads to a file that exists, and the overview names them all', () => {
  assert.equal(files.length, 11); let count = 0; for (const f of files) for (const [, to] of readText(f).matchAll(/\]\((?!https:)([^)#]+)[^)]*\)/g)) { count++; assert.ok(existsSync(join(D, to)), f + ' links to ' + to); }
  assert.ok(count > 40); const overview = readText('README.md'); for (const f of files) if (f !== 'README.md') assert.ok(overview.includes('](' + f + ')'), f + ' is missing in the overview');
});
test('tutorials: no system but Sol and an invented one, and no code of a real device', () => {
  const words = new Set(['SOL', 'BOOP', 'BELT', 'KUIPER', 'OORT', 'OBJ', 'HEAVEN', 'API', 'API_KEY', 'GET', 'POST', 'PATCH', 'FTL', 'AMI', 'README']);
  for (const f of files) { const text = readText(f); for (const [w] of text.matchAll(/\b[A-Z][A-Z_]{2,}\b/g)) assert.ok(words.has(w), f + ' names ' + w); for (const [c] of text.matchAll(/\b(?=[0-9A-F]*\d)[0-9A-F]{8}\b/g)) assert.equal(c, 'A1B2C3D4', f); }
});
