// Ledger: staff switch the website portal on and off per client, apart from Quik1.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';
import { hashPin, verifyPin } from '../../api/_lib/pin.js';
import { mintStaffSession } from '../../api/_lib/auth.js';
import { quik1Off } from '../../api/_lib/portal-switch.js';

Object.assign(process.env, { SUPABASE_URL: 'http://fake-postgrest.local', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', LEDGER_KEY: 'ledger-test-key',
  QUIK1_SESSION_SECRET: 'portal-session-secret-for-tests-only-x', QUIK1_BORROWER_PIN: '1', QUIK1_ID_HMAC_KEY: 'a'.repeat(64), QUIK1_ID_KEY: 'b'.repeat(64), PORTAL_TEST_CLIENTS: 'c_new,c_q1' });
const ID_NEW = '8001015009087';
const pinHash = await hashPin('4826');
const QB = 'qb_' + 'a'.repeat(32);
const seed = {
  employees: [{ id: 'e1', email: 'admin@test.invalid', role: 'admin', name: 'Admin', active: true, deleted_at: null }, { id: 'e2', email: 'agent@test.invalid', role: 'agent', name: 'Agent', active: true, deleted_at: null }],
  clients: [
    { id: 'c_new', ref: 'EC-1', name: 'New Client', id_number: ID_NEW, phone: '0820000001', deleted_at: null },
    { id: 'c_q1', ref: 'EC-2', name: 'Quik Client', id_number: '9001015009086', phone: '0820000002', deleted_at: null },
    { id: 'c_bare', ref: 'EC-3', name: 'Bare Client', id_number: '', phone: '', deleted_at: null }
  ],
  loans: [], applications: [], q1_messages: [], q1_payout_changes: [], q1_invites: [], q1_devices: [], q1_sessions: [], q1_otp_challenges: [], q1_auth_attempts: [], q1_contracts: [], q1_settings: [],
  q1_temp_pin_sets: [], q1_webauthn_credentials: [], audit_log: [], portal_access: [], settings: [],
  q1_borrowers: [{ id: QB, client_id: 'c_q1', pin_hash: pinHash, failed_attempts: 0, locked_at: null, own_pin_required: false, device_reset_until: null, phone_activated_at: null }]
};
const fake = createFakePostgrest(seed);
const ledger = (await import('../../api/ledger.js')).default;
const quik1 = (await import('../../api/quik1.js')).default;
const portal = (await import('../../api/portal.js')).default;
let uninstall, ip = 0;

