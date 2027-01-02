// EcoLoans website client portal: ID + PIN + one-time code, then only the client's own loans,
// documents and contracts. Test data only.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';
import { authLimiter } from '../../api/_lib/ratelimit.js';
import { hashPin } from '../../api/_lib/pin.js';

process.env.SUPABASE_URL = 'http://fake-postgrest.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';
process.env.QUIK1_SESSION_SECRET = 'portal-session-secret-for-tests-only-x';
process.env.QUIK1_BORROWER_PIN = '1';
process.env.PORTAL_TEST_CLIENTS = 'c_a';
const ID_A = '8001015009087';
const ID_B = '9202204720083';
const PIN = '4826';
const doc = await PDFDocument.create(); doc.addPage([595, 842]);
const PDF = Buffer.from(await doc.save());
const stored = bytes => ({ size: bytes.length, type: 'application/pdf', base64: bytes.toString('base64') });
const pinHash = await hashPin(PIN);
const loan = (id, ref, client_id, extra = {}) => ({ id, ref, client_id, application_id: null, principal: 1000, status: 'issued', schedule: ['2099-01-22'], instalment_amount: 1380.16, collection_fee: 30.16, instalments_paid: 0, paid_dates: [], issued_on: '2026-12-31', deleted_at: null, ...extra });
const seed = {
  clients: [
    { id: 'c_a', ref: 'EC-1', name: 'Test Client', id_number: ID_A, phone: '0820000001', email: 'one@test.invalid', account_no: '620000012345', bank: 'Test Bank', deleted_at: null },
    { id: 'c_b', ref: 'EC-2', name: 'Other Client', id_number: ID_B, phone: '0820000002', deleted_at: null }
  ],
  loans: [loan('l_a', 'ECL-901', 'c_a'), loan('l_b', 'ECL-902', 'c_b')],
  applications: [], q1_messages: [], q1_payout_changes: [], q1_invites: [], q1_devices: [], q1_sessions: [], q1_otp_challenges: [], q1_auth_attempts: [], q1_contracts: [], q1_settings: [], audit_log: [], portal_access: [], q1_temp_pin_sets: [],
  q1_borrowers: ['a', 'b'].map(x => ({ id: 'qb_' + x.repeat(32), client_id: 'c_' + x, pin_hash: pinHash, failed_attempts: 0, locked_at: null, own_pin_required: false })),
  _storage: {
    'ledger-docs/loans/l_a/agreement__1798723547258__Contract-ECL-901-unsigned.pdf': stored(PDF),
    'ledger-docs/loans/l_b/agreement__1798723547258__Contract-ECL-902-unsigned.pdf': stored(PDF),
    'ledger-docs/clients/c_a/payslip__1798723547258__slip.pdf': stored(PDF),
    'ledger-docs/clients/c_a/assessment__1798723547258__internal.pdf': stored(PDF)
  }
};
const fake = createFakePostgrest(seed);
const portal = (await import('../../api/portal.js')).default;
const { staffWithdrawals, decideApplication } = await import('../../api/_lib/borrower-book.js');
let jar, ip = 0, uninstall;

async function call(path, body, { host = 'preview.example', origin, method } = {}) {
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(s) { this.body = s || ''; this.headersSent = true; } };
  const headers = { host, 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.0.0.' + (ip % 250), cookie: Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ') };
  if (body !== undefined) headers.origin = origin || 'https://' + host;
  await portal({ method: method || (body === undefined ? 'GET' : 'POST'), url: '/api/portal/' + path, query: { path }, headers, body, socket: {} }, res);
  for (const c of [].concat(res.headers['set-cookie'] || [])) { const m = /^([^=]+)=([^;]*)/.exec(c); if (m[2]) jar[m[1]] = m[2]; else delete jar[m[1]]; }
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : {}, headers: res.headers };
}
const start = (idNumber = ID_A, pin = PIN) => call('signin', { idNumber, pin });
async function signIn() { const r = await start(); assert.equal(r.status, 200, JSON.stringify(r.json)); if (!r.json.testCode) return r; const c = await call('signin/code', { code: r.json.testCode }); assert.equal(c.status, 200, JSON.stringify(c.json)); return c; }
const docOf = async loanId => (await call('me')).json.contracts[loanId].file.id;
const read = async () => (await call('documents/' + await docOf('l_a'))).json.sha256;

