// The Quik1 revolving-credit rules. Loan shapes are copied from the live book
// (amounts, fees, schedules) with made-up ids and refs. No client data.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accountFromLoans, availabilityFromLoans, loanPosition, remainingSchedule, earnedLimit, todaySA,
  statementsFromLoans, STARTER_LIMIT
} from '../../api/_lib/quik1-book.js';

const TODAY = '2026-12-03';

// R20,000 over six debits. Each debit is R4,666 to the loan plus a R104.23
// collection fee. Three are collected.
const sixHalfway = {
  id: 'l_six', ref: 'T-SIX', principal: 20000, status: 'issued', deleted_at: null,
  instalment_amount: 4770.23, collection_fee: 104.23, instalments_paid: 3, issued_on: '2026-09-25',
  schedule: ['2026-09-25', '2026-10-23', '2026-11-25', '2026-12-24', '2027-01-25', '2027-02-25'],
  paid_dates: ['2026-09-25', '2026-10-23', '2026-11-25']
};
const settled = (principal, id = 'l_done') => ({
  id, ref: 'T-DONE-' + principal, principal, status: 'paid', deleted_at: null,
  instalment_amount: principal * 1.35, schedule: ['2026-05-25'], paid_dates: ['2026-05-25'], instalments_paid: 1
});
// A first loan: R2,000, one debit of R2,700 plus a R60.31 fee, not yet due.
const firstLoan = {
  id: 'l_first', ref: 'T-FIRST', principal: 2000, status: 'issued', deleted_at: null,
  instalment_amount: 2760.31, collection_fee: 60.31, instalments_paid: 0,
  schedule: ['2026-12-14'], paid_dates: []
};

