// Public customer endpoints for the Quik1 app. No auth: insert-only plus read-own-by-id with
// unguessable ids. Rate limited, JSON only, 16 KB body cap, everything validated and whitelisted.
//   POST /api/quik1/applications        GET /api/quik1/applications/:id
//   POST /api/quik1/signups             GET /api/quik1/signups/:id
//   POST /api/quik1/requests            GET /api/quik1/repayments/:key
//   GET  /api/quik1/available/:applicationId   available = credit_limit − outstanding principal
//   POST /api/quik1/q1                         borrower Ask Q1 (no PIN, no gateway key)
//   POST /api/quik1/push                       phone alerts: status | subscribe | unsubscribe (signed in)
import { randomBytes } from 'node:crypto';
import { wrap, json, readBody, pathParts, requireEnv, HttpError, PUBLIC_BODY_CAP } from './_lib/http.js';
import { publicLimiter, clientIp } from './_lib/ratelimit.js';
import { select, selectOne, count, upsert, eq } from './_lib/supabase.js';
import {
  wellFormedClientId, isSafeId, cleanText, cleanPhone, cleanEmail, parseAmount, parseTerm, num, toMs,
  quik1StatusLabel
} from './_lib/validate.js';
import { answerBorrower, rand } from './_lib/q1-brain.js';
import { notifyQ1Webhook } from './_lib/q1-webhook.js';
import { redeemInvite, loginBorrower, logoutBorrower, issueVerification, consumeEmailLink, guardAuth, borrowerHome, changeBorrowerPin, pinChangePending } from './_lib/borrower.js';
import { requestEmailSignIn, requestIdPhoneSignIn, requestPhoneSms, padSignIn } from './_lib/signin.js';
import { requestPinReset } from './_lib/pin-reset.js';
import { biometricStatus, registerOptions, registerCredential, loginOptions, loginCredential } from './_lib/borrower-webauthn.js';
import {
  borrowerLoans, borrowerLoan, borrowerStatements, borrowerApplications,
  createWithdrawal, addPayoutAccount, borrowerMessages, postBorrowerMessage, attachDocument,
  previewClients, previewBook, requireBorrower, renewBorrowerSession, clientLimit, LOAN_COLS,
  borrowerContracts, acceptContract
} from './_lib/borrower-book.js';
import { availabilityFromLoans } from './_lib/quik1-book.js';
import { storeBorrowerId } from './_lib/sa-id.js';
import { requireStaff } from './_lib/auth.js';
import { requireBoss } from './_lib/staff-scope.js';
import { pushStatus, pushSubscribe, pushUnsubscribe, disablePushOnLogout } from './_lib/push.js';
import { previewViewAsAllowed, idSignInLive, idPinSignInLive } from './_lib/quik1-flags.js';

const ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
const DOC_BODY_CAP = 2 * 1024 * 1024;
const REF_BASE = 1085; // the local Quik1Link numbered applications from AP-1085
const DEFAULT_REVIEWER = 'applications@ecoloans.co.za';
const PENDING_STATUS = 'Pending review';
const PENDING_NOTE = 'Your sign-up is in review. We will be in touch once a person has decided.';
// Extra fields from the app record we keep (whitelisted) under meta.raw for staff context.
// SA ID numbers are not accepted here, even under another key.
const RAW_KEYS = ['source', 'status', 'employment', 'payday', 'estIncome', 'estExpenses'];
const RAW_MAX = 60;      // short labels only; the row must stay small (it rides in every /state)
const DOCS_MAX = 5;
const DOC_NAME_MAX = 80;
// Server-side throttles that survive cold starts and horizontal scaling (the in-memory limiter
// does not): a global cap on new app applications per hour and a per-phone cap per day. A hit
// is a 429, which the app's outbox retries later rather than dropping.
const HOURLY_CAP = Math.max(1, parseInt(process.env.QUIK1_HOURLY_CAP, 10) || 60);
const PHONE_DAILY_CAP = Math.max(1, parseInt(process.env.QUIK1_PHONE_DAILY_CAP, 10) || 3);
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

export function newId(prefix) { return `${prefix}_${randomBytes(6).toString('hex')}`; }

