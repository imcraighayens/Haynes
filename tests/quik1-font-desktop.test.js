import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1', 'index.html'), 'utf8');

test('Quik1 uses Ubuntu only, preloaded, with no other brand font ahead of it', () => {
  assert.equal(quik.includes('Lufga'), false);
  assert.match(quik, /font-family:Ubuntu,-apple-system,/);
  for (const w of ['690418e6-6385-485c-a723-fc0ea3f8d3a5', '08bd9430-0f18-4b69-aa7b-4f2a1060e36c', '9ff77c42-ec84-43df-834b-ee7f907d5668']) {
    assert.match(quik, new RegExp(`<link rel="preload" href="${w}\\.woff2" as="font" type="font/woff2" crossorigin>`));
    assert.ok(fs.existsSync(path.join(root, 'quik1', w + '.woff2')));
  }
});

test('desktop shows the app for preview; only a sideways phone gets the guard', () => {
  assert.match(quik, /html\.q-sideways:not\(\.q-desktop\) #q-guard \{/);
  assert.equal(/html\.q-desktop #q-guard,/.test(quik), false);
  assert.match(quik, /document\.addEventListener\('keydown'/);
});

test('a focused button keeps its own Enter on desktop', () => {
  assert.match(quik, /if \(e\.key === 'Enter' && a && \(a\.tagName === 'BUTTON' \|\| a\.tagName === 'A' \|\| a\.getAttribute\('role'\) === 'button'\)\) return;/);
});