describe('quik1 book', () => {
  test('owed follows the Ledger: instalments left times the instalment without the fee', () => {
    const pos = loanPosition(sixHalfway, TODAY);
    assert.equal(pos.instalments_total, 6);
    assert.equal(pos.instalments_left, 3);
    assert.equal(pos.owed, 13998);
    assert.equal(pos.to_debit, 14310.69);
    assert.equal(pos.principal_outstanding, 10000);
    assert.equal(pos.due, '2026-12-24');
    assert.equal(pos.past_due, false);
  });

  test('a half-collected loan frees half its principal against the earned limit', () => {
    const acct = accountFromLoans([settled(20000), sixHalfway], { today: TODAY });
    assert.equal(acct.credit_limit, 20000);
    assert.equal(acct.outstanding_principal, 10000);
    assert.equal(acct.available, 10000);
    assert.equal(acct.owed, 13998);
    assert.equal(acct.next_due, '2026-12-24');
    assert.equal(acct.next_debit, 4770.23);
    assert.equal(acct.locked, false);
    const view = acct.loans.find(l => l.ref === 'T-SIX');
    assert.deepEqual(view.schedule, ['2026-12-24', '2027-01-25', '2027-02-25']);
    assert.equal(view.due_date, '2026-12-24');
    assert.equal(view.owed, 13998);
  });

  test('each collection lowers owed and raises available', () => {
    const steps = [];
    for (let paid = 0; paid <= 6; paid += 1) {
      const loan = { ...sixHalfway, instalments_paid: paid, paid_dates: sixHalfway.schedule.slice(0, paid) };
      const acct = accountFromLoans([settled(20000), loan], { today: '2026-09-01' });
      steps.push([acct.owed, acct.available]);
    }
    assert.deepEqual(steps, [
      [27996, 0], [23330, 3300], [18664, 6600], [13998, 10000], [9332, 13300], [4666, 16600], [0, 20000]
    ]);
  });

  test('a client with nothing repaid has the starter limit and no credit to draw', () => {
    const acct = accountFromLoans([firstLoan], { today: TODAY });
    assert.equal(acct.credit_limit, STARTER_LIMIT);
    assert.equal(acct.owed, 2700);
    assert.equal(acct.outstanding_principal, 2000);
    assert.equal(acct.available, 0);
    assert.equal(acct.next_debit, 2760.31);
    assert.equal(accountFromLoans([], { today: TODAY }).credit_limit, STARTER_LIMIT);
    assert.equal(accountFromLoans([], { today: TODAY }).available, STARTER_LIMIT);
  });

  test('the earned limit is the largest principal fully repaid', () => {
    assert.equal(earnedLimit([settled(5000, 'a'), settled(12000, 'b'), { ...firstLoan, principal: 30000 }]), 12000);
    assert.equal(earnedLimit([{ ...settled(9000), status: 'written_off' }]), STARTER_LIMIT);
    assert.equal(earnedLimit([{ ...settled(9000), deleted_at: '2026-01-01' }]), STARTER_LIMIT);
    assert.equal(earnedLimit([{ ...settled(7000), status: 'settled_early' }]), 7000);
  });

  test('a staff limit replaces the earned limit', () => {
    const acct = accountFromLoans([settled(20000), sixHalfway], { today: TODAY, limit: 12000 });
    assert.equal(acct.credit_limit, 12000);
    assert.equal(acct.available, 2000);
    assert.equal(accountFromLoans([settled(20000)], { today: TODAY, limit: 0 }).available, 0);
    assert.equal(accountFromLoans([settled(20000)], { today: TODAY, limit: 'x' }).credit_limit, 20000);
  });

  test('two loans debited on the same day add up to one next debit', () => {
    const a = { ...firstLoan, id: 'l_a', ref: 'T-A', schedule: ['2026-12-24'], principal: 3000, instalment_amount: 4140.48, collection_fee: 90.48 };
    const b = { ...firstLoan, id: 'l_b', ref: 'T-B', schedule: ['2026-12-24', '2027-01-24'], principal: 2000, instalment_amount: 1380.16, collection_fee: 30.16 };
    const acct = accountFromLoans([a, b], { today: TODAY });
    assert.equal(acct.next_due, '2026-12-24');
    assert.equal(acct.next_debit, 5520.64);
    assert.equal(acct.owed, 4050 + 2700);
    assert.equal(acct.to_debit, 6900.8);
  });

  test('an unpaid date in the past locks drawing until it is collected', () => {
    const late = { ...sixHalfway, instalments_paid: 2, paid_dates: ['2026-09-25', '2026-10-23'] };
    const acct = accountFromLoans([settled(20000), late], { today: TODAY });
    assert.equal(acct.locked, true);
    assert.equal(acct.lock_reason, 'payment_due');
    assert.equal(acct.available, 0);
    assert.equal(acct.next_due, '2026-11-25');
    assert.equal(acct.loans.find(l => l.ref === 'T-SIX').past_due, true);
    // The debit day itself is not late.
    const onDay = accountFromLoans([settled(20000), sixHalfway], { today: '2026-12-24' });
    assert.equal(onDay.locked, false);
    const dayAfter = accountFromLoans([settled(20000), sixHalfway], { today: '2026-12-25' });
    assert.equal(dayAfter.locked, true);
  });

  test('an overdue or written-off loan locks drawing', () => {
    for (const status of ['overdue', 'written_off']) {
      const acct = accountFromLoans([settled(20000), { ...firstLoan, status, schedule: ['2099-01-01'] }], { today: TODAY });
      assert.equal(acct.locked, true, status);
      assert.equal(acct.lock_reason, 'arrears', status);
      assert.equal(acct.available, 0, status);
    }
  });

  test('available is rounded down to the draw step', () => {
    const odd = { ...firstLoan, principal: 3400, instalment_amount: 3475.95, collection_fee: 75.95, instalments_paid: 1,
      schedule: ['2026-11-25', '2026-12-24'], paid_dates: ['2026-11-25'] };
    const acct = accountFromLoans([settled(5050), odd], { today: TODAY });
    assert.equal(acct.outstanding_principal, 1700);
    assert.equal(acct.available, 3300);
  });

  test('a loan with every date collected owes nothing, even before staff close it', () => {
    const done = { ...firstLoan, instalments_paid: 1, paid_dates: ['2026-12-14'] };
    const pos = loanPosition(done, '2026-12-20');
    assert.equal(pos.owed, 0);
    assert.equal(pos.principal_outstanding, 0);
    assert.equal(pos.past_due, false);
  });

  test('a late payment clears the earliest instalment, whatever day it came in', () => {
    // September's instalment paid late, on October's debit day: September is the one cleared.
    const late = { ...sixHalfway, instalments_paid: 1, paid_dates: ['2026-10-23'] };
    assert.deepEqual(remainingSchedule(late).slice(0, 2), ['2026-10-23', '2026-11-25']);
    assert.equal(loanPosition(late, '2026-10-23').past_due, false);
    // A payment day that is on no schedule date still clears one instalment.
    const offDay = { ...sixHalfway, instalments_paid: 2, paid_dates: ['2026-09-30', '2026-10-28'] };
    assert.deepEqual(remainingSchedule(offDay)[0], '2026-11-25');
    // The count decides, not how many payment days are listed.
    const counted = { ...sixHalfway, instalments_paid: 3, paid_dates: ['2026-10-23'] };
    assert.deepEqual(remainingSchedule(counted), ['2026-12-24', '2027-01-25', '2027-02-25']);
    // A count above the schedule cannot go below zero dates.
    assert.deepEqual(remainingSchedule({ schedule: ['2026-01-15'], instalments_paid: 4 }), []);
  });

  test('settled and deleted loans add nothing, and settled loans keep their dates for the record', () => {
    const acct = accountFromLoans([settled(8000), { ...sixHalfway, deleted_at: '2026-10-01' }], { today: TODAY });
    assert.equal(acct.owed, 0);
    assert.equal(acct.outstanding_principal, 0);
    assert.equal(acct.available, 8000);
    assert.equal(acct.next_due, null);
    assert.equal(acct.loans.length, 1);
    assert.equal(acct.loans[0].status, 'settled');
    assert.deepEqual(acct.loans[0].schedule, ['2026-05-25']);
    assert.equal(acct.loans[0].due_date, null);
  });

  test('the rules read the rows and never change them', () => {
    const rows = [settled(20000), structuredClone(sixHalfway), structuredClone(firstLoan)];
    const before = JSON.stringify(rows);
    accountFromLoans(rows, { today: TODAY });
    statementsFromLoans(rows);
    assert.equal(JSON.stringify(rows), before);
  });

  test('statements list only the dates still to be collected as due', () => {
    const lines = statementsFromLoans([sixHalfway])[0].lines;
    assert.deepEqual(lines.filter(l => l.kind === 'due').map(l => l.date), ['2026-12-24', '2027-01-25', '2027-02-25']);
  });

  test('today is the South African calendar day', () => {
    assert.equal(todaySA(new Date('2026-12-02T21:59:00Z')), '2026-12-02');
    assert.equal(todaySA(new Date('2026-12-02T22:00:00Z')), '2026-12-03');
  });
});

describe('counts-and-money summary for the availability routes', () => {
  test('matches the borrower account and carries no loan detail', () => {
    const loans = [settled(20000), sixHalfway];
    const account = accountFromLoans(loans, { today: TODAY });
    const summary = availabilityFromLoans(loans, { today: TODAY });
    assert.deepEqual(summary, {
      credit_limit: 20000, outstanding_principal: 10000, owed: 13998, available: 10000,
      locked: false, lock_reason: null, open_loans: 1, next_due: '2026-12-24'
    });
    assert.equal(summary.available, account.available);
    assert.equal('loans' in summary, false);
  });

  test('no loans gives the starter limit, nothing owed, nothing due', () => {
    assert.deepEqual(availabilityFromLoans([], { today: TODAY }), {
      credit_limit: STARTER_LIMIT, outstanding_principal: 0, owed: 0, available: STARTER_LIMIT,
      locked: false, lock_reason: null, open_loans: 0, next_due: null
    });
  });
});
