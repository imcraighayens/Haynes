// Session-scoped Quik1 book: one client cannot read another, a withdrawal
// reaches the Ledger inbox and comes back, a message does the same, and a
// signed-out request gets none of the book.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakePostgrest, install } from '../../tools/fake-postgrest.js';
import { publicLimiter, authLimiter } from '../../api/_lib/ratelimit.js';
import { accountFromLoans } from '../../api/_lib/quik1-book.js';
import { mintBorrowerToken } from '../../api/_lib/quik1-session.js';
import { pinNotAcceptedMessage } from '../../api/_lib/pin.js';

const SECRET = 'borrower-session-secret-for-tests-only';
const STAFF = 'ledger-test-key';
const URL = 'http://fake-postgrest.local';
const CLIENT_A = 'c_book_a';
const CLIENT_B = 'c_book_b';
const NAME_A = 'Book Client A';
const NAME_B = 'Book Client B';
const PIN_A = '2468';
const PIN_B = '8024';
const LOAN_A = 'l_a_open';
const LOAN_B = 'l_b_open';
const REF_A = 'ECL-901';
const REF_B = 'ECL-902';
const NOTE_A = 'Please check the next due date';
const NOTE_B = 'This note belongs to the other client';
const REPLY = 'Recorded on the ledger';
const PURPOSE = 'School fees';

process.env.SUPABASE_URL = URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';
process.env.LEDGER_KEY = STAFF;
process.env.QUIK1_SESSION_SECRET = SECRET;

const seed = {
  clients: [
    { id: CLIENT_A, ref: 'EC-901', name: NAME_A, bank: 'Example Bank', account_no: '62000001234', account_type: 'savings', deleted_at: null },
    { id: CLIENT_B, ref: 'EC-902', name: NAME_B, bank: 'Other Bank', deleted_at: null }
  ],
  loans: [
    { id: 'l_a_paid', ref: 'ECL-900', client_id: CLIENT_A, principal: 2000, status: 'paid', schedule: ['2026-07-25'], instalment_amount: 2000, issued_on: '2026-06-25', paid_dates: ['2026-07-25'], deleted_at: null },
    { id: LOAN_A, ref: REF_A, client_id: CLIENT_A, principal: 500, status: 'issued', schedule: ['2099-12-25', '2026-11-25'], instalment_amount: 250, instalments_paid: 1, purpose: 'Stock', issued_on: '2026-10-25', paid_dates: ['2026-11-25'], mandate_id: 'DCPRDTESTA01', deleted_at: null },
    { id: LOAN_B, ref: REF_B, client_id: CLIENT_B, principal: 900, status: 'issued', schedule: ['2026-11-25'], instalment_amount: 900, purpose: 'Fees', issued_on: '2026-10-01', deleted_at: null }
  ],
  applications: [],
  q1_messages: [],
  q1_payout_changes: [],
  q1_borrowers: [],
  q1_invites: [],
  q1_sessions: [],
  q1_devices: [],
  q1_otp_challenges: [],
  q1_auth_attempts: [],
  q1_contracts: [],
  q1_settings: []
};

// Approval needs a recent affordability assessment in the client file, as Ledger saves it.
seed._storage = Object.fromEntries(seed.clients.map(c => c.id).map(id => [`ledger-docs/clients/${id}/assessment__${Date.now()}__check.pdf`, { size: 1, type: 'application/pdf' }]));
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
    method,
    query: { path },
    url: '/api/' + path.join('/'),
    headers: { host: handler === ledger ? 'localhost' : 'quik1.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '198.51.100.' + (++ipSeq % 200), ...headers },
    body
  };
  const res = makeRes();
  process.env.SUPABASE_URL = URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';
  process.env.LEDGER_KEY = STAFF;
  process.env.QUIK1_SESSION_SECRET = SECRET;
  await handler(req, res);
  return res;
}

function cookieHeader(res) {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw || ''];
  return list.map(c => String(c).split(';')[0]).filter(Boolean).join('; ');
}

async function signIn(clientId, pin) {
  const created = await call(ledger, {
    method: 'POST', path: ['quik1-invites'], headers: { authorization: 'Bearer ' + STAFF }, body: { clientId }
  });
  assert.equal(created.statusCode, 201);
  const redeemed = await call(quik1, {
    method: 'POST', path: ['invites', 'redeem'], body: { code: created.json().code, pin, pinConfirm: pin }
  });
  assert.equal(redeemed.statusCode, 200);
  return cookieHeader(redeemed);
}

