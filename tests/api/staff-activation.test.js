// Staff activation: number + first PIN set in the Ledger, nothing asked of the client.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';
import { publicLimiter, authLimiter } from '../../api/_lib/ratelimit.js';
import { tempPinLimiter, assertMayDeactivate, activateClient } from '../../api/_lib/borrower.js';

const URL = 'http://fake-postgrest.local', KEY = 'ledger-test-key';
Object.assign(process.env, {
  SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', LEDGER_KEY: KEY,
  QUIK1_SESSION_SECRET: 'borrower-session-secret-for-tests-only', QUIK1_ID_SIGNIN: '1', QUIK1_BORROWER_PIN: '1',
  QUIK1_ID_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  QUIK1_ID_HMAC_KEY: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210'
});
const SA_ID = '9912314800084';
const seed = {
  clients: [
    { id: 'c_new', ref: 'EC-1', name: 'New Client', phone: null, id_number: SA_ID, bank: 'X', account_no: '1234567', deleted_at: null },
    { id: 'c_noid', ref: 'EC-2', name: 'No Id', phone: null, id_number: null, bank: 'X', deleted_at: null },
    { id: 'c_file', ref: 'EC-3', name: 'On File', phone: '+27 83 555 1111', id_number: '8001015009087', bank: 'X', deleted_at: null }
  ],
  loans: [], applications: [], q1_settings: [], q1_payout_changes: [], q1_borrowers: [], q1_invites: [], q1_sessions: [], q1_devices: [], q1_webauthn_credentials: [],
  q1_otp_challenges: [], q1_auth_attempts: [], q1_temp_pin_sets: [], q1_messages: [], audit_log: []
};
const fake = createFakePostgrest(seed);
const quik1 = (await import('../../api/quik1.js')).default;
const ledger = (await import('../../api/ledger.js')).default;
let ip = 0;
async function call(h, path, body, headers = {}, method = 'POST') {
  const res = { statusCode: 0, headers: {}, body: '', headersSent: false, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(s) { this.body = s ?? ''; this.headersSent = true; } };
  await h({ method, query: { path }, url: '/api/' + path.join('/'), body,
    headers: { host: h === ledger ? 'localhost' : 'quik1.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.' + (++ip % 200), ...headers } }, res);
  res.json = res.body ? JSON.parse(res.body) : null;
  return res;
}
const staff = (path, body, method) => call(ledger, path, body, { authorization: 'Bearer ' + KEY }, method);
const cookies = r => [].concat(r.headers['set-cookie'] || []).map(c => c.split(';')[0]).filter(c => !c.endsWith('=')).join('; ');
const ok = { phone: '082 123 4567', phoneConfirm: '0821234567', pin: '2468', pinConfirm: '2468' };
const row = (t, f) => fake.db[t].find(f);

beforeEach(() => {
  install(fake, URL); fake.reset(seed);
  for (const l of [publicLimiter, authLimiter, tempPinLimiter]) if (l.reset) l.reset();
});

test('activate, sign in on a new phone, own PIN before the first withdrawal', async () => {
  const a = await staff(['quik1-activate'], { clientId: 'c_new', ...ok });
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json.phone, '082 *** 4567');
  assert.equal(row('clients', c => c.id === 'c_new').phone, '0821234567');
  const b = row('q1_borrowers', x => x.client_id === 'c_new');
  assert.equal(b.own_pin_required, true);
  assert.ok(b.phone_activated_at && b.device_reset_until);
  const log = row('audit_log', x => x.type === 'QUIK1 ACTIVATED');
  assert.match(log.comment, /not verified/);
  assert.equal(JSON.stringify(fake.db.audit_log).includes('0821234567'), false);
  assert.equal(JSON.stringify(fake.db.audit_log).includes('2468'), false);

  let list = (await staff(['quik1-clients'], undefined, 'GET'));
  let c = list.json.clients.find(x => x.id === 'c_new');
  assert.equal(c.quik1, 'active'); assert.equal(c.linked, false); assert.ok(c.linkUntil); assert.equal(c.phone, '082 *** 4567');
  assert.equal(list.body.includes(SA_ID), false); assert.equal(list.body.includes('0821234567'), false);

  const s = await call(quik1, ['signin', 'id'], { idNumber: SA_ID, pin: '2468' });
  assert.equal(s.statusCode, 200, s.body);
  c = (await staff(['quik1-clients'], undefined, 'GET')).json.clients.find(x => x.id === 'c_new');
  assert.equal(c.linked, true);

  const jar = { cookie: cookies(s) };
  const w = await call(quik1, ['withdrawals'], { amount: 500, purpose: 'Food' }, jar);
  assert.equal(w.statusCode, 403); assert.equal(w.json.code, 'own_pin');
  const same = await call(quik1, ['pin'], { currentPin: '2468', pin: '2468', pinConfirm: '2468' }, jar);
  assert.equal(same.statusCode, 400);
  const p = await call(quik1, ['pin'], { currentPin: '2468', pin: '8024', pinConfirm: '8024' }, jar);
  assert.equal(p.statusCode, 200, p.body);
  assert.equal(row('q1_borrowers', x => x.client_id === 'c_new').own_pin_required, false);
  const w2 = await call(quik1, ['withdrawals'], { amount: 500, purpose: 'Food' }, jar);
  assert.notEqual(w2.json.code, 'own_pin');
});

