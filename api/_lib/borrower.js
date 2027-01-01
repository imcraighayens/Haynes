// Staff invites and borrower PIN sign-in.
// A new device is confirmed by an email link when borrower email is live.
// When it is not, that sign-in fails closed: no sender call, no link, no challenge.
// ID sign-in matches a keyed HMAC stored on the Ledger client row, or the copy of
// that key the Quik1 account keeps (filed when staff give access or set a PIN).
// The raw ID number is not logged, stored again, or returned.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError, header } from './http.js';
import { select, selectOne, insert, update, patchWhere, count, eq } from './supabase.js';
import { isSafeId, cleanEmail } from './validate.js';
import { hashPin, verifyPin, isPin, isWrongLengthPin, isLegacyPin, isVerifiablePin, isChosenPin, chosenPinMessage, enterPinMessage, pinNotAcceptedMessage, legacyPinMessage, QUIK1_PIN_LENGTH } from './pin.js';
import { idHmac, phoneHmac, normaliseSaId, normaliseCell, maskCell, clientsWithId, hmacKey, fileBorrowerIdKey } from './sa-id.js';
import { borrowerBook, requireBorrower } from './borrower-book.js';
import { staffIdentity, bearerToken } from './auth.js';
import { borrowerPinLive } from './quik1-flags.js';
import { quik1Off, switchOf, setSwitch, openQuik1 } from './portal-switch.js';
import { logClientEvent, CLIENT_EVENT, WRONG_PIN_ALERT_AT } from './activity.js';
import { apiRole } from './hosts.js';
import { clientIp, authLimiter, createLimiter } from './ratelimit.js';
import { borrowerEmailLive, emailSender } from './email.js';
import {
  sessionSecret, mintBorrowerToken, newSessionId, readSession, readDeviceRef, readKnownDevice, readPendingDevice,
  sessionCookie, deviceCookie, knownDeviceCookie, clearKnownCookie, clearSessionCookie,
  pendingDeviceCookie, clearPendingCookie, requestIsSecure,
  clearPinChangeCookie
} from './quik1-session.js';

const INVITE_CODE = /^[0-9a-f]{64}$/;
const ACCOUNT_REF = /^qb_[0-9a-f]{32}$/;
const LOCKED_PLACEHOLDER = 'locked';
const PIN_SET_RACE = 'This client changed while you were setting the PIN. Try again.';
const TEMP_PIN_LIMIT = 5;
const TEMP_PIN_WINDOW_MS = 15 * 60 * 1000;

// Per staff member and per client. The database count is the limit that survives a
// cold start. This limiter blunts a burst on one warm instance the same way auth does.
export const tempPinLimiter = createLimiter({ limit: TEMP_PIN_LIMIT, windowMs: TEMP_PIN_WINDOW_MS });

export function inviteTtlMs() {
  const h = parseInt(process.env.QUIK1_INVITE_TTL_HOURS, 10);
  const hours = Number.isFinite(h) && h >= 1 && h <= 24 * 14 ? h : 72;
  return hours * 3600 * 1000;
}

export function maxPinAttempts() {
  const n = parseInt(process.env.QUIK1_PIN_MAX_ATTEMPTS, 10);
  return Number.isFinite(n) && n >= 3 && n <= 10 ? n : 5;
}

export function lockoutMs() {
  const n = parseInt(process.env.QUIK1_LOCKOUT_MINUTES, 10);
  const minutes = Number.isFinite(n) && n >= 5 && n <= 24 * 60 ? n : 15;
  return minutes * 60 * 1000;
}

function otpTtlMs() {
  const n = parseInt(process.env.QUIK1_OTP_TTL_MINUTES, 10);
  const minutes = Number.isFinite(n) && n >= 1 && n <= 60 ? n : 15;
  return minutes * 60 * 1000;
}

export function authIpHash(ip) {
  return createHash('sha256').update(`q1-auth|${sessionSecret() || 'unset'}|${ip}`).digest('hex');
}

export function assertAuthRate(req, res) {
  const rl = authLimiter.check(clientIp(req) || 'unknown');
  if (!rl.ok) {
    if (res) res.setHeader('Retry-After', String(rl.retryAfter));
    throw new HttpError(429, 'Too many attempts');
  }
}

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const ATTEMPT_CAP = 30;

async function assertAttemptBudget(req, res) {
  const ipHash = authIpHash(clientIp(req) || 'unknown');
  const since = new Date(Date.now() - ATTEMPT_WINDOW_MS).toISOString();
  let n = 0;
  try {
    n = await count('q1_auth_attempts', { ip_hash: eq(ipHash), created_at: 'gte.' + since });
  } catch {
    throw new HttpError(503, 'Server not configured');
  }
  if (n >= ATTEMPT_CAP) {
    if (res) res.setHeader('Retry-After', '900');
    throw new HttpError(429, 'Too many attempts');
  }
}

export async function guardAuth(req, res) {
  assertAuthRate(req, res);
  await assertAttemptBudget(req, res);
}

const ATTEMPT_KEEP_MS = 90 * 24 * 3600 * 1000;

async function noteAttempt(borrowerId, kind, req, subjectHash, ipHash) {
  const row = {
    id: 'qa_' + randomBytes(8).toString('hex'),
    borrower_id: borrowerId || null,
    kind,
    ip_hash: ipHash || authIpHash(clientIp(req) || 'unknown'),
    expires_at: new Date(Date.now() + ATTEMPT_KEEP_MS).toISOString()
  };
  if (subjectHash) row.subject_hash = subjectHash;
  try {
    await insert('q1_auth_attempts', [row]);
  } catch {
    throw new HttpError(503, 'Server not configured');
  }
}

export async function logAuthAttempt(borrowerId, kind, req, subjectHash, ipHash) {
  return noteAttempt(borrowerId, kind, req, subjectHash, ipHash);
}

export function hashInviteCode(code) {
  return createHash('sha256').update(String(code), 'utf8').digest('hex');
}

