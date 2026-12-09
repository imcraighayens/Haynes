// One font and one money format across Quik1, and the reasons list as a pop-up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1', 'index.html'), 'utf8');

test('buttons and inputs use the Ubuntu font with lining, equal-width digits', () => {
  assert.match(quik, /font-variant-numeric:lining-nums tabular-nums\}/);
  assert.match(quik, /button,input,select,textarea,svg text\{font-family:inherit;font-variant-numeric:inherit\}/);
});

test('no symbol Ubuntu lacks is shown as text: the delete key is an icon', () => {
  assert.match(quik, /delIcon:k==='⌫'\?'inline-block':'none'/);
  assert.equal(quik.includes("'✓  '"), false);
  assert.equal((quik.match(/\{\{ (key|fk)\.delIcon \}\}/g) || []).length, 2);
});

test('every amount uses one format: R 1,350 with cents only when there are cents', () => {
  const src = quik.slice(quik.indexOf('    money(n){'), quik.indexOf('    groupDigits(t){'));
  const money = new Function('n', src.slice(src.indexOf('{') + 1, src.lastIndexOf('}')));
  assert.equal(money(1350), 'R 1,350');
  assert.equal(money(2070.24), 'R 2,070.24');
  assert.equal(money(500), 'R 500');
  assert.equal(money(1000000), 'R 1,000,000');
  assert.match(quik, /const f=n=>this\.money\(n\);/);
  assert.equal(/R8 000|R1 000'|R3 000 a month/.test(quik), false);
});

test('the reasons list opens as a pop-up with every reason and a close button', () => {
  const at = quik.indexOf('<sc-if value="{{ purposeDDOpen }}">');
  const pop = quik.slice(at, at + 3000);
  assert.match(pop, /class="q-reason-pop" style="position:fixed;inset:0/);
  assert.match(pop, /aria-label="Close"/);
  assert.equal(pop.includes('position:absolute;left:0;right:0;top:calc(100% + 6px)'), false);
});
