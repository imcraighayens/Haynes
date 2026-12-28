// Quik1 view of one Ledger client's loans. This file is the only place the
// revolving-credit figures are worked out. It reads loan rows and returns
// numbers. It never writes.
//
// The rules:
//   - schedule holds every instalment date, as the Ledger schema states.
//     A date is collected when it is in paid_dates. If instalments_paid is
//     higher than the dates matched, the earliest unmatched dates are counted
//     as collected up to that number. No date is invented.
//   - Owed follows the Ledger: instalments left x (instalment - collection fee).
//     The rate column is never used.
//   - Principal comes back in equal parts, one part per collected instalment.
//   - The limit is the largest principal the client has fully repaid, and
//     STARTER_LIMIT until one loan is settled. Staff can pass an override.
//   - A new client (no loan before LEVEL_START) starts at STARTER_LIMIT and only
//     moves up when an admin raises the level after an affordability check. See
//     levelFromLoans.
//   - Available is limit - principal still out, rounded down to DRAW_STEP.
//     It is 0 while any instalment date has passed unpaid, or a loan is
//     overdue or written off.
import { loanStatusToDb } from './validate.js';

const SETTLED = new Set(['paid', 'settled_early']);
const BLOCKING = new Set(['overdue', 'written_off']);

export const STARTER_LIMIT = 1000;
export const DRAW_STEP = 100;
export const LEVEL_START = '2026-12-28';
export const LEVEL_STEP = 1000;
export const LEVEL_MAX = 5000;
const DEFAULT_RATE = 35;

export function roundMoney(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return 0;
  return Math.round(x * 100) / 100;
}

export function isSettledStatus(status) {
  return SETTLED.has(loanStatusToDb(status) || '');
}

// The date in South Africa, as YYYY-MM-DD. Debit dates are SA calendar days.
export function todaySA(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(now);
}

function positive(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
}

function principalOf(loan) {
  return positive(loan && loan.principal);
}

function instalmentOf(loan) {
  return positive(loan && loan.instalment_amount);
}

// The part of one instalment that the Ledger counts as owed. The collection
// fee is charged with each debit but is not part of the loan balance.
function netInstalmentOf(loan) {
  const gross = instalmentOf(loan);
  const fee = positive(loan && loan.collection_fee);
  return fee < gross ? roundMoney(gross - fee) : gross;
}

