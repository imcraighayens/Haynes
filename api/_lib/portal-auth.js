// EcoLoans website client portal: who may sign in, and how.
// For now: ID number + PIN (the Quik1 PIN staff set in Ledger). Nothing here changes Quik1 sign-in.
// The one-time code step is kept but off. PORTAL_LOGIN_CODE=1 turns it back on once a code can
// really be delivered; until then it only works for the test clients on a preview.
//
// Live, it answers on PORTAL_HOST only, and only once SIGN_IN_OPEN is true. A preview only ever
// signs in the test clients. Anyone else gets the same refusal as a wrong PIN.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError, header } from './http.js';
import { select, selectOne, insert, update, patchWhere, count, eq } from './supabase.js';
import { apiRole } from './hosts.js';
import { isSameOrigin } from './auth.js';
import { isProductionDeployment } from './quik1-flags.js';
import { cookies, mintBorrowerToken, requestIsSecure, sessionSecret, SESSION_COOKIE } from './quik1-session.js';
import { guardAuth, logAuthAttempt, lockoutMs, maxPinAttempts, ownPinRequired } from './borrower.js';
import { borrowerForId } from './signin.js';
import { requireBorrower } from './borrower-book.js';
import { hashPin, isPin, verifyPin, enterPinMessage } from './pin.js';
import { hmacKey, idHmac, normaliseSaId, maskCell } from './sa-id.js';
import { CLIENT_EVENT, logClientEvent } from './activity.js';
import { switchOf } from './portal-switch.js';

export const PORTAL_COOKIE = 'eco_portal';
export const PENDING_COOKIE = 'eco_portal_code';
export const CODE_MS = 5 * 60 * 1000;
export const IDLE_MS = 15 * 60 * 1000;
export const MAX_SESSION_MS = 8 * 60 * 60 * 1000;
export const TRIES = 3;
const WINDOW_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Without a code a four-digit PIN stands alone, so a day allows few wrong tries. A new PIN clears them.
const dayTries = () => (codeStepOn() ? 20 : 6);
const WINDOW_SIGNINS = 8; // right or wrong, so parallel guesses cannot slip past the count
const CODES_PER_HOUR = 10;
const REFUSED = 'That ID number and PIN don’t match.';
const CODE_REFUSED = 'That code isn’t right, or it has expired.';
const SESSION_ID = /^ps_[0-9a-f]{32}$/;

// The Ledger client kept for testing ("TEST - Craig"). Not a real borrower.
const DEFAULT_TEST_CLIENTS = 'c1796247504249';

export function testClients() {
  return String(process.env.PORTAL_TEST_CLIENTS || DEFAULT_TEST_CLIENTS).split(',').map(s => s.trim()).filter(Boolean);
}

export const PORTAL_HOST = 'my.ecoloan.co.za';
export function codeStepOn() { return process.env.PORTAL_LOGIN_CODE === '1'; }

// Live: staff turn access on per client in Ledger. Preview: the test clients only, unless turned off.
async function allowed(req, clientId) {
  const row = await switchOf(clientId);
  if (isProductionDeployment(req)) return !!row && row.enabled === true;
  return testClients().includes(clientId) && (!row || row.enabled === true);
}

// The live switch for the client website. PORTAL_OPEN exists for tests.
const OPEN = true;
export const signInOpen = () => (process.env.PORTAL_OPEN ? process.env.PORTAL_OPEN === '1' : OPEN);

// Money requests from the website wait for the new pricing: an approval today would still write the
// old 35% contract. Set to true once the new pricing is in. PORTAL_REQUESTS exists for tests.
const REQUESTS = false;
export const requestsOpen = () => (process.env.PORTAL_REQUESTS ? process.env.PORTAL_REQUESTS === '1' : REQUESTS);

const hostsOf = req => ['x-forwarded-host', 'host'].flatMap(n => String(header(req, n) || '').split(',')).map(h => h.trim().toLowerCase()).filter(Boolean);

export function assertPortalOpen(req) {
  const role = apiRole(header(req, 'x-forwarded-host'), header(req, 'host'));
  const hosts = hostsOf(req);
  const live = isProductionDeployment(req) || hosts.includes(PORTAL_HOST);
  const ours = signInOpen() && hosts.length > 0 && hosts.every(h => h === PORTAL_HOST);
  if (role === 'staff' || role === 'borrower' || role === 'conflict' || (live && !ours)) throw new HttpError(404, 'Not found');
}

