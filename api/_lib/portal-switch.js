// The two switches on a client's shared PIN: the website portal (enabled) and Quik1 (quik1_off).
// Before the migration the table is missing: nobody has the portal and Quik1 works as it always did.
import { selectOne, insert, update, eq } from './supabase.js';

const missing = err => /42P01|PGRST205/.test(String((err && err.code) || '') + String((err && err.message) || ''));

export async function switchOf(clientId) {
  try {
    return await selectOne('portal_access', { select: 'client_id,enabled,quik1_off,changed_at,changed_by', client_id: eq(clientId) });
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

export async function quik1Off(clientId) {
  const row = await switchOf(clientId);
  return !!(row && row.quik1_off);
}

export async function setSwitch(clientId, patch, by) {
  const row = { ...patch, changed_at: new Date().toISOString(), changed_by: by };
  if (await switchOf(clientId)) return update('portal_access', { client_id: clientId }, row);
  try {
    return await insert('portal_access', [{ client_id: clientId, ...row }], { returning: false });
  } catch (err) {
    if (String(err && err.code) !== '23505') throw err;
    return update('portal_access', { client_id: clientId }, row);
  }
}

// Staff opened Quik1 for this client, so the PIN is good there again. Nothing to do for most clients.
export async function openQuik1(clientId, by) {
  if (await quik1Off(clientId)) await setSwitch(clientId, { quik1_off: false }, by);
}