function rawExtras(body) {
  const out = {};
  for (const k of RAW_KEYS) if (body[k] != null && body[k] !== '') out[k] = typeof body[k] === 'number' ? body[k] : cleanText(body[k], RAW_MAX);
  return out;
}
function docsOf(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, DOCS_MAX).map(d => (typeof d === 'string' ? cleanText(d, DOC_NAME_MAX) : (d && typeof d === 'object' && d.name ? cleanText(d.name, DOC_NAME_MAX) : ''))).filter(Boolean);
}
function decisionOf(row) {
  const d = row.decision && typeof row.decision === 'object' ? row.decision : null;
  if (d && (d.verdict === 'approved' || d.verdict === 'declined')) {
    return { verdict: d.verdict, amount: num(d.amount, num(row.amount)), by: cleanText(d.by || 'Ecoloans', 80), note: cleanText(d.note, 400), at: toMs(d.at) || toMs(row.decided_at) || Date.now() };
  }
  // Decided through another path (e.g. the console's own UI) without a decision blob. The note
  // stays empty: `decline_reason` is a staff-internal column and must never reach the customer.
  if (row.status === 'approved' || row.status === 'declined') {
    return { verdict: row.status, amount: num(row.amount), by: 'Ecoloans', note: '', at: toMs(row.decided_at) || toMs(row.updated_at) || Date.now() };
  }
  return null;
}

// ---- applications ---------------------------------------------------------------------------------
async function postApplication(req, res, body) {
  const name = cleanText(body.name, 120);
  if (!name) throw new HttpError(400, 'name is required');
  const phone = cleanPhone(body.phone);
  if (!phone) throw new HttpError(400, 'phone is required');
  const amount = parseAmount(body.amount);
  const id = wellFormedClientId(body.id, 'ap') || newId('ap');
  // A retried submit (client timeout, outbox resend) must answer from the stored row: its ref is
  // already assigned and staff may already have decided it.
  const saved = await selectOne('applications', { select: APP_VIEW, id: eq(id), source: eq('quik1') });
  if (saved) { json(res, 200, { id: saved.id, ref: saved.ref, status: quik1StatusLabel(saved.status), decision: decisionOf(saved) }, req); return; }
  const since = ms => new Date(Date.now() - ms).toISOString();
  const [lastHour, samePhone] = await Promise.all([
    count('applications', { source: eq('quik1'), created_at: 'gte.' + since(HOUR_MS) }),
    count('applications', { source: eq('quik1'), phone: eq(phone), created_at: 'gte.' + since(DAY_MS) })
  ]);
  if (lastHour >= HOURLY_CAP || samePhone >= PHONE_DAILY_CAP) { res.setHeader('Retry-After', '900'); throw new HttpError(429, 'Too many applications right now — please try again later'); }
  const existing = await count('applications', {}); // sequence-free ref like the local link did
  const row = {
    id,
    ref: `AP-${REF_BASE + existing}`,
    name,
    phone,
    email: cleanEmail(body.email) || null,
    amount,
    term_months: parseTerm(body.term ?? body.term_months),
    purpose: cleanText(body.purpose, 120) || 'Personal',
    net_income: Math.max(0, num(body.income ?? body.net_income, 0)),
    employer: cleanText(body.employer, 120) || null,
    job_title: cleanText(body.jobTitle ?? body.job_title, 120) || null,
    bank: cleanText(body.bank, 80) || null,
    source: 'quik1',
    status: 'new',
    meta: {
      surplus: num(body.surplus, 0),
      submittedAt: toMs(body.submittedAt) || Date.now(),
      client: 'quik1',
      docs: docsOf(body.docs),
      raw: rawExtras(body)
    }
  };
  // ignore-duplicates makes a retried submit with the same client id idempotent.
  await upsert('applications', [row], 'id', { ignoreDuplicates: true, returning: false });
  json(res, 201, { id, ref: row.ref, status: 'Needs decision' }, req);
}

const APP_VIEW = 'id,ref,status,amount,decision,decided_at,updated_at'; // never decline_reason

