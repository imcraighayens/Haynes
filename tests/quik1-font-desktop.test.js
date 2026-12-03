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

test('on shorter screens the action row sits above the dock and the banner moves below it', () => {
  assert.match(quik, /@media \(max-height:780px\)\{ \.q-promo\{order:1\} \}/);
  assert.match(quik, /<div class="q-promo" style="position:relative;flex:0 0 auto;width:100%;aspect-ratio:684\/228/);
  assert.match(quik, /<div class="q-row2" style="flex:0 0 auto;display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\);gap:10px">\s*<sc-for list="\{\{ homeActions2 \}\}"/);
});

test('polish: readable secondary text, press feedback, focus ring, reduced motion', () => {
  assert.equal(/(^|[;"' ])color:rgba\((255,255,255|var\(--q-fg\)),\s?\.(38|4|42|45|5|55)\)/m.test(quik), false);
  assert.match(quik, /\.q-frame :focus-visible\{outline:2px solid #FDD10D;/);
  assert.match(quik, /@media \(prefers-reduced-motion: reduce\)\{/);
  assert.match(quik, /<span class="q-greet" /);
});

test('v5_2 refinements: titles, menu tiles, badge colours', () => {
  assert.match(quik, />Repayments<\/p>/);
  assert.match(quik, />Settings<\/p>/);
  assert.match(quik, /\{label:'Settings',path:'M12 12a3\.6/);
  assert.match(quik, /background:linear-gradient\(180deg,#2B2F38 0%,#15181E 100%\);box-shadow:0 8px 18px -10px rgba\(0,0,0,\.6\)/);
  assert.equal(/border-radius:999px;background:#FF3B30;border:2px solid/.test(quik), false);
});

test('v5 top menu: the header button opens the menu with the rotating icons', () => {
  assert.match(quik, /onHeaderMenu:\(\)=>\{ if\(!pOpen\) return this\.setState\(\{menuOpen:true\}\);/);
  assert.equal(quik.includes("hdrMenuLabel:onProf?'Close profile settings'"), false);
  assert.match(quik, /opacity:\{\{ menuMoneyOn \}\}/);
});
