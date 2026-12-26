// Start scripts and guide only name files that exist, so that a renaming does not first show when the service restarts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const D = fileURLToPath(new URL('..', import.meta.url)), readText = f => readFileSync(join(D, f), 'utf8');
test('the files that are named exist', () => {
  const present = new Set([...readdirSync(D), ...readdirSync(join(D, 'dashboard')), ...readdirSync(join(D, 'test')), ...readdirSync(join(D, 'spinoff'))]); let count = 0;
  for (const f of ['service.sh', 'set-key.sh', 'package.json', 'CLAUDE.md', 'control.js', 'store.js', 'dashboard/start.command', 'dashboard/api.js', 'dashboard/app.js', 'advisor.js'])
    for (const m of readText(f).matchAll(/(?<![\w-])([a-z][a-z-]*\.(?:js|sh)|start\.command)\b(?!['"]?\s*:)/g)) { count++; assert.ok(present.has(m[1]), f + ' names ' + m[1]); }
  assert.ok(count > 25); assert.ok(existsSync(join(D, readText('service.sh').match(/\$HERE\/([\w-]+\.js)/)[1])));
});