async function getApplication(req, res, id) {
  if (!isSafeId(id)) throw new HttpError(400, 'bad id');
  const row = await selectOne('applications', { select: APP_VIEW, id: eq(id), source: eq('quik1') });
  if (!row) throw new HttpError(404, 'Application not found');
  json(res, 200, { id: row.id, status: quik1StatusLabel(row.status), decision: decisionOf(row) }, req);
}

// ---- signups --------------------------------------------------------------------------------------
async function postSignup(req, res, body) {
  const name = cleanText(body.name, 120);
  if (!name) throw new HttpError(400, 'name is required');
  const id = wellFormedClientId(body.id, 'su') || newId('su');
  // Pending until a person decides. An SA ID number in the body is ignored so an older
  // app build still gets this screen instead of a 400. The number is not stored.
  const row = {
    id,
    status: PENDING_STATUS,
    name,
    phone: cleanPhone(body.phone) || null,
    email: cleanEmail(body.email) || null,
    employment: cleanText(body.employment, 80) || null,
    employer: cleanText(body.employer, 120) || null,
    income: Math.max(0, num(body.income, 0)),
    payday: cleanText(body.payday, 40) || null,
    reviewer: DEFAULT_REVIEWER,
    note: PENDING_NOTE,
    meta: { submittedAt: toMs(body.submittedAt) || Date.now(), client: 'quik1' }
  };
  await upsert('q1_signups', [row], 'id', { ignoreDuplicates: true, returning: false });
  json(res, 201, { id, status: row.status, decidedAt: null, by: null, note: row.note }, req);
}

async function getSignup(req, res, id) {
  if (!isSafeId(id)) throw new HttpError(400, 'bad id');
  const row = await selectOne('q1_signups', { select: 'id,status,decided_at,decided_by,note', id: eq(id) });
  if (!row) throw new HttpError(404, 'Signup not found');
  json(res, 200, { id: row.id, status: row.status, decidedAt: toMs(row.decided_at), by: row.decided_by || null, note: row.note || '' }, req);
}

// ---- requests -------------------------------------------------------------------------------------
async function postRequest(req, res, body) {
  const type = cleanText(body.type, 80);
  if (!type) throw new HttpError(400, 'type is required');
  const id = wellFormedClientId(body.id, 'rq') || newId('rq');
  const row = {
    id, type,
    detail: cleanText(body.detail, 400),
    name: cleanText(body.name, 120),
    to: cleanEmail(body.to) || DEFAULT_REVIEWER,
    status: 'New',
    meta: { submittedAt: toMs(body.at ?? body.submittedAt) || Date.now(), client: 'quik1' }
  };
  await upsert('q1_requests', [row], 'id', { ignoreDuplicates: true, returning: false });
  json(res, 201, { id, status: 'New' }, req);
}

// ---- repayments -----------------------------------------------------------------------------------
// Keys are scoped to one customer record (`app:<applicationId>`, written by staff); the bare
// `app` the local original used would be one global flag shown to every customer, so it is
// answered with null without touching the table.
async function getRepayment(req, res, key) {
  if (!isSafeId(key)) throw new HttpError(400, 'bad key');
  if (key.indexOf(':') < 0) { json(res, 200, null, req); return; }
  const row = await selectOne('q1_repayments', { select: 'key,ok,by,at', key: eq(key) });
  json(res, 200, row ? { ok: !!row.ok, by: row.by || 'Admin', at: toMs(row.at) } : null, req);
}


// Credit still open on this client's book. The session is required; an application id is not a login.
async function getAvailableForApplication(req, res, applicationId) {
  const { client } = await requireBorrower(req);
  if (!isSafeId(applicationId)) throw new HttpError(400, 'bad id');
  const app = await selectOne('applications', { select: 'id,client_id,status,amount,source', id: eq(applicationId), source: eq('quik1') });
  if (!app || app.client_id !== client.id) throw new HttpError(404, 'Application not found');
  const loans = await select('loans', { select: LOAN_COLS, client_id: eq(client.id) });
  // The same rule engine as the home screen: credit comes back as each instalment is collected.
  json(res, 200, {
    application_id: app.id,
    ...availabilityFromLoans(loans, { limit: await clientLimit(client.id) }),
    server_time: new Date().toISOString()
  }, req);
}

