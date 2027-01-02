// Forgot PIN (Quik1). A client asks EcoLoans to reset their PIN. The request is written to the
// Ledger logbook as "QUIK1 PIN RESET REQUESTED", so it shows in the Ledger bell. Nothing about
// the PIN or the account changes here: staff confirm it is the client (call the number on
// file), then set a temporary PIN in Ledger as they do today.
// The reply is the same whether or not an account matches, so it cannot be used to test IDs.
import { HttpError } from './http.js';
import { select, selectOne, eq } from './supabase.js';
import { createLimiter, clientIp } from './ratelimit.js';
import { CLIENT_EVENT, logClientEvent } from './activity.js';
import { idHmac, normaliseSaId, hmacKey } from './sa-id.js';
import { borrowerForId } from './signin.js';

const ACCOUNT_REF = /^qb_[0-9a-f]{32}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const PIN_RESET_SENT = 'Request sent. EcoLoans will call you on the number on file to check it is you, then give you a temporary PIN.';
// Per network: a few tries per 15 minutes. One logged request per client per day.
export const pinResetLimiter = createLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

async function findBorrower(body) {
  const ref = typeof body.accountRef === 'string' ? body.accountRef.trim() : '';
  if (ACCOUNT_REF.test(ref)) {
    const b = await selectOne('q1_borrowers', { select: 'id,client_id', id: eq(ref) });
    return b ? { borrower: b, via: 'remembered phone' } : null;
  }
  const digits = normaliseSaId(String(body.idNumber || ''));
  if (!digits || !hmacKey()) return null;
  const b = await borrowerForId(idHmac(digits));
  return b ? { borrower: b, via: 'ID number on a new phone' } : null;
}

// Each logged request ends with the client's own id, so the daily limit is per client,
// never per name (two clients can share a name).
const tagFor = client => '[client ' + String(client.id) + ']';

async function askedToday(client, now) {
  try {
    const rows = await select('audit_log', {
      select: 'id',
      type: eq(CLIENT_EVENT.pinReset),
      comment: 'ilike.%' + tagFor(client) + '%',
      at: 'gte.' + new Date(now - DAY_MS).toISOString(),
      limit: 1
    });
    return !!(rows && rows.length);
  } catch {
    return false;
  }
}

export async function requestPinReset(req, body) {
  const hit = pinResetLimiter.check('pin-reset|' + clientIp(req));
  if (!hit.ok) throw new HttpError(429, 'Too many requests. Try again later.');
  try {
    const found = await findBorrower(body || {});
    if (found && found.borrower && found.borrower.client_id) {
      const client = await selectOne('clients', { select: 'id,name,ref', id: eq(found.borrower.client_id) });
      if (client && !(await askedToday(client, Date.now()))) {
        await logClientEvent({
          type: CLIENT_EVENT.pinReset,
          client,
          comment: 'Asked from Quik1 using their ' + found.via + '. Call the number on file to confirm it is the client before setting a temporary PIN. ' + tagFor(client)
        });
      }
    }
  } catch {
    // Same reply either way: a lookup failure must not reveal whether the account exists.
  }
  return { sent: true, message: PIN_RESET_SENT };
}
