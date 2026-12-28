// An agent sees and changes only their own and unclaimed clients. Admins,
// managers and the machine key see everything.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';
import { guardStaff } from '../../api/_lib/staff-scope.js';
import { mintStaffSession, STAFF_COOKIE } from '../../api/_lib/auth.js';

Object.assign(process.env, { SUPABASE_URL: 'http://fake-postgrest.local', SUPABASE_SERVICE_ROLE_KEY: 'service-role-test', LEDGER_KEY: 'ledger-test-key', QUIK1_SESSION_SECRET: 'borrower-session-secret-for-tests-only' });
const AGENT = 'agent@ecoloan.co.za', ADMIN = 'admin@ecoloan.co.za', MANAGER = 'manager@ecoloan.co.za';
const day = '2026-10-25';
const seed = {
  employees: [
    { id: 'e1', name: 'Agent', email: AGENT, role: 'agent', active: true },
    { id: 'e2', name: 'Admin', email: ADMIN, role: 'admin', active: true },
    { id: 'e3', name: 'Manager', email: MANAGER, role: 'manager', active: true }
  ],
  clients: [
    { id: 'c_mine', ref: 'EC-1', name: 'Mine', owner_email: 'Agent@Ecoloan.co.za', deleted_at: null },
    { id: 'c_free', ref: 'EC-2', name: 'Free', owner_email: null, deleted_at: null },
    { id: 'c_his', ref: 'EC-3', name: 'His', owner_email: ADMIN, deleted_at: null }
  ],
  loans: [
    { id: 'l_mine', ref: 'ECL-1', client_id: 'c_mine', principal: 1000, status: 'issued', schedule: [day], instalment_amount: 1350, issued_on: '2026-09-25' },
    { id: 'l_his', ref: 'ECL-3', client_id: 'c_his', principal: 1000, status: 'issued', schedule: [day], instalment_amount: 1350, issued_on: '2026-09-25', origin: 'quik1' }
  ],
  applications: [
    { id: 'a_mine', ref: 'AP-1', client_id: 'c_mine', name: 'Mine', amount: 500, status: 'new', source: 'quik1', owner_email: null, meta: { kind: 'withdrawal' }, created_at: '2026-12-20T08:00:00Z' },
    { id: 'a_his', ref: 'AP-3', client_id: 'c_his', name: 'His', amount: 500, status: 'new', source: 'quik1', owner_email: null, meta: { kind: 'withdrawal' }, created_at: '2026-12-20T08:00:00Z' },
    { id: 'a_open', ref: 'EW-8', client_id: null, name: 'Open', amount: 500, status: 'new', source: 'ecoloan_web', owner_email: null, meta: {}, created_at: '2026-12-20T08:00:00Z' },
    { id: 'a_web', ref: 'EW-9', client_id: null, name: 'Web', amount: 500, status: 'new', source: 'ecoloan_web', owner_email: ADMIN, meta: {}, created_at: '2026-12-20T08:00:00Z' }
  ],
  audit_log: [
    { id: 'g1', at: '2026-12-20T08:00:00Z', type: 'QUIK1 DRAW REQUESTED', ref: 'AP-1', customer: 'Mine' },
    { id: 'g3', at: '2026-12-20T08:00:00Z', type: 'QUIK1 DRAW REQUESTED', ref: 'AP-3', customer: 'His' }
  ],
  q1_messages: [
    { id: 'm1', client_id: 'c_mine', author: 'borrower', body: 'hello', created_at: '2026-12-20T08:00:00Z' },
    { id: 'm3', client_id: 'c_his', author: 'borrower', body: 'private', created_at: '2026-12-20T08:00:00Z' }
  ],
  q1_payout_changes: [
    { id: 'p1', client_id: 'c_mine', bank: 'A', account_no: '111', status: 'pending', created_at: '2026-12-20T08:00:00Z' },
    { id: 'p3', client_id: 'c_his', bank: 'B', account_no: '333', status: 'pending', created_at: '2026-12-20T08:00:00Z' }
  ],
  q1_invites: [], q1_borrowers: [], q1_sessions: [], q1_devices: [], q1_contracts: [], q1_settings: [], q1_requests: [],
  settings: [], petty_cash: [], bank_tx: [], expenses: [], ledger_book: []
};
const fake = createFakePostgrest(seed);
const mod = async p => (await import('../../api/' + p)).default;
const ledger = await mod('ledger.js'), q1 = await mod('q1.js'), bot = await mod('q1-assistant.js');
let undo;
beforeEach(() => { if (undo) undo(); fake.reset(); undo = install(fake, 'http://fake-postgrest.local'); });
after(() => { if (undo) undo(); });

async function call(who, method, path, body, handler = ledger) {
  const [p, q] = path.split('?');
  const auth = who === 'key' ? { authorization: 'Bearer ledger-test-key' }
    : { origin: 'http://localhost', 'sec-fetch-site': 'same-origin', cookie: STAFF_COOKIE + '=' + encodeURIComponent(mintStaffSession(Date.now(), { email: who, displayName: who }).token) };
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(s) { this.body = s || ''; this.headersSent = true; } };
  await handler({ method, query: { path: p.split('/') }, url: '/api/ledger/' + path, headers: { host: 'localhost', ...auth }, body }, res);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, text: res.body };
}