test('refusals write nothing', async () => {
  const bad = async (body, status, re) => {
    const r = await staff(['quik1-activate'], { clientId: 'c_new', ...ok, ...body });
    assert.equal(r.statusCode, status, r.body); assert.match(r.json.error, re);
  };
  await bad({ phoneConfirm: '0821234568' }, 400, /do not match/);
  await bad({ phone: '0112345678', phoneConfirm: '0112345678' }, 400, /cellphone/);
  await bad({ clientId: 'c_noid' }, 400, /ID number/);
  await bad({ phone: '083 555 1111', phoneConfirm: '083 555 1111' }, 409, /Another client/);
  await bad({ clientId: 'c_file' }, 409, /083 \*\*\* 1111/);
  assert.equal(fake.db.q1_borrowers.length, 0); assert.equal(fake.db.audit_log.length, 0);
  assert.equal(row('clients', c => c.id === 'c_new').phone, null);
  const r = await staff(['quik1-activate'], { clientId: 'c_file', ...ok, replace: true });
  assert.equal(r.statusCode, 200, r.body);
});

test('an active client is not activated again, and an admin can change only the number', async () => {
  await staff(['quik1-activate'], { clientId: 'c_new', ...ok });
  const before = { ...row('q1_borrowers', x => x.client_id === 'c_new') };
  assert.equal((await staff(['quik1-activate'], { clientId: 'c_new', ...ok })).json.code, 'already_active');
  const n = await staff(['quik1-activate', 'number'], { clientId: 'c_new', phone: '0719998888', phoneConfirm: '0719998888' });
  assert.equal(n.statusCode, 200, n.body);
  const after = row('q1_borrowers', x => x.client_id === 'c_new');
  assert.equal(after.pin_hash, before.pin_hash); assert.equal(after.device_reset_until, before.device_reset_until);
  assert.equal(row('clients', c => c.id === 'c_new').phone, '0719998888');
});

test('only admins activate, switch off, replace or bring back', async () => {
  await staff(['quik1-activate'], { clientId: 'c_new', ...ok });
  await assert.rejects(assertMayDeactivate('c_new', false), { status: 403 });
  await assertMayDeactivate('c_new', true);
  await assertMayDeactivate('c_file', false);
  assert.equal((await staff(['quik1-invites', 'revoke-access'], { clientId: 'c_new' })).statusCode, 200);
  assert.equal(row('q1_borrowers', x => x.client_id === 'c_new').phone_activated_at, null);
  const req = { headers: { host: 'localhost', authorization: 'Bearer ' + KEY } };
  await assert.rejects(activateClient(req, null, { clientId: 'c_new', ...ok }, false), { status: 403 });
  await assert.rejects(activateClient(req, null, { clientId: 'c_file', ...ok, phone: '0835551111', phoneConfirm: '0835551111' }, false), { status: 403 });
  assert.equal((await activateClient(req, null, { clientId: 'c_new', ...ok }, true)).ok, true);
});

test('activation closes an open invite link', async () => {
  await staff(['quik1-invites'], { clientId: 'c_new' });
  await staff(['quik1-activate'], { clientId: 'c_new', ...ok });
  assert.ok(fake.db.q1_invites[0].revoked_at);
});