// Borrower Ask Q1. Public like the other Quik1 routes: no PIN, no session secret.
// Answers from the account brief the phone already shows. An optional application id
// adds that one row's status. Never the staff book, never q1_requests.
async function postBorrowerQ1(req, res) {
  const body = await readBody(req, PUBLIC_BODY_CAP);
  const message = cleanText(body.message ?? body.text, 500);
  if (!message) throw new HttpError(400, 'message is required');
  // Newlines stay: the brief is one "Label: value" per line.
  const brief = String(body.brief == null ? '' : body.brief).replace(/\u0000/g, '').slice(0, 2000);
  let extra = '';
  const applicationId = cleanText(body.applicationId, 80);
  if (isSafeId(applicationId)) {
    try {
      const row = await selectOne('applications', { select: 'id,status,amount,source', id: eq(applicationId), source: eq('quik1') });
      if (row) extra = 'Application status: ' + quik1StatusLabel(row.status) + (row.amount != null ? ' for ' + rand(row.amount) : '');
    } catch { /* the brief is enough */ }
  }
  const result = answerBorrower(message, brief, extra);
  await notifyQ1Webhook({ source: 'quik1-q1', page: cleanText(body.screen, 40), message });
  json(res, 200, { reply: result.reply, go: result.go, connected: true }, req);
}

function setCookies(res, list) {
  if (list && list.length) res.setHeader('Set-Cookie', list.length === 1 ? list[0] : list);
}

async function postRedeem(req, res) {
  const out = await redeemInvite(req, await readBody(req, PUBLIC_BODY_CAP), res);
  setCookies(res, out.cookies);
  json(res, 200, { ok: true, accountRef: out.accountRef }, req);
}

async function postBorrowerLogin(req, res) {
  const out = await loginBorrower(req, await readBody(req, PUBLIC_BODY_CAP), res);
  if (out && out.verifyRequired) {
    json(res, 200, {
      verifyRequired: true,
      contactStaff: !!out.contactStaff,
      verifyToken: out.verifyToken || undefined
    }, req);
    return;
  }
  setCookies(res, out.cookies);
  json(res, 200, { ok: true, accountRef: out.accountRef }, req);
}

async function postVerify(req, res) {
  await guardAuth(req, res);
  const out = await issueVerification(req, await readBody(req, PUBLIC_BODY_CAP));
  setCookies(res, out.cookies);
  json(res, 200, { sent: true }, req);
}

async function postVerifyEmail(req, res) {
  await guardAuth(req, res);
  const out = await consumeEmailLink(req, await readBody(req, PUBLIC_BODY_CAP));
  setCookies(res, out.cookies);
  json(res, 200, { ok: true, accountRef: out.accountRef }, req);
}

async function postSignInEmail(req, res) {
  const started = Date.now();
  let out;
  try {
    out = await requestEmailSignIn(req, await readBody(req, PUBLIC_BODY_CAP), res);
  } finally {
    await padSignIn(started);
  }
  setCookies(res, out.cookies);
  json(res, 200, out.body, req);
}

async function postSignInSms(req, res) {
  const started = Date.now();
  let out;
  try {
    out = await requestPhoneSms(req, await readBody(req, PUBLIC_BODY_CAP), res);
  } finally {
    await padSignIn(started);
  }
  if (out && out.accountRef) {
    setCookies(res, out.cookies);
    json(res, 200, { ok: true, accountRef: out.accountRef }, req);
    return;
  }
  setCookies(res, out.cookies);
  json(res, 200, out.body, req);
}

async function postSignInId(req, res) {
  const started = Date.now();
  let out;
  try {
    out = await requestIdPhoneSignIn(req, await readBody(req, PUBLIC_BODY_CAP), res);
  } finally {
    await padSignIn(started);
  }
  if (out && out.accountRef) {
    setCookies(res, out.cookies);
    json(res, 200, { ok: true, accountRef: out.accountRef }, req);
    return;
  }
  if (out && out.body) {
    setCookies(res, out.cookies);
    json(res, 200, out.body, req);
    return;
  }
  const cookies = out && out.cookies;
  const rest = Object.assign({}, out || {});
  delete rest.cookies;
  setCookies(res, cookies);
  json(res, 200, rest, req);
}

