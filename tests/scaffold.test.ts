import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('pitch-black-run has an inline post and an expanded game entry', async () => {
  const root = new URL('../', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('devvit.json', root), 'utf8'));
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));

  assert.equal(manifest.name, 'pitch-black-run');
  assert.equal(pkg.name, manifest.name);
  for (const name of ['default', 'game']) {
    const entry = manifest.post.entrypoints[name].entry;
    assert.equal(typeof entry, 'string');
    await access(new URL(entry, new URL('src/client/', root)));
  }
});
