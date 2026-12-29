// Client activity from Quik1, written to the Ledger logbook (audit_log) so staff
// can see who did what and when. Rows are only ever added. Each type starts with
// "QUIK1 " so the Ledger bell can count them. A failure to log never stops the
// client's own action, so every call here swallows its errors.
import { randomBytes } from 'node:crypto';
import { insert, selectOne, eq } from './supabase.js';

export const CLIENT_EVENT = {
  draw: 'QUIK1 DRAW REQUESTED',
  newPhone: 'QUIK1 NEW PHONE',
  wrongPin: 'QUIK1 WRONG PIN',
  locked: 'QUIK1 LOCKED',
  faceOn: 'QUIK1 FACE ID ON',
  pinReset: 'QUIK1 PIN RESET REQUESTED',
  limitSet: 'QUIK1 LIMIT SET',
  loanCaptured: 'QUIK1 LOAN CAPTURED',
  contractSigned: 'QUIK1 CONTRACT SIGNED',
  paidOut: 'QUIK1 PAID OUT',
  payoutCancelled: 'QUIK1 PAYOUT CANCELLED',
  holdLifted: 'QUIK1 HOLD LIFTED',
  rulesSet: 'QUIK1 RULES SET'
};

// Wrong PIN tries in a row before staff are told.
export const WRONG_PIN_ALERT_AT = 3;

async function clientOf({ clientId, borrowerId }) {
  try {
    let id = clientId;
    if (!id && borrowerId) {
      const b = await selectOne('q1_borrowers', { select: 'client_id', id: eq(borrowerId) });
      id = b && b.client_id;
    }
    if (!id) return null;
    return await selectOne('clients', { select: 'id,name,ref', id: eq(id) });
  } catch {
    return null;
  }
}

export async function logClientEvent({ type, clientId, borrowerId, client, amount = 0, ref, comment = '' }) {
  try {
    const c = client && client.name ? client : await clientOf({ clientId, borrowerId });
    const name = String((c && c.name) || 'Client').slice(0, 120);
    await insert('audit_log', [{
      id: 'aud_q1e_' + randomBytes(6).toString('hex'),
      at: new Date().toISOString(),
      type,
      ref: String(ref || (c && c.ref) || '—').slice(0, 60),
      customer: name,
      amount: Number(amount) || 0,
      by: ('Client: ' + name).slice(0, 80),
      comment: String(comment || '').slice(0, 300)
    }], { returning: false });
    return true;
  } catch {
    return false;
  }
}
