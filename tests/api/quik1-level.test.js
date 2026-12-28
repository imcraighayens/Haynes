// New clients start at R1,000 and move up one level at a time. The app shows a
// count of repaid loans, never the charges behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accountFromLoans, levelFromLoans, isNewClient, STARTER_LIMIT } from '../../api/_lib/quik1-book.js';

const TODAY = '2027-06-01';
const paid = (principal, day, over = {}) => ({
  id: 'l' + day, principal, return_rate_pct: 35, instalment_amount: principal * 1.35 + 30, collection_fee: 30,
  schedule: [day], instalments_paid: 1, status: 'paid', issued_on: day, ...over
});

test('a client with a loan before the start date keeps the old rule', () => {
  const old = [paid(8000, '2026-09-01')];
  assert.equal(isNewClient(old), false);
  assert.equal(levelFromLoans(old, null, TODAY), null);
  assert.equal(accountFromLoans(old, { today: TODAY }).credit_limit, 8000);
  assert.equal(accountFromLoans(old, { today: TODAY }).level, null);
  // No issue date yet: the day the row was made decides.
  assert.equal(isNewClient([{ created_at: '2026-12-27T21:59:00Z' }]), false);
  assert.equal(isNewClient([{ created_at: '2026-12-27T22:01:00Z' }]), true);
});

test('a new client starts at R1,000 and three repaid loans earn the ask', () => {
  const l = [];
  assert.deepEqual(levelFromLoans(l, null, TODAY), { now: 1000, next: 2000, done: 0, of: 3, pct: 0, held: false, ready: false });
  l.push(paid(1000, '2027-01-25'));
  assert.deepEqual(levelFromLoans(l, null, TODAY), { now: 1000, next: 2000, done: 1, of: 3, pct: 35, held: false, ready: false });
  l.push(paid(1000, '2027-02-25'));
  assert.equal(levelFromLoans(l, null, TODAY).done, 2);
  l.push(paid(1000, '2027-03-25'));
  const v = levelFromLoans(l, null, TODAY);
  assert.equal(v.done + ' of ' + v.of, '3 of 3');
  assert.equal(v.ready, true);
  // Ready to ask is not a raise: the limit stays until an admin moves it.
  assert.equal(accountFromLoans(l, { today: TODAY }).credit_limit, STARTER_LIMIT);
});

test('a bigger settled loan does not lift a new client past the level', () => {
  assert.equal(accountFromLoans([paid(3000, '2027-01-25')], { today: TODAY }).credit_limit, STARTER_LIMIT);
});

test('the count restarts at the next level and stops at R5,000', () => {
  const l = ['01', '02', '03'].map(m => paid(1000, '2027-' + m + '-25'));
  const v = levelFromLoans(l, 2000, TODAY);
  assert.equal(v.next, 3000);
  assert.equal(v.ready, false);
  assert.equal(v.done, 1); // the last loan carried R50 over
  assert.equal(v.of, 4);
  assert.equal(levelFromLoans(l, 5000, TODAY).next, null);
});

test('an open or late loan never counts, and a late one holds the ask', () => {
  const three = ['01', '02', '03'].map(m => paid(1000, '2027-' + m + '-25'));
  const open = { ...paid(1000, '2027-06-25'), status: 'active', instalments_paid: 0 };
  assert.equal(levelFromLoans([open], null, TODAY).done, 0);
  assert.equal(levelFromLoans([...three, open], null, TODAY).ready, true);
  const late = { ...open, schedule: ['2027-05-25'] };
  assert.equal(levelFromLoans([...three, late], null, TODAY).ready, false);
  assert.equal(levelFromLoans([...three, late], null, TODAY).held, true);
  assert.equal(levelFromLoans([...three, { ...open, status: 'written_off' }], null, TODAY).held, true);
});

test('what the phone gets has no charge figures', () => {
  const acct = accountFromLoans([paid(1000, '2027-01-25')], { today: TODAY });
  assert.deepEqual(Object.keys(acct.level).sort(), ['done', 'held', 'next', 'now', 'of', 'pct', 'ready']);
  assert.equal(JSON.stringify(acct).includes('return_rate'), false);
});