let restore = () => {};
describe('borrower book', { concurrency: false }, () => {
  beforeEach(() => {
    publicLimiter.reset();
    authLimiter.reset();
    fake.reset();
    process.env.QUIK1_BORROWER_PIN = '1';
    restore();
    restore = install(fake, URL);
  });
  afterEach(() => { restore(); restore = () => {}; });

  test('a signed-out request gets no book, and one client cannot read the other', async () => {
    const loans = await call(quik1, { method: 'GET', path: ['loans'] });
    const statements = await call(quik1, { method: 'GET', path: ['statements'] });
    const messages = await call(quik1, { method: 'GET', path: ['messages'] });
    const apps = await call(quik1, { method: 'GET', path: ['applications'] });
    const home = await call(quik1, { method: 'GET', path: ['me'] });
    for (const res of [loans, statements, messages, apps, home]) {
      assert.equal(res.statusCode, 401);
      const raw = JSON.stringify(res.json());
      assert.equal(raw.includes(NAME_A), false);
      assert.equal(raw.includes(NAME_B), false);
      assert.equal(raw.includes(REF_A), false);
      assert.equal(raw.includes(REF_B), false);
    }

    const stale = mintBorrowerToken({ sid: 'qs_missing', bid: 'qb_missing', cid: CLIENT_A });
    delete fake.db.q1_sessions;
    delete fake.db.q1_borrowers;
    delete fake.db.q1_invites;
    const quiet = await call(quik1, {
      method: 'GET', path: ['me'], headers: { cookie: 'q1_session=' + encodeURIComponent(stale.token) }
    });
    assert.equal(quiet.statusCode, 200);
    assert.equal(quiet.json().identified, false);
    fake.reset();

    const cookieA = await signIn(CLIENT_A, PIN_A);
    const cookieB = await signIn(CLIENT_B, PIN_B);
    const own = await call(quik1, { method: 'GET', path: ['loans'], headers: { cookie: cookieA } });
    assert.equal(own.statusCode, 200);
    const refs = own.json().loans.map(l => l.ref);
    assert.equal(refs.includes(REF_A), true);
    assert.equal(refs.includes(REF_B), false);
    assert.equal(JSON.stringify(own.json()).includes(NAME_B), false);
    assert.equal(JSON.stringify(own.json()).includes(CLIENT_B), false);

    const other = await call(quik1, { method: 'GET', path: ['loans', LOAN_B], headers: { cookie: cookieA } });
    assert.equal(other.statusCode, 404);
    assert.equal(JSON.stringify(other.json()).includes(REF_B), false);

    const sheet = await call(quik1, { method: 'GET', path: ['statements'], headers: { cookie: cookieA } });
    assert.equal(sheet.statusCode, 200);
    assert.equal(JSON.stringify(sheet.json()).includes(REF_B), false);
    assert.equal(sheet.json().statements.some(s => s.ref === REF_A), true);

    const crossed = await call(quik1, { method: 'GET', path: ['messages'], headers: { cookie: cookieB } });
    assert.equal(crossed.statusCode, 200);
    assert.equal(JSON.stringify(crossed.json()).includes(NOTE_A), false);
  });

  test('a withdrawal lands in the Ledger inbox and the decision comes back only to that client', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const cookieB = await signIn(CLIENT_B, PIN_B);
    const tooMuch = await call(quik1, {
      method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA },
      body: { amount: 5000, purpose: PURPOSE }
    });
    assert.equal(tooMuch.statusCode, 400);

    const sent = await call(quik1, {
      method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA },
      body: { amount: 400, purpose: PURPOSE }
    });
    assert.equal(sent.statusCode, 201);
    const created = sent.json();
    assert.equal(created.status, 'new');
    assert.equal(created.purpose, PURPOSE);
    assert.equal(created.phone, undefined);
    assert.equal(JSON.stringify(created).includes(PIN_A), false);
    const borrowersBefore = fake.db.q1_borrowers.length;

    // The waiting request holds its share: the full available amount cannot be asked for again.
    const homeNow = await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } });
    const available = homeNow.json().account.available;
    assert.ok(available >= 500);
    const twice = await call(quik1, {
      method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA },
      body: { amount: available, purpose: PURPOSE }
    });
    // One request at a time: nothing new until Ecoloans answers the waiting one.
    assert.equal(twice.statusCode, 409);
    assert.equal(twice.json().code, 'pending');
    assert.match(twice.json().error, /still waiting for Ecoloans/);
    const small = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 100, purpose: PURPOSE } });
    assert.equal(small.statusCode, 409);
    assert.equal(fake.db.applications.filter(a => a.client_id === CLIENT_A && a.source === 'quik1').length, 1);

    const anonFeed = await call(ledger, { method: 'GET', path: ['quik1-feed'] });
    assert.equal(anonFeed.statusCode, 401);

    const feed = await call(ledger, {
      method: 'GET', path: ['quik1-feed'], headers: { authorization: 'Bearer ' + STAFF }
    });
    assert.equal(feed.statusCode, 200);
    // Withdrawals have their own Ledger screen; the Applications inbox is website applications only.
    assert.equal(feed.json().applications.some(a => a.extId === created.id), false);
    const wd = await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: { authorization: 'Bearer ' + STAFF } });
    const row = wd.json().withdrawals.find(a => a.id === created.id);
    assert.ok(row);
    assert.equal(row.status, 'new');
    assert.equal(row.name, NAME_A);
    assert.equal(row.clientId, CLIENT_A);

    const hidden = await call(quik1, { method: 'GET', path: ['applications'], headers: { cookie: cookieB } });
    assert.equal(hidden.statusCode, 200);
    assert.equal(hidden.json().applications.some(a => a.id === created.id), false);
    assert.equal(JSON.stringify(hidden.json()).includes(created.ref), false);

    const decided = await call(ledger, {
      method: 'POST', path: ['quik1-applications', created.id],
      headers: { authorization: 'Bearer ' + STAFF },
      body: { status: 'approved', amount: 400 }
    });
    assert.equal(decided.statusCode, 200);
    assert.equal(decided.json().status, 'approved');

    const back = await call(quik1, { method: 'GET', path: ['applications'], headers: { cookie: cookieA } });
    assert.equal(back.json().applications.find(a => a.id === created.id).status, 'approved');
    const stillHidden = await call(quik1, { method: 'GET', path: ['applications'], headers: { cookie: cookieB } });
    assert.equal(stillHidden.json().applications.some(a => a.id === created.id), false);
    assert.equal(fake.db.q1_borrowers.length, borrowersBefore);
    // Approval captures exactly one loan for that client, marked From Quik1 and waiting for pay-out.
    const made = fake.db.loans.filter(l => l.application_id === created.id);
    assert.equal(made.length, 1);
    assert.equal(made[0].client_id, CLIENT_A);
    assert.equal(made[0].origin, 'quik1');
    assert.equal(made[0].status, 'awaiting_payout');
  });

  test('approve -> contract -> client signs with PIN -> PDF in Ledger -> paid out', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const cookieB = await signIn(CLIENT_B, PIN_B);
    const sent = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 300, purpose: PURPOSE } });
    assert.equal(sent.statusCode, 201);
    const appId = sent.json().id;
    const keep = fake.db._storage; fake.db._storage = {};
    const unchecked = await call(ledger, { method: 'POST', path: ['quik1-applications', appId], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' } });
    assert.equal(unchecked.statusCode, 409); assert.match(unchecked.json().error, /affordability assessment/);
    assert.equal(fake.db.loans.filter(l => l.application_id === appId).length, 0);
    fake.db._storage = keep;
    const ok = await call(ledger, { method: 'POST', path: ['quik1-applications', appId], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' } });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().loan.status, 'awaiting_payout');
    // Approving twice never makes a second loan or contract.
    await call(ledger, { method: 'POST', path: ['quik1-applications', appId], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' } });
    const loans = fake.db.loans.filter(l => l.application_id === appId);
    assert.equal(loans.length, 1);
    const loan = loans[0];
    assert.equal(loan.principal, 300);
    assert.equal(loan.return_rate_pct, 35);
    assert.equal(loan.instalment_amount, 414.05); // 405 + 2.234% collection fee
    assert.equal(loan.mandate_id, 'DCPRDTESTA01');
    assert.match(loan.schedule[0], /^\d{4}-\d{2}-24$/);
    assert.equal(fake.db.q1_contracts.filter(c => c.loan_id === loan.id).length, 1);
    // Cannot be declined once the loan exists.
    const undo = await call(ledger, { method: 'POST', path: ['quik1-applications', appId], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'declined', note: 'x' } });
    assert.equal(undo.statusCode, 409);

    // Pay-out is locked until the client signs.
    const early = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'paid-out'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(early.statusCode, 409);
    assert.equal(early.json().code, 'unsigned');

    const mine = await call(quik1, { method: 'GET', path: ['contracts'], headers: { cookie: cookieA } });
    const c = mine.json().contracts.find(x => x.loanRef === loan.ref);
    assert.ok(c && c.open);
    assert.match(c.body, /Electronic Communications and Transactions Act/);
    assert.match(c.body, /NCRCP18811/);
    const theirs = await call(quik1, { method: 'GET', path: ['contracts'], headers: { cookie: cookieB } });
    assert.equal(theirs.json().contracts.length, 0);
    const stolen = await call(quik1, { method: 'POST', path: ['contracts', c.id], headers: { cookie: cookieB }, body: { sha256: c.sha256 } });
    assert.equal(stolen.statusCode, 404);
    const wrongText = await call(quik1, { method: 'POST', path: ['contracts', c.id], headers: { cookie: cookieA }, body: { sha256: '0'.repeat(64) } });
    assert.equal(wrongText.statusCode, 409);

    // A session older than the step-up window must confirm with the PIN first.
    const sess = fake.db.q1_sessions.find(x => x.client_id === CLIENT_A && !x.revoked_at && Date.parse(x.created_at) > Date.now() - 60000);
    const was = sess.created_at;
    sess.created_at = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const stale = await call(quik1, { method: 'POST', path: ['contracts', c.id], headers: { cookie: cookieA }, body: { sha256: c.sha256 } });
    assert.equal(stale.statusCode, 403);
    assert.equal(stale.json().code, 'confirm');
    sess.created_at = was;

    const signed = await call(quik1, { method: 'POST', path: ['contracts', c.id], headers: { cookie: cookieA }, body: { sha256: c.sha256 } });
    assert.equal(signed.statusCode, 200);
    assert.equal(signed.json().contract.signed, true);
    const row = fake.db.q1_contracts.find(x => x.id === c.id);
    assert.match(row.signed_path, new RegExp('^clients/' + CLIENT_A + '/contract__\\d+__QC-'));
    assert.ok(fake.db._storage['ledger-docs/' + row.signed_path], 'PDF saved to the client file in Ledger');

    const wd = await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: { authorization: 'Bearer ' + STAFF } });
    const w = wd.json().withdrawals.find(x => x.id === appId);
    assert.equal(w.loan.ref, loan.ref);
    assert.equal(w.contract.signed, true);

    const paid = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'paid-out'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(paid.statusCode, 200);
    assert.equal(fake.db.loans.find(l => l.id === loan.id).status, 'issued');
    const twice = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'paid-out'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(twice.statusCode, 409);
    const link = await call(ledger, { method: 'GET', path: ['quik1-loans', loan.id, 'contract'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(link.statusCode, 200);
    assert.equal(link.json().signed, true);
    // The contract is readable inside Ledger: exact text, who signed, and the PDF link.
    assert.equal(link.json().body, row.body);
    assert.equal(link.json().intact, true);
    assert.ok(link.json().signedAt && link.json().signedBy && link.json().url);
    // Money already left: a paid-out loan cannot be cancelled here.
    const late = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'cancel'], headers: { authorization: 'Bearer ' + STAFF }, body: { reason: 'x' } });
    assert.equal(late.statusCode, 409);
    assert.equal(late.json().code, 'paid_out');
  });

  test('cancel payout archives the loan, keeps the contract, tells the client, and leaves the mandate alone', async () => {
    const H = { authorization: 'Bearer ' + STAFF };
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const sent = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 150, purpose: PURPOSE } });
    assert.equal(sent.statusCode, 201);
    const appId = sent.json().id;
    await call(ledger, { method: 'POST', path: ['quik1-applications', appId], headers: H, body: { status: 'approved' } });
    const loan = fake.db.loans.find(l => l.application_id === appId);
    const others = JSON.stringify(fake.db.loans.filter(l => l.id !== loan.id));

    const anon = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'cancel'], body: { reason: 'x' } });
    assert.ok(anon.statusCode === 401 || anon.statusCode === 403);
    const noReason = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'cancel'], headers: H, body: {} });
    assert.equal(noReason.statusCode, 400);
    assert.ok(!loan.deleted_at);

    const list = await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: H });
    const before = list.json().withdrawals.find(x => x.id === appId);
    assert.equal(before.loan.stale, false);
    assert.equal(before.loan.mandateId, 'DCPRDTESTA01');
    assert.ok(before.loan.mandateAlsoFor.length, 'the shared mandate is reported');

    const done = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'cancel'], headers: H, body: { reason: 'You asked us to cancel it.' } });
    assert.equal(done.statusCode, 200);
    assert.ok(done.json().mandateAlsoFor.length);
    const after = fake.db.loans.find(l => l.id === loan.id);
    assert.ok(after.deleted_at, 'archived, not erased');
    assert.equal(JSON.stringify(fake.db.loans.filter(l => l.id !== loan.id)), others, 'no other loan changed');
    assert.ok(fake.db.q1_contracts.find(c => c.loan_id === loan.id), 'contract kept');

    const again = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'cancel'], headers: H, body: { reason: 'x' } });
    assert.equal(again.statusCode, 409);
    const pay = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'paid-out'], headers: H });
    assert.equal(pay.statusCode, 404);
    const seen = (await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: H })).json().withdrawals.find(x => x.id === appId);
    assert.equal(seen.status, 'declined');
    assert.equal(seen.loan, null);
    assert.equal(seen.holdUntil, null);
    assert.equal(seen.cancelled.loanId, loan.id);
    const view = await call(ledger, { method: 'GET', path: ['quik1-loans', loan.id, 'contract'], headers: H });
    assert.equal(view.statusCode, 200);
    const mine = await call(quik1, { method: 'GET', path: ['contracts'], headers: { cookie: cookieA } });
    assert.ok(!mine.json().contracts.some(x => x.loanRef === loan.ref));
  });

  test('a loan whose repayment date has passed is flagged and cannot be paid out', async () => {
    const H = { authorization: 'Bearer ' + STAFF };
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const sent = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 120, purpose: PURPOSE } });
    assert.equal(sent.statusCode, 201);
    await call(ledger, { method: 'POST', path: ['quik1-applications', sent.json().id], headers: H, body: { status: 'approved' } });
    const loan = fake.db.loans.find(l => l.application_id === sent.json().id);
    loan.schedule = ['2020-01-24'];
    const w = (await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: H })).json().withdrawals.find(x => x.id === sent.json().id);
    assert.equal(w.loan.stale, true);
    const done = await call(ledger, { method: 'POST', path: ['quik1-loans', loan.id, 'cancel'], headers: H, body: { reason: 'The repayment date passed before we paid out.' } });
    assert.equal(done.statusCode, 200);
  });

  test('a decline holds new requests for 24 hours until an admin lifts it', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const sent = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 100, purpose: PURPOSE } });
    assert.equal(sent.statusCode, 201);
    const no = await call(ledger, { method: 'POST', path: ['quik1-applications', sent.json().id], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'declined', note: 'Over limit.' } });
    assert.equal(no.statusCode, 200);
    const msg = fake.db.q1_messages.filter(m => m.client_id === CLIENT_A && m.author === 'staff').pop();
    assert.match(msg.body, /You can send a new request after/);
    const blocked = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 100, purpose: PURPOSE } });
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().code, 'hold');
    const apps = await call(quik1, { method: 'GET', path: ['applications'], headers: { cookie: cookieA } });
    assert.ok(apps.json().applications.find(a => a.id === sent.json().id).holdUntil);
    const list = await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.ok(list.json().withdrawals.find(w => w.id === sent.json().id).holdUntil);
    const lifted = await call(ledger, { method: 'POST', path: ['quik1-applications', sent.json().id, 'lift-hold'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(lifted.statusCode, 200);
    const again = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 100, purpose: PURPOSE } });
    assert.equal(again.statusCode, 201);
  });

  test('withdrawal rules: pause, largest and smallest request, how often, and defaults', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const H = { authorization: 'Bearer ' + STAFF };
    const set = (clientId, rules) => call(ledger, { method: 'POST', path: ['quik1-rules'], headers: H, body: { clientId, rules } });
    const ask = (amount) => call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount, purpose: PURPOSE } });
    const bad = await set(CLIENT_A, { max_request: 100, min_request: 200 });
    assert.equal(bad.statusCode, 400);
    assert.equal((await set(CLIENT_A, { paused: true, pause_reason: 'Account under review.' })).statusCode, 200);
    let r = await ask(100);
    assert.equal(r.statusCode, 409);
    assert.equal(r.json().code, 'paused');
    assert.match(r.json().error, /Account under review/);
    const me = await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } });
    assert.equal(me.json().rules.paused, true);
    await set(CLIENT_A, { max_request: 150, min_request: 50 });
    r = await ask(200); assert.equal(r.statusCode, 400); assert.equal(r.json().code, 'max');
    r = await ask(20); assert.equal(r.statusCode, 400); assert.equal(r.json().code, 'min');
    // Defaults apply where the client has no own value.
    await set(CLIENT_A, {});
    assert.equal((await set(null, { min_days_between: 7 })).statusCode, 200);
    const list = await call(ledger, { method: 'GET', path: ['quik1-rules'], headers: H });
    assert.equal(list.json().defaults.min_days_between, 7);
    r = await ask(100); assert.equal(r.statusCode, 201);
    await call(ledger, { method: 'POST', path: ['quik1-applications', r.json().id], headers: H, body: { status: 'approved' } });
    r = await ask(100); assert.equal(r.statusCode, 409); assert.equal(r.json().code, 'frequency');
    await set(null, {});
  });

  test('a support message reaches Ledger and the reply comes back only to that client', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const cookieB = await signIn(CLIENT_B, PIN_B);
    const anon = await call(quik1, { method: 'POST', path: ['messages'], body: { body: NOTE_A } });
    assert.equal(anon.statusCode, 401);

    const sent = await call(quik1, {
      method: 'POST', path: ['messages'], headers: { cookie: cookieA }, body: { body: NOTE_A }
    });
    assert.equal(sent.statusCode, 201);
    await call(quik1, {
      method: 'POST', path: ['messages'], headers: { cookie: cookieB }, body: { body: NOTE_B }
    });

    const feed = await call(ledger, {
      method: 'GET', path: ['quik1-feed'], headers: { authorization: 'Bearer ' + STAFF }
    });
    const threadA = feed.json().threads.find(t => t.clientId === CLIENT_A);
    const threadB = feed.json().threads.find(t => t.clientId === CLIENT_B);
    assert.equal(threadA.lines.some(l => l.body === NOTE_A), true);
    assert.equal(threadA.lines.some(l => l.body === NOTE_B), false);
    assert.equal(threadB.lines.some(l => l.body === NOTE_A), false);

    const reply = await call(ledger, {
      method: 'POST', path: ['quik1-messages'],
      headers: { authorization: 'Bearer ' + STAFF },
      body: { clientId: CLIENT_A, body: REPLY }
    });
    assert.equal(reply.statusCode, 201);

    const mine = await call(quik1, { method: 'GET', path: ['messages'], headers: { cookie: cookieA } });
    const texts = mine.json().messages.map(m => m.body);
    assert.equal(texts.includes(NOTE_A), true);
    assert.equal(texts.includes(REPLY), true);
    assert.equal(texts.includes(NOTE_B), false);
    const other = await call(quik1, { method: 'GET', path: ['messages'], headers: { cookie: cookieB } });
    assert.equal(other.json().messages.map(m => m.body).includes(REPLY), false);
    assert.equal(other.json().messages.map(m => m.body).includes(NOTE_A), false);
  });

  test('a new application does not create a login, and the file stays private', async () => {
    const before = fake.db.q1_borrowers.length;
    const contact = ['0', '8', '2', '0', '0', '0', '0', '0', '0', '0'].join('');
    const sent = await call(quik1, {
      method: 'POST', path: ['applications'],
      body: { name: 'New Applicant', phone: contact, amount: 800, purpose: 'Home repairs' }
    });
    assert.equal(sent.statusCode, 201);
    assert.equal(fake.db.q1_borrowers.length, before);
    assert.equal(sent.headers['set-cookie'], undefined);
    const id = sent.json().id;
    const row = fake.db.applications.find(a => a.id === id);
    assert.equal(row.client_id == null, true);
    assert.equal(row.status, 'new');

    const file = Buffer.from('statement-bytes').toString('base64');
    const uploaded = await call(quik1, {
      method: 'POST', path: ['documents'],
      body: { applicationId: id, name: 'statement.pdf', contentType: 'application/pdf', data: file }
    });
    assert.equal(uploaded.statusCode, 201);
    const body = uploaded.json();
    assert.equal(body.ok, true);
    assert.equal(body.name, 'statement.pdf');
    assert.equal(JSON.stringify(body).includes('http'), false);
    assert.equal(JSON.stringify(body).includes('signed'), false);
    const stored = fake.db.applications.find(a => a.id === id);
    assert.equal(stored.meta.docs.length, 1);
    assert.equal(String(stored.meta.docs[0].path).startsWith('applications/' + id + '/'), true);
    assert.equal(String(stored.meta.docs[0].path).includes('http'), false);
    assert.equal(fake.writes('storage', 'POST').length, 1);
    assert.equal(fake.db.q1_borrowers.length, before);
  });

  test('remaining schedule drops collected dates and does not invent one', () => {
    const TODAY = '2026-12-03';
    // A count with no paid dates: the earliest dates are the collected ones.
    const counted = accountFromLoans([{
      id: 'l_sched', ref: 'ECL-1', principal: 1000, status: 'issued', deleted_at: null,
      schedule: ['2026-12-25', '2026-11-25', '2027-01-25'], instalments_paid: 2, instalment_amount: 300
    }], { today: TODAY });
    assert.deepEqual(counted.loans[0].schedule, ['2027-01-25']);
    assert.equal(counted.next_due, '2027-01-25');
    // A paid date is the day the money came in. It clears the earliest instalment, even
    // when that day is a later instalment's date.
    const named = accountFromLoans([{
      id: 'l_named', ref: 'ECL-4', principal: 900, status: 'issued', deleted_at: null,
      schedule: ['2026-11-25', '2026-12-25', '2027-01-25'], instalments_paid: 1, paid_dates: ['2026-12-25'], instalment_amount: 300
    }], { today: TODAY });
    assert.deepEqual(named.loans[0].schedule, ['2026-12-25', '2027-01-25']);
    assert.equal(named.next_due, '2026-12-25');
    assert.equal(named.locked, false);
    const overdue = accountFromLoans([{
      id: 'l_over', ref: 'ECL-2', principal: 400, status: 'overdue', deleted_at: null,
      schedule: [], instalments_paid: 4
    }], { today: TODAY });
    assert.equal(overdue.next_due, null);
    assert.deepEqual(overdue.loans[0].schedule, []);
    assert.equal(overdue.outstanding_principal, 400);
    const past = accountFromLoans([{
      id: 'l_past', ref: 'ECL-3', principal: 400, status: 'overdue', deleted_at: null,
      schedule: ['2026-01-15'], instalments_paid: 0
    }], { today: TODAY });
    assert.deepEqual(past.loans[0].schedule, ['2026-01-15']);
    assert.equal(past.next_due, '2026-01-15');
  });

  test('staff can view one client on a preview host, and production stays closed', async () => {
    delete process.env.QUIK1_PREVIEW_VIEW_AS_CLIENT;
    delete process.env.VERCEL_ENV;
    const hidden = await call(quik1, {
      method: 'GET', path: ['preview'], headers: { authorization: 'Bearer ' + STAFF }
    });
    assert.equal(hidden.statusCode, 404);

    process.env.QUIK1_PREVIEW_VIEW_AS_CLIENT = '1';
    process.env.VERCEL_ENV = 'production';
    const prod = await call(quik1, {
      method: 'GET', path: ['preview'],
      headers: { authorization: 'Bearer ' + STAFF, host: 'quik1.app' }
    });
    assert.equal(prod.statusCode, 404);
    delete process.env.VERCEL_ENV;

    const anon = await call(quik1, {
      method: 'GET', path: ['preview'], headers: { host: 'preview.example' }
    });
    assert.equal(anon.statusCode, 401);
    assert.equal(JSON.stringify(anon.json()).includes('service-role'), false);

    const list = await call(quik1, {
      method: 'GET', path: ['preview'],
      headers: { authorization: 'Bearer ' + STAFF, host: 'preview.example' }
    });
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().enabled, true);
    assert.equal(list.json().clients.some(c => c.id === CLIENT_A && c.name === NAME_A), true);
    assert.equal(JSON.stringify(list.json()).includes('service-role'), false);

    const book = await call(quik1, {
      method: 'GET', path: ['preview', CLIENT_A],
      headers: { authorization: 'Bearer ' + STAFF, host: 'preview.example' }
    });
    assert.equal(book.statusCode, 200);
    assert.equal(book.json().profile.name, NAME_A);
    const loan = book.json().account.loans.find(l => l.ref === REF_A);
    assert.deepEqual(loan.schedule, ['2099-12-25']);
    assert.equal(book.json().account.next_due, '2099-12-25');
    assert.equal(JSON.stringify(book.json()).includes(REF_B), false);
    assert.equal(JSON.stringify(book.json()).includes(NAME_B), false);

    const liveHost = await call(quik1, {
      method: 'GET', path: ['preview', CLIENT_A],
      headers: { authorization: 'Bearer ' + STAFF, host: 'quik1.app' }
    });
    assert.equal(liveHost.statusCode, 404);
    delete process.env.QUIK1_PREVIEW_VIEW_AS_CLIENT;
  });

  function tableOf(url) {
    const path = String(url).split('?')[0];
    return decodeURIComponent(path.split('/').pop());
  }

  function postgrest(status, body, headers = {}) {
    const text = body === '' || body === undefined ? '' : JSON.stringify(body);
    return { ok: status < 400, status, headers: new Headers(headers), text: async () => text };
  }

  function relationError(code, table) {
    const message = code === 'PGRST205'
      ? `Could not find the table 'public.${table}' in the schema cache`
      : `relation "public.${table}" does not exist`;
    return postgrest(404, { code, message, details: null, hint: null });
  }

  test('quik1-feed is empty messages when q1_messages is missing, and other database errors still fail', async () => {
    const application = {
      id: 'ap_feed', ref: 'AP-1085', name: 'Feed Applicant', amount: 100, purpose: 'Fees',
      status: 'new', source: 'quik1', client_id: null, created_at: '2026-11-10T06:00:00.000Z'
    };
    for (const code of ['PGRST205', '42P01']) {
      globalThis.fetch = async (url) => {
        const table = tableOf(url);
        if (table === 'q1_messages') return relationError(code, table);
        if (table === 'applications') return postgrest(200, [application]);
        return postgrest(200, []);
      };
      const res = await call(ledger, {
        method: 'GET', path: ['quik1-feed'],
        headers: { authorization: 'Bearer ' + STAFF, host: 'quik1ledger.com' }
      });
      assert.equal(res.statusCode, 200, code + ' ' + res.body);
      assert.deepEqual(res.json().threads, []);
      assert.equal(res.json().applications.length, 1);
      assert.equal(res.json().applications[0].extId, 'ap_feed');
      assert.equal(JSON.stringify(res.json()).includes('schema cache'), false);
    }

    globalThis.fetch = async (url) => {
      const table = tableOf(url);
      if (table === 'q1_messages') return postgrest(500, { code: 'XX000', message: 'secret internals' });
      return postgrest(200, []);
    };
    const failed = await call(ledger, {
      method: 'GET', path: ['quik1-feed'], headers: { authorization: 'Bearer ' + STAFF }
    });
    assert.equal(failed.statusCode, 502);
    assert.deepEqual(failed.json(), { error: 'Database error XX000' });

    globalThis.fetch = async (url) => {
      const table = tableOf(url);
      if (table === 'q1_messages') return postgrest(400, { code: 'PGRST204', message: "Could not find the 'body' column of 'q1_messages' in the schema cache" });
      return postgrest(200, [application]);
    };
    const column = await call(ledger, {
      method: 'GET', path: ['quik1-feed'], headers: { authorization: 'Bearer ' + STAFF }
    });
    assert.equal(column.statusCode, 502);
    assert.deepEqual(column.json(), { error: 'Database error PGRST204' });
  });

  test('a missing session table is signed out, and a real session error still fails', async () => {
    const stale = mintBorrowerToken({ sid: 'qs_missing', bid: 'qb_missing', cid: CLIENT_A });
    const headers = { cookie: 'q1_session=' + encodeURIComponent(stale.token) };
    const leak = [{ id: LOAN_A, ref: 'ECL-LEAK', client_id: CLIENT_A, name: NAME_A, principal: 500, status: 'issued', deleted_at: null }];
    for (const code of ['PGRST205', '42P01']) {
      globalThis.fetch = async (url) => {
        const table = tableOf(url);
        if (table === 'q1_sessions' || table === 'q1_borrowers') return relationError(code, table);
        return postgrest(200, leak, { 'content-range': '0-0/1' });
      };
      const loans = await call(quik1, { method: 'GET', path: ['loans'], headers });
      assert.equal(loans.statusCode, 401, code);
      assert.equal(JSON.stringify(loans.json()).includes('ECL-LEAK'), false);
      assert.equal(JSON.stringify(loans.json()).includes(NAME_A), false);
      const home = await call(quik1, { method: 'GET', path: ['me'], headers });
      assert.equal(home.statusCode, 200, code);
      assert.equal(home.json().identified, false);
      assert.equal(JSON.stringify(home.json()).includes('ECL-LEAK'), false);
      const posted = await call(quik1, {
        method: 'POST', path: ['withdrawals'], headers, body: { amount: 100, purpose: PURPOSE }
      });
      assert.equal(posted.statusCode, 401, code);
      assert.equal(posted.headers['set-cookie'], undefined);
    }

    globalThis.fetch = async (url) => {
      const table = tableOf(url);
      if (table === 'q1_sessions') return postgrest(500, { code: 'XX000', message: 'secret internals' });
      return postgrest(200, leak, { 'content-range': '0-0/1' });
    };
    const down = await call(quik1, { method: 'GET', path: ['loans'], headers });
    assert.equal(down.statusCode, 502);
    assert.deepEqual(down.json(), { error: 'Database error XX000' });
    const homeDown = await call(quik1, { method: 'GET', path: ['me'], headers });
    assert.equal(homeDown.statusCode, 502);
    assert.equal(JSON.stringify(homeDown.json()).includes('ECL-LEAK'), false);
  });

  test('signed-in messages are empty when q1_messages is absent, and a reply is not stored', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    delete fake.db.q1_messages;
    const absent = await call(quik1, { method: 'GET', path: ['messages'], headers: { cookie: cookieA } });
    assert.equal(absent.statusCode, 200);
    assert.deepEqual(absent.json().messages, []);
    fake.reset();

    const cookie = await signIn(CLIENT_A, PIN_A);
    const installed = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const table = tableOf(url);
      if (table === 'q1_messages') return relationError('PGRST205', table);
      return installed(url, init);
    };
    const msgs = await call(quik1, { method: 'GET', path: ['messages'], headers: { cookie } });
    assert.equal(msgs.statusCode, 200);
    assert.deepEqual(msgs.json().messages, []);
    const loans = await call(quik1, { method: 'GET', path: ['loans'], headers: { cookie } });
    assert.equal(loans.statusCode, 200);
    assert.equal(loans.json().loans.some(l => l.ref === REF_A), true);

    const reply = await call(ledger, {
      method: 'POST', path: ['quik1-messages'],
      headers: { authorization: 'Bearer ' + STAFF },
      body: { clientId: CLIENT_A, body: REPLY }
    });
    assert.equal(reply.statusCode, 502);
    assert.equal(reply.json().error, 'Database error PGRST205');
    assert.equal(JSON.stringify(reply.json()).includes(REPLY), false);
  });

  test('login and redeem do not open a session when auth tables are missing', async () => {
    for (const code of ['PGRST205', '42P01']) {
      globalThis.fetch = async (url) => relationError(code, tableOf(url));
      const login = await call(quik1, {
        method: 'POST', path: ['login'],
        body: { accountRef: 'qb_' + 'ab'.repeat(16), pin: PIN_A }
      });
      assert.equal(login.statusCode, 401, code);
      assert.equal(login.json().error, pinNotAcceptedMessage());
      assert.equal(login.headers['set-cookie'], undefined);

      const redeemed = await call(quik1, {
        method: 'POST', path: ['invites', 'redeem'],
        body: { code: 'a'.repeat(64), pin: PIN_A, pinConfirm: PIN_A }
      });
      assert.equal(redeemed.statusCode, 503, code);
      assert.equal(redeemed.json().error, 'Quik1 access not set up yet');
      assert.equal(redeemed.headers['set-cookie'], undefined);

      const stale = mintBorrowerToken({ sid: 'qs_out', bid: 'qb_out', cid: CLIENT_A });
      const out = await call(quik1, {
        method: 'POST', path: ['logout'],
        headers: { cookie: 'q1_session=' + encodeURIComponent(stale.token) }
      });
      assert.equal(out.statusCode, 200, code);
      assert.match(String(out.headers['set-cookie']), /q1_session=/);
      assert.match(String(out.headers['set-cookie']), /Max-Age=0/);

      const revoked = await call(ledger, {
        method: 'POST', path: ['quik1-invites', 'qi_missing', 'revoke'],
        headers: { authorization: 'Bearer ' + STAFF }
      });
      assert.equal(revoked.statusCode, 503, code);
      assert.equal(revoked.json().error, 'Quik1 access not set up yet');
      assert.equal(revoked.json().ok, undefined);
    }
  });
  test('a withdrawal needs a PIN or Face ID check from the last five minutes', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const row = fake.db.q1_sessions.find(x => !x.revoked_at);
    row.created_at = new Date(Date.now() - 6 * 60 * 1000).toISOString();
    const stale = await call(quik1, {
      method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA },
      body: { amount: 100, purpose: PURPOSE }
    });
    assert.equal(stale.statusCode, 403);
    assert.equal(stale.json().code, 'confirm');
    assert.equal(fake.db.applications.length, 0);

    row.created_at = new Date().toISOString();
    const fresh = await call(quik1, {
      method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA },
      body: { amount: 100, purpose: PURPOSE }
    });
    assert.equal(fresh.statusCode, 201);
  });

  test('opening the app keeps the session alive until sign out', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const row = fake.db.q1_sessions.find(x => !x.revoked_at);
    const soon = Date.now() + 2 * 24 * 3600 * 1000;
    row.expires_at = new Date(soon).toISOString();
    const home = await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } });
    assert.equal(home.statusCode, 200);
    assert.match(String(home.headers['set-cookie']), /q1_session=/);
    assert.ok(new Date(row.expires_at).getTime() > Date.now() + 80 * 24 * 3600 * 1000);

    // Renewed once a day at most: a second open does not write again.
    const again = await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } });
    assert.equal(again.headers['set-cookie'], undefined);

    const out = await call(quik1, { method: 'POST', path: ['logout'], headers: { cookie: cookieA } });
    assert.equal(out.statusCode, 200);
    const after = await call(quik1, { method: 'GET', path: ['withdrawals'], headers: { cookie: cookieA } });
    assert.notEqual(after.statusCode, 200);
  });
  test('Ledger lists Quik1 withdrawals with the mandate, and Approve needs one', async () => {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const cookieB = await signIn(CLIENT_B, PIN_B);
    const a = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieA }, body: { amount: 100, purpose: PURPOSE } });
    assert.equal(a.statusCode, 201);
    assert.ok(cookieB);
    // Client B has no credit left to draw in this seed, so its request is placed directly.
    fake.db.applications.push({ id: 'ap_b_wd', ref: 'AP-9002', client_id: CLIENT_B, name: NAME_B, amount: 100, purpose: PURPOSE,
      source: 'quik1', status: 'new', meta: { kind: 'withdrawal' }, created_at: new Date().toISOString() });
    const b = { json: () => ({ id: 'ap_b_wd' }) };

    const anon = await call(ledger, { method: 'GET', path: ['quik1-withdrawals'] });
    assert.equal(anon.statusCode, 401);
    const list = await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(list.statusCode, 200);
    const rows = list.json().withdrawals;
    assert.equal(rows.length, 2);
    const rowA = rows.find(r => r.clientId === CLIENT_A);
    const rowB = rows.find(r => r.clientId === CLIENT_B);
    assert.equal(rowA.mandate.mandateId, 'DCPRDTESTA01');
    assert.equal(rowB.mandate, null);

    const blocked = await call(ledger, {
      method: 'POST', path: ['quik1-applications', b.json().id], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' }
    });
    assert.equal(blocked.statusCode, 409);
    assert.equal(blocked.json().code, 'no_mandate');
    const noReason = await call(ledger, {
      method: 'POST', path: ['quik1-applications', b.json().id], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'declined' }
    });
    assert.equal(noReason.statusCode, 400);
    assert.equal(noReason.json().code, 'reason');
    const declined = await call(ledger, {
      method: 'POST', path: ['quik1-applications', b.json().id], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'declined', note: 'An instalment is overdue.' }
    });
    assert.equal(declined.statusCode, 200);
    const toB = fake.db.q1_messages.filter(m => m.client_id === CLIENT_B && m.author === 'staff');
    assert.equal(toB.length, 1);
    assert.match(toB[0].body, /^Declined: R100\.00 \(AP-9002\)\. An instalment is overdue\./);
    const ok = await call(ledger, {
      method: 'POST', path: ['quik1-applications', a.json().id], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' }
    });
    assert.equal(ok.statusCode, 200);
    const toA = fake.db.q1_messages.filter(m => m.client_id === CLIENT_A && m.author === 'staff');
    assert.equal(toA.length, 1);
    assert.match(toA[0].body, /sign your loan contract QC-\d+\. Once you sign, we pay into your Example Bank account ending 1234/);
    assert.equal(toA[0].body.includes('62000001234'), false);
    // Approving again does not message the client twice.
    await call(ledger, { method: 'POST', path: ['quik1-applications', a.json().id], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' } });
    assert.equal(fake.db.q1_messages.filter(m => m.client_id === CLIENT_A && m.author === 'staff').length, 1);
  });

  test('payout account: none means no request; a change is held until staff verify it', async () => {
    const cookieB = await signIn(CLIENT_B, PIN_B);
    fake.db.loans.find(l => l.id === LOAN_B).mandate_id = 'DCPRDTESTB01';
    const none = await call(quik1, { method: 'POST', path: ['withdrawals'], headers: { cookie: cookieB }, body: { amount: 50, purpose: PURPOSE } });
    assert.equal(none.statusCode, 409);
    assert.equal(none.json().code, 'no_account');
    const bad = await call(quik1, { method: 'POST', path: ['payout-account'], headers: { cookie: cookieB }, body: { bank: 'Capitec', accountNo: '12', accountType: 'savings', holder: NAME_B } });
    assert.equal(bad.statusCode, 400);
    const anon = await call(quik1, { method: 'POST', path: ['payout-account'], body: { bank: 'Capitec', accountNo: '1234567890', accountType: 'savings', holder: NAME_B } });
    assert.equal(anon.statusCode, 401);
    const added = await call(quik1, { method: 'POST', path: ['payout-account'], headers: { cookie: cookieB }, body: { bank: 'Capitec', accountNo: '1234567890', accountType: 'savings', holder: NAME_B } });
    assert.equal(added.statusCode, 201);
    assert.deepEqual(added.json(), { status: 'pending', bank: 'Capitec', last4: '7890' });
    assert.equal(fake.db.q1_payout_changes[0].branch_code, '470010');
    assert.equal(fake.db.clients.find(c => c.id === CLIENT_B).account_no, undefined, 'clients untouched until verified');
    const again = await call(quik1, { method: 'POST', path: ['payout-account'], headers: { cookie: cookieB }, body: { bank: 'FNB', accountNo: '62000009999', accountType: 'cheque', holder: NAME_B } });
    assert.equal(again.statusCode, 409);
    const book = await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieB } });
    assert.equal(book.statusCode, 200);
    assert.deepEqual(book.json().payout.pending, { bank: 'Capitec', last4: '7890' });
    fake.db.applications.push({ id: 'ap_b_wd2', ref: 'AP-9003', client_id: CLIENT_B, name: NAME_B, amount: 50, purpose: PURPOSE,
      source: 'quik1', status: 'new', meta: { kind: 'withdrawal' }, created_at: new Date().toISOString() });
    const held = await call(ledger, { method: 'POST', path: ['quik1-applications', 'ap_b_wd2'], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' } });
    assert.equal(held.statusCode, 409);
    assert.equal(held.json().code, 'payout_unverified');
    const list = await call(ledger, { method: 'GET', path: ['quik1-payout-changes'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(list.json().changes.length, 1);
    const anonList = await call(ledger, { method: 'GET', path: ['quik1-payout-changes'] });
    assert.equal(anonList.statusCode, 401);
    const v = await call(ledger, { method: 'POST', path: ['quik1-payout-changes', list.json().changes[0].id], headers: { authorization: 'Bearer ' + STAFF }, body: { action: 'verify' } });
    assert.equal(v.statusCode, 200);
    assert.equal(fake.db.clients.find(c => c.id === CLIENT_B).account_no, '1234567890');
    const paid = await call(ledger, { method: 'POST', path: ['quik1-applications', 'ap_b_wd2'], headers: { authorization: 'Bearer ' + STAFF }, body: { status: 'approved' } });
    assert.equal(paid.statusCode, 200);
    const last = fake.db.q1_messages.filter(m => m.client_id === CLIENT_B && m.author === 'staff').pop();
    assert.match(last.body, /Capitec account ending 7890/);
    // A second decision on the same request changes nothing.
    const twice = await call(ledger, { method: 'POST', path: ['quik1-payout-changes', list.json().changes[0].id], headers: { authorization: 'Bearer ' + STAFF }, body: { action: 'reject', note: 'late' } });
    assert.equal(twice.statusCode, 409);
    assert.equal(fake.db.clients.find(c => c.id === CLIENT_B).account_no, '1234567890');
    // The approved row keeps the account recorded at approval, even after another change.
    fake.db.clients.find(c => c.id === CLIENT_B).account_no = '99990000';
    const rows = (await call(ledger, { method: 'GET', path: ['quik1-withdrawals'], headers: { authorization: 'Bearer ' + STAFF } })).json().withdrawals;
    const paidRow = rows.find(r => r.id === 'ap_b_wd2');
    assert.equal(paidRow.payout.last4, '7890');
    assert.equal(paidRow.payout.recorded, true);
  });
});

test('the Withdrawals screen is served as a page with no data in it', async () => {
  const page = await call(ledger, { method: 'GET', path: ['withdrawals'] });
  assert.equal(page.statusCode, 200);
  assert.match(String(page.headers['content-type']), /text\/html/);
  assert.match(page.body, /quik1-withdrawals/);
  assert.equal(page.body.includes(NAME_A), false);
});

test('the Quik1 hub is served at /quik1 with its floating menu and no data in it', async () => {
  const page = await call(ledger, { method: 'GET', path: ['quik1'] });
  assert.equal(page.statusCode, 200);
  assert.match(String(page.headers['content-type']), /text\/html/);
  for (const s of ['overview', 'access', 'withdrawals', 'payout', 'limits', 'activity']) assert.match(page.body, new RegExp('data-s="' + s + '"'));
  for (const r of ['quik1-clients', 'quik1-rules', 'quik1-activity', 'quik1-withdrawals']) assert.match(page.body, new RegExp(r));
  assert.equal(page.body.includes(NAME_A), false);
  assert.equal(page.headers['cache-control'], 'no-store');
});

test('an admin sets a client Quik1 limit; the app and Ledger use it, and clearing it goes back to earned', async () => {
  publicLimiter.reset(); authLimiter.reset(); fake.reset(); process.env.QUIK1_BORROWER_PIN = '1';
  const undo = install(fake, URL);
  try {
    const cookieA = await signIn(CLIENT_A, PIN_A);
    const before = (await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } })).json().account;
    const list = await call(ledger, { method: 'GET', path: ['quik1-limits'], headers: { authorization: 'Bearer ' + STAFF } });
    assert.equal(list.statusCode, 200);
    const rowA = list.json().clients.find(c => c.clientId === CLIENT_A);
    assert.equal(rowA.limitSet, null);
    assert.equal(rowA.limit, before.credit_limit);

    const bad = await call(ledger, { method: 'POST', path: ['quik1-limits'], headers: { authorization: 'Bearer ' + STAFF }, body: { clientId: CLIENT_A, limit: -5 } });
    assert.equal(bad.statusCode, 400);
    const set = await call(ledger, { method: 'POST', path: ['quik1-limits'], headers: { authorization: 'Bearer ' + STAFF }, body: { clientId: CLIENT_A, limit: 5000 } });
    assert.equal(set.statusCode, 200);
    assert.equal(fake.db.clients.find(c => c.id === CLIENT_A).quik1_limit, 5000);
    const after = (await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } })).json().account;
    assert.equal(after.credit_limit, 5000);
    assert.ok(after.available > before.available);

    const cleared = await call(ledger, { method: 'POST', path: ['quik1-limits'], headers: { authorization: 'Bearer ' + STAFF }, body: { clientId: CLIENT_A, limit: '' } });
    assert.equal(cleared.statusCode, 200);
    const back = (await call(quik1, { method: 'GET', path: ['me'], headers: { cookie: cookieA } })).json().account;
    assert.equal(back.credit_limit, before.credit_limit);
  } finally { undo(); }
});
