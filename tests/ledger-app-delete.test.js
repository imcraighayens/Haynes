// Ledger: a named admin deletes a TEST application with the manager code. Real applications
// stay on record as declined; approved and issued ones can never be deleted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakePostgrest, install } from '../tools/fake-postgrest.js';

const BASE = 'http://fake-app-delete.local';
process.env.SUPABASE_URL = BASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.LEDGER_MANAGER_PIN = '482913';

const { deleteTestApplication, deleteCodeLimiter } = await import('../api/_lib/app-delete.js');
const admin = { staffUser: { email: 'admin@example.com', displayName: 'Admin A', role: 'admin' } };
const seed = () => ({
  applications: [
    { id: 'a1', ref: 'AP-1', name: 'Test Person', status: 'new', loan_id: null, amount: 500, meta: { src: 'web' } },
    { id: 'a2', ref: 'AP-2', name: 'Real Client', status: 'approved', loan_id: null, amount: 900, meta: {} },
    { id: 'a3', ref: 'AP-3', name: 'Loan Client', status: 'declined', loan_id: 'l9', amount: 900, meta: {} }
  ],
  audit_log: []
});
async function run(req, body, db = seed()) {
  deleteCodeLimiter.reset();
  const fake = createFakePostgrest(db); const restore = install(fake, BASE);
  try { return { out: await deleteTestApplication(req, body), db: fake.db }; }
  catch (e) { return { err: e, db: fake.db }; }
  finally { restore(); }
}
const good = { id: 'a1', code: '482913', reason: 'Internal test entry', isTest: true };

test('an admin with the right code deletes a test application; the row and a log entry stay', async () => {
  const { out, db } = await run(admin, good);
  assert.deepEqual(out, { deleted: true, id: 'a1', ref: 'AP-1' });
  const row = db.applications.find(a => a.id === 'a1');
  assert.equal(row.status, 'deleted');
  assert.equal(row.meta.src, 'web');
  assert.equal(row.meta.deleted.was, 'new');
  assert.equal(row.meta.deleted.by, 'Admin A');
  assert.equal(row.meta.deleted.reason, 'Internal test entry');
  assert.equal(db.audit_log.length, 1);
  assert.equal(db.audit_log[0].type, 'APPLICATION DELETED');
  assert.equal(db.audit_log[0].ref, 'AP-1');
  assert.equal(JSON.stringify(db.audit_log).includes('482913'), false);
});

test('a wrong code, a missing reason or no test tick changes nothing', async () => {
  for (const body of [{ ...good, code: '000000' }, { ...good, code: '' }, { ...good, reason: 'x' }, { ...good, isTest: false }]) {
    const { err, db } = await run(admin, body);
    assert.ok(err && [400, 401].includes(err.status), JSON.stringify(body));
    assert.equal(db.applications.find(a => a.id === 'a1').status, 'new');
    assert.equal(db.audit_log.length, 0);
  }
});

test('only a named admin: a manager, an agent and the machine key are refused before the code is read', async () => {
  for (const req of [{ staffUser: { email: 'm@example.com', role: 'manager' } }, { staffUser: { email: 'a@example.com', role: 'agent' } }, {}]) {
    const { err, db } = await run(req, good);
    assert.equal(err.status, 403);
    assert.equal(db.applications.find(a => a.id === 'a1').status, 'new');
  }
});

test('an approved application, or one that became a loan, can never be deleted', async () => {
  for (const id of ['a2', 'a3']) {
    const { err, db } = await run(admin, { ...good, id });
    assert.equal(err.status, 409);
    assert.notEqual(db.applications.find(a => a.id === id).status, 'deleted');
  }
});

test('five wrong codes lock the admin out for 15 minutes', async () => {
  deleteCodeLimiter.reset();
  const fake = createFakePostgrest(seed()); const restore = install(fake, BASE);
  try {
    for (let i = 0; i < 5; i++) await assert.rejects(deleteTestApplication(admin, { ...good, code: 'nope' }), e => e.status === 401);
    await assert.rejects(deleteTestApplication(admin, good), e => e.status === 429);
  } finally { restore(); deleteCodeLimiter.reset(); }
});

test('without a code set on the server the delete is refused', async () => {
  const keep = process.env.LEDGER_MANAGER_PIN; delete process.env.LEDGER_MANAGER_PIN;
  try { const { err, db } = await run(admin, good); assert.equal(err.status, 503); assert.equal(db.applications.find(a => a.id === 'a1').status, 'new'); }
  finally { process.env.LEDGER_MANAGER_PIN = keep; }
});

test('a deleted application is hidden from the staff inbox and from the client, and cannot be decided', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../api/_lib/borrower-book.js', import.meta.url), 'utf8');
  assert.match(src, /isInboxSource\(row\.source\) && row\.status !== 'deleted'/);
  assert.match(src, /row\.client_id === clientId && row\.status !== 'deleted'/);
  assert.match(src, /if \(!existing \|\| existing\.status === 'deleted'\) throw new HttpError\(404/);
});
