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
// The page has no build step and no tests of its own in a browser, so at least the parts it asks for by name have to exist
test('every part the page reloads by name can be loaded', () => {
  const src = readText('dashboard/app.js'), body = src.slice(src.indexOf('const LOAD = {'), src.indexOf('\n};', src.indexOf('const LOAD = {'))), parts = new Set([...body.matchAll(/^  (?:async )?(\w+)\(/gm)].map(m => m[1]));
  const names = [...src.match(/const BY_EVENT = \{.*\};/)[0].matchAll(/'(\w+)'/g), ...[...src.matchAll(/\b(?:want|load)\(((?:'\w+'(?:, )?)+)/g)].flatMap(m => [...m[1].matchAll(/'(\w+)'/g)])].map(m => m[1]);
  assert.ok(names.length > 20); for (const n of names) assert.ok(parts.has(n), n + ' is asked for but not in LOAD');
});
// The service only hands out the files on its list. One that is missing there would leave the page blank.
test('the service hands out every file the page loads', () => {
  const list = readText('control.js').match(/const PAGES = new Set\(\[(.*?)\]\)/)[1]; for (const f of readdirSync(join(D, 'dashboard')).filter(f => f.endsWith('.js'))) for (const m of readText('dashboard/' + f).matchAll(/from '\.\/([\w-]+\.js)'/g)) assert.ok(list.includes("'" + m[1] + "'"), f + ' loads ' + m[1]);
});
// Each part of the page draws into an element it asks for by its id
test('everything the page draws into is there, and every tab has its place', () => {
  const src = readText('dashboard/app.js'), page = readText('dashboard/index.html'), ids = new Set([...(page + src).matchAll(/\bid="([\w-]+)"/g)].map(m => m[1]));
  for (const [, id] of src.matchAll(/(?:\$|\bput)\('([\w-]+)'/g)) assert.ok(ids.has(id), id + ' is missing in index.html');
  const tabs = [...src.slice(src.indexOf('const TABS = '), src.indexOf('\n', src.indexOf('const TABS = '))).matchAll(/\['(\w+)', '[A-Z]/g)].map(m => m[1]); assert.ok(tabs.length > 4); assert.deepEqual([...page.matchAll(/data-tab="(\w+)"/g)].map(m => m[1]), tabs);
});
