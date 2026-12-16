// Quik1 phone alerts (web push). The phone asks its browser for a push address and
// hands it over here; the database and the quik1-push edge function do the sending.
// Nothing in this file sends a notification, and no notification carries a name,
// an amount or a reference: the wording is fixed in the sender.
//
// One phone per borrower: a new sign-up switches off any earlier one.
//
// Roll-out switch: q1_settings row 'push', value { mode: 'off' | 'pilot' | 'all', clients: [ids] }.
// No row means off. While off, the app shows no offer and no switch, and nothing can sign up.
import { createHash } from 'node:crypto';
import { HttpError } from './http.js';
import { rpc, upsert, patchWhere, select, selectOne, eq } from './supabase.js';
import { requireBorrower } from './borrower-book.js';
import { cleanText } from './validate.js';

const ENDPOINT_MAX = 1000;
const KEY_RE = /^[A-Za-z0-9_-]{16,200}={0,2}$/;

// Only real push services. A stored address is posted to by the server, so anything
// else is refused: it must never become a way to reach an arbitrary host.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)?push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/
];

export function pushEndpointOk(endpoint) {
  const raw = String(endpoint || '');
  if (!raw || raw.length > ENDPOINT_MAX) return false;
  let u;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  return PUSH_HOSTS.some(re => re.test(u.hostname));
}

export function validSubscription(body) {
  const sub = body && typeof body.subscription === 'object' && body.subscription ? body.subscription : {};
  const keys = sub.keys && typeof sub.keys === 'object' ? sub.keys : {};
  const endpoint = String(sub.endpoint || '');
  const p256dh = String(keys.p256dh || '');
  const auth = String(keys.auth || '');
  if (!pushEndpointOk(endpoint) || !KEY_RE.test(p256dh) || !KEY_RE.test(auth)) {
    throw new HttpError(400, 'This phone could not be set up for alerts');
  }
  return { endpoint, p256dh, auth };
}

// One phone is one row: the id comes from the push address itself.
export function subscriptionId(endpoint) {
  return 'ps_' + createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 40);
}

function missingTable(err) {
  const code = err && err.code ? String(err.code) : '';
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883';
}

// Before the migration is applied the app is told alerts are off, not that it broke.
function notSetUp() {
  return new HttpError(503, 'Alerts are not set up yet', { code: 'push_off' });
}

export async function pushOpenFor(clientId) {
  try {
    const row = await selectOne('q1_settings', { select: 'key,value', key: eq('push') });
    const v = row && row.value && typeof row.value === 'object' ? row.value : {};
    if (v.mode === 'all') return true;
    if (v.mode === 'pilot') return Array.isArray(v.clients) && v.clients.includes(clientId);
    return false;
  } catch (err) {
    if (missingTable(err)) return false;
    throw err;
  }
}

function deviceLabel(req) {
  const ua = String((req.headers && (req.headers['user-agent'] || req.headers['User-Agent'])) || '');
  const os = /iPhone|iPad/.test(ua) ? 'iPhone' : (/Android/.test(ua) ? 'Android' : (/Windows/.test(ua) ? 'Windows' : (/Mac OS X/.test(ua) ? 'Mac' : 'Phone')));
  return cleanText(os, 40);
}

// The key the phone subscribes with, and whether this phone's address is the live one.
export async function pushStatus(req, body) {
  const { borrower, client } = await requireBorrower(req);
  const endpoint = String((body && body.endpoint) || '');
  if (!(await pushOpenFor(client.id))) return { open: false, key: '', on: false };
  try {
    const key = await rpc('q1_push_public_key');
    if (typeof key !== 'string' || !key) throw notSetUp();
    let on = false;
    if (endpoint && pushEndpointOk(endpoint)) {
      const rows = await select('q1_push_subscriptions', {
        select: 'id', id: eq(subscriptionId(endpoint)), borrower_id: eq(borrower.id), disabled_at: 'is.null', limit: 1
      });
      on = rows.length > 0;
    }
    return { open: true, key, on };
  } catch (err) {
    if (missingTable(err)) throw notSetUp();
    throw err;
  }
}

export async function pushSubscribe(req, body) {
  const { borrower, client } = await requireBorrower(req);
  if (!(await pushOpenFor(client.id))) throw new HttpError(403, 'Alerts are not available on this account yet', { code: 'push_closed' });
  const sub = validSubscription(body);
  const nowIso = new Date().toISOString();
  try {
    // One phone per borrower.
    const id = subscriptionId(sub.endpoint);
    await patchWhere('q1_push_subscriptions', {
      borrower_id: eq(borrower.id), id: 'neq.' + id, disabled_at: 'is.null'
    }, { disabled_at: nowIso });
    await upsert('q1_push_subscriptions', [{
      id,
      borrower_id: borrower.id,
      client_id: client.id,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      device: deviceLabel(req),
      disabled_at: null
    }], 'id', { returning: false });
  } catch (err) {
    if (missingTable(err)) throw notSetUp();
    throw err;
  }
  // The first alert proves the phone is reachable. Asking again on a phone that is
  // already on (a later sign-in) stays silent.
  if (!(body && body.quiet === true)) {
    try { await rpc('q1_client_notify', { p_client: client.id, p_kind: 'welcome' }); } catch { /* the sign-up still stands */ }
  }
  return { on: true };
}

export async function pushUnsubscribe(req) {
  const { borrower } = await requireBorrower(req);
  await disableFor(borrower.id);
  return { on: false };
}

async function disableFor(borrowerId) {
  try {
    await patchWhere('q1_push_subscriptions', {
      borrower_id: eq(borrowerId), disabled_at: 'is.null'
    }, { disabled_at: new Date().toISOString() });
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
}

// Sign out switches this borrower's alerts off. Never blocks the sign-out.
export async function disablePushOnLogout(req) {
  try {
    const { borrower } = await requireBorrower(req);
    await disableFor(borrower.id);
  } catch { /* not signed in, or the table is not there yet */ }
}
