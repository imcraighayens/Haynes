// Session-scoped Quik1 book. Every read is the client on the open session.
// Withdrawals and messages are status records. Nothing here calls a bank.
import { randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { select, selectOne, insert, update, patchWhere, count, eq } from './supabase.js';
import { isSafeId, cleanText, parseAmount, num } from './validate.js';
import { consoleApplicationId, consoleSourceLabel, inboxSourceFilter, isInboxSource, missingRelation } from './inbox.js';
import { accountFromLoans, statementsFromLoans, publicProfile, unidentified, earnedLimit } from './quik1-book.js';
import { readSession, mintBorrowerToken, sessionCookie, requestIsSecure, sessionTtlMs, SESSION_RENEW_AFTER_MS, STEP_UP_MS } from './quik1-session.js';
import { maskForBorrower } from './sa-id.js';
import { logClientEvent, CLIENT_EVENT } from './activity.js';
import { decodeDocument, uploadPrivate, signPrivate, uploadLedgerDoc, signLedgerDoc } from './storage.js';
import { quik1Terms, contractBody, websiteWording, contractPdf, sha256Hex, hashIp, rand } from './contract.js';
import { todaySA } from './quik1-book.js';
import { rulesFor, assertRules, publicRules } from './withdrawal-rules.js';
import { assessedAt } from './portal-docs.js';
import { payoutFor, publicPayout, assertPayoutReady, requestPayoutChange, staffNote, last4 } from './payout.js';

export const LOAN_COLS = 'id,ref,client_id,principal,status,schedule,instalment_amount,collection_fee,instalments_paid,paid_dates,purpose,issued_on,deleted_at';
const APP_COLS = 'id,ref,client_id,name,amount,purpose,status,source,decision,created_at,meta';
const WAITING = new Set(['new', 'reviewing']);

function newId(prefix) {
  return prefix + '_' + randomBytes(8).toString('hex');
}

// supabase.js copies PostgREST's `code` onto the error and rewrites the message to
// "Database error <code>", so the original "schema cache" sentence is not visible here.
// Postgres reports a missing relation as 42P01. PostgREST reports PGRST205 when that
// relation is not in its schema cache. Other codes stay real errors.
function missingTable(err) {
  const code = err && err.code ? String(err.code) : '';
  const msg = String((err && err.message) || '');
  return code === '42P01' || code === 'PGRST205' || /42P01|PGRST205/.test(msg);
}

async function optionalRows(table, query) {
  try { return await select(table, query); }
  catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

// A missing auth table is not a session. Any other database error still fails the request.
async function sessionRow(table, query) {
  try { return await selectOne(table, query); }
  catch (err) {
    if (missingTable(err)) {
      const signedOut = new HttpError(401, 'Sign in required');
      signedOut.code = err.code || '42P01';
      throw signedOut;
    }
    throw err;
  }
}

export async function requireBorrower(req) {
  const sess = readSession(req);
  if (!sess) throw new HttpError(401, 'Sign in required');
  const session = await sessionRow('q1_sessions', {
    select: 'id,borrower_id,client_id,expires_at,revoked_at,created_at',
    id: eq(sess.sid)
  });
  if (!session || session.revoked_at) throw new HttpError(401, 'Sign in required');
  if (session.borrower_id !== sess.bid || session.client_id !== sess.cid) throw new HttpError(401, 'Sign in required');
  if (new Date(session.expires_at).getTime() <= Date.now()) throw new HttpError(401, 'Sign in required');
  const borrower = await sessionRow('q1_borrowers', {
    select: 'id,client_id',
    id: eq(sess.bid)
  });
  if (!borrower || borrower.client_id !== sess.cid) throw new HttpError(401, 'Sign in required');
  const client = await selectOne('clients', {
    select: 'id,ref,name,bank,deleted_at',
    id: eq(borrower.client_id)
  });
  if (!client || client.deleted_at) throw new HttpError(401, 'Sign in required');
  return { session, borrower, client };
}

// Keeps an open session alive while the app is used. Returns a Set-Cookie value,
// or '' when nothing needed renewing. Never throws: a failed renewal leaves the
// current session as it is.
export async function renewBorrowerSession(req, now = Date.now()) {
  try {
    const sess = readSession(req, now);
    if (!sess) return '';
    const session = await selectOne('q1_sessions', {
      select: 'id,borrower_id,client_id,expires_at,revoked_at',
      id: eq(sess.sid)
    });
    if (!session || session.revoked_at) return '';
    if (session.borrower_id !== sess.bid || session.client_id !== sess.cid) return '';
    const exp = new Date(session.expires_at).getTime();
    if (!(exp > now)) return '';
    if (exp - now > sessionTtlMs() - SESSION_RENEW_AFTER_MS) return '';
    const minted = mintBorrowerToken({ sid: sess.sid, bid: sess.bid, cid: sess.cid }, now);
    if (!minted) return '';
    await update('q1_sessions', { id: sess.sid }, { expires_at: new Date(minted.exp).toISOString() });
    return sessionCookie(minted.token, minted.exp, requestIsSecure(req));
  } catch {
    return '';
  }
}

// True when the session was opened by a PIN or Face ID check in the last few minutes.
export function freshlyConfirmed(session, now = Date.now()) {
  const at = session && session.created_at ? new Date(session.created_at).getTime() : NaN;
  return Number.isFinite(at) && now - at <= STEP_UP_MS && now - at >= -60 * 1000;
}

// The Quik1 limit an admin set for this client, or null for the earned limit.
// A database without the column (before the migration) reads as null.
export async function clientLimit(clientId) {
  if (!clientId) return null;
  try {
    const row = await selectOne('clients', { select: 'id,quik1_limit', id: eq(clientId) });
    const n = row && row.quik1_limit != null ? Number(row.quik1_limit) : NaN;
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

async function accountOf(clientId, loans) {
  return accountFromLoans(loans, { limit: await clientLimit(clientId) });
}

async function loansOf(clientId) {
  const rows = await select('loans', {
    select: LOAN_COLS,
    client_id: eq(clientId)
  });
  return (rows || []).filter(row => row && row.client_id === clientId && !row.deleted_at);
}

function publicLoan(loan) {
  if (!loan) return null;
  const copy = { ...loan };
  delete copy.client_id;
  delete copy.deleted_at;
  return copy;
}

export function publicApplication(row) {
  if (!row) return null;
  const decision = row.decision && typeof row.decision === 'object' ? row.decision : null;
  const verdict = decision && (decision.verdict === 'approved' || decision.verdict === 'declined')
    ? decision.verdict
    : (row.status === 'approved' || row.status === 'declined' ? row.status : null);
  return {
    id: row.id,
    ref: row.ref || '',
    status: row.status || 'new',
    amount: num(row.amount),
    purpose: cleanText(row.purpose, 120),
    created_at: row.created_at || null,
    verdict,
    note: decision && decision.note ? cleanText(decision.note, 300) : '',
    payTo: decision && decision.payTo ? { bank: cleanText(decision.payTo.bank, 60), last4: last4(decision.payTo.last4) } : null,
    decidedAt: decision && decision.at ? decision.at : null,
    holdUntil: declineHoldUntil(row)
  };
}

export const DECLINE_HOLD_MS = 24 * 60 * 60 * 1000;

// A declined withdrawal blocks new ones for 24 hours, unless an admin lifted it.
// Returns the ISO time the block ends, or null when nothing is held.
export function declineHoldUntil(row, now = Date.now()) {
  const d = row && row.decision && typeof row.decision === 'object' ? row.decision : null;
  if (!d || d.verdict !== 'declined' || d.holdLifted) return null;
  if (!(row.meta && row.meta.kind === 'withdrawal')) return null;
  const at = Date.parse(d.at || '');
  if (!Number.isFinite(at) || now >= at + DECLINE_HOLD_MS) return null;
  return new Date(at + DECLINE_HOLD_MS).toISOString();
}

export function publicMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    from: row.author === 'borrower' ? 'you' : 'ecoloans',
    body: cleanText(row.body, 2000),
    at: row.created_at || null
  };
}

async function applicationsOf(clientId) {
  const rows = await optionalRows('applications', {
    select: APP_COLS,
    client_id: eq(clientId),
    source: eq('quik1'),
    order: 'created_at.desc',
    limit: 50
  });
  return (rows || []).filter(row => row && row.client_id === clientId && row.status !== 'deleted'); // a deleted test application is hidden from the client too
}

async function messagesOf(clientId) {
  const rows = await optionalRows('q1_messages', {
    select: 'id,client_id,author,body,created_at',
    client_id: eq(clientId),
    order: 'created_at.asc',
    limit: 100
  });
  return (rows || []).filter(row => row && row.client_id === clientId);
}

export async function borrowerBook(req) {
  let who;
  try { who = await requireBorrower(req); }
  catch (err) {
    // A missing auth table keeps the public home up. A missing or revoked
    // session stays 401, and so do book routes that call requireBorrower directly.
    if (missingTable(err)) return unidentified();
    throw err;
  }
  const loans = await loansOf(who.client.id);
  const [applications, messages, idMasked, payout] = await Promise.all([
    applicationsOf(who.client.id),
    messagesOf(who.client.id),
    maskForBorrower(who.borrower.id),
    payoutFor([who.client.id]).catch(() => ({}))
  ]);
  return {
    identified: true,
    profile: { ...publicProfile(who.client), idMasked: idMasked || '' },
    payout: publicPayout(payout[who.client.id]),
    account: await accountOf(who.client.id, loans),
    statements: statementsFromLoans(loans),
    applications: applications.map(publicApplication),
    messages: messages.map(publicMessage),
    rules: publicRules(await rulesFor(who.client.id), applications)
  };
}

export async function borrowerLoans(req) {
  const { client } = await requireBorrower(req);
  const account = await accountOf(client.id, await loansOf(client.id));
  return { loans: account.loans.map(publicLoan) };
}

export async function borrowerLoan(req, loanId) {
  if (!isSafeId(loanId)) throw new HttpError(400, 'bad id');
  const { client } = await requireBorrower(req);
  const loan = await selectOne('loans', {
    select: LOAN_COLS,
    id: eq(loanId),
    client_id: eq(client.id)
  });
  if (!loan || loan.deleted_at || loan.client_id !== client.id) throw new HttpError(404, 'Loan not found');
  const view = accountFromLoans([loan]).loans[0];
  if (!view) throw new HttpError(404, 'Loan not found');
  return publicLoan(view);
}

export async function borrowerStatements(req) {
  const { client } = await requireBorrower(req);
  return { statements: statementsFromLoans(await loansOf(client.id)) };
}

export async function borrowerApplications(req) {
  const { client } = await requireBorrower(req);
  const rows = await applicationsOf(client.id);
  return { applications: rows.map(publicApplication) };
}

// A request from a signed-in client. It is an inbox row, not a payout.
// Before the activation migration there is no such column, and no client it could apply to.
async function staffPinStillSet(clientId) {
  try {
    const row = await selectOne('q1_borrowers', { select: 'id,own_pin_required', client_id: eq(clientId) });
    return !!(row && row.own_pin_required === true);
  } catch (err) {
    const code = String((err && err.code) || ''), msg = String((err && err.message) || '');
    if (code === '42703' || code === 'PGRST204' || /42703|PGRST204/.test(msg)) return false;
    throw err;
  }
}

export async function createWithdrawal(req, body, { website = false } = {}) {
  const { client, session } = await requireBorrower(req);
  if (!freshlyConfirmed(session)) {
    throw new HttpError(403, 'Confirm with your PIN or Face ID to send this', { code: 'confirm' });
  }
  // Staff chose this PIN when they activated the account. The client picks their own first.
  if (await staffPinStillSet(client.id)) {
    throw new HttpError(403, 'Choose your own PIN before your first withdrawal', { code: 'own_pin' });
  }
  const purpose = cleanText(body && body.purpose, 120);
  if (!purpose) throw new HttpError(400, 'Say what the money is for');
  const amount = parseAmount(body && body.amount);
  // Money needs somewhere to go: no account on file and none waiting -> the app asks for one.
  const payout = (await payoutFor([client.id]))[client.id];
  if (!payout || (!payout.verified && !payout.pending)) {
    throw new HttpError(409, 'Add the account we pay into first', { code: 'no_account' });
  }
  // One request at a time: a new one waits until Ecoloans has answered the last.
  const pending = (await applicationsOf(client.id))
    .find(row => isWithdrawal(row) && WAITING.has(String(row.status || 'new').toLowerCase()));
  if (pending) {
    throw new HttpError(409, `Request ${cleanText(pending.ref, 40)} is still waiting for Ecoloans. You can ask again once we respond.`, { code: 'pending', ref: cleanText(pending.ref, 40) });
  }
  const mine = await applicationsOf(client.id);
  const held = mine.map(row => declineHoldUntil(row)).filter(Boolean).sort().pop();
  if (held) {
    const when = new Date(held).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    throw new HttpError(409, `Your last request was declined. You can ask again after ${when}.`, { code: 'hold', until: held });
  }
  // Staff rules for this client (pause, largest/smallest request, how often).
  assertRules(await rulesFor(client.id), amount, mine);
  const loans = await loansOf(client.id);
  const account = await accountOf(client.id, loans);
  if (amount > account.available + 0.001) throw new HttpError(400, 'That is more than the credit still available');
  const id = newId('ap');
  const seq = await count('applications', {});
  const row = {
    id,
    ref: `AP-${1085 + seq}`,
    client_id: client.id,
    name: cleanText(client.name, 120) || 'Client',
    phone: null,
    email: null,
    id_number: null,
    amount,
    term_months: 1,
    purpose,
    net_income: 0,
    source: 'quik1',
    status: 'new',
    meta: { kind: 'withdrawal', client: website ? 'website' : 'quik1', submittedAt: Date.now() }
  };
  await insert('applications', [row], { returning: false });
  // The same event as the app, so Ledger's bell, approve pop-up and phone alert all fire.
  await logClientEvent({ type: CLIENT_EVENT.draw, client, amount, ref: row.ref, comment: website ? 'Ecoportal: ' + purpose : purpose });
  return { id, ref: row.ref, status: 'new', amount, purpose, payout: publicPayout(payout) };
}

export async function addPayoutAccount(req, body) {
  const { client, session } = await requireBorrower(req);
  if (!freshlyConfirmed(session)) {
    throw new HttpError(403, 'Confirm with your PIN or Face ID to change your payout account', { code: 'confirm' });
  }
  return requestPayoutChange(client, body);
}

export async function borrowerMessages(req) {
  const { client } = await requireBorrower(req);
  const rows = await messagesOf(client.id);
  return { messages: rows.map(publicMessage) };
}

export async function postBorrowerMessage(req, body) {
  const { client } = await requireBorrower(req);
  const text = cleanText(body && (body.body ?? body.message ?? body.text), 2000);
  if (!text) throw new HttpError(400, 'Write a message');
  const id = newId('qm');
  await insert('q1_messages', [{
    id,
    client_id: client.id,
    author: 'borrower',
    body: text
  }]);
  return { id, from: 'you', body: text };
}

export async function postStaffReply(clientId, body, now = Date.now()) {
  if (!isSafeId(clientId)) throw new HttpError(400, 'bad id');
  const client = await selectOne('clients', { select: 'id,deleted_at', id: eq(clientId) });
  if (!client || client.deleted_at) throw new HttpError(404, 'Client not found');
  const text = cleanText(body && (body.body ?? body.message), 2000);
  if (!text) throw new HttpError(400, 'Write a reply');
  const id = newId('qm');
  await insert('q1_messages', [{
    id,
    client_id: client.id,
    author: 'staff',
    body: text,
    created_at: new Date(now).toISOString()
  }]);
  return { id, from: 'ecoloans', body: text };
}

const DECIDED = new Set(['approved', 'declined', 'reviewing', 'new']);

// National Credit Act: no approval without an affordability assessment for this request. It counts
// when it was saved in Ledger after the request came in, or in the 7 days before it.
const ASSESSMENT_LEAD_MS = 7 * 24 * 60 * 60 * 1000;
export function assessmentCovers(at, requestedAt) {
  const asked = new Date(requestedAt || NaN).getTime();
  return at > 0 && Number.isFinite(asked) && at >= asked - ASSESSMENT_LEAD_MS;
}

export async function decideApplication(id, status, amount, note) {
  if (!isSafeId(id)) throw new HttpError(400, 'bad id');
  const next = String(status || '').toLowerCase();
  if (!DECIDED.has(next)) throw new HttpError(400, 'status must be new, reviewing, approved, or declined');
  const existing = await selectOne('applications', {
    select: 'id,amount,status,source,client_id,meta,created_at',
    id: eq(id),
    source: eq('quik1')
  });
  if (!existing || existing.status === 'deleted') throw new HttpError(404, 'Application not found');
  if (next === 'approved' && existing.status !== 'approved' && isWithdrawal(existing) && existing.meta.client === 'website'
    && !assessmentCovers(await assessedAt(existing.client_id), existing.created_at)) {
    throw new HttpError(409, 'Save an affordability assessment for this client in Ledger first (National Credit Act).', { code: 'no_assessment' });
  }
  // A Quik1 withdrawal is only approved for a client with a NuPay mandate on an open loan.
  if (next === 'approved' && isWithdrawal(existing)) {
    const mandates = await openMandates([existing.client_id]);
    if (!mandates[existing.client_id]) {
      throw new HttpError(409, 'No active NuPay mandate for this client. Load one in NuPay first.', { code: 'no_mandate' });
    }
  }
  const payout = next === 'approved' && isWithdrawal(existing) ? await assertPayoutReady(existing.client_id) : null;
  const why = cleanText(note, 300);
  if (next === 'declined' && isWithdrawal(existing) && !why) throw new HttpError(400, 'Give the client a reason', { code: 'reason' });
  // A withdrawal that already has its loan cannot be moved back or declined from here.
  const held = isWithdrawal(existing) ? await loanForApplication(existing.id) : null;
  if (held && next !== 'approved') throw new HttpError(409, 'This withdrawal already has loan ' + cleanText(held.ref, 40) + '. Open it and choose Cancel payout first.', { code: 'has_loan' });
  // Approving a withdrawal captures the loan (awaiting pay-out) and its contract for the client to sign.
  const captured = next === 'approved' && isWithdrawal(existing)
    ? await captureQuik1Loan({ ...existing, amount: num(amount, num(existing.amount)) })
    : null;
  const now = new Date().toISOString();
  const decided = next === 'approved' || next === 'declined';
  const patch = decided
    ? {
      status: next,
      decided_at: now,
      decided_by: 'ledger',
      decision: { verdict: next, amount: num(amount, num(existing.amount)), by: 'Ecoloans', note: why, at: now,
        ...(payout ? { payTo: { bank: payout.bank, last4: payout.last4 } } : {}) }
    }
    : { status: next, decided_at: null, decided_by: null, decision: null };
  const rows = await update('applications', { id, source: 'quik1' }, patch);
  if (!rows.length) throw new HttpError(404, 'Application not found');
  // Tell the client once, when a withdrawal first gets its decision.
  const was = String(existing.status || '').toLowerCase();
  if (decided && was !== next && isWithdrawal(existing)) {
    const fixed = num(amount, num(existing.amount)).toFixed(2).split('.');
    const amt = 'R' + fixed[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fixed[1];
    const ref = cleanText(rows[0].ref, 40);
    await staffNote(existing.client_id, next === 'approved'
      ? `Approved: ${amt} (${ref}). ${existing.meta.client === 'website' ? 'Sign in on the EcoLoans website' : 'Open Quik1'} and sign your loan contract ${captured.contractRef}. Once you sign, we pay into your ${payout.bank} account ending ${payout.last4}.`
      : `Declined: ${amt} (${ref}). ${why} You can send a new request after ${new Date(Date.now() + DECLINE_HOLD_MS).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`);
  }
  const out = publicApplication(rows[0]);
  if (captured) out.loan = { ref: captured.loanRef, status: 'awaiting_payout', contractRef: captured.contractRef };
  return out;
}

function docNames(meta) {
  const docs = meta && Array.isArray(meta.docs) ? meta.docs : [];
  return docs.map(d => (typeof d === 'string' ? d : cleanText(d && d.name, 80))).filter(Boolean);
}

export function consoleApplication(row) {
  const meta = row.meta && typeof row.meta === 'object' ? row.meta : {};
  const when = row.created_at ? new Date(row.created_at) : null;
  const submitted = when && !Number.isNaN(when.getTime())
    ? when.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()
    : '';
  return {
    id: consoleApplicationId(row),
    extId: row.id,
    name: cleanText(row.name, 120) || 'Applicant',
    phone: cleanText(row.phone, 32) || '—',
    email: cleanText(row.email, 160) || '—',
    idNumber: cleanText(row.id_number, 20) || '—',
    amount: num(row.amount),
    term: Math.max(1, parseInt(row.term_months, 10) || 1),
    purpose: cleanText(row.purpose, 120) || 'Personal',
    employer: cleanText(row.employer, 120) || '—',
    jobTitle: cleanText(row.job_title, 120) || '—',
    income: num(row.net_income),
    bank: cleanText(row.bank, 80) || '—',
    docs: docNames(meta),
    status: row.status || 'new',
    source: consoleSourceLabel(row),
    submitted,
    existingClientId: row.client_id || null
  };
}

// The inbox list. A schema-cache miss (PGRST205) or a missing relation is an empty
// list plus a warning, not a 502, so the rest of the feed can still be returned.
async function listInboxApplications() {
  try {
    const rows = await select('applications', {
      select: '*',
      source: inboxSourceFilter(),
      order: 'created_at.desc',
      limit: 200
    });
    // A deleted test application never shows in the staff inbox.
    // Quik1 withdrawals have their own screen (Quik1 > Withdrawals); the inbox is website applications.
    return (rows || []).filter(row => row && isInboxSource(row.source) && row.status !== 'deleted' && !isWithdrawal(row));
  } catch (err) {
    if (!missingRelation(err)) throw err;
    const code = err && err.code ? String(err.code) : 'missing';
    console.warn('[quik1-feed] applications unavailable (' + code + '); returning an empty list');
    return [];
  }
}

function isWithdrawal(row) {
  return !!(row && row.client_id && row.meta && typeof row.meta === 'object' && row.meta.kind === 'withdrawal');
}

const CLOSED_LOAN = new Set(['paid', 'settled', 'closed', 'written_off', 'written off', 'cancelled', 'deleted']);

// client_id -> { mandateId, loanRef } for the newest open loan that carries a NuPay mandate.
export async function openMandates(clientIds) {
  const ids = [...new Set((clientIds || []).filter(id => id && isSafeId(id)))];
  const out = {};
  if (!ids.length) return out;
  const rows = await optionalRows('loans', {
    select: 'id,ref,client_id,status,mandate_id,issued_on,deleted_at',
    client_id: 'in.(' + ids.join(',') + ')'
  });
  const open = (rows || []).filter(r => r && !r.deleted_at && String(r.mandate_id || '').trim()
    && !CLOSED_LOAN.has(String(r.status || '').toLowerCase()));
  open.sort((a, b) => String(b.issued_on || '').localeCompare(String(a.issued_on || '')));
  for (const r of open) {
    if (!out[r.client_id]) out[r.client_id] = { mandateId: cleanText(r.mandate_id, 80), loanRef: cleanText(r.ref, 40) };
  }
  return out;
}

// Quik1 withdrawal requests for the Ledger Withdrawals list, newest first.
export async function staffWithdrawals() {
  const rows = (await optionalRows('applications', {
    select: APP_COLS,
    source: eq('quik1'),
    order: 'created_at.desc',
    limit: 300
  })).filter(r => isWithdrawal(r) && r.status !== 'deleted');
  const [mandates, payouts, loanRows, contracts] = await Promise.all([
    openMandates(rows.map(r => r.client_id)),
    payoutFor(rows.map(r => r.client_id)),
    optionalRows('loans', { select: 'id,ref,status,application_id,principal,instalment_amount,schedule,mandate_id,deleted_at', origin: eq('quik1') }),
    optionalRows('q1_contracts', { select: 'id,ref,loan_id,application_id,accepted_at,signed_path' })
  ]);
  const shared = await loansSharingMandate((loanRows || []).filter(l => l && !l.deleted_at && String(l.status) === 'awaiting_payout'));
  // Only Ecoportal requests still waiting need the affordability answer. Unreadable shows as not done.
  const assessed = {};
  await Promise.all(rows.filter(r => r.meta.client === 'website' && WAITING.has(String(r.status || 'new').toLowerCase())).map(async r => {
    const at = await assessedAt(r.client_id).catch(() => 0);
    assessed[r.id] = assessmentCovers(at, r.created_at) ? new Date(at).toISOString() : null;
  }));
  const today = todaySA(new Date());
  const loanByApp = {};
  for (const l of loanRows || []) if (l && l.application_id && !l.deleted_at) loanByApp[l.application_id] = l;
  const contractByLoan = {};
  for (const c of contracts || []) if (c && c.loan_id) contractByLoan[c.loan_id] = c;
  return {
    withdrawals: rows.map(r => ({
      id: r.id,
      ref: cleanText(r.ref, 40),
      clientId: r.client_id,
      name: cleanText(r.name, 120) || 'Client',
      amount: num(r.amount),
      purpose: cleanText(r.purpose, 120),
      website: r.meta.client === 'website',
      assessedAt: assessed[r.id] || null,
      status: String(r.status || 'new').toLowerCase(),
      at: r.created_at || null,
      decidedAt: r.decision && r.decision.at ? r.decision.at : null,
      mandate: mandates[r.client_id] || null,
      // A decided withdrawal shows the account recorded at approval, not today's account.
      payout: r.decision && r.decision.payTo && String(r.status || '').toLowerCase() === 'approved'
        ? { bank: cleanText(r.decision.payTo.bank, 60), last4: last4(r.decision.payTo.last4), verified: true, pending: null, recorded: true }
        : (payouts[r.client_id] || null),
      note: r.decision && r.decision.note ? cleanText(r.decision.note, 300) : '',
      holdUntil: declineHoldUntil(r),
      holdLifted: !!(r.decision && r.decision.holdLifted),
      loan: loanByApp[r.id] ? {
        id: loanByApp[r.id].id,
        ref: cleanText(loanByApp[r.id].ref, 40),
        status: String(loanByApp[r.id].status || ''),
        total: num(loanByApp[r.id].instalment_amount),
        due: Array.isArray(loanByApp[r.id].schedule) ? loanByApp[r.id].schedule[0] || '' : '',
        // The signed repayment date has gone, so this loan can no longer be paid out.
        stale: String(loanByApp[r.id].status) === 'awaiting_payout' && !(Array.isArray(loanByApp[r.id].schedule) && loanByApp[r.id].schedule[0] > today),
        mandateId: cleanText(loanByApp[r.id].mandate_id, 80),
        mandateAlsoFor: shared[loanByApp[r.id].id] || []
      } : null,
      cancelled: r.decision && r.decision.cancelled ? { loanId: cleanText(r.decision.loanId, 80), loanRef: cleanText(r.decision.loanRef, 40), contractRef: cleanText(r.decision.contractRef, 40) } : null,
      contract: loanByApp[r.id] && contractByLoan[loanByApp[r.id].id] ? {
        ref: cleanText(contractByLoan[loanByApp[r.id].id].ref, 40),
        signed: !!contractByLoan[loanByApp[r.id].id].accepted_at,
        signedAt: contractByLoan[loanByApp[r.id].id].accepted_at || null,
        file: !!contractByLoan[loanByApp[r.id].id].signed_path
      } : null
    }))
  };
}

const LIMIT_MAX = 1000000;

// Every live client with their Quik1 credit: the limit an admin set (or null),
// the earned limit, principal still out, and what they can draw now.
export async function staffLimits() {
  const [clients, loans, borrowers] = await Promise.all([
    optionalRows('clients', { select: 'id,ref,name,quik1_limit,deleted_at', order: 'name.asc' })
      .catch(() => optionalRows('clients', { select: 'id,ref,name,deleted_at', order: 'name.asc' })),
    optionalRows('loans', { select: LOAN_COLS }),
    optionalRows('q1_borrowers', { select: 'id,client_id' })
  ]);
  const byClient = {};
  for (const l of loans || []) { if (l && l.client_id) (byClient[l.client_id] = byClient[l.client_id] || []).push(l); }
  const onQuik1 = new Set((borrowers || []).map(b => b && b.client_id).filter(Boolean));
  return {
    clients: (clients || []).filter(c => c && !c.deleted_at).map(c => {
      const set = c.quik1_limit != null && Number.isFinite(Number(c.quik1_limit)) ? Number(c.quik1_limit) : null;
      const rows = byClient[c.id] || [];
      const acct = accountFromLoans(rows, { limit: set });
      return {
        clientId: c.id,
        ref: cleanText(c.ref, 40),
        name: cleanText(c.name, 120) || 'Client',
        quik1: onQuik1.has(c.id),
        limitSet: set,
        earned: earnedLimit(rows),
        limit: acct.credit_limit,
        outstanding: acct.outstanding_principal,
        available: acct.available,
        locked: acct.locked,
        lockReason: acct.lock_reason
      };
    })
  };
}

// Admin sets one client's Quik1 limit. null or '' clears it back to the earned limit.
export async function setClientLimit(clientId, raw, by) {
  if (!isSafeId(clientId)) throw new HttpError(400, 'bad id');
  let limit = null;
  if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
    limit = Number(String(raw).replace(/[\s,R]/g, ''));
    if (!Number.isFinite(limit) || limit < 0 || limit > LIMIT_MAX) throw new HttpError(400, 'Enter a limit between R0 and R1,000,000, or leave it empty');
    limit = Math.round(limit * 100) / 100;
  }
  const client = await selectOne('clients', { select: 'id,ref,name,deleted_at', id: eq(clientId) });
  if (!client || client.deleted_at) throw new HttpError(404, 'Client not found');
  await update('clients', { id: clientId }, { quik1_limit: limit });
  await logClientEvent({
    type: CLIENT_EVENT.limitSet, client, amount: limit || 0,
    comment: (limit == null ? 'Quik1 limit back to earned' : 'Quik1 limit set to R' + limit) + (by ? ' by ' + cleanText(by, 120) : '')
  });
  return { clientId, limitSet: limit };
}

export async function staffFeed() {
  const [applications, messages, clients] = await Promise.all([
    listInboxApplications(),
    optionalRows('q1_messages', { select: 'id,client_id,author,body,created_at', order: 'created_at.asc', limit: 400 }),
    optionalRows('clients', { select: 'id,ref,name,deleted_at' })
  ]);
  const byClient = {};
  for (const client of clients || []) {
    if (client && !client.deleted_at) byClient[client.id] = client;
  }
  const threads = {};
  for (const row of messages || []) {
    if (!row || !row.client_id) continue;
    const bucket = threads[row.client_id] || { clientId: row.client_id, name: '', ref: '', lines: [] };
    const client = byClient[row.client_id];
    bucket.name = client ? cleanText(client.name, 120) : 'Client';
    bucket.ref = client ? cleanText(client.ref, 40) : '';
    bucket.lines.push({
      id: row.id,
      who: row.author === 'staff' ? 'Ledger' : 'Client',
      body: cleanText(row.body, 2000),
      at: row.created_at || null
    });
    threads[row.client_id] = bucket;
  }
  return {
    applications: (applications || []).map(consoleApplication),
    threads: Object.values(threads)
  };
}

const DOC_MAX = 5;

export async function attachDocument(req, body) {
  const applicationId = cleanText(body && body.applicationId, 80);
  if (!isSafeId(applicationId)) throw new HttpError(400, 'bad id');
  const app = await selectOne('applications', {
    select: 'id,client_id,source,status,meta',
    id: eq(applicationId),
    source: eq('quik1')
  });
  if (!app) throw new HttpError(404, 'Application not found');
  if (app.client_id) {
    const { client } = await requireBorrower(req);
    if (client.id !== app.client_id) throw new HttpError(404, 'Application not found');
  }
  const meta = app.meta && typeof app.meta === 'object' ? { ...app.meta } : {};
  const docs = Array.isArray(meta.docs) ? meta.docs.slice() : [];
  if (docs.length >= DOC_MAX) throw new HttpError(400, 'That application already has its documents');
  const name = cleanText(body && body.name, 80);
  if (!name) throw new HttpError(400, 'Name the file');
  const file = decodeDocument(body && body.data, body && body.contentType);
  const path = `applications/${app.id}/${randomBytes(6).toString('hex')}.${file.ext}`;
  await uploadPrivate(path, file.bytes, file.contentType);
  docs.push({ name, path });
  meta.docs = docs;
  await update('applications', { id: app.id, source: 'quik1' }, { meta });
  return { ok: true, name };
}

export async function signStaffDocument(applicationId, docPath) {
  if (!isSafeId(applicationId)) throw new HttpError(400, 'bad id');
  const path = cleanText(docPath, 180);
  if (!path.startsWith(`applications/${applicationId}/`)) throw new HttpError(400, 'bad path');
  const app = await selectOne('applications', {
    select: 'id,source,meta',
    id: eq(applicationId),
    source: eq('quik1')
  });
  if (!app) throw new HttpError(404, 'Application not found');
  const docs = app.meta && Array.isArray(app.meta.docs) ? app.meta.docs : [];
  const hit = docs.find(d => d && d.path === path);
  if (!hit) throw new HttpError(404, 'Document not found');
  const url = await signPrivate(path, 120);
  return { name: cleanText(hit.name, 80), url };
}

const PREVIEW_CLIENT_CAP = 200;

export async function previewClients() {
  const rows = await select('clients', {
    select: 'id,ref,name,deleted_at',
    order: 'name.asc',
    limit: PREVIEW_CLIENT_CAP
  });
  return (rows || []).filter(row => row && !row.deleted_at && isSafeId(String(row.id || ''))).map(row => ({
    id: row.id,
    ref: String(row.ref || '').trim(),
    name: String(row.name || '').trim()
  }));
}

// Same borrower view as a signed-in client, for one id the staff member named.
export async function previewBook(clientId) {
  if (!isSafeId(clientId)) throw new HttpError(400, 'bad id');
  const client = await selectOne('clients', {
    select: 'id,ref,name,bank,deleted_at',
    id: eq(clientId)
  });
  if (!client || client.deleted_at) throw new HttpError(404, 'Client not found');
  const loans = await loansOf(client.id);
  return {
    identified: true,
    preview: true,
    profile: publicProfile(client),
    account: await accountOf(client.id, loans),
    statements: statementsFromLoans(loans),
    applications: [],
    messages: []
  };
}


// ---- Quik1 loans and contracts ----

const CONTRACT_COLS = 'id,ref,loan_id,client_id,application_id,terms,body,body_sha256,created_at,accepted_at,signed_path';

export async function loanForApplication(applicationId) {
  const rows = await optionalRows('loans', {
    select: 'id,ref,client_id,status,origin,application_id,deleted_at',
    application_id: eq(applicationId)
  });
  return (rows || []).find(r => r && !r.deleted_at) || null;
}

async function nextLoanRef() {
  const rows = await select('loans', { select: 'ref' });
  let max = 0;
  for (const r of rows || []) {
    const m = /^ECL-(\d+)$/.exec(String(r && r.ref || ''));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'ECL-' + String(max + 1).padStart(3, '0');
}

// Approve -> one loan (awaiting pay-out) + one contract. Safe to call twice for the same withdrawal.
export async function captureQuik1Loan(app, now = new Date()) {
  const existing = await loanForApplication(app.id);
  if (existing) {
    const c = await selectOne('q1_contracts', { select: 'ref', loan_id: eq(existing.id) });
    return { loanId: existing.id, loanRef: existing.ref, contractRef: c ? c.ref : '' };
  }
  const client = await selectOne('clients', { select: 'id,ref,name,deleted_at', id: eq(app.client_id) });
  if (!client || client.deleted_at) throw new HttpError(404, 'Client not found');
  const mandate = (await openMandates([client.id]))[client.id];
  if (!mandate) throw new HttpError(409, 'No active NuPay mandate for this client. Load one in NuPay first.', { code: 'no_mandate' });
  const today = todaySA(now);
  const terms = quik1Terms(num(app.amount), today);
  if (!(terms.principal > 0)) throw new HttpError(400, 'Nothing to lend');
  const loanId = 'l' + now.getTime();
  const loanRef = await nextLoanRef();
  const purpose = cleanText(app.purpose, 120) || 'Personal';
  const contractRef = 'QC-' + loanRef.replace(/^ECL-/, '');
  await insert('loans', [{
    id: loanId,
    ref: loanRef,
    client_id: client.id,
    application_id: app.id,
    principal: terms.principal,
    return_rate_pct: terms.ratePct,
    instalment_amount: terms.total,
    collection_fee: terms.collectionFee,
    schedule: [terms.dueDate],
    status: 'awaiting_payout',
    status_at: now.toISOString(),
    mandate_id: mandate.mandateId,
    contract_ref: contractRef,
    purpose,
    origin: 'quik1',
    issued_by: 'Quik1',
    updated_by: 'quik1-approve'
  }], { returning: false });
  const text = contractBody(terms, {
    ref: contractRef, loanRef, clientName: cleanText(client.name, 120) || 'Client',
    clientRef: cleanText(client.ref, 40), mandateId: mandate.mandateId, date: today, purpose
  });
  const body = app.meta && app.meta.client === 'website' ? websiteWording(text) : text;
  await insert('q1_contracts', [{
    id: newId('qc'),
    ref: contractRef,
    loan_id: loanId,
    client_id: client.id,
    application_id: app.id,
    terms,
    body,
    body_sha256: sha256Hex(body),
    created_by: 'ledger'
  }], { returning: false });
  await logClientEvent({ type: CLIENT_EVENT.loanCaptured, client, amount: terms.principal, ref: loanRef,
    comment: 'From ' + (app.meta && app.meta.client === 'website' ? 'Ecoportal ' : 'Quik1 ') + cleanText(app.ref || '', 40) + ' · contract ' + contractRef + ' sent to sign' });
  return { loanId, loanRef, contractRef };
}

function publicContract(c, loan) {
  const t = c.terms || {};
  return {
    id: c.id,
    ref: cleanText(c.ref, 40),
    loanRef: loan ? cleanText(loan.ref, 40) : '',
    amount: num(t.principal),
    charge: num(t.charge),
    fee: num(t.collectionFee),
    total: num(t.total),
    due: t.dueDate || '',
    body: String(c.body || ''),
    sha256: c.body_sha256,
    signed: !!c.accepted_at,
    signedAt: c.accepted_at || null,
    // Nothing to sign once the loan is gone.
    open: !c.accepted_at && !!loan && !loan.deleted_at && String(loan.status) === 'awaiting_payout'
  };
}

export async function borrowerContracts(req) {
  const { client } = await requireBorrower(req);
  const rows = await optionalRows('q1_contracts', { select: CONTRACT_COLS, client_id: eq(client.id), order: 'created_at.desc' });
  const loans = await loansOf(client.id);
  const byId = Object.fromEntries(loans.map(l => [l.id, l]));
  return {
    contracts: (rows || [])
      .filter(c => c && c.client_id === client.id && byId[c.loan_id])
      .map(c => publicContract(c, byId[c.loan_id]))
  };
}

// The client signs: PIN or Face ID in the last few minutes, the exact text, then a PDF to Ledger.
export async function acceptContract(req, contractId, body, ip, now = new Date(), { website = false } = {}) {
  const { client, session } = await requireBorrower(req);
  if (!isSafeId(contractId)) throw new HttpError(400, 'bad id');
  const c = await selectOne('q1_contracts', { select: CONTRACT_COLS, id: eq(contractId) });
  if (!c || c.client_id !== client.id) throw new HttpError(404, 'Contract not found');
  const loan = (await loansOf(client.id)).find(l => l.id === c.loan_id);
  if (!loan) throw new HttpError(404, 'Contract not found');
  if (c.accepted_at) return { contract: publicContract(c, loan) };
  if (String(loan.status) !== 'awaiting_payout') throw new HttpError(409, 'This contract can no longer be signed');
  if (!freshlyConfirmed(session, now.getTime())) {
    throw new HttpError(403, 'Confirm with your PIN or Face ID to sign', { code: 'confirm' });
  }
  // The client signs the text they were shown, not a later edit.
  const seen = cleanText(body && body.sha256, 64).toLowerCase();
  if (seen !== c.body_sha256 || sha256Hex(c.body) !== c.body_sha256) {
    throw new HttpError(409, 'This contract changed. Close it and open it again.', { code: 'changed' });
  }
  const at = now.toISOString();
  const pdf = contractPdf(c.body, [
    'SIGNING RECORD',
    'Signed electronically ' + (website ? 'on the EcoLoans website' : 'in Quik1') + ' by ' + (cleanText(client.name, 120) || 'the client') + ' on ' + at.replace('T', ' ').slice(0, 19) + ' UTC.',
    'Confirmed with ' + (website ? 'PIN' : 'PIN or Face ID') + '. Session ' + String(session.id).slice(0, 12) + '.',
    'Text fingerprint (SHA-256): ' + c.body_sha256
  ]);
  const path = 'clients/' + client.id + '/contract__' + now.getTime() + '__' + cleanText(c.ref, 40).replace(/[^A-Za-z0-9._-]/g, '_') + '.pdf';
  await uploadLedgerDoc(path, pdf);
  const rows = await patchWhere('q1_contracts', { id: eq(c.id), accepted_at: 'is.null' }, {
    accepted_at: at,
    accepted_session: session.id,
    accepted_ip_hash: hashIp(ip),
    signed_path: path
  });
  const saved = rows && rows[0] ? rows[0] : { ...c, accepted_at: at, signed_path: path };
  await logClientEvent({ type: CLIENT_EVENT.contractSigned, client, amount: num(c.terms && c.terms.principal), ref: loan.ref,
    comment: 'Contract ' + cleanText(c.ref, 40) + ' signed ' + (website ? 'on the EcoLoans website' : 'in Quik1') });
  return { contract: publicContract(saved, loan) };
}

// Staff: pay-out is recorded only after the client signed.
export async function markPaidOut(loanId, by, now = new Date()) {
  if (!isSafeId(loanId)) throw new HttpError(400, 'bad id');
  const loan = await selectOne('loans', { select: LOAN_COLS + ',origin,application_id', id: eq(loanId) });
  if (!loan || loan.deleted_at || loan.origin !== 'quik1') throw new HttpError(404, 'Loan not found');
  if (String(loan.status) !== 'awaiting_payout') throw new HttpError(409, 'Loan ' + cleanText(loan.ref, 40) + ' is not waiting for pay-out');
  const c = await selectOne('q1_contracts', { select: 'id,ref,accepted_at', loan_id: eq(loan.id) });
  if (!c || !c.accepted_at) throw new HttpError(409, 'The client has not signed the contract yet', { code: 'unsigned' });
  const today = todaySA(now);
  const due = Array.isArray(loan.schedule) ? loan.schedule[0] : '';
  if (!due || due <= today) {
    throw new HttpError(409, 'The signed repayment date (' + (due || 'none') + ') has passed. Do not pay out; ask the client for a new request.', { code: 'stale' });
  }
  const rows = await patchWhere('loans', { id: eq(loan.id), status: eq('awaiting_payout'), deleted_at: 'is.null' }, {
    status: 'issued', status_at: now.toISOString(), issued_on: today, updated_by: cleanText(by, 120) || 'ledger'
  });
  if (!rows || !rows.length) throw new HttpError(409, 'Already paid out');
  const client = await selectOne('clients', { select: 'id,ref,name', id: eq(loan.client_id) });
  await logClientEvent({ type: CLIENT_EVENT.paidOut, client, amount: num(loan.principal), ref: loan.ref,
    comment: 'Paid out at FNB' + (by ? ' · ' + cleanText(by, 120) : '') });
  await staffNote(loan.client_id, `Paid out: ${rand(num(loan.principal))} for loan ${cleanText(loan.ref, 40)}. Repay ${rand(num(loan.instalment_amount))} on ${due}.`);
  return { id: loan.id, ref: loan.ref, status: 'issued', issuedOn: today };
}

// loan id -> refs of the client's other open loans collected under the same NuPay mandate.
async function loansSharingMandate(waiting) {
  const ids = [...new Set(waiting.map(l => String(l.mandate_id || '').trim()).filter(isSafeId))];
  const out = {};
  if (!ids.length) return out;
  const rows = await optionalRows('loans', { select: 'id,ref,status,mandate_id,deleted_at', mandate_id: 'in.(' + ids.join(',') + ')' });
  for (const l of waiting) {
    out[l.id] = (rows || []).filter(r => r && r.id !== l.id && !r.deleted_at && r.mandate_id === l.mandate_id
      && !CLOSED_LOAN.has(String(r.status || '').toLowerCase())).map(r => cleanText(r.ref, 40));
  }
  return out;
}

// Admin: cancel an approved withdrawal before any money leaves. The loan is archived, never erased, the
// contract and its signed PDF stay on record, and the client is told. NuPay is not touched: this only
// reports the mandate, because the same mandate can be collecting another loan.
export async function cancelPayout(loanId, reason, by, now = new Date()) {
  if (!isSafeId(loanId)) throw new HttpError(400, 'bad id');
  const why = cleanText(reason, 300);
  if (!why) throw new HttpError(400, 'Give the client a reason', { code: 'reason' });
  const loan = await selectOne('loans', { select: LOAN_COLS + ',origin,application_id,mandate_id,contract_ref', id: eq(loanId) });
  if (!loan || loan.origin !== 'quik1') throw new HttpError(404, 'Loan not found');
  if (String(loan.status) !== 'awaiting_payout') throw new HttpError(409, 'Loan ' + cleanText(loan.ref, 40) + ' was already paid out, so it cannot be cancelled here', { code: 'paid_out' });
  const app = loan.application_id
    ? await selectOne('applications', { select: 'id,ref,client_id,amount,status,decision', id: eq(loan.application_id), source: eq('quik1') })
    : null;
  // Already archived: only carry on if an earlier try stopped before the request was closed.
  if (loan.deleted_at && !(app && app.status === 'approved')) throw new HttpError(409, 'This payout was already cancelled', { code: 'cancelled' });
  const at = now.toISOString();
  const who = cleanText(by, 120) || 'admin';
  if (!loan.deleted_at) {
    // Loses cleanly to a pay-out recorded at the same moment.
    const rows = await patchWhere('loans', { id: eq(loan.id), status: eq('awaiting_payout'), deleted_at: 'is.null' }, { deleted_at: at, updated_by: who });
    if (!rows || !rows.length) throw new HttpError(409, 'This loan changed just now. Refresh and check it.', { code: 'changed' });
  }
  if (app) {
    await update('applications', { id: app.id, source: 'quik1' }, {
      status: 'declined', decided_at: at, decided_by: 'ledger',
      decision: { ...(app.decision || {}), verdict: 'declined', cancelled: true, note: why, by: 'Ecoloans', at,
        cancelledBy: who, loanId: loan.id, loanRef: loan.ref, contractRef: loan.contract_ref || '',
        // A cancel is not a decline: the client can ask again straight away.
        holdLifted: { by: who, at } }
    });
  }
  const client = await selectOne('clients', { select: 'id,ref,name', id: eq(loan.client_id) });
  await logClientEvent({ type: CLIENT_EVENT.payoutCancelled, client, amount: num(loan.principal), ref: loan.ref,
    comment: 'Cancelled before pay-out by ' + who + ' · ' + why });
  await staffNote(loan.client_id, `Cancelled: ${rand(num(loan.principal))}${app ? ' (' + cleanText(app.ref, 40) + ')' : ''}. ${why} Nothing was paid out, so you owe nothing on it. You can send a new request.`);
  const also = (await loansSharingMandate([loan]))[loan.id] || [];
  return { id: loan.id, ref: loan.ref, cancelled: true, mandateId: cleanText(loan.mandate_id, 80), mandateAlsoFor: also };
}

// Staff: the contract to read inside Ledger, plus a short-lived link to the signed PDF.
export async function staffContractLink(loanId) {
  if (!isSafeId(loanId)) throw new HttpError(400, 'bad id');
  const c = await selectOne('q1_contracts', { select: 'id,ref,client_id,body,body_sha256,accepted_at,signed_path', loan_id: eq(loanId) });
  if (!c) throw new HttpError(404, 'No contract for this loan');
  const out = { ref: c.ref, signed: !!c.accepted_at, body: String(c.body || '') };
  if (c.accepted_at) {
    const client = await selectOne('clients', { select: 'id,name', id: eq(c.client_id) });
    Object.assign(out, { signedAt: c.accepted_at, signedBy: client ? cleanText(client.name, 120) : '', sha256: c.body_sha256,
      intact: sha256Hex(out.body) === c.body_sha256 });
  }
  if (c.signed_path) out.url = await signLedgerDoc(c.signed_path, 600);
  return out;
}


// Admin lifts the 24-hour hold a decline put on new withdrawals.
export async function liftDeclineHold(id, by, now = new Date()) {
  if (!isSafeId(id)) throw new HttpError(400, 'bad id');
  const row = await selectOne('applications', { select: 'id,ref,client_id,source,status,decision,meta', id: eq(id), source: eq('quik1') });
  if (!row || !isWithdrawal(row)) throw new HttpError(404, 'Withdrawal not found');
  if (!declineHoldUntil(row, now.getTime())) throw new HttpError(409, 'There is no hold to lift on ' + cleanText(row.ref, 40));
  const decision = { ...row.decision, holdLifted: { by: cleanText(by, 120) || 'admin', at: now.toISOString() } };
  await update('applications', { id: row.id, source: 'quik1' }, { decision });
  const client = await selectOne('clients', { select: 'id,ref,name', id: eq(row.client_id) });
  await logClientEvent({ type: CLIENT_EVENT.holdLifted, client, amount: 0, ref: row.ref, comment: 'Decline hold lifted' + (by ? ' by ' + cleanText(by, 120) : '') });
  await staffNote(row.client_id, `You can send a new withdrawal request now. (${cleanText(row.ref, 40)})`);
  return { id: row.id, holdUntil: null };
}
