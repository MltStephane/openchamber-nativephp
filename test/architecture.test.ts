import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const sources = (folder: string) => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
  .filter((name) => name.endsWith('.ts')).map((name) => join(root, folder, name));
const importsOf = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)]
  .map((match) => match[1]!)
  .map((name) => (name.startsWith('.') ? relative(root, resolve(file, '..', name)) : name));

test('service/device knows nothing of NativePHP', () => {
  const files = sources('service/device');
  assert.ok(files.length > 5);
  for (const file of files) {
    for (const name of importsOf(file)) {
      assert.ok(name.startsWith('node:') || name.startsWith('service/device/') || name.startsWith('@'), `${relative(root, file)} imports ${name}`);
    }
    assert.ok(!/artisan|laravel|app_storage/i.test(readFileSync(file, 'utf8')), `${relative(root, file)} names NativePHP's world`);
  }
});

test('the agent plugin loads with Node alone', () => {
  const built = readFileSync(join(root, 'plugin/index.js'), 'utf8');
  const imports = [...built.matchAll(/^import .* from ["'](.+)["']/gm)].map((match) => match[1]!);
  assert.ok(imports.length > 0 && imports.every((name) => name.startsWith('node:')), imports.join());
});

test('the published bundles carry no path of this machine', () => {
  for (const bundle of ['panel/main.js', 'service/main.js', 'plugin/index.js']) {
    assert.ok(!readFileSync(new URL(`../${bundle}`, import.meta.url), 'utf8').includes(`${homedir()}/`), bundle);
  }
});
