// Quik1: v5 look, the Enter key, and the phone-only / upright guard.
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
  assert.match(quik, /ready=isEnter&&s\.otp\.length===PIN_LENGTH&&idOk&&!s\.pinBusy/);
});

test('Active Loan (v5) shows the Ledger loan rows, with no invented figures', () => {
  assert.match(quik, /<sc-for list="\{\{ loanRows \}\}" as="r"/);
  // In Ledger mode the rows come from bookScreen(): next due is the Ledger's own date.
  assert.match(quik, /\['Next due',dueLabel\]/);
  assert.match(quik, /const dueLabel=due\?this\.fmtIso\(due\):'Not scheduled'/);
});

test('home matches v5: balance owing, available, banking teaser and share', () => {
  assert.match(quik, /tabLabel:'Balance owing'/);
  assert.match(quik, /line:'Available to borrow'/);
  assert.match(quik, /label:'Banking with us',soon:true/);
  assert.match(quik, /label:'Share'/);
  assert.match(quik, /label:wLocked\?'Withdraw locked':'Withdraw',locked:wLocked/);
  assert.equal(quik.includes('Thandi'), false, 'no demo customer name');
  assert.equal(quik.includes('NCRCP00000'), false, 'no placeholder NCR number');
});

test('referral reward is 2% per approved friend, up to 10%', () => {
  assert.match(quik, /Get 2% off your interest/);
  assert.match(quik, /refDiscount\(\)\{ return Math\.min\(10,2\*this\.refCount\(\)\); \}/);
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

test('Ledger statements drive the statement flags and picker; keyboard quick-ask shows its answer', () => {
  assert.match(quik, /hasStatements:SL\.length>0,noStatements:SL\.length===0,stmtPopEmpty:SL\.length===0/);
  assert.match(quik, /onStmtDownload:onLedger,onStmtEmail:onLedger/);
  const key = quik.slice(quik.indexOf('onQuickKey:e=>'), quik.indexOf('onQuickSend:'));
  assert.match(key, /this\.askQuick\(q\)/);
  assert.doesNotMatch(key, /this\.quickAsk\(q\)/);
});
