// Quik1 Help and Legal: common questions, terms, privacy, PAIA and complaints open as pop-ups
// inside the app, signed in or out. The terms follow the Quik1 contract, not the website's
// other loans, and the WhatsApp help line is Ecoloans' 079 101 0243.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LENDER, RETURN_RATE_PCT } from '../api/_lib/contract.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1/index.html'), 'utf8');
const docs = quik.slice(quik.indexOf('const Q1_CONTACT='), quik.indexOf("  const SHEETS=['accounts',"));

test('every legal link opens its pop-up, on the Help screen and the sign-in screen', () => {
  for (const [hash, fn] of [['terms', 'onOpenTerms'], ['privacy', 'onOpenPrivacy'], ['paia', 'onOpenPaia']]) {
    assert.equal((quik.match(new RegExp('<a href="#' + hash + '" sc-camel-on-click="\\{\\{ ' + fn + ' \\}\\}"', 'g')) || []).length, 2, hash);
    assert.equal(quik.includes('<a href="#' + hash + '" style='), false, hash + ' has a dead link');
  }
  assert.match(quik, /<a href="#complaints" sc-camel-on-click="\{\{ onOpenComplaints \}\}"/);
  assert.match(quik, /data-q-help-faq="1" sc-camel-on-click="\{\{ onOpenFaq \}\}"/);
  assert.match(quik, /openDoc\(key, e\)\{\s*if\(e&&e\.preventDefault\) e\.preventDefault\(\);/);
});

test('the pop-up has one close button that goes back, and scrolls inside itself', () => {
  const pop = quik.slice(quik.indexOf('<sc-if value="{{ docPopOn }}">'), quik.indexOf('<!-- Decision on a withdrawal, shown once. -->'));
  assert.match(pop, /role="dialog" aria-modal="true" aria-labelledby="q-doc-h"/);
  assert.equal((pop.match(/sc-camel-on-click="\{\{ onCloseDoc \}\}"/g) || []).length, 2); // the backdrop and the close button
  assert.match(pop, /overflow-y:auto/);
  assert.match(quik, /onCloseDoc:\(\)=>this\.setState\(\{docPop:'', docQ:-1\}\)/);
});

test('all five documents exist with the lender details from the contract', () => {
  for (const key of ['faq:', 'terms:', 'privacy:', 'paia:', 'complaints:']) assert.ok(docs.includes(key), key);
  assert.ok(docs.includes(LENDER.reg));
  assert.ok(docs.includes(LENDER.ncr));
  assert.ok(docs.includes('4533 Ext 7 East, Jouberton, Klerksdorp, 2574'));
  assert.ok(docs.includes('complaints@ncr.org.za') && docs.includes('0860 627 627'));
  assert.ok(docs.includes('inforegulator.org.za'));
});

test('the terms describe Quik1, not the website loans', () => {
  assert.ok(docs.includes('A charge of ' + RETURN_RATE_PCT + '% of the amount you take'));
  assert.ok(docs.includes('one payment on the date in your agreement'));
  assert.doesNotMatch(docs, /R20 000|R1 million|36 months|initiation fee|monthly service fee/);
});

test('the privacy notice names what Quik1 itself keeps', () => {
  for (const s of ['ID number, stored encrypted', 'Your PIN, stored scrambled', 'A link for your phone', 'Your face or fingerprint never leaves your phone', "phone\\'s alert address", 'kept for 90 days', 'stored in London']) {
    assert.ok(docs.includes(s), s);
  }
});

test('Help opens WhatsApp on 079 101 0243 only', () => {
  assert.deepEqual([...new Set(quik.match(/wa\.me\/\d+/g))], ['wa.me/27791010243']);
  assert.ok(docs.includes('WhatsApp +27 79 101 0243'));
});