async function run(handler, path, { body, headers = {}, host }) {
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(s) { this.body = s || ''; this.headersSent = true; } };
  await handler({ method: body === undefined ? 'GET' : 'POST', url: '/api/x/' + path, query: { path }, socket: {}, body,
    headers: { host, 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.1.0.' + (++ip % 250), origin: 'https://' + host, 'sec-fetch-site': 'same-origin', ...headers } }, res);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : {} };
}
const staff = (path, body, email = 'admin@test.invalid') => run(ledger, path, { body, host: 'quik1ledger.com', headers: { cookie: 'ledger_staff=' + mintStaffSession(Date.now(), { email, displayName: email.split('@')[0] }).token } });
const act = (clientId, action, more, email) => staff('portal-access', { clientId, action, ...more }, email);
const list = async () => Object.fromEntries((await staff('portal-clients')).json.clients.map(c => [c.id, c]));
const PINS = { pin: '7391', pinConfirm: '7391' };
const website = pin => run(portal, 'signin', { body: { idNumber: ID_NEW, pin }, host: 'preview.example' });
const access = async id => (await staff('quik1-clients')).json.clients.find(c => c.id === id).quik1;

describe('portal access in Ledger', { concurrency: false }, () => {
  beforeEach(() => { fake.reset(); uninstall = install(fake, process.env.SUPABASE_URL); });
  afterEach(() => uninstall());

  test('signed-out people get nothing; agents can look and sign out, not switch', async () => {
    assert.equal((await run(ledger, 'portal-clients', { host: 'quik1ledger.com' })).status, 401);
    assert.equal((await staff('portal-clients', undefined, 'agent@test.invalid')).json.canEdit, false);
    for (const a of ['on', 'off', 'pin']) assert.equal((await act('c_q1', a, PINS, 'agent@test.invalid')).status, 403, a);
    assert.equal((await act('c_q1', 'signout', {}, 'agent@test.invalid')).status, 200);
    assert.equal(fake.db.portal_access.length, 0);
  });

  test('needs an ID number and a phone', async () => {
    assert.equal((await act('c_bare', 'on', PINS)).status, 400);
    const c = (await list()).c_bare;
    assert.deepEqual([c.state, c.hasId, c.phone], ['off', false, '']);
  });

  test('a Quik1 client keeps their PIN', async () => {
    assert.equal((await act('c_q1', 'on')).status, 200);
    assert.equal(fake.db.q1_borrowers[0].pin_hash, pinHash);
    const c = (await list()).c_q1;
    assert.deepEqual([c.state, c.onQuik1], ['waiting', true]);
    assert.equal(fake.db.audit_log[0].type, 'PORTAL ON'); assert.equal(fake.db.audit_log[0].by, 'admin');
  });

  test('a first PIN opens the website only, and Quik1 stays shut until staff activate it', async () => {
    assert.equal((await act('c_new', 'on')).status, 400, 'a PIN is required');
    assert.equal((await act('c_new', 'on', PINS)).status, 200);
    const b = fake.db.q1_borrowers.find(x => x.client_id === 'c_new');
    assert.equal(await verifyPin('7391', b.pin_hash), true); assert.equal(b.own_pin_required, true);
    assert.equal(JSON.stringify(fake.db).includes('7391'), false, 'the PIN is not stored');
    assert.equal(await access('c_new'), 'none');
    const q = await run(quik1, 'signin/id', { body: { idNumber: ID_NEW, pin: '7391' }, host: 'quik1.app' });
    assert.equal(q.status, 401); assert.equal(fake.db.q1_sessions.length, 0); assert.equal(fake.db.q1_devices.length, 0);
    assert.equal((await website('7391')).status, 200);
    const on = await staff('quik1-activate', { clientId: 'c_new', phone: '0820000001', phoneConfirm: '0820000001', pin: '8264', pinConfirm: '8264' });
    assert.equal(on.status, 200, JSON.stringify(on.json));
    assert.equal(await quik1Off('c_new'), false); assert.equal(await access('c_new'), 'active');
    assert.equal((await list()).c_new.state, 'waiting', 'the portal is still on');
  });

  test('off ends the website session and blocks sign-in; the Quik1 session stays', async () => {
    await act('c_new', 'on', PINS);
    const b = fake.db.q1_borrowers.find(x => x.client_id === 'c_new');
    for (const id of ['ps_x', 'qs_x']) fake.db.q1_sessions.push({ id, borrower_id: b.id, client_id: 'c_new', created_at: new Date().toISOString(), expires_at: '2099-01-01T00:00:00Z', revoked_at: null });
    assert.deepEqual([(await list()).c_new.state, (await list()).c_new.signedIn], ['on', true]);
    await act('c_new', 'off');
    assert.ok(fake.db.q1_sessions.find(s => s.id === 'ps_x').revoked_at); assert.equal(fake.db.q1_sessions.find(s => s.id === 'qs_x').revoked_at, null);
    assert.equal((await website('7391')).status, 401);
    await act('c_new', 'on');
    assert.equal((await website('7391')).status, 200);
  });

  test('revoking Quik1 leaves the portal working, and without the portal it still kills the PIN', async () => {
    await act('c_q1', 'on');
    assert.equal((await staff('quik1-invites/revoke-access', { clientId: 'c_q1' })).status, 200);
    assert.equal(fake.db.q1_borrowers[0].pin_hash, pinHash); assert.equal(await access('c_q1'), 'none');
    assert.deepEqual([(await list()).c_q1.state, (await list()).c_q1.onQuik1], ['waiting', false]);
    fake.reset();
    await staff('quik1-invites/revoke-access', { clientId: 'c_q1' });
    assert.equal(fake.db.q1_borrowers[0].pin_hash, 'locked');
  });

  test('a PIN help request shows until staff set a new PIN, which also lifts the pause', async () => {
    await act('c_new', 'on', PINS);
    fake.db.q1_temp_pin_sets.forEach(r => { r.created_at = new Date(Date.now() - 60000).toISOString(); });
    for (let i = 0; i < 3; i++) await website('1357');
    fake.db.q1_auth_attempts.forEach(r => { r.created_at = new Date(Date.now() - 5000).toISOString(); });
    assert.equal((await website('7391')).status, 429);
    await run(portal, 'forgot', { body: { idNumber: ID_NEW }, host: 'preview.example' });
    assert.ok((await list()).c_new.helpAskedAt);
    await act('c_new', 'pin', { pin: '8264', pinConfirm: '8264' });
    fake.db.q1_temp_pin_sets.at(-1).created_at = new Date(Date.now() + 1).toISOString();
    assert.equal((await list()).c_new.helpAskedAt, null);
    assert.equal((await website('8264')).status, 200);
    const h = (await staff('portal-clients/c_new')).json.history.map(x => x.what);
    assert.ok(h.includes('New first PIN set') && h.includes('Client asked for a PIN reset') && h.includes('Portal turned on'));
  });
});
