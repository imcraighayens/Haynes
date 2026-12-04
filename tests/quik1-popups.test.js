// Quik1: Statements, the withdrawal status and the withdraw steps open as a pop-up card over
// the blurred dashboard (Craig, 4 Dec 2026: "take the popup style to even the withdraw stages, statements").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1', 'index.html'), 'utf8');

test('Statements and the withdrawal status are pop-up sheets', () => {
  assert.match(quik, /const POP_SHEETS=\['statements','tracker'\];/);
  assert.match(quik, /panelPopAttr:POP_SHEETS\.includes\(s\.screen\)\?'on':'off'/);
  assert.match(quik, /<div data-q-pop="\{\{ panelPopAttr \}\}" sc-camel-on-click="\{\{ onClosePanel \}\}"/);
  assert.match(quik, /\[data-q-pop="on"\] \{ top: 0 !important; z-index: 47 !important; background: rgba\(6,8,12,\.38\) !important; backdrop-filter: blur\(14px\)/);
});

test('withdraw steps for a client are a pop-up over the dashboard, which stays behind', () => {
  assert.match(quik, /withdrawPop\(st\)\{ const s=st\|\|this\.state; return !!s\.customer&&!!s\.withdrawMode&&\(s\.screen==='amount'\|\|s\.screen==='purpose'\); \}/);
  assert.match(quik, /isHome:s\.screen==='home'\|\|SHEETS\.includes\(s\.screen\)\|\|s\.closing==='panel'\|\|this\.withdrawPop\(s\),/);
  assert.match(quik, /<div data-q-flowpop="\{\{ flowPopAttr \}\}" style="flex:1;/);
  assert.match(quik, /class="q-flow-scrim" data-q-flow-scrim="1" sc-camel-on-click="\{\{ onFlowScrim \}\}"/);
  assert.match(quik, /ctaBottom:this\.withdrawPop\(s\)\?'calc\(14px\)':/);
});