function inviteLink(req, code) {
  const rawHost = (header(req, 'x-forwarded-host') || header(req, 'host') || '').split(',')[0].trim().toLowerCase();
  const host = /^[a-z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : '';
  // Only the borrower site and local dev serve /quik1 to clients. A link made anywhere else
  // (the Ledger, the API's own address, a preview build) opens on quik1.app, never on that host:
  // a preview address asks for a Vercel login and has no Quik1 for the client.
  const role = host ? apiRole(host, '') : 'open';
  if (role !== 'borrower' && role !== 'open') return `https://quik1.app/quik1/#invite=${code}`;
  const rawProto = (header(req, 'x-forwarded-proto') || 'https').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';
  const origin = host ? `${proto}://${host}` : '';
  return `${origin}/quik1/#invite=${code}`;
}

// A link that tells a phone which Quik1 account it is signing in to. It carries no
// secret: the PIN is still needed, and a new phone is only trusted inside the
// 24-hour window staff open by setting a PIN or resetting the phone.
function accountLink(req, accountRef) {
  return inviteLink(req, 'x').replace(/#invite=x$/, '#account=' + accountRef);
}

function requireSessionSecret() {
  if (!sessionSecret()) throw new HttpError(503, 'Server not configured');
}

async function liveClient(clientId) {
  if (!isSafeId(clientId)) throw new HttpError(400, 'bad id');
  const client = await selectOne('clients', {
    select: 'id,ref,name,bank,deleted_at',
    id: eq(clientId)
  });
  if (!client || client.deleted_at) throw new HttpError(404, 'Client not found');
  return client;
}

function inviteState(row, now = Date.now()) {
  if (!row) return 'missing';
  if (row.revoked_at) return 'revoked';
  if (row.redeemed_at) return 'redeemed';
  if (new Date(row.expires_at).getTime() <= now) return 'expired';
  return 'open';
}

const ACCESS_LABEL = {
  none: 'No access',
  invited: 'Invited',
  pin: 'PIN set',
  locked: 'Locked',
  revoked: 'Revoked',
  unavailable: 'Quik1 access not set up yet'
};

function missingTable(err) {
  const code = err && err.code ? String(err.code) : '';
  const msg = String((err && err.message) || '');
  return code === '42P01' || code === 'PGRST205' || /42P01|PGRST205/.test(msg);
}

function columnMissing(err) {
  const code = err && err.code ? String(err.code) : '';
  const msg = String((err && err.message) || '');
  return code === '42703' || code === 'PGRST204' || /42703|PGRST204/.test(msg);
}

function schemaMissing(err) {
  return missingTable(err) || columnMissing(err);
}

function migrationPending() {
  return new HttpError(503, "Set PIN isn't available yet.", { code: 'migration_pending' });
}

// True only when that table is absent. A live empty table is false.
async function relationMissing(table) {
  try {
    await selectOne(table, { select: 'id', limit: 1 });
    return false;
  } catch (err) {
    if (missingTable(err)) return true;
    throw err;
  }
}

function notSetUp() {
  return new HttpError(503, ACCESS_LABEL.unavailable);
}

function accessFrom(borrower, invites, now = Date.now()) {
  const list = Array.isArray(invites) ? invites : [];
  const open = list.find(row => inviteState(row, now) === 'open') || null;
  const newest = list[0] || null;
  const hasPin = !!(borrower && typeof borrower.pin_hash === 'string' && borrower.pin_hash.startsWith('scrypt$'));
  const staffLocked = !!(borrower && (borrower.pin_hash === LOCKED_PLACEHOLDER || (borrower.locked_at && !hasPin)));
  let access = 'none';
  if (open) access = 'invited';
  else if (hasPin && isLocked(borrower)) access = 'locked';
  else if (hasPin) access = 'pin';
  else if (staffLocked) access = 'revoked';
  else if (newest && inviteState(newest, now) === 'revoked') access = 'revoked';
  return { access, open };
}

function accessPayload(client, borrower, invites, now = Date.now()) {
  const view = accessFrom(borrower, invites, now);
  const mapped = (invites || []).map(row => ({
    id: row.id,
    state: inviteState(row, now),
    expiresAt: row.expires_at,
    createdAt: row.created_at
  }));
  return {
    ready: true,
    clientRef: client.ref || '',
    locked: !!(borrower && (borrower.locked_at || borrower.pin_hash === LOCKED_PLACEHOLDER)),
    hasPin: !!(borrower && borrower.pin_hash && String(borrower.pin_hash).startsWith('scrypt$')),
    access: view.access,
    accessLabel: ACCESS_LABEL[view.access],
    pinStatus: borrowerPinStatus(borrower, now),
    expiresAt: view.open ? view.open.expires_at : null,
    inviteId: view.open ? view.open.id : null,
    invites: mapped
  };
}

function unavailablePayload(client) {
  return {
    ready: false,
    clientRef: (client && client.ref) || '',
    locked: false,
    hasPin: false,
    access: 'unavailable',
    accessLabel: ACCESS_LABEL.unavailable,
    pinStatus: 'None',
    expiresAt: null,
    inviteId: null,
    invites: []
  };
}

async function revokeOpenInvites(clientId, nowIso) {
  await patchWhere('q1_invites', {
    client_id: eq(clientId),
    redeemed_at: 'is.null',
    revoked_at: 'is.null'
  }, { revoked_at: nowIso });
}

async function revokeSessions(borrowerId, nowIso) {
  await patchWhere('q1_sessions', {
    borrower_id: eq(borrowerId),
    revoked_at: 'is.null'
  }, { revoked_at: nowIso });
}

async function revokeDevices(borrowerId, nowIso) {
  try {
    await patchWhere('q1_devices', {
      borrower_id: eq(borrowerId),
      revoked_at: 'is.null'
    }, { revoked_at: nowIso });
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
}

const TEMP_PIN_CLEAR = {
  temp_pin_hash: null,
  temp_pin_expires_at: null,
  temp_pin_spent_hash: null,
  pin_change_hash: null,
  pin_change_expires_at: null
};

// Clears leftover temporary-PIN and pin-change columns. Those columns stay in the
// schema and are not read at sign-in. A missing column means that migration is
// not applied yet, so the older borrower update still proceeds.
async function clearTempPinState(borrowerId, nowIso, extra = {}) {
  const patch = { ...TEMP_PIN_CLEAR, ...extra, updated_at: nowIso };
  try {
    await update('q1_borrowers', { id: borrowerId }, patch);
  } catch (err) {
    if (!columnMissing(err)) throw err;
    await update('q1_borrowers', { id: borrowerId }, { ...extra, updated_at: nowIso });
  }
}

// A new invite is the reset. The previous PIN stops working until this code is redeemed.
// A new invite also clears any leftover temporary-PIN columns. The login PIN stops
// working until this code is redeemed.
async function lockUntilRedeem(clientId, nowIso) {
  const borrower = await selectOne('q1_borrowers', {
    select: 'id,client_id',
    client_id: eq(clientId)
  });
  if (!borrower) return;
  await clearTempPinState(borrower.id, nowIso, {
    pin_hash: LOCKED_PLACEHOLDER,
    failed_attempts: maxPinAttempts(),
    locked_at: nowIso,
    device_reset_until: null
  });
  await revokeSessions(borrower.id, nowIso);
  await revokeDevices(borrower.id, nowIso);
  await revokePasskeys(borrower.id, nowIso);
}

// The client still uses the website portal, so the shared PIN stays and only Quik1 closes.
async function shutQuik1Only(clientId, nowIso) {
  await setSwitch(clientId, { quik1_off: true }, 'ledger');
  const borrower = await selectOne('q1_borrowers', { select: 'id,client_id', client_id: eq(clientId) });
  if (!borrower) return;
  await patchWhere('q1_sessions', { borrower_id: eq(borrower.id), id: 'ilike.qs_%', revoked_at: 'is.null' }, { revoked_at: nowIso });
  await revokeDevices(borrower.id, nowIso);
  await revokePasskeys(borrower.id, nowIso);
}

async function revokePasskeys(borrowerId, nowIso) {
  try {
    await patchWhere('q1_webauthn_credentials', {
      borrower_id: eq(borrowerId),
      revoked_at: 'is.null'
    }, { revoked_at: nowIso });
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
}

export async function createInvite(req, clientId, now = Date.now()) {
  const client = await liveClient(clientId);
  const nowIso = new Date(now).toISOString();
  try {
    await revokeOpenInvites(client.id, nowIso);
    await lockUntilRedeem(client.id, nowIso);
    await openQuik1(client.id, staffActor(req));
    const code = randomBytes(32).toString('hex');
    const id = 'qi_' + randomBytes(8).toString('hex');
    const who = staffIdentity(req);
    const createdBy = who && who.email ? String(who.email).slice(0, 80) : 'ledger';
    const expiresAt = new Date(now + inviteTtlMs()).toISOString();
    await insert('q1_invites', [{
      id,
      client_id: client.id,
      code_hash: hashInviteCode(code),
      expires_at: expiresAt,
      created_by: createdBy
    }]);
    return {
      inviteId: id,
      expiresAt,
      code,
      link: inviteLink(req, code),
      clientRef: client.ref || ''
    };
  } catch (err) {
    if (missingTable(err)) throw notSetUp();
    throw err;
  }
}

export async function revokeInvite(inviteId) {
  if (!isSafeId(inviteId)) throw new HttpError(400, 'bad id');
  const nowIso = new Date().toISOString();
  try {
    const rows = await patchWhere('q1_invites', {
      id: eq(inviteId),
      redeemed_at: 'is.null',
      revoked_at: 'is.null'
    }, { revoked_at: nowIso });
    if (!rows.length) {
      const row = await selectOne('q1_invites', { select: 'id', id: eq(inviteId) });
      if (!row) throw new HttpError(404, 'Invite not found');
    }
  } catch (err) {
    if (missingTable(err)) throw notSetUp();
    throw err;
  }
  return { ok: true };
}

const ACCESS_BORROWER = 'id,locked_at,failed_attempts,pin_hash,temp_pin_hash,temp_pin_expires_at,device_reset_until';

async function borrowerForAccess(clientId) {
  try {
    return await selectOne('q1_borrowers', {
      select: ACCESS_BORROWER,
      client_id: eq(clientId)
    });
  } catch (err) {
    if (!columnMissing(err)) throw err;
    return await selectOne('q1_borrowers', {
      select: 'id,locked_at,failed_attempts,pin_hash',
      client_id: eq(clientId)
    });
  }
}

// Active when a scrypt login PIN is stored. No hash and no digits.
// Leftover temp_pin_* values are not a login PIN.
export function borrowerPinStatus(borrower) {
  if (!borrower) return 'None';
  if (typeof borrower.pin_hash === 'string' && borrower.pin_hash.startsWith('scrypt$')) return 'Active';
  return 'None';
}

export async function listInvites(clientId) {
  const client = await liveClient(clientId);
  try {
    const borrower = await borrowerForAccess(client.id);
    const invites = await select('q1_invites', {
      select: 'id,expires_at,revoked_at,redeemed_at,created_at',
      client_id: eq(client.id),
      order: 'created_at.desc',
      limit: 10
    });
    return accessPayload(client, borrower, invites || []);
  } catch (err) {
    if (missingTable(err)) return unavailablePayload(client);
    throw err;
  }
}

// Staff list for the Ledger's Quik1 page: each live client with a one-word Quik1 status.
// The phone is masked and the ID number is only a yes or no. No full number, account
// number, PIN hash, or invite code.
// Clients whose PIN is for the website portal only. They are not on Quik1.
async function portalOnlyClients() {
  try {
    return new Set((await select('portal_access', { select: 'client_id,quik1_off' }) || []).filter(r => r.quik1_off).map(r => r.client_id));
  } catch (err) {
    if (missingTable(err)) return new Set();
    throw err;
  }
}

export async function listAccessClients(now = Date.now()) {
  const [clients, withId] = await Promise.all([
    select('clients', { select: 'id,ref,name,phone,deleted_at', order: 'name.asc' }),
    clientsWithId()
  ]);
  let borrowers = [];
  let invites = [];
  let devices = [];
  try {
    [borrowers, invites, devices] = await Promise.all([
      accessBorrowers(),
      select('q1_invites', { select: 'client_id,expires_at,revoked_at,redeemed_at' }),
      liveDevices(now)
    ]);
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
  const shut = await portalOnlyClients();
  const linked = new Set((devices || []).map(d => d && d.borrower_id));
  const pinOf = {};
  const accountOf = {};
  for (const b of borrowers || []) {
    if (!b || !b.client_id) continue;
    accountOf[b.client_id] = b;
    if (shut.has(b.client_id)) continue;
    const locked = !!b.locked_at || b.pin_hash === LOCKED_PLACEHOLDER;
    pinOf[b.client_id] = locked ? 'locked' : (String(b.pin_hash || '').startsWith('scrypt$') ? 'active' : 'none');
  }
  const invited = new Set();
  for (const row of invites || []) {
    if (row && row.client_id && inviteState(row, now) === 'open') invited.add(row.client_id);
  }
  return {
    clients: (clients || []).filter(c => c && !c.deleted_at).map(c => ({
      id: c.id,
      ref: c.ref || '',
      name: String(c.name || '').trim().slice(0, 120),
      quik1: pinOf[c.id] === 'active' ? 'active' : (invited.has(c.id) ? 'invited' : (pinOf[c.id] === 'locked' ? 'locked' : 'none')),
      phone: maskCell(c.phone),
      hasId: withId.has(c.id),
      ...accountView(accountOf[c.id], linked, now)
    }))
  };
}

// Before the activation migration these columns are absent; the list still loads.
async function accessBorrowers() {
  try {
    return await select('q1_borrowers', { select: 'id,client_id,pin_hash,locked_at,device_reset_until,phone_activated_at,own_pin_required' });
  } catch (err) {
    if (!columnMissing(err)) throw err;
    return await select('q1_borrowers', { select: 'id,client_id,pin_hash,locked_at' });
  }
}

async function liveDevices(now) {
  try {
    return await select('q1_devices', { select: 'borrower_id', revoked_at: 'is.null', expires_at: 'gt.' + new Date(now).toISOString() });
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

function accountView(b, linked, now) {
  const until = b && b.device_reset_until && new Date(b.device_reset_until).getTime() > now ? b.device_reset_until : null;
  return {
    linked: !!(b && linked.has(b.id)),
    linkUntil: until,
    activatedAt: (b && b.phone_activated_at) || null,
    ownPinRequired: !!(b && b.own_pin_required)
  };
}

// Staff revoke. Open links die, and a PIN that was already set stops working
// until the client opens a new invite and chooses another PIN.
export async function revokeAccess(clientId) {
  const client = await liveClient(clientId);
  const nowIso = new Date().toISOString();
  try {
    await revokeOpenInvites(client.id, nowIso);
    const portal = await switchOf(client.id);
    if (portal && portal.enabled) await shutQuik1Only(client.id, nowIso);
    else await lockUntilRedeem(client.id, nowIso);
    await clearActivation(client.id);
  } catch (err) {
    if (missingTable(err)) throw notSetUp();
    throw err;
  }
  return listInvites(client.id);
}

let dummyHash = '';
function blankPin() {
  return '0'.repeat(QUIK1_PIN_LENGTH);
}
async function dummyPinHash() {
  if (!dummyHash) dummyHash = await hashPin(blankPin());
  return dummyHash;
}
async function burnPinTime(pin) {
  await verifyPin(isVerifiablePin(pin) ? pin : blankPin(), await dummyPinHash());
}

function rejectPin() {
  throw new HttpError(401, pinNotAcceptedMessage());
}

function rejectLegacyPin() {
  throw new HttpError(401, legacyPinMessage());
}

function rejectPinShape() {
  throw new HttpError(400, enterPinMessage());
}

// A previous length is not a second accepted PIN. It gets the same staff-reset
// sentence as a wrong PIN, and it does not count toward lockout.
function rejectLegacyOrShape(pin) {
  if (isLegacyPin(pin)) rejectLegacyPin();
  if (isWrongLengthPin(pin)) rejectPinShape();
}

const DEVICE_NOT_LINKED = "This phone isn't linked yet. Please contact EcoLoans and we'll reset your access.";

function deviceNotLinked() {
  throw new HttpError(403, DEVICE_NOT_LINKED, { code: 'device_not_linked', deviceNotLinked: true });
}

// True only when a new device can be confirmed by email. borrowerEmailLive is the gate:
// a test sender installed while that is false is not called and does not count as live.
function canEmailNewDevice(req, address) {
  if (!borrowerEmailLive(req) || !address) return false;
  const mail = emailSender(req);
  return !!(mail && mail.enabled);
}

function lockedError() {
  throw new HttpError(423, 'Quik1 is locked. Ask your loan officer to set a new PIN.');
}

function lockActive(borrower, now = Date.now()) {
  if (!borrower || !borrower.locked_at) return false;
  return new Date(borrower.locked_at).getTime() + lockoutMs() > now;
}

// Failed-attempt lockout only. The invite/revoke sentinel is pin_hash 'locked', and that is not this.
function failedAttemptLocked(borrower, now = Date.now()) {
  if (!borrower || borrower.pin_hash === LOCKED_PLACEHOLDER) return false;
  if (typeof borrower.pin_hash !== 'string' || !borrower.pin_hash.startsWith('scrypt$')) return false;
  if ((borrower.failed_attempts || 0) >= maxPinAttempts() && !borrower.locked_at) return true;
  return lockActive(borrower, now);
}

// Revoke and a new invite both leave pin_hash 'locked'. A lock with no scrypt PIN is the same leftover lock.
function accessLocked(row) {
  if (!row) return false;
  if (row.pin_hash === LOCKED_PLACEHOLDER) return true;
  const scrypt = typeof row.pin_hash === 'string' && row.pin_hash.startsWith('scrypt$');
  return !scrypt && !!row.locked_at;
}

// Writes the real login PIN. Clears a failed-attempt lock on a scrypt row, and
// replaces a leftover invite or revoke lock: pin_hash 'locked', or locked_at
// with a hash that is not scrypt. The patch stores the new hash, clears the
// lock, and nulls leftover temp_pin_* columns.
function loginPinPatch(row, pinHash, nowIso, deviceUntil) {
  const replacedLock = accessLocked(row);
  const unlocked = failedAttemptLocked(row);
  const patch = {
    pin_hash: pinHash,
    failed_attempts: 0,
    locked_at: null,
    device_reset_until: deviceUntil,
    ...TEMP_PIN_CLEAR,
    updated_at: nowIso
  };
  return { patch, unlocked, replacedLock };
}

async function clearExpiredLock(borrower, now = Date.now()) {
  if (!borrower || !borrower.locked_at) return borrower;
  if (lockActive(borrower, now)) return borrower;
  if (borrower.pin_hash === LOCKED_PLACEHOLDER) return borrower;
  const nowIso = new Date(now).toISOString();
  await update('q1_borrowers', { id: borrower.id }, {
    failed_attempts: 0,
    locked_at: null,
    updated_at: nowIso
  });
  borrower.failed_attempts = 0;
  borrower.locked_at = null;
  return borrower;
}

function isLocked(borrower, now = Date.now()) {
  if (!borrower) return false;
  if (borrower.pin_hash === LOCKED_PLACEHOLDER) return true;
  if ((borrower.failed_attempts || 0) >= maxPinAttempts() && !borrower.locked_at) return true;
  return lockActive(borrower, now);
}

async function noteFailure(borrower, kind, req) {
  await noteAttempt(borrower && borrower.id, kind, req);
  const next = Math.min(maxPinAttempts(), (borrower.failed_attempts || 0) + 1);
  const nowIso = new Date().toISOString();
  const patch = {
    failed_attempts: next,
    updated_at: nowIso
  };
  if (next >= maxPinAttempts()) patch.locked_at = nowIso;
  await update('q1_borrowers', { id: borrower.id }, patch);
  borrower.failed_attempts = next;
  if (next >= maxPinAttempts()) {
    await logClientEvent({ type: CLIENT_EVENT.locked, borrowerId: borrower.id, comment: next + ' wrong PIN tries. Quik1 is locked until staff set a new PIN.' });
  } else if (next === WRONG_PIN_ALERT_AT) {
    await logClientEvent({ type: CLIENT_EVENT.wrongPin, borrowerId: borrower.id, comment: next + ' wrong PIN tries in a row' });
  }
  if (next >= maxPinAttempts()) {
    borrower.locked_at = nowIso;
    lockedError();
  }
  rejectPin();
}

async function openSession(borrower, now = Date.now()) {
  requireSessionSecret();
  // A PIN made for the website portal only does not open Quik1, whichever way they sign in.
  if (await quik1Off(borrower.client_id)) rejectPin();
  const nowIso = new Date(now).toISOString();
  await update('q1_borrowers', { id: borrower.id }, {
    failed_attempts: 0,
    locked_at: null,
    updated_at: nowIso
  });
  await revokeSessions(borrower.id, nowIso);
  const sid = newSessionId();
  const minted = mintBorrowerToken({ sid, bid: borrower.id, cid: borrower.client_id }, now);
  if (!minted) throw new HttpError(503, 'Server not configured');
  await insert('q1_sessions', [{
    id: sid,
    borrower_id: borrower.id,
    client_id: borrower.client_id,
    expires_at: new Date(minted.exp).toISOString()
  }]);
  return { minted, accountRef: borrower.id };
}

function hashDeviceToken(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

function deviceTtlMs() {
  const days = parseInt(process.env.QUIK1_DEVICE_TTL_DAYS, 10);
  const n = Number.isFinite(days) && days >= 1 && days <= 365 ? days : 90;
  return n * 24 * 3600 * 1000;
}

async function trustDevice(borrowerId, now = Date.now(), { newPhone = false } = {}) {
  const token = randomBytes(32).toString('hex');
  const id = 'qd_' + randomBytes(8).toString('hex');
  const nowIso = new Date(now).toISOString();
  await insert('q1_devices', [{
    id,
    borrower_id: borrowerId,
    token_hash: hashDeviceToken(token),
    last_seen_at: nowIso,
    expires_at: new Date(now + deviceTtlMs()).toISOString()
  }]);
  // Only the paths that let a phone in for the first time say so. A refreshed
  // token, or a Face ID sign-in on a phone already trusted, is not a new phone.
  if (newPhone) await logClientEvent({ type: CLIENT_EVENT.newPhone, borrowerId, comment: 'Signed in on a phone not used before' });
  return { token, id };
}

async function deviceRecognised(req, borrowerId) {
  const token = readKnownDevice(req);
  if (!token) return '';
  const row = await selectOne('q1_devices', {
    select: 'id,borrower_id,revoked_at,expires_at',
    token_hash: eq(hashDeviceToken(token)),
    borrower_id: eq(borrowerId)
  });
  if (!row || row.revoked_at || row.borrower_id !== borrowerId) return '';
  if (!row.expires_at || new Date(row.expires_at).getTime() <= Date.now()) return '';
  // The phone keeps the link it has. Its life is extended and the same cookie is sent
  // back with a fresh lifetime. Swapping in a new link on every sign-in lost the phone
  // whenever the reply carrying the new one did not reach it (weak signal, app closed).
  const now = Date.now();
  await update('q1_devices', { id: row.id }, {
    last_seen_at: new Date(now).toISOString(),
    expires_at: new Date(now + deviceTtlMs()).toISOString()
  });
  return token;
}

export function authCookies(minted, accountRef, req, deviceToken) {
  const secure = requestIsSecure(req);
  const out = [sessionCookie(minted.token, minted.exp, secure), deviceCookie(accountRef, secure)];
  if (deviceToken) out.push(knownDeviceCookie(deviceToken, secure));
  return out;
}

const INVITE_MISS = 'We could not match these details to an invite.';

async function clientByIdentity(rawId, rawPhone) {
  const digits = normaliseSaId(rawId);
  const cell = normaliseCell(rawPhone);
  if (!digits || !cell || !hmacKey()) return null;
  let rows;
  try {
    rows = await select('clients', {
      select: 'id,deleted_at',
      id_hmac: eq(idHmac(digits)),
      phone_hmac: eq(phoneHmac(rawPhone)),
      deleted_at: 'is.null',
      limit: 2
    });
  } catch (err) {
    if (missingTable(err)) return null;
    throw err;
  }
  if (!rows || rows.length !== 1 || rows[0].deleted_at) return null;
  return rows[0];
}

async function openInviteForClient(clientId) {
  const rows = await select('q1_invites', {
    select: 'id,client_id,expires_at,revoked_at,redeemed_at',
    client_id: eq(clientId),
    order: 'created_at.desc',
    limit: 10
  });
  return (rows || []).find(row => inviteState(row) === 'open') || null;
}

export async function redeemInvite(req, body, res) {
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  requireSessionSecret();
  assertAuthRate(req, res);
  const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : '';
  const pin = typeof body.pin === 'string' ? body.pin : '';
  const pinConfirm = typeof body.pinConfirm === 'string' ? body.pinConfirm : '';
  if (!isChosenPin(pin) || !isChosenPin(pinConfirm)) throw new HttpError(400, chosenPinMessage());
  if (pin !== pinConfirm) throw new HttpError(400, 'PINs do not match');
  const rawIdEarly = body && (body.idNumber || body.id) ? String(body.idNumber || body.id) : '';
  const rawPhoneEarly = body && (body.phone || body.cellphone) ? String(body.phone || body.cellphone) : '';
  // ID and cellphone are not a second factor. The invite code (the staff-issued
  // token) is required. Identity alone must not claim, set a PIN, or end a session.
  if (!INVITE_CODE.test(code)) {
    throw new HttpError(rawIdEarly || rawPhoneEarly ? 400 : 410, rawIdEarly || rawPhoneEarly ? INVITE_MISS : 'This invite is no longer valid');
  }

  try {
    await assertAttemptBudget(req, res);
  } catch (err) {
    if (err instanceof HttpError && err.status === 503 && await relationMissing('q1_invites')) throw notSetUp();
    throw err;
  }

  try {
  const rawId = body && (body.idNumber || body.id) ? String(body.idNumber || body.id) : '';
  const rawPhone = body && (body.phone || body.cellphone) ? String(body.phone || body.cellphone) : '';
  const withIdentity = !!(rawId || rawPhone);
  const row = await selectOne('q1_invites', {
    select: 'id,client_id,expires_at,revoked_at,redeemed_at',
    code_hash: eq(hashInviteCode(code))
  });
  if (!row || inviteState(row) !== 'open') {
    throw new HttpError(withIdentity ? 400 : 410, withIdentity ? INVITE_MISS : 'This invite is no longer valid');
  }
  if (withIdentity) {
    if (!hmacKey()) throw new HttpError(503, 'Sign-in is not available');
    const client = await clientByIdentity(rawId, rawPhone);
    if (!client || client.id !== row.client_id) throw new HttpError(400, INVITE_MISS);
  }
  await liveClient(row.client_id);
  const already = await selectOne('q1_borrowers', {
    select: 'id,client_id,pin_hash',
    client_id: eq(row.client_id)
  });
  if (already && typeof already.pin_hash === 'string' && already.pin_hash.startsWith('scrypt$')) {
    throw new HttpError(400, 'This account already has a PIN. Contact us to reset it.');
  }

  const pinHash = await hashPin(pin);
  const nowIso = new Date().toISOString();
  const consumed = await patchWhere('q1_invites', {
    id: eq(row.id),
    redeemed_at: 'is.null',
    revoked_at: 'is.null',
    expires_at: 'gt.' + nowIso
  }, { redeemed_at: nowIso });
  if (!consumed.length) throw new HttpError(410, 'This invite is no longer valid');

  let borrower = await selectOne('q1_borrowers', {
    select: 'id,client_id',
    client_id: eq(row.client_id)
  });
  if (borrower) {
    await clearTempPinState(borrower.id, nowIso, {
      pin_hash: pinHash,
      failed_attempts: 0,
      locked_at: null,
      device_reset_until: null,
      ...(await ownPinRequired(borrower.id) ? { own_pin_required: false } : {})
    });
  } else {
    const id = 'qb_' + randomBytes(16).toString('hex');
    await insert('q1_borrowers', [{
      id,
      client_id: row.client_id,
      pin_hash: pinHash,
      failed_attempts: 0,
      locked_at: null
    }]);
    borrower = { id, client_id: row.client_id };
  }
  await revokeDevices(borrower.id, nowIso);
  await fileBorrowerIdKey(borrower.id, row.client_id);
  const device = await trustDevice(borrower.id, Date.now(), { newPhone: true });
  const { minted, accountRef } = await openSession(borrower);
  return { accountRef, cookies: authCookies(minted, accountRef, req, device.token) };
  } catch (err) {
    if (missingTable(err)) throw notSetUp();
    throw err;
  }
}

export async function startBorrowerSession(borrower, req, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  await clearTempPinState(borrower.id, nowIso);
  const device = await trustDevice(borrower.id, now);
  const { minted, accountRef } = await openSession(borrower, now);
  const secure = requestIsSecure(req);
  return {
    accountRef,
    deviceId: device.id,
    cookies: [...authCookies(minted, accountRef, req, device.token), clearPinChangeCookie(secure)]
  };
}

function ttlMinutes() {
  return Math.max(1, Math.round(otpTtlMs() / 60000));
}

function verifyCooldownMs() {
  const n = parseInt(process.env.QUIK1_VERIFY_COOLDOWN_SECONDS, 10);
  const seconds = Number.isFinite(n) && n >= 30 && n <= 300 ? n : 60;
  return seconds * 1000;
}

function verifyHourlyCap() {
  const n = parseInt(process.env.QUIK1_VERIFY_HOURLY_CAP, 10);
  return Number.isFinite(n) && n >= 1 && n <= 20 ? n : 5;
}

function sigEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

function mintVerifyTicket(accountRef, now = Date.now()) {
  const exp = now + 10 * 60 * 1000;
  const sig = createHmac('sha256', sessionSecret()).update(`q1v|${accountRef}|${exp}`).digest('base64url');
  return `${exp}.${sig}`;
}

function ticketOk(accountRef, token, now = Date.now()) {
  if (!sessionSecret() || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const exp = Number(token.slice(0, dot));
  const sig = token.slice(dot + 1);
  if (!Number.isFinite(exp) || exp < now || exp > now + 15 * 60 * 1000) return false;
  const expected = createHmac('sha256', sessionSecret()).update(`q1v|${accountRef}|${exp}`).digest('base64url');
  return sigEqual(sig, expected);
}

async function clientEmail(clientId) {
  const client = await selectOne('clients', {
    select: 'id,email,deleted_at',
    id: eq(clientId)
  });
  if (!client || client.deleted_at) return '';
  return cleanEmail(client.email) || '';
}

function offerVerification(req, borrower) {
  if (!borrowerEmailLive(req)) deviceNotLinked();
  const mail = emailSender(req);
  return clientEmail(borrower.client_id).then(email => {
    const ready = !!(mail.enabled && email);
    const body = {
      verifyRequired: true,
      contactStaff: !ready,
      cookies: []
    };
    if (ready) body.verifyToken = mintVerifyTicket(borrower.id);
    return body;
  });
}

async function assertVerifyBudget(borrowerId) {
  const latest = await selectOne('q1_otp_challenges', {
    select: 'id,created_at',
    borrower_id: eq(borrowerId),
    order: 'created_at.desc'
  });
  if (latest && latest.created_at && Date.now() - new Date(latest.created_at).getTime() < verifyCooldownMs()) {
    throw new HttpError(429, 'Wait before requesting another link');
  }
  const since = new Date(Date.now() - 3600 * 1000).toISOString();
  const n = await count('q1_otp_challenges', { borrower_id: eq(borrowerId), created_at: 'gte.' + since });
  if (n >= verifyHourlyCap()) throw new HttpError(429, 'Too many verification messages');
}

async function invalidateChallenges(borrowerId, nowIso) {
  await patchWhere('q1_otp_challenges', {
    borrower_id: eq(borrowerId),
    consumed_at: 'is.null'
  }, { consumed_at: nowIso });
}

function verifyPageLink(req, token) {
  const rawHost = (header(req, 'x-forwarded-host') || header(req, 'host') || '').split(',')[0].trim().toLowerCase();
  const host = /^[a-z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : '';
  if (host && apiRole(host, '') === 'staff') return `https://quik1.app/quik1/#verify=${token}`;
  const rawProto = (header(req, 'x-forwarded-proto') || 'https').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';
  const origin = host ? `${proto}://${host}` : '';
  return `${origin}/quik1/#verify=${token}`;
}

function hashToken(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

export async function issueVerification(req, body) {
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  requireSessionSecret();
  const accountRef = typeof body.accountRef === 'string' ? body.accountRef.trim() : '';
  const ticket = typeof body.verifyToken === 'string' ? body.verifyToken : '';
  if (!ACCOUNT_REF.test(accountRef) || !ticketOk(accountRef, ticket)) {
    throw new HttpError(401, 'Sign in again');
  }
  const borrower = await selectOne('q1_borrowers', {
    select: 'id,client_id',
    id: eq(accountRef)
  });
  if (!borrower) throw new HttpError(401, 'Sign in again');
  if (!borrowerEmailLive(req)) deviceNotLinked();
  const to = await clientEmail(borrower.client_id);
  const mail = emailSender(req);
  if (!mail.enabled || !to) throw new HttpError(503, 'Email verification unavailable');
  await assertVerifyBudget(borrower.id);
  const nowIso = new Date().toISOString();
  await invalidateChallenges(borrower.id, nowIso);
  const pending = randomBytes(32).toString('hex');
  const token = randomBytes(32).toString('hex');
  const id = 'qo_' + randomBytes(8).toString('hex');
  const minutes = ttlMinutes();
  await insert('q1_otp_challenges', [{
    id,
    borrower_id: borrower.id,
    channel: 'email',
    token_hash: hashToken(token),
    device_hash: hashToken(pending),
    expires_at: new Date(Date.now() + otpTtlMs()).toISOString(),
    consumed_at: null
  }]);
  const link = verifyPageLink(req, token);
  let sent = { sent: false };
  try {
    sent = await mail.send(to, 'Confirm your Quik1 phone', `Open this link on the phone that asked for it. It expires in ${minutes} minutes.\n${link}`);
  } catch {
    sent = { sent: false };
  }
  if (!sent || !sent.sent) {
    await update('q1_otp_challenges', { id }, { consumed_at: new Date().toISOString() });
    throw new HttpError(503, 'Email verification unavailable');
  }
  return {
    sent: true,
    cookies: [pendingDeviceCookie(pending, Math.ceil(otpTtlMs() / 1000), requestIsSecure(req))]
  };
}

export async function consumeEmailLink(req, body) {
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  requireSessionSecret();
  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(401, 'This link is no longer valid');
  const challenge = await selectOne('q1_otp_challenges', {
    select: 'id,borrower_id,token_hash,device_hash,expires_at,consumed_at,channel',
    token_hash: eq(hashToken(token))
  });
  if (!challenge || challenge.channel !== 'email' || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
    throw new HttpError(401, 'This link is no longer valid');
  }
  if (!deviceMatches(req, challenge)) throw new HttpError(401, 'Open the link on the phone that asked for it');
  const borrower = await selectOne('q1_borrowers', {
    select: 'id,client_id,pin_hash,failed_attempts,locked_at',
    id: eq(challenge.borrower_id)
  });
  if (!borrower) throw new HttpError(401, 'This link is no longer valid');
  if (isLocked(borrower)) lockedError();
  const consumed = await patchWhere('q1_otp_challenges', {
    id: eq(challenge.id),
    consumed_at: 'is.null'
  }, { consumed_at: new Date().toISOString() });
  if (!consumed.length) throw new HttpError(401, 'This link is no longer valid');
  try { await liveClient(borrower.client_id); }
  catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new HttpError(401, 'This link is no longer valid');
    throw e;
  }
  return finishVerified(req, borrower);
}

async function finishVerified(req, borrower) {
  await clearTempPinState(borrower.id, new Date().toISOString());
  const device = await trustDevice(borrower.id, Date.now(), { newPhone: true });
  const { minted, accountRef } = await openSession(borrower);
  const secure = requestIsSecure(req);
  return {
    accountRef,
    cookies: [...authCookies(minted, accountRef, req, device.token), clearPendingCookie(secure)]
  };
}

export function deviceMatches(req, challenge) {
  const pending = readPendingDevice(req);
  if (!pending || !challenge || typeof challenge.device_hash !== 'string') return false;
  return sigEqual(hashToken(pending), challenge.device_hash);
}

// Two scrypt checks, always. A miss and a hit spend the same work. The second
// check is a decoy so a missing hash does not return faster than a real one.
async function comparePins(pin, realHash) {
  const realStored = typeof realHash === 'string' && realHash.startsWith('scrypt$') ? realHash : null;
  const dummy = await dummyPinHash();
  const probe = isVerifiablePin(pin) ? pin : blankPin();
  const [realHit] = await Promise.all([
    verifyPin(probe, realStored || dummy),
    verifyPin(probe, dummy)
  ]);
  return { realOk: !!(realStored && realHit) };
}

function staffActor(req) {
  const who = staffIdentity(req);
  if (who && who.email) return String(who.email).slice(0, 80);
  const token = bearerToken(req);
  if (token) return 'key:' + createHash('sha256').update(token).digest('hex').slice(0, 16);
  return 'ledger';
}

function chosenPair(body) {
  const pin = body && typeof body.pin === 'string' ? body.pin : '';
  const pinConfirm = body && typeof body.pinConfirm === 'string' ? body.pinConfirm : '';
  if (!isChosenPin(pin) || !isChosenPin(pinConfirm)) {
    throw new HttpError(400, chosenPinMessage());
  }
  if (pin !== pinConfirm) throw new HttpError(400, 'PINs do not match');
  return pin;
}

async function assertTempPinRate(req, res, clientId) {
  const actor = staffActor(req);
  const since = new Date(Date.now() - TEMP_PIN_WINDOW_MS).toISOString();
  let byActor = 0;
  let byClient = 0;
  try {
    byActor = await count('q1_temp_pin_sets', { actor: eq(actor), created_at: 'gte.' + since });
    byClient = await count('q1_temp_pin_sets', { client_id: eq(clientId), created_at: 'gte.' + since });
  } catch (err) {
    if (schemaMissing(err)) throw migrationPending();
    throw err;
  }
  if (byActor >= TEMP_PIN_LIMIT || byClient >= TEMP_PIN_LIMIT) {
    if (res) res.setHeader('Retry-After', '900');
    throw new HttpError(429, 'Too many attempts');
  }
  const memStaff = tempPinLimiter.check('staff:' + actor);
  const memClient = tempPinLimiter.check('client:' + clientId);
  if (!memStaff.ok || !memClient.ok) {
    if (res) res.setHeader('Retry-After', String(Math.max(memStaff.retryAfter, memClient.retryAfter)));
    throw new HttpError(429, 'Too many attempts');
  }
  return actor;
}

// The patch is built from the row we read. Another write can land first, so the
// update matches id, the pin_hash we read, and locked_at equal to the value we
// read (or null). Zero rows is a 409, and the caller writes no audit row.
function matchRead(value) {
  return value == null ? 'is.null' : eq(value);
}

async function writeTempPin(row, patch) {
  const updated = await patchWhere('q1_borrowers', {
    id: eq(row.id),
    pin_hash: matchRead(row.pin_hash),
    locked_at: matchRead(row.locked_at)
  }, patch);
  if (!updated.length) throw new HttpError(409, PIN_SET_RACE);
}

// Same rule as Reset Device. Email can confirm a new phone, so no window.
// Otherwise the next correct PIN within 24 hours links one phone.
async function phoneTrustUntil(req, clientId, now) {
  const address = await clientEmail(clientId);
  if (canEmailNewDevice(req, address)) return null;
  return new Date(now + 24 * 3600 * 1000).toISOString();
}

// Staff set the borrower's real login PIN. The hash is scrypt, with no expiry.
// Sessions, trusted devices, and passkeys are revoked. This does not call
// trustDevice: no borrower phone is present. When email cannot confirm a new
// phone, device_reset_until opens the same 24-hour window Reset Device uses,
// and the next correct PIN links that phone through ordinary sign-in. When
// email is live the window stays shut and the email link links the phone.
// q1_temp_pin_sets and audit type borrower_temp_pin_set are the existing
// staff-set record. The audit row stores no PIN, no hash, and no client id.
// Its comment names the q1_borrowers id, and replaced_lock when this replaced
// a leftover lock row.
// activation adds the staff-activation columns to the same write (see activateClient).
export async function setLoginPin(req, res, body, activation = null) {
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  const pin = chosenPair(body || {});
  const client = await liveClient(body && typeof body.clientId === 'string' ? body.clientId : '');
  let existing = null;
  try {
    existing = await selectOne('q1_borrowers', {
      select: 'id,client_id,pin_hash,failed_attempts,locked_at',
      client_id: eq(client.id)
    });
  } catch (err) {
    if (schemaMissing(err)) throw migrationPending();
    throw err;
  }
  const actor = await assertTempPinRate(req, res, client.id);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  try {
    const deviceUntil = await phoneTrustUntil(req, client.id, now);
    const pinHash = await hashPin(pin);
    let borrower = existing;
    let { patch, unlocked, replacedLock } = loginPinPatch(borrower, pinHash, nowIso, deviceUntil);
    if (activation) patch = { ...patch, ...activation };
    if (!borrower) {
      const id = 'qb_' + randomBytes(16).toString('hex');
      try {
        await insert('q1_borrowers', [{
          id,
          client_id: client.id,
          ...patch
        }]);
        borrower = { id, client_id: client.id, pin_hash: patch.pin_hash };
      } catch (err) {
        if (!err || err.code !== '23505') throw err;
        borrower = await selectOne('q1_borrowers', {
          select: 'id,client_id,pin_hash,failed_attempts,locked_at',
          client_id: eq(client.id)
        });
        if (!borrower) throw err;
        // Someone else gave this client access a moment ago. Activation must not replace that.
        if (activation) throw new HttpError(409, PIN_SET_RACE);
        const next = loginPinPatch(borrower, pinHash, nowIso, deviceUntil);
        patch = next.patch;
        unlocked = next.unlocked;
        replacedLock = next.replacedLock;
        await writeTempPin(borrower, patch);
      }
    } else {
      await writeTempPin(borrower, patch);
    }
    await revokeDevices(borrower.id, nowIso);
    await revokePasskeys(borrower.id, nowIso);
    await invalidateChallenges(borrower.id, nowIso);
    await revokeSessions(borrower.id, nowIso);
    await insert('q1_temp_pin_sets', [{
      id: 'qt_' + randomBytes(8).toString('hex'),
      client_id: client.id,
      actor,
      unlocked: unlocked === true
    }]);
    const who = staffIdentity(req);
    const by = who && who.email ? String(who.email).slice(0, 80) : actor;
    try {
      await insert('audit_log', [{
        id: 'aud_q1_' + randomBytes(6).toString('hex'),
        at: nowIso,
        type: 'borrower_temp_pin_set',
        ref: client.ref || '—',
        customer: '—',
        amount: 0,
        by,
        comment: 'q1_borrower=' + borrower.id + (replacedLock ? ' replaced_lock=true' : '')
      }], { returning: false });
    } catch (err) {
      if (!missingTable(err)) throw err;
    }
    const idSignIn = await fileBorrowerIdKey(borrower.id, client.id);
    return { ok: true, pinStatus: 'Active', link: accountLink(req, borrower.id), linkUntil: deviceUntil, idSignIn };
  } catch (err) {
    if (err instanceof HttpError && err.status !== 502) throw err;
    if (schemaMissing(err)) throw migrationPending();
    throw err;
  }
}

// ---- staff activation ----
// Staff register the client's number, choose a first PIN and switch Quik1 on. Nothing is
// sent and the client does nothing. The phone itself links the first time the client signs
// in on it with their ID number and that PIN, inside the usual 24-hour window.

const NEED_ADMIN = 'Only a Ledger admin can activate Quik1 for a client.';

// True while the PIN is one staff chose at activation. False before the migration.
export async function ownPinRequired(borrowerId) {
  try {
    const row = await selectOne('q1_borrowers', { select: 'id,own_pin_required', id: eq(borrowerId) });
    return !!(row && row.own_pin_required === true);
  } catch (err) {
    if (columnMissing(err)) return false;
    throw err;
  }
}

async function activationOf(clientId) {
  try {
    return await selectOne('q1_borrowers', { select: 'id,pin_hash,locked_at,phone_activated_at', client_id: eq(clientId) });
  } catch (err) {
    if (missingTable(err)) return null;
    if (columnMissing(err)) throw activationPending();
    throw err;
  }
}

function activationPending() {
  return new HttpError(503, "Activation isn't available yet.", { code: 'migration_pending' });
}

async function clearActivation(clientId) {
  try {
    await patchWhere('q1_borrowers', { client_id: eq(clientId) }, { phone_activated_at: null, phone_activated_by: null });
  } catch (err) {
    if (!columnMissing(err)) throw err;
  }
}

// A number staff activated can only be switched off or replaced by an admin.
// Clients who joined any other way keep today's rules.
export async function assertMayDeactivate(clientId, isAdmin) {
  if (isAdmin || !isSafeId(clientId)) return;
  let row = null;
  try {
    row = await selectOne('q1_borrowers', { select: 'id,phone_activated_at', client_id: eq(clientId) });
  } catch (err) {
    if (schemaMissing(err)) return;
    throw err;
  }
  if (row && row.phone_activated_at) throw new HttpError(403, 'Only a Ledger admin can change or switch off an active number.');
}

function typedNumber(body) {
  const phone = normaliseCell(body && body.phone);
  if (!phone || !/^27[6-8]/.test(phone)) throw new HttpError(400, 'Enter a South African cellphone number, like 082 123 4567.');
  if (normaliseCell(body && body.phoneConfirm) !== phone) throw new HttpError(400, 'The two numbers do not match.');
  return '0' + phone.slice(2);
}

// One client per number, and no silent swap of a number already on the client's file.
async function checkNumber(clientId, phone, replace) {
  const mine = normaliseCell(phone);
  const rows = await select('clients', { select: 'id,phone,deleted_at' });
  const own = (rows || []).find(c => c.id === clientId);
  if ((rows || []).some(c => c.id !== clientId && !c.deleted_at && normaliseCell(c.phone) === mine)) {
    throw new HttpError(409, 'Another client already has this number.', { code: 'number_taken' });
  }
  const onFile = own && String(own.phone || '').trim();
  if (onFile && normaliseCell(onFile) !== mine && !replace) {
    throw new HttpError(409, 'The number on file is different (' + (maskCell(onFile) || 'not a cellphone') + '). Check it, then tap again to replace it.', { code: 'number_differs' });
  }
  return own;
}

async function saveNumber(req, clientId, phone) {
  await update('clients', { id: clientId }, {
    phone, phone_hmac: phoneHmac(phone), updated_at: new Date().toISOString(), updated_by: staffActor(req)
  });
}

async function logStaffAccess(req, client, type, comment) {
  await insert('audit_log', [{
    id: 'aud_q1_' + randomBytes(6).toString('hex'),
    at: new Date().toISOString(),
    type,
    ref: client.ref || '—',
    customer: String(client.name || '—').slice(0, 120),
    amount: 0,
    by: staffActor(req),
    comment
  }], { returning: false });
}

export async function activateClient(req, res, body, isAdmin) {
  if (!isAdmin) throw new HttpError(403, NEED_ADMIN);
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  const client = await liveClient(body && typeof body.clientId === 'string' ? body.clientId : '');
  const phone = typedNumber(body);
  chosenPair(body);
  if (!hmacKey()) throw new HttpError(503, 'Sign-in is not available');
  const row = await activationOf(client.id);
  const portalOnly = await quik1Off(client.id);
  if (!portalOnly && row && String(row.pin_hash || '').startsWith('scrypt$')) {
    throw new HttpError(409, 'This client is already on Quik1.', { code: 'already_active' });
  }
  await checkNumber(client.id, phone, body.replace === true);
  if (!(await clientsWithId(client.id)).has(client.id)) {
    throw new HttpError(400, "Add the client's 13-digit ID number to their file first. They sign in with it.", { code: 'no_id' });
  }
  // Settle that the columns exist before anything is written.
  if (!row) await selectColumnsReady();
  await saveNumber(req, client.id, phone);
  const nowIso = new Date().toISOString();
  const out = await setLoginPin(req, res, body, {
    phone_activated_at: nowIso, phone_activated_by: staffActor(req), own_pin_required: true
  });
  if (portalOnly) await openQuik1(client.id, staffActor(req));
  await revokeOpenInvites(client.id, nowIso);
  await logStaffAccess(req, client, 'QUIK1 ACTIVATED',
    'Activated by staff for ' + maskCell(phone) + '. No code was sent, so the number is not verified. The client chooses their own PIN before the first withdrawal.');
  return { ok: true, phone: maskCell(phone), linkUntil: out.linkUntil, idSignIn: out.idSignIn };
}

async function selectColumnsReady() {
  try {
    await select('q1_borrowers', { select: 'id,phone_activated_at,phone_activated_by,own_pin_required', limit: 1 });
  } catch (err) {
    if (columnMissing(err)) throw activationPending();
    throw err;
  }
}

// Admin only (checked by the route). Changes the number and nothing else: the PIN, the
// linked phone and the session stay as they are.
export async function changeActiveNumber(req, body) {
  const client = await liveClient(body && typeof body.clientId === 'string' ? body.clientId : '');
  const phone = typedNumber(body);
  const row = await activationOf(client.id);
  if (!row || !String(row.pin_hash || '').startsWith('scrypt$')) throw new HttpError(409, 'This client is not on Quik1 yet.');
  const own = await checkNumber(client.id, phone, true);
  await saveNumber(req, client.id, phone);
  await update('q1_borrowers', { id: row.id }, { phone_activated_at: new Date().toISOString(), phone_activated_by: staffActor(req) });
  await logStaffAccess(req, client, 'QUIK1 NUMBER CHANGED',
    'Number set to ' + maskCell(phone) + (own && own.phone ? ', was ' + (maskCell(own.phone) || 'not a cellphone') : '') + '. Set by staff, not verified.');
  return { ok: true, phone: maskCell(phone) };
}

// Signed-in borrower changes their own PIN. The session and the current PIN
// are both required. A wrong current PIN uses the same lockout as sign-in.
// The response is only { ok: true }.
export async function changeBorrowerPin(req, body, res) {
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  requireSessionSecret();
  await guardAuth(req, res);
  const { borrower } = await requireBorrower(req);
  let row;
  try {
    row = await selectOne('q1_borrowers', {
      select: 'id,client_id,pin_hash,failed_attempts,locked_at',
      id: eq(borrower.id)
    });
  } catch (err) {
    if (schemaMissing(err)) throw new HttpError(503, 'Sign-in is not available');
    throw err;
  }
  if (!row || row.client_id !== borrower.client_id) throw new HttpError(401, 'Sign in required');
  await clearExpiredLock(row);
  if (isLocked(row)) lockedError();
  const current = body && typeof body.currentPin === 'string' ? body.currentPin : '';
  // The current PIN is verified against the stored hash. A previous length is not
  // a second accepted shape here: it is a 400, same as sign-in, and does not count
  // toward lockout. A current PIN of the live length that does not match the hash
  // is the normal wrong-PIN 401, including when the hash was made from an older PIN.
  // Those holders get a new PIN from staff.
  rejectLegacyOrShape(current);
  if (!isPin(current)) rejectPinShape();
  const checks = await comparePins(current, row.pin_hash);
  if (!checks.realOk) await noteFailure(row, 'pin', req);
  const pin = chosenPair(body || {});
  if (await verifyPin(pin, row.pin_hash)) throw new HttpError(400, 'Choose a different PIN');
  const pinHash = await hashPin(pin);
  const nowIso = new Date().toISOString();
  await clearTempPinState(row.id, nowIso, {
    pin_hash: pinHash,
    failed_attempts: 0,
    locked_at: null,
    ...(await ownPinRequired(row.id) ? { own_pin_required: false } : {})
  });
  return { ok: true };
}

// Forced first-sign-in PIN change is retired. A stale q1_pin_change cookie
// does not open that flow.
export function pinChangePending() {
  return { pinChangeRequired: false };
}

// Lock (423), then the real PIN, then device_not_linked.
// A null borrower is the unknown-account 401. device_not_linked is only after
// the PIN matches.
// accountLock false is the ID-number path: a failure does not increment
// failed_attempts or set locked_at, and an existing lock is the same 401.
export async function signInWithPin(req, borrower, pin, opts) {
  const accountLock = !opts || opts.accountLock !== false;
  rejectLegacyOrShape(pin);
  if (!borrower) {
    await comparePins(pin, null);
    if (accountLock) await noteAttempt(null, 'pin', req);
    rejectPin();
  }
  if (accountLock) await clearExpiredLock(borrower);
  if (isLocked(borrower)) {
    if (!accountLock) {
      await comparePins(pin, null);
      rejectPin();
    }
    lockedError();
  }
  const checks = await comparePins(pin, borrower.pin_hash);
  if (!checks.realOk) {
    if (!accountLock) rejectPin();
    await noteFailure(borrower, 'pin', req);
  }
  try { await liveClient(borrower.client_id); }
  catch (e) {
    if (e instanceof HttpError && e.status === 404) rejectPin();
    throw e;
  }
  if (await quik1Off(borrower.client_id)) rejectPin();
  const rotated = await deviceRecognised(req, borrower.id);
  if (rotated) {
    const nowIso = new Date().toISOString();
    await clearTempPinState(borrower.id, nowIso);
    const { minted, accountRef: ref } = await openSession(borrower);
    return { accountRef: ref, cookies: authCookies(minted, ref, req, rotated) };
  }
  const address = await clientEmail(borrower.client_id);
  if (!canEmailNewDevice(req, address)) {
    const nowIso = new Date().toISOString();
    const claim = { device_reset_until: null, ...TEMP_PIN_CLEAR, updated_at: nowIso };
    let claimed;
    try {
      claimed = await patchWhere('q1_borrowers', {
        id: eq(borrower.id),
        device_reset_until: 'gt.' + nowIso
      }, claim);
    } catch (err) {
      if (!columnMissing(err)) throw err;
      claimed = await patchWhere('q1_borrowers', {
        id: eq(borrower.id),
        device_reset_until: 'gt.' + nowIso
      }, { device_reset_until: null, updated_at: nowIso });
    }
    if (claimed.length) {
      const trusted = await trustDevice(borrower.id, Date.now(), { newPhone: true });
      const { minted, accountRef: ref } = await openSession(borrower);
      return { accountRef: ref, cookies: authCookies(minted, ref, req, trusted.token) };
    }
    if (!borrowerEmailLive(req)) deviceNotLinked();
  }
  return offerVerification(req, borrower);
}

export async function loginBorrower(req, body, res) {
  if (!borrowerPinLive(req)) throw new HttpError(503, 'Sign-in is not available');
  requireSessionSecret();
  assertAuthRate(req, res);
  const pin = typeof body.pin === 'string' ? body.pin : '';
  try {
    await assertAttemptBudget(req, res);
  } catch (err) {
    if (err instanceof HttpError && err.status === 503 && await relationMissing('q1_borrowers')) {
      await burnPinTime(pin);
      rejectPin();
    }
    throw err;
  }
  const fromBody = typeof body.accountRef === 'string' ? body.accountRef.trim() : '';
  const accountRef = ACCOUNT_REF.test(fromBody) ? fromBody : readDeviceRef(req);
  rejectLegacyOrShape(pin);
  if (!isPin(pin) || !ACCOUNT_REF.test(accountRef)) {
    await burnPinTime(pin);
    await noteAttempt(null, 'pin', req);
    rejectPin();
  }
  try {
    const borrower = await selectOne('q1_borrowers', {
      select: 'id,client_id,pin_hash,failed_attempts,locked_at,device_reset_until',
      id: eq(accountRef)
    });
    // Unknown accounts stay a generic refusal, including when email is off.
    // device_not_linked is only for a known account after the PIN matches.
    // Order inside signInWithPin: lock (423), PIN, device_not_linked.
    return await signInWithPin(req, borrower, pin);
  } catch (err) {
    if (missingTable(err)) {
      await comparePins(pin, null);
      rejectPin();
    }
    throw err;
  }
}

export async function resetBorrowerDevices(req, clientId) {
  const client = await liveClient(clientId);
  const nowIso = new Date().toISOString();
  const borrower = await selectOne('q1_borrowers', {
    select: 'id,client_id',
    client_id: eq(client.id)
  });
  const address = borrower ? await clientEmail(client.id) : '';
  const emailLive = !!(borrower && canEmailNewDevice(req, address));
  const linkUntil = borrower && !emailLive ? new Date(Date.now() + 24 * 3600 * 1000).toISOString() : null;
  if (borrower) {
    await revokeDevices(borrower.id, nowIso);
    await revokePasskeys(borrower.id, nowIso);
    await invalidateChallenges(borrower.id, nowIso);
    await revokeSessions(borrower.id, nowIso);
    await clearTempPinState(borrower.id, nowIso, {
      device_reset_until: linkUntil
    });
  }
  const who = staffIdentity(req);
  const by = who && (who.displayName || who.email) ? String(who.displayName || who.email).slice(0, 80) : 'ledger';
  const windowNote = emailLive
    ? ' The next phone must open the email link.'
    : ' The next correct PIN on a new phone is trusted once within 24 hours.';
  try {
    await insert('audit_log', [{
      id: 'aud_q1_' + randomBytes(6).toString('hex'),
      at: nowIso,
      type: 'QUIK1 DEVICE RESET',
      ref: client.ref || '—',
      customer: '—',
      amount: 0,
      by,
      comment: 'Revoked every open Quik1 session, passkey, and trusted device for ' + (client.ref || 'a client') + '. The PIN was not changed.' + windowNote
    }], { returning: false });
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
  return borrower
    ? { ok: true, cleared: true, link: accountLink(req, borrower.id), linkUntil, idSignIn: await fileBorrowerIdKey(borrower.id, client.id) }
    : { ok: true, cleared: false };
}

export async function logoutBorrower(req) {
  const sess = readSession(req);
  const nowIso = new Date().toISOString();
  if (sess) {
    try {
      if (!(await relationMissing('q1_sessions'))) {
        await patchWhere('q1_sessions', { id: eq(sess.sid), revoked_at: 'is.null' }, { revoked_at: nowIso });
      }
    } catch (err) {
      if (!missingTable(err)) throw err;
    }
  }
  // Log out ends this sign-in only. The phone stays linked, so the next sign-in is the
  // ID number and PIN (or the PIN, or Face ID) without a reset. Only staff "reset access"
  // or a revoke unlinks a phone.
  const secure = requestIsSecure(req);
  return { cookies: [clearSessionCookie(secure), clearPendingCookie(secure), clearPinChangeCookie(secure)] };
}

export async function borrowerHome(req) {
  return borrowerBook(req);
}