export function assertPost(req) {
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
  if (!isSameOrigin(req)) throw new HttpError(403, 'Not allowed');
}

function secret() {
  const s = sessionSecret();
  if (!s) throw new HttpError(503, 'Sign-in is not set up on this address');
  return s;
}

function mac(label, value) {
  return createHmac('sha256', secret()).update('eco-portal|' + label + '|' + value).digest('hex');
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

function setCookie(req, name, value, seconds) {
  return [`${name}=${value}`, 'Path=/api/portal', 'HttpOnly', ...(requestIsSecure(req) ? ['Secure'] : []),
    'SameSite=Strict', `Max-Age=${value ? seconds : 0}`].join('; ');
}

// Same slow work whether or not the account exists.
let decoy;
async function pinMatches(pin, stored) {
  decoy = decoy || hashPin('8302');
  const real = typeof stored === 'string' && stored.startsWith('scrypt$');
  const hit = await verifyPin(pin, real ? stored : await decoy);
  return real && hit;
}

function locked(b, now) {
  if (!b || b.pin_hash === 'locked') return true;
  if (b.locked_at) return new Date(b.locked_at).getTime() + lockoutMs() > now;
  return (b.failed_attempts || 0) >= maxPinAttempts();
}

const BORROWER_COLS = 'id,client_id,pin_hash,failed_attempts,locked_at';

async function findBorrower(digits) {
  if (hmacKey()) {
    const found = await borrowerForId(idHmac(digits));
    if (found) return found;
  }
  // The test clients can also be found without the lookup key.
  const rows = await select('clients', { select: 'id,id_number,deleted_at', id: `in.(${testClients().join(',')})` });
  const hit = (rows || []).filter(c => !c.deleted_at && normaliseSaId(c.id_number) === digits);
  return hit.length === 1 ? selectOne('q1_borrowers', { select: BORROWER_COLS, client_id: eq(hit[0].id) }) : null;
}

function tries(subject, ms, kind) {
  return count('q1_auth_attempts', { subject_hash: eq(subject), kind: eq(kind), created_at: 'gte.' + new Date(Date.now() - ms).toISOString() });
}

function tooMany(res) {
  res.setHeader('Retry-After', '900');
  throw new HttpError(429, 'Too many tries. Wait 15 minutes, or use Forgot PIN.');
}

// Writes the try, then counts it with the others.
async function countTry(subject, kind, borrowerId, req) {
  await logAuthAttempt(borrowerId || null, kind, req, subject);
  return tries(subject, WINDOW_MS, kind);
}

async function pinSetAt(clientId) {
  const row = await selectOne('q1_temp_pin_sets', { select: 'created_at', client_id: eq(clientId), order: 'created_at.desc' });
  return row && row.created_at ? new Date(row.created_at).getTime() : 0;
}

async function clientFor(borrower) {
  const c = await selectOne('clients', { select: 'id,ref,name,phone,deleted_at', id: eq(borrower.client_id) });
  return c && !c.deleted_at ? c : null;
}

async function issueCode(req, borrower, client) {
  const now = Date.now();
  if (!testClients().includes(client.id)) throw new HttpError(401, REFUSED);
  const sent = await count('q1_otp_challenges', { borrower_id: eq(borrower.id), created_at: 'gte.' + new Date(now - 3600000).toISOString() });
  if (sent >= CODES_PER_HOUR) throw new HttpError(429, 'Too many codes. Try again in an hour.');
  await patchWhere('q1_otp_challenges', { borrower_id: eq(borrower.id), consumed_at: 'is.null' }, { consumed_at: new Date(now).toISOString() });
  const id = 'qo_' + randomBytes(16).toString('hex');
  const device = randomBytes(32).toString('hex');
  const code = String(randomInt(100000, 1000000));
  await insert('q1_otp_challenges', [{
    id, borrower_id: borrower.id, channel: 'email', purpose: 'signin',
    token_hash: mac('code', id + '|' + code),
    device_hash: createHash('sha256').update(device).digest('hex'),
    expires_at: new Date(now + CODE_MS).toISOString()
  }], { returning: false });
  return {
    body: { step: 'code', sentTo: maskCell(client.phone) || 'your number on file', minutes: CODE_MS / 60000, testCode: code },
    cookie: setCookie(req, PENDING_COOKIE, id + '.' + device, CODE_MS / 1000)
  };
}

export async function startSignIn(req, res, body) {
  secret();
  await guardAuth(req, res);
  const pin = String((body && body.pin) || '');
  const digits = normaliseSaId(String((body && body.idNumber) || ''));
  if (!digits) throw new HttpError(400, 'Enter your 13-digit ID number');
  if (!isPin(pin)) throw new HttpError(400, enterPinMessage());
  const subject = mac('id', digits);
  const borrower = await findBorrower(digits);
  // A new PIN from staff clears the pause, so the client can use it straight away.
  const fresh = borrower ? await pinSetAt(borrower.client_id) : 0;
  const span = ms => Math.max(1000, Math.min(ms, Date.now() - fresh));
  if (await tries(subject, span(WINDOW_MS), 'id_phone') >= TRIES || await tries(subject, span(DAY_MS), 'id_phone') >= dayTries()) tooMany(res);
  if (await countTry(mac('start', digits), 'id_phone', null, req) > WINDOW_SIGNINS) tooMany(res);
  const ok = await pinMatches(pin, borrower && borrower.pin_hash);
  const client = borrower && ok && !locked(borrower, Date.now()) ? await clientFor(borrower) : null;
  if (!client || !(await allowed(req, client.id))) {
    await logAuthAttempt(borrower ? borrower.id : null, 'id_phone', req, subject);
    const n = await tries(subject, span(WINDOW_MS), 'id_phone');
    if (n === TRIES && borrower) {
      await logClientEvent({ type: CLIENT_EVENT.wrongPin, borrowerId: borrower.id, comment: TRIES + ' failed sign-ins on the EcoLoans website. Paused for 15 minutes.' });
    }
    throw new HttpError(401, REFUSED);
  }
  if (codeStepOn()) return issueCode(req, borrower, client);
  return { body: { ok: true, mustChoosePin: await ownPinRequired(borrower.id) }, cookie: await openPortalSession(req, borrower) };
}

async function pending(req) {
  const [id, device] = String(cookies(req)[PENDING_COOKIE] || '').split('.');
  if (!/^qo_[0-9a-f]{32}$/.test(id || '') || !/^[0-9a-f]{64}$/.test(device || '')) throw new HttpError(401, 'Sign in again');
  const row = await selectOne('q1_otp_challenges', { select: 'id,borrower_id,token_hash,device_hash,expires_at,consumed_at', id: eq(id) });
  if (!row || !same(row.device_hash, createHash('sha256').update(device).digest('hex'))) throw new HttpError(401, 'Sign in again');
  return row;
}

const loadBorrower = id => selectOne('q1_borrowers', { select: BORROWER_COLS, id: eq(id) });

export async function resendCode(req, res) {
  if (!codeStepOn()) throw new HttpError(404, 'Not found');
  await guardAuth(req, res);
  const row = await pending(req);
  // A code that was used, or burnt by wrong tries, cannot be swapped for a fresh one.
  if (row.consumed_at) throw new HttpError(401, 'Sign in again');
  const borrower = await loadBorrower(row.borrower_id);
  const client = borrower && !locked(borrower, Date.now()) ? await clientFor(borrower) : null;
  if (!client) throw new HttpError(401, 'Sign in again');
  return issueCode(req, borrower, client);
}

export async function finishSignIn(req, res, body) {
  if (!codeStepOn()) throw new HttpError(404, 'Not found');
  await guardAuth(req, res);
  const row = await pending(req);
  if (row.consumed_at || new Date(row.expires_at).getTime() <= Date.now()) throw new HttpError(401, CODE_REFUSED);
  const n = await countTry(mac('try', row.id), 'email', row.borrower_id, req);
  const good = n <= TRIES && same(row.token_hash, mac('code', row.id + '|' + String((body && body.code) || '').trim()));
  if (!good) {
    if (n < TRIES) throw new HttpError(401, CODE_REFUSED);
    await patchWhere('q1_otp_challenges', { id: eq(row.id), consumed_at: 'is.null' }, { consumed_at: new Date().toISOString() });
    if (n === TRIES) await logClientEvent({ type: CLIENT_EVENT.wrongPin, borrowerId: row.borrower_id, comment: TRIES + ' wrong sign-in codes on the EcoLoans website, after the right PIN.' });
    throw new HttpError(401, 'Three wrong codes. Sign in again.', { code: 'restart' });
  }
  const used = await patchWhere('q1_otp_challenges', { id: eq(row.id), consumed_at: 'is.null' }, { consumed_at: new Date().toISOString() });
  if (!used.length) throw new HttpError(401, CODE_REFUSED);
  const borrower = await loadBorrower(row.borrower_id);
  if (!borrower || locked(borrower, Date.now()) || !(await clientFor(borrower)) || !(await allowed(req, borrower.client_id))) throw new HttpError(401, 'Sign in again');
  const cookie = await openPortalSession(req, borrower);
  return { body: { ok: true, mustChoosePin: await ownPinRequired(borrower.id) }, cookies: [cookie, setCookie(req, PENDING_COOKIE, '', 0)] };
}

// One website session at a time. The Quik1 phone session is left alone.
async function openPortalSession(req, borrower) {
  const now = Date.now();
  await patchWhere('q1_sessions', { borrower_id: eq(borrower.id), id: 'ilike.ps_%', revoked_at: 'is.null' }, { revoked_at: new Date(now).toISOString() });
  const id = 'ps_' + randomBytes(16).toString('hex');
  await insert('q1_sessions', [{ id, borrower_id: borrower.id, client_id: borrower.client_id, expires_at: new Date(now + IDLE_MS).toISOString() }], { returning: false });
  return setCookie(req, PORTAL_COOKIE, id + '.' + mac('session', id), MAX_SESSION_MS / 1000);
}

function sessionId(req) {
  const [id, sig] = String(cookies(req)[PORTAL_COOKIE] || '').split('.');
  return SESSION_ID.test(id || '') && same(sig, mac('session', id)) ? id : '';
}

// Returns the signed-in client, plus `as`: the same request carrying a Quik1 session for the
// same row, so the existing Quik1 book functions can be reused without editing them.
export async function requirePortal(req, { choosingPin = false } = {}) {
  const id = sessionId(req);
  if (!id) throw new HttpError(401, 'Sign in required');
  const row = await selectOne('q1_sessions', { select: 'id,borrower_id,client_id,created_at', id: eq(id) });
  if (!row) throw new HttpError(401, 'Sign in required');
  const now = Date.now();
  if (row.created_at && now - new Date(row.created_at).getTime() > MAX_SESSION_MS) throw new HttpError(401, 'Sign in required');
  const token = mintBorrowerToken({ sid: id, bid: row.borrower_id, cid: row.client_id }, now);
  const as = { method: req.method, url: req.url, query: req.query, socket: req.socket, headers: { ...req.headers, cookie: SESSION_COOKIE + '=' + token.token } };
  const who = await requireBorrower(as); // checks revoked, expired, binding and deleted client
  if (!choosingPin && await ownPinRequired(who.borrower.id)) throw new HttpError(403, 'Choose your own PIN first', { code: 'choose_pin' });
  await update('q1_sessions', { id }, { expires_at: new Date(now + IDLE_MS).toISOString() });
  return { ...who, as };
}

// A fresh session after the PIN was typed again: the book only accepts money requests and
// signatures from a session confirmed in the last few minutes.
export async function confirmedSession(req, who) {
  const cookie = await openPortalSession(req, { id: who.borrower.id, client_id: who.client.id });
  const value = cookie.split(';')[0];
  return { cookie, who: await requirePortal({ method: req.method, url: req.url, query: req.query, socket: req.socket, headers: { ...req.headers, cookie: value } }) };
}

export async function confirmPin(req, res, who, pin) {
  await guardAuth(req, res);
  if (!isPin(String(pin || ''))) throw new HttpError(400, enterPinMessage());
  const borrower = await loadBorrower(who.borrower.id);
  if (!locked(borrower, Date.now()) && await pinMatches(pin, borrower.pin_hash)) return;
  const n = await countTry(mac('confirm', who.session.id), 'pin', borrower.id, req);
  if (n < TRIES) throw new HttpError(403, 'That PIN isn’t right. Nothing was sent.');
  await patchWhere('q1_sessions', { id: eq(who.session.id), revoked_at: 'is.null' }, { revoked_at: new Date().toISOString() });
  await logClientEvent({ type: CLIENT_EVENT.wrongPin, borrowerId: borrower.id, comment: TRIES + ' wrong PINs on the EcoLoans website after sign-in. Signed out.' });
  throw new HttpError(401, 'Three wrong PINs. You’ve been signed out.');
}

export async function signOut(req) {
  const id = sessionId(req);
  if (id) await patchWhere('q1_sessions', { id: eq(id), revoked_at: 'is.null' }, { revoked_at: new Date().toISOString() });
  return setCookie(req, PORTAL_COOKIE, '', 0);
}
