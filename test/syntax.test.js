// Every file the app loads must at least parse. 0.7.0 shipped with a comment that swallowed the end of a line in
// src/main/gamefiles.cjs and crashed on start; no other test loads that file, so this one checks them all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const walk = (dir, re) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === 'vendor' ? [] : walk(join(dir, e.name), re)) : re.test(e.name) ? [join(dir, e.name)] : []);

test('every main-process, page and pipeline file parses', () => {
  const files = [...walk(join(root, 'src'), /\.(c?js)$/), ...walk(join(root, 'tools', 'mapmine'), /^[^/\\]+\.cjs$/).filter((f) => !/[\\/](CUE4Parse|publish|bin|obj)[\\/]/.test(f))];
  assert.ok(files.length > 40, `found ${files.length} files`);
  const broken = [];
  for (const f of files) { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { broken.push(`${f}: ${String(e.stderr).split('\n').slice(0, 4).join(' ')}`); } }
  assert.deepEqual(broken, []);
});
