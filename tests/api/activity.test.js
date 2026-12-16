// Client activity from Quik1 lands in the Ledger logbook: one added row per event,
// named for the client, with no PIN or ID number, and never blocking the client.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';

const URL = 'http://fake-postgrest.local';
process.env.SUPABASE_URL = URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';

const { logClientEvent, CLIENT_EVENT, WRONG_PIN_ALERT_AT } = await import('../../api/_lib/activity.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const seed = {
  clients: [{ id: 'c_act', ref: 'EC-777', name: 'Activity Client', id_number: '9001015009087', deleted_at: null }],
  q1_borrowers: [{ id: 'qb_act', client_id: 'c_act' }],
  audit_log: []
};

let fake, restore;
beforeEach(() => { fake = createFakePostgrest(seed); restore = install(fake, URL); });
afterEach(() => { if (typeof restore === 'function') restore(); });

test('an event is one added logbook row, named for the client, by the client', async () => {
  assert.equal(await logClientEvent({ type: CLIENT_EVENT.newPhone, borrowerId: 'qb_act', comment: 'Signed in on a phone not used before' }), true);
  assert.equal(fake.db.audit_log.length, 1);
  const row = fake.db.audit_log[0];
  assert.equal(row.type, 'QUIK1 NEW PHONE');
  assert.equal(row.customer, 'Activity Client');
  assert.equal(row.by, 'Client: Activity Client');
  assert.equal(row.ref, 'EC-777');
  assert.match(row.id, /^aud_q1e_[0-9a-f]{12}$/);
  assert.equal(JSON.stringify(row).includes('9001015009087'), false);
});

test('a draw request keeps its amount and application reference', async () => {
  await logClientEvent({ type: CLIENT_EVENT.draw, client: { id: 'c_act', name: 'Activity Client', ref: 'EC-777' }, amount: 300, ref: 'AP-1100', comment: 'School fees' });
  const row = fake.db.audit_log[0];
  assert.equal(row.type, 'QUIK1 DRAW REQUESTED');
  assert.equal(row.amount, 300);
  assert.equal(row.ref, 'AP-1100');
});

test('a logbook failure never throws into the client action', async () => {
  delete fake.db.audit_log;
  assert.equal(await logClientEvent({ type: CLIENT_EVENT.faceOn, borrowerId: 'qb_act' }), false);
});

test('every client event type starts with QUIK1 so the Ledger bell can count it', () => {
  for (const t of Object.values(CLIENT_EVENT)) assert.match(t, /^QUIK1 /);
  assert.equal(WRONG_PIN_ALERT_AT, 3);
});

test('the hooks are wired: draw, new phone (not a token refresh), wrong PINs, lock, Face ID', () => {
  const borrower = read('api/_lib/borrower.js');
  assert.match(borrower, /if \(newPhone\) await logClientEvent\(\{ type: CLIENT_EVENT\.newPhone/);
  // First-time entry paths say newPhone: invite or set PIN, email link, phone reset window (3 paths).
  assert.equal((borrower.match(/trustDevice\(borrower\.id, Date\.now\(\), \{ newPhone: true \}\)/g) || []).length, 3);
  // A Face ID sign-in or a token refresh on a known phone does not.
  assert.match(borrower, /const device = await trustDevice\(borrower\.id, now\);/);
  // A known phone keeps its link on sign-in: no new link, so no new-phone event.
  const known = borrower.slice(borrower.indexOf('async function deviceRecognised('), borrower.indexOf('export function authCookies('));
  assert.equal(known.includes('trustDevice('), false);
  assert.equal(known.includes('revoked_at: nowIso'), false);
  assert.match(known, /expires_at: new Date\(now \+ deviceTtlMs\(\)\)\.toISOString\(\)/);
  assert.match(borrower, /type: CLIENT_EVENT\.locked/);
  assert.match(borrower, /next === WRONG_PIN_ALERT_AT/);
  assert.match(read('api/_lib/borrower-book.js'), /logClientEvent\(\{ type: CLIENT_EVENT\.draw, client, amount, ref: row\.ref/);
  assert.match(read('api/_lib/borrower-webauthn.js'), /type: CLIENT_EVENT\.faceOn/);
  assert.equal(borrower.includes('id_number'), false);
});
