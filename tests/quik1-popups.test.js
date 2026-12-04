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

// Craig, 4 Dec 2026: "reduce context in the app popups and make it direct with a close button
// that takes you to previous screen all the time".
test('every pop-up has one close button, top right, that goes to the screen before', () => {
  assert.match(quik, /<button data-q-pop-x="1" sc-camel-on-click="\{\{ onClosePanel \}\}" aria-label="Close"/);
  assert.match(quik, /\[data-q-pop="on"\] \[data-q-sheet-x\], \[data-q-pop="off"\] \[data-q-pop-x\] \{ display: none !important; \}/);
  assert.match(quik, /popPrev:POP_SHEETS\.includes\(target\)\?st\.screen:''/);
  assert.match(quik, /if\(POP_SHEETS\.includes\(s\.screen\)&&SHEETS\.includes\(s\.popPrev\)&&!POP_SHEETS\.includes\(s\.popPrev\)\)\{ const to=s\.popPrev;/);
  assert.match(quik, /<button data-q-flow-x="1" sc-camel-on-click="\{\{ nav\.back \}\}" aria-label="Close"/);
  assert.match(quik, /\[data-q-flowpop="on"\] \[data-q-flow-back\], \[data-q-flowpop="on"\] \[data-q-step-eyebrow\]/);
  assert.match(quik, /onFlowScrim:e=>\{ if\(e&&e\.target!==e\.currentTarget\) return; nav\.back\(\); \},/);
});

test('pop-up text is short', () => {
  assert.doesNotMatch(quik, /A monthly record of your account/);
  assert.doesNotMatch(quik, /The current month runs to date/);
  assert.doesNotMatch(quik, /\{\{ t\.admin \}\}/);
  assert.doesNotMatch(quik, /Funds land in the account ending 4471/);
  assert.match(quik, /forgotSub:this\.forgotKnown\(s\)\?'EcoLoans will call you to reset it\.'/);
});
