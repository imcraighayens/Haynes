// Which clients a staff member may work with through the staff API.
//
// The server reads the database with the service key, so the row rules in the
// database do not apply here. This file applies the same rule by hand:
//   - an admin, a manager and the machine key see everything
//   - everyone else sees clients that are theirs or that nobody has claimed
// Routes that are not listed for an agent are closed to them.
import { select, selectOne, eq } from './supabase.js';
import { HttpError, STAFF_BODY_CAP, readBody } from './http.js';
import { staffIdentity, bearerToken, safeEqual } from './auth.js';
import { isAllowlistedEmployee, normEmail, roleOf } from './staff.js';

const BOSS = new Set(['admin', 'manager']);
const mine = (row, email) => !row.owner_email || normEmail(row.owner_email) === email;

// null means no limit. Otherwise the staff member's email.
export async function limitedTo(req) {
  if (safeEqual(bearerToken(req) || '\u0000', process.env.LEDGER_KEY || '')) return null;
  if (req.staffUser) return BOSS.has(req.staffUser.role) ? null : normEmail(req.staffUser.email);
  const who = staffIdentity(req);
  if (!who || !who.email) throw new HttpError(401, 'Unauthorized');
  const employee = await isAllowlistedEmployee(who.email);
  if (!employee) throw new HttpError(401, 'Unauthorized');
  return BOSS.has(roleOf(employee)) ? null : normEmail(who.email);
}

const no = () => new HttpError(403, 'This client belongs to another staff member. Ask an admin.');

// For routes that read or answer from the whole book.
export async function requireBoss(req) {
  if (await limitedTo(req)) throw new HttpError(403, 'Only an admin can open this');
}

async function clientsFor(email) {
  const rows = await select('clients', { select: 'id,ref,owner_email,deleted_at' });
  return (rows || []).filter(c => c && !c.deleted_at && mine(c, email));
}

async function needClient(id, email) {
  const c = id ? await selectOne('clients', { select: 'id,owner_email,deleted_at', id: eq(id) }) : null;
  if (!c || !mine(c, email)) throw no();
}

async function needBy(table, id, email) {
  const owned = table === 'applications';
  const row = id ? await selectOne(table, { select: owned ? 'id,client_id,owner_email' : 'id,client_id', id: eq(id) }) : null;
  if (!row || (owned && !mine(row, email))) throw no();
  if (row.client_id) await needClient(row.client_id, email);
  else if (!owned) throw no();
}

// Returns null when nothing is limited, or a function that trims a list before it is sent.
export async function guardStaff(req, head, rest, query) {
  const email = await limitedTo(req);
  if (!email) return null;
  const reading = req.method === 'GET' || req.method === 'HEAD';
  const body = async () => { const b = await readBody(req, STAFF_BODY_CAP); if (req.body !== b) req.body = b; return b || {}; };
  const same = d => d;

  // Open to everyone, or already closed to agents by the route itself.
  if (head === 'attention' || head === 'features' || head === 'quik1-temp-pin') return same;
  if (head === 'applications' && rest[0] === 'delete') return same;
  if (!reading && (head === 'quik1-limits' || head === 'quik1-rules')) return same;
  if (head === 'quik1-applications' && rest[1] === 'lift-hold') return same;

  if (head === 'available' && rest.length === 1) { await needClient(rest[0], email); return same; }
  if (head === 'quik1-devices' || head === 'quik1-messages') { await needClient((await body()).clientId, email); return same; }
  if (head === 'quik1-invites') {
    if (rest.length === 2) { await needBy('q1_invites', rest[0], email); return same; }
    const id = reading ? (rest[0] || query.get('clientId')) : (await body()).clientId;
    await needClient(id, email); return same;
  }
  if (head === 'quik1-applications' && rest.length === 1) { await needBy('applications', rest[0], email); return same; }
  if (head === 'quik1-documents') { await needBy('applications', (await body()).applicationId, email); return same; }
  if (head === 'quik1-loans' && rest.length === 2) { await needBy('loans', rest[0], email); return same; }
  if (head === 'quik1-payout-changes' && rest.length === 1) { await needBy('q1_payout_changes', rest[0], email); return same; }
  if (head === 'sync') {
    const ops = (await body()).ops;
    if (!Array.isArray(ops)) return same;
    for (const op of ops) {
      if (!op || op.table !== 'clients' || op.op !== 'update') throw new HttpError(403, 'Only an admin can do this');
      const patch = op.patch && typeof op.patch === 'object' ? op.patch : {};
      if (['owner_email', 'owner_name', 'claimed_at', 'quik1_limit', 'quik1_rules', 'deleted_at'].some(k => k in patch)) throw new HttpError(403, 'Only an admin can do this');
      await needClient(op.id, email);
    }
    return same;
  }

  if (reading && ['quik1-clients', 'quik1-limits', 'quik1-rules', 'quik1-feed', 'quik1-withdrawals', 'quik1-payout-changes', 'quik1-activity'].includes(head)) {
    const clients = await clientsFor(email);
    const ids = new Set(clients.map(c => c.id));
    if (head === 'quik1-clients') return d => ({ ...d, clients: d.clients.filter(c => ids.has(c.id)) });
    if (head === 'quik1-limits' || head === 'quik1-rules') return d => ({ ...d, clients: d.clients.filter(c => ids.has(c.clientId)) });
    if (head === 'quik1-withdrawals') return d => ({ ...d, withdrawals: d.withdrawals.filter(w => ids.has(w.clientId)) });
    if (head === 'quik1-payout-changes') return d => ({ ...d, changes: d.changes.filter(c => ids.has(c.client_id)) });
    const apps = (await select('applications', { select: 'id,ref,client_id,owner_email' }) || []).filter(a => a && mine(a, email) && (!a.client_id || ids.has(a.client_id)));
    if (head === 'quik1-feed') {
      const okApps = new Set(apps.map(a => a.id));
      return d => ({ ...d, applications: d.applications.filter(a => okApps.has(a.extId)), threads: d.threads.filter(t => ids.has(t.clientId)) });
    }
    const loans = await select('loans', { select: 'ref,client_id' });
    const refs = new Set([...clients.map(c => c.ref), ...apps.map(a => a.ref), ...(loans || []).filter(l => l && ids.has(l.client_id)).map(l => l.ref)].filter(Boolean));
    return d => ({ ...d, entries: d.entries.filter(e => refs.has(e.ref)) });
  }
  throw new HttpError(403, 'Only an admin can open this');
}
