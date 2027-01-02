// Quik1 phone alerts: only a signed-in borrower can sign a phone up, only a real push
// service is accepted, one phone per borrower, and sign out switches the alerts off.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';
import { publicLimiter, authLimiter } from '../../api/_lib/ratelimit.js';
import { pushEndpointOk, subscriptionId } from '../../api/_lib/push.js';

const SECRET = 'borrower-session-secret-for-tests-only';
const STAFF = 'ledger-test-key';
const URL = 'http://fake-postgrest.local';
const CLIENT_A = 'c_push_a';
const CLIENT_B = 'c_push_b';
const KEY = 'BPublicKeyForTestsOnly_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_0123';
const PHONE_1 = 'https://fcm.googleapis.com/fcm/send/phone-one-token';
const PHONE_2 = 'https://web.push.apple.com/QPhoneTwoToken';
const KEYS = { p256dh: 'BKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKeyKey_-0123456789', auth: 'authauthauthauth1234' };

process.env.SUPABASE_URL = URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';
process.env.LEDGER_KEY = STAFF;
process.env.QUIK1_SESSION_SECRET = SECRET;

const seed = {
  clients: [
    { id: CLIENT_A, ref: 'EC-801', name: 'Push Client A', bank: 'Example Bank', deleted_at: null },
    { id: CLIENT_B, ref: 'EC-802', name: 'Push Client B', bank: 'Other Bank', deleted_at: null }
  ],
  loans: [], applications: [], q1_messages: [], q1_payout_changes: [], q1_borrowers: [], q1_invites: [],
  q1_sessions: [], q1_devices: [], q1_otp_challenges: [], q1_auth_attempts: [], q1_contracts: [], q1_settings: [],
  q1_push_subscriptions: []
};
const OPEN = { key: 'push', value: { mode: 'all' } };

const fake = createFakePostgrest(seed);
const quik1 = (await import('../../api/quik1.js')).default;
const ledger = (await import('../../api/ledger.js')).default;

function makeRes() {
  const res = {
    statusCode: 0, headers: {}, body: '', headersSent: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(s) { this.body = s == null ? '' : s; this.headersSent = true; }
  };
  res.json = () => (res.body ? JSON.parse(res.body) : undefined);
  return res;
}

let ipSeq = 0;
async function call(handler, { method = 'GET', path = [], headers = {}, body } = {}) {
  const req = {
    method, query: { path }, url: '/api/' + path.join('/'),
    headers: { host: handler === ledger ? 'localhost' : 'quik1.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '198.51.100.' + (++ipSeq % 200), ...headers },
    body
  };
  const res = makeRes();
  await handler(req, res);
  return res;
}

function cookieHeader(res) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw || ''];
  return list.map(c => String(c).split(';')[0]).filter(Boolean).join('; ');
}

async function signIn(clientId, pin) {
  const created = await call(ledger, { method: 'POST', path: ['quik1-invites'], headers: { authorization: 'Bearer ' + STAFF }, body: { clientId } });
  assert.equal(created.statusCode, 201);
  const redeemed = await call(quik1, { method: 'POST', path: ['invites', 'redeem'], body: { code: created.json().code, pin, pinConfirm: pin } });
  assert.equal(redeemed.statusCode, 200);
  return cookieHeader(redeemed);
}

const push = (cookie, body) => call(quik1, { method: 'POST', path: ['push'], headers: cookie ? { cookie } : {}, body });
const live = () => fake.table('q1_push_subscriptions').filter(r => !r.disabled_at);
const welcomes = () => fake.log.filter(w => w.method === 'RPC' && w.table === 'q1_client_notify');