function isoDate(v) {
  const s = String(v || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function dateList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(isoDate).filter(Boolean);
}

function scheduleDates(loan) {
  return dateList(loan && loan.schedule).sort();
}

function paidDatesOf(loan) {
  return dateList(loan && loan.paid_dates);
}

// The instalment dates still to be collected, earliest first. The Ledger
// stores every date in schedule and uses instalments_paid as the index of the
// next one due, so instalments leave in date order. paid_dates is the day each
// payment came in, which can be late and can fall on a later instalment's
// date, so it is never matched against the schedule. An empty list stays empty.
export function remainingSchedule(loan) {
  const dates = scheduleDates(loan);
  const counted = Math.min(dates.length, Math.max(0, parseInt(loan && loan.instalments_paid, 10) || 0));
  return dates.slice(counted);
}

// One loan, worked out. `today` is an SA date string.
export function loanPosition(loan, today = todaySA()) {
  const principal = principalOf(loan);
  const status = loanStatusToDb(loan && loan.status) || '';
  const settled = SETTLED.has(status);
  const instalment = instalmentOf(loan);
  const net = netInstalmentOf(loan);
  const total = scheduleDates(loan).length;
  const dates = settled ? [] : remainingSchedule(loan);
  const left = dates.length;

  let owed = 0;
  let toDebit = 0;
  let principalOut = 0;
  if (!settled) {
    if (total === 0) {
      // No dates on file for an open loan. The principal is the only figure
      // that can be stated, so it stays fully out until staff fix the record.
      owed = principal;
      toDebit = principal;
      principalOut = principal;
    } else if (left > 0) {
      owed = roundMoney(left * (net || principal / total));
      toDebit = roundMoney(left * (instalment || principal / total));
      principalOut = roundMoney(principal * left / total);
    }
    // Every date marked paid: nothing is left, even before staff close the loan.
  }

  return {
    principal,
    settled,
    blocking: !settled && BLOCKING.has(status),
    instalment,
    instalments_total: total,
    instalments_left: left,
    dates,
    due: dates[0] || '',
    // A loan waiting for pay-out holds its credit but cannot be late: nothing was paid out yet.
    past_due: !settled && status !== 'awaiting_payout' && dates.some(d => d < today),
    owed,
    to_debit: toDebit,
    principal_outstanding: principalOut
  };
}

// Status lines only. A "marked paid" row is a ledger flag, not a collection.
export function statementsFromLoans(loans) {
  const rows = (Array.isArray(loans) ? loans : []).filter(l => l && !l.deleted_at);
  return rows.map(loan => {
    const principal = principalOf(loan);
    const instalment = instalmentOf(loan);
    const lines = [];
    const issued = isoDate(loan.issued_on);
    if (issued) lines.push({ date: issued, label: 'Loan recorded', kind: 'status', amount: principal });
    for (const date of remainingSchedule(loan)) {
      lines.push({ date, label: 'Instalment due', kind: 'due', amount: instalment || principal });
    }
    for (const date of paidDatesOf(loan)) {
      lines.push({ date, label: 'Marked paid on the ledger', kind: 'status', amount: 0 });
    }
    return {
      ref: loan.ref || '',
      status: isSettledStatus(loan.status) ? 'settled' : 'open',
      lines
    };
  });
}

export function emptyAccount() {
  return {
    credit_limit: 0,
    outstanding_principal: 0,
    available: 0,
    next_due: null,
    next_debit: 0,
    owed: 0,
    to_debit: 0,
    locked: false,
    lock_reason: null,
    level: null,
    loans: []
  };
}

// The limit a client has earned: the largest principal on a settled loan.
export function earnedLimit(loans) {
  let best = 0;
  for (const loan of Array.isArray(loans) ? loans : []) {
    if (!loan || loan.deleted_at || !isSettledStatus(loan.status)) continue;
    const p = principalOf(loan);
    if (p > best) best = p;
  }
  return roundMoney(Math.max(STARTER_LIMIT, best));
}

// A new client took their first loan on or after LEVEL_START, or has none yet.
export function isNewClient(loans) {
  return !(Array.isArray(loans) ? loans : []).some(l => {
    if (!l || l.deleted_at) return false;
    const day = isoDate(l.issued_on) || (l.created_at ? todaySA(new Date(l.created_at)) : '');
    return !day || day < LEVEL_START; // a loan with no date at all is an old record
  });
}

// Where a new client is on the way to the next level, or null for an existing
// client. The same sums as ledger_client_level in the database: only charges on
// fully repaid loans count, and the count restarts at each level. The figures
// that leave here are loan counts, never the charges themselves.
export function levelFromLoans(loans, limit, today = todaySA()) {
  const rows = (Array.isArray(loans) ? loans : []).filter(l => l && !l.deleted_at);
  if (!isNewClient(rows)) return null;
  const set = limit != null && limit !== '' ? Number(limit) : NaN;
  const now = Number.isFinite(set) && set >= 0 ? roundMoney(set) : STARTER_LIMIT;
  if (now >= LEVEL_MAX) return { now, next: null, done: 0, of: 0, pct: 100, held: false, ready: false };
  const next = now < LEVEL_STEP ? LEVEL_STEP : (Math.floor(now / LEVEL_STEP) + 1) * LEVEL_STEP;
  let base = 0;
  for (let k = LEVEL_STEP; k < now; k += LEVEL_STEP) base += k;
  let total = 0, done = 0;
  const settled = rows.filter(l => isSettledStatus(l.status))
    .sort((a, b) => String(a.issued_on || a.created_at || '').localeCompare(String(b.issued_on || b.created_at || '')));
  for (const l of settled) {
    const rate = Number(l.return_rate_pct) || DEFAULT_RATE;
    const paid = Math.max(0, parseInt(l.instalments_paid, 10) || 0) * ((Number(l.instalment_amount) || 0) - (Number(l.collection_fee) || 0));
    total += paid * (1 - 1 / (1 + rate / 100));
    if (roundMoney(total) > base) done += 1;
  }
  const got = Math.max(0, Math.min(now, roundMoney(total) - base));
  const earned = got >= now;
  const held = rows.some(l => {
    if (loanStatusToDb(l.status) === 'written_off') return true;
    const pos = loanPosition(l, today);
    return pos.blocking || pos.past_due;
  });
  const left = earned ? 0 : Math.max(1, Math.ceil((now - got) / (Math.max(now, 1) * DEFAULT_RATE / 100) - 0.001));
  return { now, next, done, of: done + left, pct: now ? Math.floor(got / now * 100) : 0, held, ready: earned && now > 0 && !held };
}

// opts.today: SA date string, for tests and reports. opts.limit: a limit staff
// set for this client; it replaces the earned limit when it is a number >= 0.
export function accountFromLoans(loans, opts = {}) {
  const rows = (Array.isArray(loans) ? loans : []).filter(l => l && !l.deleted_at);
  const today = isoDate(opts.today) || todaySA();
  const override = Number(opts.limit);
  const credit = opts.limit != null && opts.limit !== '' && Number.isFinite(override) && override >= 0
    ? roundMoney(override)
    : isNewClient(rows) ? STARTER_LIMIT : earnedLimit(rows);
  const level = levelFromLoans(rows, opts.limit, today);

  let outstanding = 0;
  let owed = 0;
  let toDebit = 0;
  let nextDue = '';
  let lockReason = null;
  const view = [];
  const positions = [];

  for (const loan of rows) {
    const pos = loanPosition(loan, today);
    positions.push(pos);
    outstanding = roundMoney(outstanding + pos.principal_outstanding);
    owed = roundMoney(owed + pos.owed);
    toDebit = roundMoney(toDebit + pos.to_debit);
    if (!pos.settled && pos.due && (!nextDue || pos.due < nextDue)) nextDue = pos.due;
    if (pos.blocking) lockReason = 'arrears';
    else if (pos.past_due && !lockReason) lockReason = 'payment_due';
    view.push({
      id: String(loan.id || ''),
      ref: loan.ref || '',
      principal: pos.principal,
      status: pos.settled ? 'settled' : 'open',
      taken_at: isoDate(loan.issued_on) || null,
      due_date: pos.due || null,
      outstanding_principal: pos.principal_outstanding,
      purpose: String(loan.purpose || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120),
      instalment: pos.instalment,
      schedule: pos.settled ? scheduleDates(loan) : pos.dates,
      instalments_paid: Math.max(0, parseInt(loan.instalments_paid, 10) || 0),
      paid_dates: paidDatesOf(loan),
      owed: pos.owed,
      to_debit: pos.to_debit,
      instalments_total: pos.instalments_total,
      instalments_left: pos.instalments_left,
      past_due: pos.past_due
    });
  }

  // Every loan with a debit on the next date is collected that day, so the
  // next debit is their instalments added together.
  let nextDebit = 0;
  if (nextDue) {
    for (const pos of positions) {
      if (pos.settled) continue;
      const hits = pos.dates.filter(d => d === nextDue).length;
      if (hits) nextDebit = roundMoney(nextDebit + hits * (pos.instalment || pos.principal_outstanding));
    }
  }

  const headroom = Math.max(0, credit - outstanding);
  const available = lockReason ? 0 : Math.floor((headroom + 0.001) / DRAW_STEP) * DRAW_STEP;

  return {
    credit_limit: credit,
    outstanding_principal: outstanding,
    available: roundMoney(available),
    next_due: nextDue || null,
    next_debit: nextDue ? nextDebit : 0,
    owed,
    to_debit: toDebit,
    locked: Boolean(lockReason),
    lock_reason: lockReason,
    level,
    loans: view
  };
}

// Counts and money only, for routes that must not carry loan detail. Same
// rules as the borrower's own screen, so the two can never disagree.
export function availabilityFromLoans(loans, opts = {}) {
  const account = accountFromLoans(loans, opts);
  return {
    credit_limit: account.credit_limit,
    outstanding_principal: account.outstanding_principal,
    owed: account.owed,
    available: account.available,
    locked: account.locked,
    lock_reason: account.lock_reason,
    open_loans: account.loans.filter(l => l.status === 'open').length,
    next_due: account.next_due
  };
}

// Display fields only. No ID number, phone, email, or account number.
export function publicProfile(client) {
  if (!client || client.deleted_at) return { name: '', bank: '', ref: '' };
  return {
    name: String(client.name || '').trim(),
    bank: String(client.bank || '').trim(),
    ref: String(client.ref || '').trim()
  };
}

export function unidentified() {
  return { identified: false, profile: publicProfile(null), account: emptyAccount() };
}
