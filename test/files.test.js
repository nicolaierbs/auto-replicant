// Startdateien und Anleitung nennen nur Dateien, die es gibt, damit eine Umbenennung nicht erst beim Neustart des Dienstes auffällt
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const D = fileURLToPath(new URL('..', import.meta.url)), lies = f => readFileSync(join(D, f), 'utf8');
test('genannte Dateien gibt es', () => {
  const da = new Set([...readdirSync(D), ...readdirSync(join(D, 'dashboard')), ...readdirSync(join(D, 'test')), ...readdirSync(join(D, 'spinoff'))]); let zahl = 0;
  for (const f of ['service.sh', 'set-key.sh', 'package.json', 'CLAUDE.md', 'control.js', 'store.js', 'dashboard/start.command', 'dashboard/api.js', 'dashboard/app.js', 'advisor.js'])
    for (const m of lies(f).matchAll(/(?<![\w-])([a-z][a-z-]*\.(?:js|sh|command))\b(?!['"]?\s*:)/g)) { zahl++; assert.ok(da.has(m[1]), f + ' nennt ' + m[1]); }
  assert.ok(zahl > 25); assert.ok(existsSync(join(D, lies('service.sh').match(/\$ORT\/([\w-]+\.js)/)[1])));
});