test('every staff list is cut to the agent\'s own and unclaimed clients', async () => {
  for (const [path, pick, own] of [
    ['quik1-clients', d => d.clients.map(c => c.id), ['c_free', 'c_mine']],
    ['quik1-limits', d => d.clients.map(c => c.clientId), ['c_free', 'c_mine']],
    ['quik1-rules', d => d.clients.map(c => c.clientId), ['c_free', 'c_mine']],
    ['quik1-withdrawals', d => d.withdrawals.map(c => c.clientId), ['c_mine']],
    ['quik1-payout-changes', d => d.changes.map(c => c.client_id), ['c_mine']],
    ['quik1-feed', d => d.threads.map(c => c.clientId).concat(d.applications.map(a => a.extId)), ['a_open', 'c_mine']]
  ]) {
    const a = await call(AGENT, 'GET', path);
    assert.equal(a.status, 200, path + a.text);
    assert.deepEqual([...new Set(pick(a.json))].sort(), own, path);
    assert.equal(/c_his|"His"|private|AP-3/.test(a.text), false, path);
    for (const boss of [ADMIN, MANAGER, 'key']) assert.match((await call(boss, 'GET', path)).text, /c_his|AP-3/, path + ' ' + boss);
  }
});

test('the Quik1 logbook is cut to files the agent can see', async () => {
  const cookie = STAFF_COOKIE + '=' + encodeURIComponent(mintStaffSession(Date.now(), { email: AGENT, displayName: 'Agent' }).token);
  const req = { method: 'GET', headers: { host: 'localhost', origin: 'http://localhost', 'sec-fetch-site': 'same-origin', cookie } };
  const trim = await guardStaff(req, 'quik1-activity', [], new URLSearchParams());
  assert.deepEqual(trim({ entries: seed.audit_log.concat({ ref: 'ECL-1' }, { ref: 'EC-3' }, { ref: '' }) }).entries.map(e => e.ref), ['AP-1', 'ECL-1']);
});

test('an agent cannot touch another staff member\'s client by id', async () => {
  for (const [m, p, b] of [
    ['GET', 'available/c_his'], ['GET', 'quik1-invites/c_his'], ['GET', 'quik1-invites?clientId=c_his'],
    ['POST', 'quik1-invites', { clientId: 'c_his' }], ['POST', 'quik1-invites/revoke-access', { clientId: 'c_his' }],
    ['POST', 'quik1-devices/reset', { clientId: 'c_his' }], ['POST', 'quik1-messages', { clientId: 'c_his', body: 'x' }],
    ['POST', 'quik1-applications/a_his', { status: 'approved' }], ['POST', 'quik1-applications/a_web', { status: 'approved' }],
    ['POST', 'quik1-documents', { applicationId: 'a_his', path: 'applications/a_his/x.pdf' }],
    ['POST', 'quik1-loans/l_his/paid-out'], ['GET', 'quik1-loans/l_his/contract'], ['POST', 'quik1-payout-changes/p3', { action: 'verify' }],
    ['POST', 'sync', { ops: [{ table: 'clients', op: 'update', id: 'c_his', patch: { id_number: '9' } }] }]
  ]) assert.equal((await call(AGENT, m, p, b)).status, 403, p);
  assert.equal((await call(AGENT, 'GET', 'available/c_mine')).status, 200);
  assert.equal((await call(AGENT, 'GET', 'available/c_free')).status, 200);
  assert.equal((await call(AGENT, 'POST', 'quik1-messages', { clientId: 'c_mine', body: 'hi' })).status, 201);
  assert.equal((await call(AGENT, 'POST', 'sync', { ops: [{ table: 'clients', op: 'update', id: 'c_mine', patch: { city: 'Brits' } }] })).json.ok, true);
});

test('an agent cannot make themselves an admin, take a client or change a limit', async () => {
  for (const op of [
    { table: 'employees', op: 'update', id: 'e1', patch: { role: 'admin' } },
    { table: 'loans', op: 'update', id: 'l_mine', patch: { principal: 1 } },
    { table: 'clients', op: 'update', id: 'c_mine', patch: { quik1_limit: 9000 } },
    { table: 'clients', op: 'update', id: 'c_free', patch: { owner_email: AGENT } }
  ]) assert.equal((await call(AGENT, 'POST', 'sync', { ops: [op] })).status, 403);
  assert.equal(fake.db.employees.find(e => e.id === 'e1').role, 'agent');
});

test('whole-book routes are closed to an agent and open to an admin', async () => {
  for (const p of ['state', 'rest/v1/ledger_book']) assert.equal((await call(AGENT, 'GET', p)).status, 403, p);
  assert.equal((await call(ADMIN, 'GET', 'state')).status, 200);
  assert.equal((await call(AGENT, 'GET', 'applications', null, q1)).status, 403);
  assert.equal((await call(ADMIN, 'GET', 'applications', null, q1)).status, 200);
  assert.equal((await call(AGENT, 'POST', 'x', { message: 'who owes?' }, bot)).status, 403);
  assert.equal((await call(ADMIN, 'POST', 'x', { message: 'who owes?' }, bot)).status, 200);
});
