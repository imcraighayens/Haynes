// Quik1: a phone that signed in before opens on the PIN pad (PIN only), and "Forgot PIN?"
// sends a reset request to the Ledger logbook. The request never changes the account.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakePostgrest, install } from '../tools/fake-postgrest.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1', 'index.html'), 'utf8');
const BASE = 'http://fake-pin-reset.local';
const REF = 'qb_' + 'a'.repeat(32);
const ID = '8001015009087';

process.env.SUPABASE_URL = BASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.QUIK1_ID_HMAC_KEY = 'b'.repeat(64);

const { requestPinReset, pinResetLimiter, PIN_RESET_SENT } = await import('../api/_lib/pin-reset.js');
const { idHmac } = await import('../api/_lib/sa-id.js');
const reqFrom = ip => ({ headers: { 'x-forwarded-for': ip }, socket: {} });

function seed() {
  return {
    q1_borrowers: [{ id: REF, client_id: 'c1', pin_hash: 'x', failed_attempts: 0, locked_at: null, device_reset_until: null }],
    clients: [{ id: 'c1', name: 'Thandi Test', ref: 'EL-T', id_hmac: idHmac(ID), deleted_at: null }],
    audit_log: []
  };
}

test('a remembered phone starts on the PIN pad; a new phone still uses ID + PIN', () => {
  assert.match(quik, /if\(\/\^qb_\[0-9a-f\]\{32\}\$\/\.test\(s\.deviceRef\|\|''\)\) return 'sign';/);
  assert.equal(quik.includes("&&(s.accountLink||!Q1_ID_PIN)) return 'sign'"), false);
  assert.match(quik, /return \(Q1_ID_PIN\|\|Q1_ID_SIGNIN\)\?'idpin':'unlinked';/);
  assert.match(quik, /data-q-notyou="1"/);
  assert.match(quik, /onNotYou:\(\)=>this\.setState\(\{pinPhase:'idpin',idTab:true/);
});

test('the remembered phone keeps only a first name, never the sample or a staff preview name', () => {
  assert.match(quik, /localStorage\.setItem\('quik1\.device\.v1', JSON\.stringify\(nm\?\{ accountRef: ref, name: nm\.slice\(0,40\) \}/);
  assert.match(quik, /!this\.state\.guest&&!this\.state\.previewClientId&&this\.state\.customer/);
});

test('Forgot PIN is on the PIN pad and posts to /pin-reset', () => {
  assert.match(quik, /data-q-forgot="1"/);
  assert.match(quik, /this\.apiFetch\('\/pin-reset'/);
  assert.match(quik, /known\?\{accountRef:st\.deviceRef\}:\{idNumber:id\}/);
  assert.match(quik, /forgot:'sent'/);
  // A pop-up over a blurred PIN screen, closed by X, the backdrop or Escape.
  assert.match(quik, /class="q-forgot" data-q-forgot-pop="1" role="dialog" aria-modal="true"/);
  assert.match(quik, /backdrop-filter:blur\(14px\) saturate\(140%\);-webkit-backdrop-filter:blur\(14px\)/);
  assert.match(quik, /if \(e\.key === 'Escape'\) pb = pop\.querySelector\('\[data-q-forgot-close\]'\);/);
});

test('a reset request from a remembered phone is logged once per day for staff', async () => {
  const fake = createFakePostgrest(seed()); const undo = install(fake, BASE); pinResetLimiter.reset();
  try {
    const out = await requestPinReset(reqFrom('10.0.0.1'), { accountRef: REF });
    assert.deepEqual(out, { sent: true, message: PIN_RESET_SENT });
    let rows = fake.table('audit_log');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].type, 'QUIK1 PIN RESET REQUESTED');
    assert.equal(rows[0].by, 'Client: Thandi Test');
    assert.match(rows[0].comment, /remembered phone/);
    assert.equal(JSON.stringify(rows[0]).includes(ID), false, 'the ID number is never logged');
    await requestPinReset(reqFrom('10.0.0.2'), { accountRef: REF });
    rows = fake.table('audit_log');
    assert.equal(rows.length, 1, 'a second request the same day is not logged again');
    const b = fake.find('q1_borrowers', REF);
    assert.equal(b.pin_hash, 'x'); assert.equal(b.locked_at, null);
  } finally { undo(); }
});

test('a new phone can ask with the ID number; unknown IDs get the same reply and log nothing', async () => {
  const fake = createFakePostgrest(seed()); const undo = install(fake, BASE); pinResetLimiter.reset();
  try {
    const miss = await requestPinReset(reqFrom('10.0.1.1'), { idNumber: '8001015009081' });
    assert.deepEqual(miss, { sent: true, message: PIN_RESET_SENT });
    let rows = fake.table('audit_log');
    assert.equal(rows.length, 0);
    const hit = await requestPinReset(reqFrom('10.0.1.2'), { idNumber: ID });
    assert.deepEqual(hit, miss, 'same reply whether or not the account exists');
    rows = fake.table('audit_log');
    assert.equal(rows.length, 1);
    assert.match(rows[0].comment, /ID number on a new phone/);
  } finally { undo(); }
});

test('too many requests from one network are refused', async () => {
  const fake = createFakePostgrest(seed()); const undo = install(fake, BASE); pinResetLimiter.reset();
  try {
    for (let i = 0; i < 5; i++) await requestPinReset(reqFrom('10.9.9.9'), { idNumber: '0000000000000' });
    await assert.rejects(() => requestPinReset(reqFrom('10.9.9.9'), { accountRef: REF }), e => e.status === 429);
  } finally { undo(); }
});

test('two clients with the same name each get their own daily request', async () => {
  const s = seed();
  const REF2 = 'qb_' + 'd'.repeat(32);
  s.q1_borrowers.push({ id: REF2, client_id: 'c2', pin_hash: 'y', failed_attempts: 0, locked_at: null, device_reset_until: null });
  s.clients.push({ id: 'c2', name: 'Thandi Test', ref: 'EL-T', id_hmac: null, deleted_at: null });
  const fake = createFakePostgrest(s); const undo = install(fake, BASE); pinResetLimiter.reset();
  try {
    await requestPinReset(reqFrom('10.0.2.1'), { accountRef: REF });
    await requestPinReset(reqFrom('10.0.2.2'), { accountRef: REF2 });
    const rows = fake.table('audit_log');
    assert.equal(rows.length, 2);
    assert.match(rows[0].comment + rows[1].comment, /\[client c1\][\s\S]*\[client c2\]|\[client c2\][\s\S]*\[client c1\]/);
  } finally { undo(); }
});

test('after switching to ID sign-in on a shared phone, Forgot PIN goes by the ID typed', () => {
  assert.match(quik, /forgotKnown\(st\)\{ const s=st\|\|this\.state; return this\.knownPhone\(s\)&&!s\.forgotById; \}/);
  assert.match(quik, /const byId=s\.pinPhase==='idpin'\|\|!!s\.idTab;/);
  assert.match(quik, /const known=this\.forgotKnown\(st\), id=String\(st\.forgotId/);
});

// Craig, 4 Dec 2026: PIN alone is for a phone that already has access; a new phone signs in with ID + PIN.
test('the sign-in bar shows PIN and Face ID only on a known phone, and Sign in only on a new one', async () => {
  const fs = await import('node:fs'); const path = await import('node:path'); const url = await import('node:url');
  const q = fs.readFileSync(path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..', 'quik1', 'index.html'), 'utf8');
  assert.match(q, /const knownPhone=this\.pinStart\(s\)==='sign'\|\|\(s\.loginMode==='pin'&&s\.pinPhase==='sign'\)\|\|s\.loginMode==='return';/);
  assert.match(q, /\.filter\(d=>d\.k==='signup'\|\|\(d\.k==='id'\?\(!knownPhone\|\|!!s\.idTab\|\|cur==='id'\):\(knownPhone\|\|cur===d\.k\)\)\)/);
});