describe('website client portal', { concurrency: false }, () => {
  beforeEach(() => { process.env.PORTAL_REQUESTS = '1'; fake.reset(); jar = {}; ip += 1; authLimiter.reset && authLimiter.reset(); uninstall = install(fake, process.env.SUPABASE_URL); });
  afterEach(() => { uninstall(); for (const k of ['VERCEL_ENV', 'PORTAL_LOGIN_CODE', 'PORTAL_OPEN', 'PORTAL_REQUESTS']) delete process.env[k]; });

  test('closed on production and on every live address', async () => {
    for (const host of ['quik1.app', 'quik1ledger.com', 'ledger.ecoloan.co.za']) assert.equal((await call('status', undefined, { host })).status, 404, host);
    process.env.VERCEL_ENV = 'production';
    assert.equal((await start()).status, 404);
  });

  test('ID, PIN and a code that works once; the code is never stored', async () => {
    process.env.PORTAL_LOGIN_CODE = '1';
    const r = await start();
    assert.equal(r.status, 200); assert.match(r.json.testCode, /^\d{6}$/);
    assert.equal(JSON.stringify(fake.db).includes(r.json.testCode), false);
    assert.equal((await call('me')).status, 401, 'no session before the code');
    const before = { ...jar };
    const ok = await call('signin/code', { code: r.json.testCode });
    assert.equal(ok.status, 200);
    for (const c of ok.headers['set-cookie']) assert.match(c, /HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await call('me')).status, 200);
    jar = before;
    assert.equal((await call('signin/code', { code: r.json.testCode })).status, 401);
  });

  test('a new code cancels the old one, and an expired code is refused', async () => {
    process.env.PORTAL_LOGIN_CODE = '1';
    const a = await start(); const old = { ...jar };
    const b = await call('signin/resend', {});
    assert.equal(b.status, 200);
    const now = { ...jar }; jar = old;
    assert.equal((await call('signin/code', { code: a.json.testCode })).status, 401);
    jar = now;
    fake.db.q1_otp_challenges.at(-1).expires_at = new Date(Date.now() - 1000).toISOString();
    assert.equal((await call('signin/code', { code: b.json.testCode })).status, 401);
  });

  test('three wrong codes burn the code, resend included, and staff are told', async () => {
    process.env.PORTAL_LOGIN_CODE = '1';
    const r = await start(); const wrong = r.json.testCode === '111111' ? '222222' : '111111';
    for (let i = 0; i < 3; i++) assert.equal((await call('signin/code', { code: wrong })).status, 401);
    assert.equal((await call('signin/code', { code: r.json.testCode })).status, 401);
    assert.equal((await call('signin/resend', {})).status, 401);
    assert.equal(fake.db.audit_log.filter(a => a.type === 'QUIK1 WRONG PIN').length, 1);
  });

  test('three wrong PINs pause sign-in; unknown, wrong and not-allowed look the same', async () => {
    const real = await start(ID_B, PIN);
    assert.equal(real.status, 401, 'a real client cannot use the test address');
    const wrong = await start(ID_A, '1357');
    assert.deepEqual(real.json, wrong.json);
    await start(ID_A, '1357'); await start(ID_A, '1357');
    assert.equal((await start()).status, 429);
    assert.equal(fake.db.audit_log.filter(a => a.customer === 'Test Client').length, 1);
  });

  test('ID number and PIN alone sign in; the code routes are shut', async () => {
    const r = await start();
    assert.deepEqual([r.status, r.json], [200, { ok: true, mustChoosePin: false }]);
    for (const c of [].concat(r.headers['set-cookie'])) assert.match(c, /HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await call('me')).status, 200);
    assert.equal((await call('signin/code', { code: '123456' })).status, 404);
    assert.equal((await call('signin/resend', {})).status, 404);
    assert.equal(fake.db.q1_otp_challenges.length, 0);
  });

  test('six wrong PINs in a day stop sign-in until staff set a new PIN', async () => {
    const old = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    for (let i = 0; i < 6; i++) { if (i && i % 2 === 0) fake.db.q1_auth_attempts.forEach(a => { a.created_at = old; }); assert.equal((await start(ID_A, '1357')).status, 401); }
    fake.db.q1_auth_attempts.forEach(a => { a.created_at = old; });
    assert.equal((await start()).status, 429);
    fake.db.q1_temp_pin_sets.push({ client_id: 'c_a', created_at: new Date(Date.now() - 1000).toISOString() });
    assert.equal((await start()).status, 200);
  });

  test('live: only on the client address, only when open, and only with access from Ledger', async () => {
    process.env.VERCEL_ENV = 'production'; const host = 'my.ecoloan.co.za';
    const at = (id, h = host) => call('signin', { idNumber: id, pin: PIN }, { host: h });
    process.env.PORTAL_OPEN = '0';
    assert.equal((await at(ID_A)).status, 404, 'switched off');
    process.env.PORTAL_OPEN = '1';
    for (const h of ['quik1.app', 'quik1ledger.com', 'ecoloans-six.vercel.app', 'ecoloans.co.za']) assert.equal((await at(ID_A, h)).status, 404, h);
    assert.equal((await at(ID_A)).status, 401, 'no access given, test client or not');
    fake.db.portal_access.push({ client_id: 'c_a', enabled: true, quik1_off: false });
    assert.equal((await at(ID_A)).status, 200);
    assert.equal((await call('status', undefined, { host })).json.test, false);
  });

  test('another site cannot post, and a copied session cookie cannot be altered', async () => {
    assert.equal((await call('signin', { idNumber: ID_A, pin: PIN }, { origin: 'https://evil.example' })).status, 403);
    await signIn(); jar.eco_portal = jar.eco_portal.slice(0, -1) + (jar.eco_portal.endsWith('0') ? '1' : '0');
    assert.equal((await call('me')).status, 401);
  });

  test('sign-out and 15 idle minutes both end the session; the Quik1 phone stays signed in', async () => {
    fake.db.q1_sessions.push({ id: 'qs_phone', borrower_id: 'qb_' + 'a'.repeat(32), client_id: 'c_a', expires_at: '2099-01-01T00:00:00Z', revoked_at: null });
    await signIn();
    const kept = { ...jar }; await call('signout', {}); jar = kept;
    assert.equal((await call('me')).status, 401);
    await signIn();
    fake.db.q1_sessions.at(-1).expires_at = new Date(Date.now() - 1).toISOString();
    assert.equal((await call('me')).status, 401);
    assert.equal(fake.db.q1_sessions.find(s => s.id === 'qs_phone').revoked_at, null);
  });

  test('shows only the client’s own loans and files, masked, without internal papers', async () => {
    await signIn();
    const { json } = await call('me'); const text = JSON.stringify(json);
    assert.deepEqual(json.account.loans.map(l => l.ref), ['ECL-901']);
    assert.deepEqual(json.documents.map(d => d.title), ['Payslip']);
    for (const secret of [ID_A, '0820000001', '620000012345', 'one@test.invalid', 'internal.pdf', 'l_b', 'ledger-docs']) assert.equal(text.includes(secret), false, secret);
    assert.equal(json.profile.idMasked, '•••• 9087');
    const other = createHash('sha256').update('ledger-docs|loans/l_b/agreement__1798723547258__Contract-ECL-902-unsigned.pdf').digest('hex').slice(0, 32);
    assert.equal((await call('documents/' + other)).status, 404);
    assert.equal((await call('contracts/l_b', { agree: true, pin: PIN, sha256: 'x' })).status, 404);
  });

  test('signing needs the tick, the PIN and the exact PDF, then files a signed copy once', async () => {
    await signIn(); const sha256 = await read();
    assert.equal((await call('contracts/l_a', { pin: PIN, sha256 })).status, 400);
    assert.equal((await call('contracts/l_a', { agree: true, pin: '1357', sha256 })).status, 403);
    assert.equal((await call('contracts/l_a', { agree: true, pin: PIN, sha256: 'f'.repeat(64) })).status, 409);
    assert.equal(fake.db.q1_contracts.length, 0);
    const ok = await call('contracts/l_a', { agree: true, pin: PIN, sha256 });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const row = fake.db.q1_contracts[0];
    assert.equal(row.loan_id, 'l_a'); assert.equal(row.terms.charge, 350); assert.equal(row.terms.pdfSha256, sha256);
    assert.match(row.signed_path, /^clients\/c_a\/contract__\d+__ECL-901-signed\.pdf$/);
    const kept = fake.db._storage['ledger-docs/' + row.signed_path];
    assert.equal((await PDFDocument.load(Buffer.from(kept.base64, 'base64'))).getPageCount(), 2);
    assert.deepEqual(fake.db._storage['ledger-docs/loans/l_a/agreement__1798723547258__Contract-ECL-901-unsigned.pdf'], stored(PDF), 'original untouched');
    assert.equal((await call('me')).json.contracts.l_a.state, 'signed');
    assert.equal((await call('contracts/l_a', { agree: true, pin: PIN, sha256 })).status, 409);
    assert.equal(fake.db.audit_log.filter(a => a.type === 'QUIK1 CONTRACT SIGNED').length, 1);
  });

  test('three wrong PINs while signing sign the client out', async () => {
    await signIn(); const sha256 = await read();
    for (const s of [403, 403, 401]) assert.equal((await call('contracts/l_a', { agree: true, pin: '1357', sha256 })).status, s);
    assert.equal((await call('me')).status, 401);
  });

  test('a document goes to the client file and shows on its loan; other file types are refused', async () => {
    await signIn();
    assert.equal((await call('documents', { kind: 'payslip', data: Buffer.from('<html>').toString('base64') })).status, 400);
    assert.equal((await call('documents', { kind: 'assessment', data: PDF.toString('base64') })).status, 400);
    assert.equal((await call('documents', { kind: 'payslip', loanId: 'l_b', data: PDF.toString('base64') })).status, 404);
    assert.equal((await call('documents', { kind: 'payslip', loanId: 'l_a', data: PDF.toString('base64') })).status, 201);
    const mine = (await call('me')).json.documents.filter(d => d.by === 'you');
    assert.equal(mine.length, 1); assert.equal(mine[0].loanId, 'l_a');
  });

  test('a PIN from staff must be changed before anything else opens', async () => {
    fake.db.q1_borrowers[0].own_pin_required = true;
    assert.equal((await signIn()).json.mustChoosePin, true);
    assert.equal((await call('me')).json.code, 'choose_pin');
    assert.equal((await call('pin', { currentPin: PIN, pin: '7391', pinConfirm: '7391' })).status, 200);
    assert.equal((await call('me')).status, 200);
  });

  test('available opens again when Ledger marks the loan paid', async () => {
    await signIn();
    assert.equal((await call('me')).json.account.available, 0);
    fake.db.loans[0].status = 'paid';
    assert.equal((await call('me')).json.account.available, 1000);
  });

  test('a money request needs the PIN, alerts staff like a Quik1 one, and one waits at a time', async () => {
    fake.db.loans[0].status = 'paid';
    await signIn();
    const ask = (x = {}) => call('requests', { amount: 800, purpose: 'School fees', pin: PIN, ...x });
    assert.equal((await ask({ pin: '1357' })).status, 403);
    assert.equal((await ask({ amount: 5000 })).status, 400);
    assert.equal((await ask({ purpose: '' })).status, 400);
    assert.equal(fake.db.applications.length, 0);
    const ok = await ask();
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const [row] = fake.db.applications;
    assert.deepEqual([row.client_id, row.amount, row.status, row.meta.kind, row.meta.client], ['c_a', 800, 'new', 'withdrawal', 'website']);
    const told = fake.db.audit_log.filter(a => a.type === 'QUIK1 DRAW REQUESTED');
    assert.equal(told.length, 1); assert.equal(told[0].comment, 'Ecoportal: School fees');
    assert.equal((await ask()).json.code, 'pending');
    assert.equal((await call('me')).json.requests[0].status, 'new');
    assert.equal((await staffWithdrawals()).withdrawals[0].website, true);
  });

  test('money requests stay shut until the new pricing is in', async () => {
    delete process.env.PORTAL_REQUESTS;
    fake.db.loans[0].status = 'paid';
    await signIn();
    assert.equal((await call('me')).json.canRequest, false);
    assert.equal((await call('requests', { amount: 500, purpose: 'Medical', pin: PIN })).json.code, 'requests_closed');
    assert.equal(fake.db.applications.length, 0);
  });

  test('a declined request shows the reason and holds the next one', async () => {
    fake.db.loans[0].status = 'paid';
    await signIn();
    assert.equal((await call('requests', { amount: 500, purpose: 'Transport', pin: PIN })).status, 201);
    await decideApplication(fake.db.applications[0].id, 'declined', null, 'Send a new payslip');
    const r = (await call('me')).json.requests[0];
    assert.equal(r.note, 'Send a new payslip'); assert.ok(r.holdUntil);
    assert.equal((await call('requests', { amount: 500, purpose: 'Transport', pin: PIN })).json.code, 'hold');
  });

  test('an approved request is signed on the website, full text shown, then Ledger is told', async () => {
    Object.assign(fake.db.loans[0], { principal: 400, mandate_id: 'M-1' });
    await signIn();
    assert.equal((await call('requests', { amount: 500, purpose: 'Medical', pin: PIN })).status, 201);
    delete fake.db._storage['ledger-docs/clients/c_a/assessment__1798723547258__internal.pdf'];
    const appId = fake.db.applications[0].id;
    await assert.rejects(decideApplication(appId, 'approved', null, ''), e => e.status === 409 && /affordability/.test(e.message));
    fake.db._storage['ledger-docs/clients/c_a/assessment__' + (Date.now() - 8 * 864e5) + '__old.pdf'] = stored(PDF);
    await assert.rejects(decideApplication(appId, 'approved', null, ''), /affordability/, 'an old assessment does not count');
    assert.equal((await staffWithdrawals()).withdrawals[0].assessedAt, null);
    assert.equal(fake.db.loans.length, 2);
    fake.db._storage['ledger-docs/clients/c_a/assessment__' + Date.now() + '__check.pdf'] = stored(PDF);
    assert.ok((await staffWithdrawals()).withdrawals[0].assessedAt);
    await decideApplication(appId, 'approved', null, '');
    assert.match(fake.db.q1_messages[0].body, /Sign in on the EcoLoans website/);
    const made = fake.db.loans.find(l => l.status === 'awaiting_payout');
    const c = (await call('me')).json.contracts[made.id];
    assert.equal(c.state, 'to_sign'); assert.ok(c.text.body.length > 500); assert.doesNotMatch(c.text.body, /quik1/i);
    assert.equal((await call('contracts/' + made.id, { agree: true, pin: PIN, sha256: 'f'.repeat(64) })).status, 409);
    const ok = await call('contracts/' + made.id, { agree: true, pin: PIN, sha256: c.text.sha256 });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((await call('me')).json.contracts[made.id].state, 'signed');
    assert.equal(fake.db.audit_log.filter(a => a.type === 'QUIK1 CONTRACT SIGNED').length, 1);
    assert.equal((await staffWithdrawals()).withdrawals[0].contract.signed, true);
  });

  test('a client with no bank account on file cannot ask', async () => {
    Object.assign(fake.db.clients[0], { account_no: null }); fake.db.loans[0].status = 'paid';
    await signIn();
    assert.equal((await call('me')).json.hasBank, false);
    assert.equal((await call('requests', { amount: 500, purpose: 'Medical', pin: PIN })).json.code, 'no_account');
  });
});
