// Payout account: where an approved Quik1 withdrawal is paid.
// The account on clients.* was loaded by staff and counts as verified. An account the
// client adds or changes in Quik1 is held in q1_payout_changes as a request, and only a
// staff member's Verify in the Ledger copies it onto clients.*. Until then no withdrawal
// for that client can be approved, because changing the payout account is the usual way
// money gets redirected.
import { randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { select, selectOne, insert, update, eq } from './supabase.js';
import { isSafeId, cleanText } from './validate.js';

// Universal branch codes for the banks most clients use. Unknown banks need a branch code.
export const BANKS = {
  'Absa': '632005',
  'African Bank': '430000',
  'Bidvest Bank': '462005',
  'Capitec': '470010',
  'Discovery Bank': '679000',
  'FNB': '250655',
  'Investec': '580105',
  'Nedbank': '198765',
  'Old Mutual': '462005',
  'Standard Bank': '051001',
  'TymeBank': '678910'
};
const TYPES = new Set(['cheque', 'savings', 'transmission']);

function newId() { return 'pc_' + randomBytes(8).toString('hex'); }
export function last4(acc) { const d = String(acc || '').replace(/\D/g, ''); return d ? d.slice(-4) : ''; }

function missingTable(err) {
  const c = err && err.code ? String(err.code) : '';
  return c === '42P01' || c === 'PGRST205';
}
async function pendingFor(clientIds) {
  const ids = [...new Set((clientIds || []).filter(id => id && isSafeId(id)))];
  if (!ids.length) return {};
  let rows = [];
  try {
    rows = await select('q1_payout_changes', {
      select: 'id,client_id,bank,account_no,account_type,holder,created_at',
      client_id: 'in.(' + ids.join(',') + ')',
      status: eq('pending')
    });
  } catch (err) { if (!missingTable(err)) throw err; }
  const out = {};
  for (const r of rows || []) out[r.client_id] = r;
  return out;
}

// client_id -> { bank, last4, verified, pending } for staff and for the gate.
export async function payoutFor(clientIds) {
  const ids = [...new Set((clientIds || []).filter(id => id && isSafeId(id)))];
  if (!ids.length) return {};
  const [clients, pending] = await Promise.all([
    select('clients', { select: 'id,bank,account_no,account_type', id: 'in.(' + ids.join(',') + ')' }),
    pendingFor(ids)
  ]);
  const out = {};
  for (const c of clients || []) {
    const p = pending[c.id];
    out[c.id] = {
      bank: cleanText(c.bank, 60),
      last4: last4(c.account_no),
      type: cleanText(c.account_type, 20),
      verified: !!last4(c.account_no),
      pending: p ? {
        id: p.id, bank: cleanText(p.bank, 60), last4: last4(p.account_no),
        type: p.account_type, holder: cleanText(p.holder, 120), at: p.created_at
      } : null
    };
  }
  return out;
}

// What the client sees. Never the full number.
export function publicPayout(info) {
  if (!info) return { bank: '', last4: '', verified: false, pending: null };
  return {
    bank: info.bank, last4: info.last4, verified: info.verified,
    pending: info.pending ? { bank: info.pending.bank, last4: info.pending.last4 } : null
  };
}

// Approval gate. Throws 409 unless the payout account is on file and nothing is pending.
export async function assertPayoutReady(clientId) {
  const info = (await payoutFor([clientId]))[clientId];
  if (info && info.pending) {
    throw new HttpError(409, 'The client changed their payout account. Verify it first.', { code: 'payout_unverified' });
  }
  if (!info || !info.verified) {
    throw new HttpError(409, 'No payout account on file for this client.', { code: 'no_account' });
  }
  return info;
}

export function validPayoutBody(body) {
  const b = body || {};
  const bank = cleanText(b.bank, 60);
  const account = String(b.accountNo ?? b.account_no ?? '').replace(/[\s-]/g, '');
  const type = String(b.accountType ?? b.account_type ?? '').toLowerCase().trim();
  const holder = cleanText(b.holder, 120);
  let branch = String(b.branchCode ?? b.branch_code ?? '').replace(/\s/g, '');
  if (!bank || bank.length < 2) throw new HttpError(400, 'Choose your bank');
  if (!/^[0-9]{6,13}$/.test(account)) throw new HttpError(400, 'Account numbers are 6 to 13 digits');
  if (!TYPES.has(type)) throw new HttpError(400, 'Choose cheque, savings or transmission');
  if (!holder || holder.length < 2) throw new HttpError(400, 'Enter the account holder name');
  if (!branch) branch = BANKS[bank] || '';
  if (!/^[0-9]{6}$/.test(branch)) throw new HttpError(400, 'Enter the 6-digit branch code');
  return { bank, account_no: account, account_type: type, branch_code: branch, holder };
}

export async function requestPayoutChange(client, body) {
  const v = validPayoutBody(body);
  const open = (await pendingFor([client.id]))[client.id];
  if (open) throw new HttpError(409, 'A new account is already waiting for our check', { code: 'pending' });
  const row = { id: newId(), client_id: client.id, ...v, status: 'pending' };
  await insert('q1_payout_changes', [row], { returning: false });
  return { status: 'pending', bank: v.bank, last4: last4(v.account_no) };
}

// Staff list of open requests, with the full number for the check.
export async function staffPayoutChanges() {
  let rows = [];
  try {
    rows = await select('q1_payout_changes', {
      select: 'id,client_id,bank,account_no,account_type,branch_code,holder,status,created_at',
      status: eq('pending'),
      order: 'created_at.asc',
      limit: 100
    });
  } catch (err) { if (!missingTable(err)) throw err; }
  return { changes: rows || [] };
}

// verify copies the account onto the client; reject leaves the client as it was.
export async function decidePayoutChange(id, action, note, by) {
  if (!isSafeId(id)) throw new HttpError(400, 'bad id');
  if (action !== 'verify' && action !== 'reject') throw new HttpError(400, 'action must be verify or reject');
  const row = await selectOne('q1_payout_changes', {
    select: 'id,client_id,bank,account_no,account_type,branch_code,holder,status',
    id: eq(id)
  });
  if (!row) throw new HttpError(404, 'Not found');
  if (row.status !== 'pending') throw new HttpError(409, 'Already ' + row.status);
  const now = new Date().toISOString();
  const who = cleanText(by, 80) || 'ledger';
  const status = action === 'verify' ? 'verified' : 'rejected';
  // Claim the request first, only while it is still pending: of two staff clicking
  // Verify and Reject at once, exactly one wins, and the loser changes nothing.
  const claimed = await update('q1_payout_changes', { id, status: 'pending' },
    { status, note: cleanText(note, 300) || null, decided_at: now, decided_by: who });
  if (!claimed || !claimed.length) throw new HttpError(409, 'Someone else already decided this');
  if (action === 'verify') {
    try {
      await update('clients', { id: row.client_id }, {
        bank: row.bank, account_no: row.account_no, account_type: row.account_type, branch_code: row.branch_code
      });
    } catch (err) {
      // The account did not reach the client record: put the request back so it can be retried.
      await update('q1_payout_changes', { id, status: 'verified' }, { status: 'pending', note: null, decided_at: null, decided_by: null }).catch(() => {});
      throw err;
    }
  }
  const body = action === 'verify'
    ? `Your new payout account (${row.bank} ending ${last4(row.account_no)}) is verified. Approved withdrawals will be paid into it.`
    : `We could not verify the payout account ${row.bank} ending ${last4(row.account_no)}.${note ? ' ' + cleanText(note, 300) : ''} Your previous account stays on file.`;
  await staffNote(row.client_id, body);
  return { id, status };
}

// A message from Ecoloans in the client's Quik1 inbox. Never blocks the action it reports.
export async function staffNote(clientId, body) {
  try {
    await insert('q1_messages', [{
      id: 'qm_' + randomBytes(8).toString('hex'), client_id: clientId, author: 'staff', body: cleanText(body, 2000)
    }], { returning: false });
  } catch (err) {
    console.warn('[payout] message not saved', err && err.code ? err.code : '');
  }
}