async function postWebauthn(req, res) {
  const body = await readBody(req, PUBLIC_BODY_CAP);
  const op = body && body.op;
  if (op === 'register-options') return json(res, 200, await registerOptions(req), req);
  if (op === 'register') return json(res, 200, await registerCredential(req, body), req);
  if (op === 'login-options') return json(res, 200, await loginOptions(req, body), req);
  if (op === 'login') {
    const out = await loginCredential(req, body);
    setCookies(res, out.cookies);
    return json(res, 200, { ok: true, accountRef: out.accountRef }, req);
  }
  throw new HttpError(404, 'Not found');
}

async function postIdentity(req, res) {
  await guardAuth(req, res);
  const { borrower } = await requireBorrower(req);
  const body = await readBody(req, PUBLIC_BODY_CAP);
  const out = await storeBorrowerId(borrower.id, body.idNumber ?? body.idnum);
  json(res, 200, { idMasked: out.idMasked }, req);
}

async function postSetNewPin(req, res) {
  await changeBorrowerPin(req, await readBody(req, PUBLIC_BODY_CAP), res);
  json(res, 200, { ok: true }, req);
}

async function postBorrowerLogout(req, res) {
  // Alerts stop with the sign-out. This runs first, while the session can still be read.
  await disablePushOnLogout(req);
  const out = await logoutBorrower(req);
  setCookies(res, out.cookies);
  json(res, 200, { ok: true }, req);
}

// Phone alerts. Signed-in borrowers only; the body names the step.
async function postPush(req, res) {
  const body = await readBody(req, PUBLIC_BODY_CAP);
  const op = body && body.op;
  if (op === 'status') return json(res, 200, await pushStatus(req, body), req);
  if (op === 'subscribe') return json(res, 200, await pushSubscribe(req, body), req);
  if (op === 'unsubscribe') return json(res, 200, await pushUnsubscribe(req), req);
  throw new HttpError(404, 'Not found');
}

async function getMe(req, res) {
  const home = await borrowerHome(req);
  if (home && home.identified === true) {
    const renewed = await renewBorrowerSession(req);
    if (renewed) setCookies(res, [renewed]);
  }
  json(res, 200, home, req);
}

