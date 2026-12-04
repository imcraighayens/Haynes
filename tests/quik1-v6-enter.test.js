// Quik1: v6 loan cards, the Enter key, and the phone-only / upright guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1/index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'quik1/manifest.webmanifest'), 'utf8'));

test('the empty keypad key is Enter and a full PIN no longer sends itself', () => {
  assert.match(quik, /keypad:\['1','2','3','4','5','6','7','8','9','enter','0','⌫'\]/);
  assert.match(quik, /label:isEnter\?'Enter':k/);
  assert.equal(/if\(next\.length===PIN_LENGTH\) setTimeout/.test(quik), false);
  // Enter waits for a full PIN, and on the ID screen for all 13 ID digits.
  // On Forgot PIN it waits for the 13 ID digits instead.
  assert.match(quik, /ready=isEnter&&!s\.pinBusy&&\(s\.pinPhase==='forgot'\?String\(s\.liId\|\|''\)\.replace\(\/\\D\/g,''\)\.length===13:\(s\.otp\.length===PIN_LENGTH&&idOk\)\)/);
});

test('Active Loan shows a card per loan and top-up with real Ledger figures only', () => {
  assert.match(quik, /<sc-if value="\{\{ hasLoanCards \}\}">/);
  assert.match(quik, /<sc-if value="\{\{ loanPickOpen \}\}">/);
  const cards = quik.slice(quik.indexOf('loanCards:hasLoan'), quik.indexOf('quickMicOn') > 0 ? quik.indexOf("Status','Active']])}; })()") : undefined);
  assert.equal(cards.includes('84213'), false, 'no invented loan references on the loan cards');
  assert.match(quik, /if\(s\.bookMode\) return \{lpTitle:kind/);
  // Next debit on the sheet is the loan's own Ledger due date, never a calculated one.
  assert.match(quik, /\['Next debit',d\.due\?this\.fmtIso\(d\.due\):'Not scheduled'\]/);
  assert.match(quik, /due:typeof l\.due_date==='string'\?l\.due_date:''/);
});

test('referral reward is 2% per approved friend', () => {
  assert.match(quik, />Get 2% off your interest</);
  assert.equal(quik.includes('Up to 30% off'), false);
});

test('Quik1 is phone-only and stays upright', () => {
  assert.equal(manifest.orientation, 'portrait');
  assert.match(quik, /id="q-guard"/);
  assert.match(quik, />Open Quik1 on your phone</);
  assert.match(quik, />Turn your phone upright</);
});

test('Q1 does not speak replies out loud', () => {
  assert.match(quik, /speakQ1\(txt\)\{\n\s*return;/);
});