let restore = () => {};
describe('quik1 phone alerts', { concurrency: false }, () => {
  beforeEach(() => {
    publicLimiter.reset(); authLimiter.reset(); fake.reset();
    process.env.QUIK1_BORROWER_PIN = '1';
    fake.rpc.q1_push_public_key = () => KEY;
    fake.rpc.q1_client_notify = () => null;
    fake.db.q1_settings = [JSON.parse(JSON.stringify(OPEN))];
    restore(); restore = install(fake, URL);
  });
  afterEach(() => { restore(); restore = () => {}; });

  test('only real push services are accepted as a phone address', () => {
    assert.equal(pushEndpointOk(PHONE_1), true);
    assert.equal(pushEndpointOk(PHONE_2), true);
    assert.equal(pushEndpointOk('https://updates.push.services.mozilla.com/wpush/v2/abc'), true);
    assert.equal(pushEndpointOk('https://db5p.notify.windows.com/w/?token=abc'), true);
    for (const bad of ['', 'http://fcm.googleapis.com/fcm/send/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.example/x',
      'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://169.254.169.254/latest', 'https://localhost/x', 'javascript:alert(1)']) {
      assert.equal(pushEndpointOk(bad), false, bad);
    }
    assert.equal(pushEndpointOk('https://fcm.googleapis.com/' + 'a'.repeat(1100)), false);
  });

  test('a signed-out phone gets nothing and stores nothing', async () => {
    for (const body of [{ op: 'status' }, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } }, { op: 'unsubscribe' }]) {
      const res = await push('', body);
      assert.equal(res.statusCode, 401);
      assert.equal(JSON.stringify(res.json()).includes(KEY), false);
    }
    assert.equal(fake.table('q1_push_subscriptions').length, 0);
    assert.equal((await call(quik1, { method: 'GET', path: ['push'] })).statusCode, 405);
  });

  test('sign up stores the phone against its own client, sends one welcome, and reports on', async () => {
    const cookie = await signIn(CLIENT_A, '2468');
    const before = await push(cookie, { op: 'status', endpoint: PHONE_1 });
    assert.deepEqual(before.json(), { open: true, key: KEY, on: false });
    const res = await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { on: true });
    const rows = live();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, subscriptionId(PHONE_1));
    assert.equal(rows[0].client_id, CLIENT_A);
    assert.equal(rows[0].endpoint, PHONE_1);
    assert.deepEqual(Object.keys(rows[0]).filter(k => /name|phone|amount|id_number/.test(k)), []);
    assert.equal(welcomes().length, 1);
    assert.deepEqual(welcomes()[0].rows[0], { p_client: CLIENT_A, p_kind: 'welcome' });
    assert.deepEqual((await push(cookie, { op: 'status', endpoint: PHONE_1 })).json(), { open: true, key: KEY, on: true });
    // Another client asking about the same phone is told it is not theirs.
    const other = await signIn(CLIENT_B, '8024');
    assert.equal((await push(other, { op: 'status', endpoint: PHONE_1 })).json().on, false);
  });

  test('a later sign-in links the phone again without a second welcome', async () => {
    const cookie = await signIn(CLIENT_A, '2468');
    await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } });
    await push(cookie, { op: 'subscribe', quiet: true, subscription: { endpoint: PHONE_1, keys: KEYS } });
    assert.equal(live().length, 1);
    assert.equal(welcomes().length, 1);
  });

  test('one phone per borrower: a new phone switches the old one off', async () => {
    const cookie = await signIn(CLIENT_A, '2468');
    await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } });
    await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_2, keys: KEYS } });
    assert.deepEqual(live().map(r => r.endpoint), [PHONE_2]);
    assert.equal(fake.table('q1_push_subscriptions').length, 2);
  });

  test('a made-up address, missing keys or an unknown step is refused', async () => {
    const cookie = await signIn(CLIENT_A, '2468');
    for (const subscription of [
      { endpoint: 'https://evil.example/hook', keys: KEYS },
      { endpoint: PHONE_1, keys: { p256dh: 'short', auth: KEYS.auth } },
      { endpoint: PHONE_1, keys: { p256dh: KEYS.p256dh, auth: 'has spaces in it!!!!!!' } },
      { endpoint: PHONE_1 }, null
    ]) {
      assert.equal((await push(cookie, { op: 'subscribe', subscription })).statusCode, 400);
    }
    assert.equal((await push(cookie, { op: 'send', to: CLIENT_B })).statusCode, 404);
    assert.equal(fake.table('q1_push_subscriptions').length, 0);
    assert.equal(welcomes().length, 0);
  });

  test('switching off, and signing out, both stop the alerts', async () => {
    const cookie = await signIn(CLIENT_A, '2468');
    await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } });
    assert.deepEqual((await push(cookie, { op: 'unsubscribe' })).json(), { on: false });
    assert.equal(live().length, 0);
    await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } });
    assert.equal(live().length, 1);
    const out = await call(quik1, { method: 'POST', path: ['logout'], headers: { cookie } });
    assert.equal(out.statusCode, 200);
    assert.equal(live().length, 0);
  });

  test('alerts are closed until switched on, and a pilot opens them for the named clients only', async () => {
    const a = await signIn(CLIENT_A, '2468');
    const b = await signIn(CLIENT_B, '8024');
    for (const value of [null, { mode: 'off' }, { mode: 'pilot', clients: [] }, { mode: 'everyone' }]) {
      fake.db.q1_settings = value ? [{ key: 'push', value }] : [];
      assert.deepEqual((await push(a, { op: 'status', endpoint: PHONE_1 })).json(), { open: false, key: '', on: false });
      const res = await push(a, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } });
      assert.equal(res.statusCode, 403);
      assert.equal(res.json().code, 'push_closed');
    }
    assert.equal(fake.table('q1_push_subscriptions').length, 0);
    fake.db.q1_settings = [{ key: 'push', value: { mode: 'pilot', clients: [CLIENT_A] } }];
    assert.equal((await push(a, { op: 'status' })).json().open, true);
    assert.equal((await push(b, { op: 'status' })).json().open, false);
    assert.equal((await push(a, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } })).statusCode, 200);
    assert.equal((await push(b, { op: 'subscribe', subscription: { endpoint: PHONE_2, keys: KEYS } })).statusCode, 403);
    assert.deepEqual(live().map(r => r.client_id), [CLIENT_A]);
  });

  test('before the database change is applied the app is told alerts are off, and sign out still works', async () => {
    const cookie = await signIn(CLIENT_A, '2468');
    delete fake.db.q1_push_subscriptions;
    delete fake.rpc.q1_push_public_key;
    const status = await push(cookie, { op: 'status' });
    assert.equal(status.statusCode, 503);
    assert.equal(status.json().code, 'push_off');
    assert.equal((await push(cookie, { op: 'subscribe', subscription: { endpoint: PHONE_1, keys: KEYS } })).statusCode, 503);
    assert.equal((await call(quik1, { method: 'POST', path: ['logout'], headers: { cookie } })).statusCode, 200);
  });
});