export default wrap('quik1', async (req, res) => {
  requireEnv(ENV);
  const rl = publicLimiter.check(clientIp(req));
  res.setHeader('X-RateLimit-Limit', String(publicLimiter.limit));
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
  if (!rl.ok) { res.setHeader('Retry-After', String(rl.retryAfter)); throw new HttpError(429, 'Too many requests'); }

  const [head, id, ...rest] = pathParts(req, 'quik1');
  if (rest.length) throw new HttpError(404, 'Not found');
  const method = req.method;

  if (head === 'applications') {
    if (!id && method === 'POST') return postApplication(req, res, await readBody(req, PUBLIC_BODY_CAP));
    if (!id && method === 'GET') return json(res, 200, await borrowerApplications(req), req);
    if (id && method === 'GET') return getApplication(req, res, id);
  } else if (head === 'withdrawals') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return json(res, 201, await createWithdrawal(req, await readBody(req, PUBLIC_BODY_CAP)), req);
  } else if (head === 'contracts') {
    // GET lists the client's loan contracts; POST /contracts/<id> signs one (PIN or Face ID first).
    if (!id && (method === 'GET' || method === 'HEAD')) return json(res, 200, await borrowerContracts(req), req);
    if (id && method === 'POST') return json(res, 200, await acceptContract(req, id, await readBody(req, PUBLIC_BODY_CAP), clientIp(req)), req);
    throw new HttpError(405, 'Method not allowed');
  } else if (head === 'payout-account') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return json(res, 201, await addPayoutAccount(req, await readBody(req, PUBLIC_BODY_CAP)), req);
  } else if (head === 'documents') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return json(res, 201, await attachDocument(req, await readBody(req, DOC_BODY_CAP)), req);
  } else if (head === 'loans') {
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    if (!id) return json(res, 200, await borrowerLoans(req), req);
    if (rest.length) throw new HttpError(404, 'Not found');
    return json(res, 200, await borrowerLoan(req, id), req);
  } else if (head === 'statements') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    return json(res, 200, await borrowerStatements(req), req);
  } else if (head === 'messages') {
    if (id) throw new HttpError(404, 'Not found');
    if (method === 'GET' || method === 'HEAD') return json(res, 200, await borrowerMessages(req), req);
    if (method === 'POST') return json(res, 201, await postBorrowerMessage(req, await readBody(req, PUBLIC_BODY_CAP)), req);
    throw new HttpError(405, 'Method not allowed');
  } else if (head === 'signups') {
    if (!id && method === 'POST') return postSignup(req, res, await readBody(req, PUBLIC_BODY_CAP));
    if (id && method === 'GET') return getSignup(req, res, id);
  } else if (head === 'requests') {
    if (!id && method === 'POST') return postRequest(req, res, await readBody(req, PUBLIC_BODY_CAP));
  } else if (head === 'repayments') {
    if (id && method === 'GET') return getRepayment(req, res, id);
  } else if (head === 'available') {
    if (id && method === 'GET') return getAvailableForApplication(req, res, id);
  } else if (head === 'q1') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postBorrowerQ1(req, res);
  } else if (head === 'invites') {
    if (id !== 'redeem' || rest.length) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postRedeem(req, res);
  } else if (head === 'login') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postBorrowerLogin(req, res);
  } else if (head === 'pin-reset') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    const started = Date.now();
    let out;
    try { out = await requestPinReset(req, await readBody(req, PUBLIC_BODY_CAP)); } finally { await padSignIn(started); }
    return json(res, 200, out, req);
  } else if (head === 'pin') {
    if (id) throw new HttpError(404, 'Not found');
    if (method === 'GET' || method === 'HEAD') return json(res, 200, await pinChangePending(req), req);
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postSetNewPin(req, res);
  } else if (head === 'verify') {
    if (!id && method === 'POST') return postVerify(req, res);
    if (id === 'email' && !rest.length && method === 'POST') return postVerifyEmail(req, res);
    throw new HttpError(404, 'Not found');
  } else if (head === 'signin') {
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    if (id === 'email' && !rest.length) return postSignInEmail(req, res);
    if (id === 'id' && !rest.length) {
      // ID number + PIN is on unless switched off. ID + cellphone needs its own flag; the
      // body decides which one this is. With both off it is the same answer as an unknown route.
      if (!idSignInLive() && !idPinSignInLive()) throw new HttpError(404, 'Not found');
      return postSignInId(req, res);
    }
    if (id === 'sms' && !rest.length) return postSignInSms(req, res);
    throw new HttpError(404, 'Not found');
  } else if (head === 'webauthn') {
    if (id) throw new HttpError(404, 'Not found');
    if (method === 'GET' || method === 'HEAD') return json(res, 200, await biometricStatus(req), req);
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postWebauthn(req, res);
  } else if (head === 'push') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postPush(req, res);
  } else if (head === 'identity') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postIdentity(req, res);
  } else if (head === 'logout') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return postBorrowerLogout(req, res);
  } else if (head === 'preview') {
    if (!previewViewAsAllowed(req)) throw new HttpError(404, 'Not found');
    await requireStaff(req);
    await requireBoss(req);
    if (!id && (method === 'GET' || method === 'HEAD')) {
      return json(res, 200, { enabled: true, clients: await previewClients() }, req);
    }
    if (id && !rest.length && (method === 'GET' || method === 'HEAD')) {
      return json(res, 200, await previewBook(id), req);
    }
    throw new HttpError(405, 'Method not allowed');
  } else if (head === 'me') {
    if (id) throw new HttpError(404, 'Not found');
    if (method !== 'GET' && method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    return getMe(req, res);
  } else {
    throw new HttpError(404, 'Not found');
  }
  throw new HttpError(405, 'Method not allowed');
});
