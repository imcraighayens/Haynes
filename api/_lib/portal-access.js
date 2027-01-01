// Ledger: staff manage who can use the client portal on the EcoLoans website.
import { randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { select, selectOne, insert, patchWhere, eq } from './supabase.js';
import { isSafeId } from './validate.js';
import { staffIdentity } from './auth.js';
import { clientsWithId, maskCell, normaliseCell } from './sa-id.js';
import { setLoginPin, lockoutMs } from './borrower.js';
import { switchOf, setSwitch } from './portal-switch.js';
import { CLIENT_EVENT } from './activity.js';

const HELP_DAYS = 14;
const hasPin = b => !!b && String(b.pin_hash || '').startsWith('scrypt$');
const isLocked = (b, now) => !!b && (b.pin_hash === 'locked' || (!!b.locked_at && new Date(b.locked_at).getTime() + lockoutMs() > now));
const tagOf = id => '[client ' + id + ']';

function actor(req) {
  const who = staffIdentity(req);
  return String((who && (who.displayName || who.email)) || 'ledger').slice(0, 80);
}

async function log(req, client, type, comment) {
  await insert('audit_log', [{
    id: 'aud_pt_' + randomBytes(6).toString('hex'), at: new Date().toISOString(), type,
    ref: client.ref || '—', customer: String(client.name || '—').slice(0, 120), amount: 0, by: actor(req),
    comment: comment + ' ' + tagOf(client.id)
  }], { returning: false });
}

async function clientOf(clientId) {
  if (!isSafeId(clientId)) throw new HttpError(400, 'bad id');
  const c = await selectOne('clients', { select: 'id,ref,name,phone,deleted_at', id: eq(clientId) });
  if (!c || c.deleted_at) throw new HttpError(404, 'Client not found');
  return c;
}

const borrowerOf = clientId => selectOne('q1_borrowers', { select: 'id,client_id,pin_hash,locked_at,own_pin_required', client_id: eq(clientId) });
const pinSets = () => select('q1_temp_pin_sets', { select: 'client_id,created_at', order: 'created_at.desc', limit: 1000 });
const newest = (rows, key, id, at) => (rows || []).filter(r => r && r[key] === id).map(r => r[at]).sort().pop() || null;

export async function listPortalClients(now = Date.now()) {
  const since = new Date(now - HELP_DAYS * 86400000).toISOString();
  const [clients, withId, access, borrowers, sessions, help, pins] = await Promise.all([
    select('clients', { select: 'id,ref,name,phone,deleted_at', order: 'name.asc' }),
    clientsWithId(),
    select('portal_access', { select: 'client_id,enabled,quik1_off,changed_at,changed_by' }),
    select('q1_borrowers', { select: 'id,client_id,pin_hash,locked_at,own_pin_required' }),
    select('q1_sessions', { select: 'id,client_id,created_at,expires_at,revoked_at', id: 'ilike.ps_%', order: 'created_at.desc', limit: 1000 }),
    select('audit_log', { select: 'at,comment', type: eq(CLIENT_EVENT.pinReset), at: 'gte.' + since }),
    pinSets()
  ]);
  return {
    clients: (clients || []).filter(c => c && !c.deleted_at).map(c => {
      const row = (access || []).find(a => a.client_id === c.id);
      const b = (borrowers || []).find(x => x.client_id === c.id);
      const mine = (sessions || []).filter(s => s.client_id === c.id);
      const asked = (help || []).filter(h => String(h.comment || '').includes(tagOf(c.id))).map(h => h.at).sort().pop() || null;
      const pinAt = newest(pins, 'client_id', c.id, 'created_at');
      const on = !!(row && row.enabled);
      const lastSignIn = mine.map(s => s.created_at).filter(Boolean).sort().pop() || null;
      return {
        id: c.id, ref: c.ref || '', name: String(c.name || '').trim().slice(0, 120),
        phone: normaliseCell(c.phone) ? maskCell(c.phone) : '', hasId: withId.has(c.id),
        state: !on ? 'off' : !hasPin(b) || isLocked(b, now) ? 'locked' : lastSignIn ? 'on' : 'waiting',
        hasPin: hasPin(b), mustChoosePin: !!(b && b.own_pin_required),
        onQuik1: hasPin(b) && !(row && row.quik1_off),
        lastSignIn, signedIn: mine.some(s => !s.revoked_at && new Date(s.expires_at).getTime() > now),
        helpAskedAt: asked && (!pinAt || new Date(asked) > new Date(pinAt)) ? asked : null,
        changedAt: row ? row.changed_at : null, changedBy: row ? row.changed_by || '' : ''
      };
    })
  };
}

const LABEL = { 'PORTAL ON': 'Portal turned on', 'PORTAL OFF': 'Portal turned off', 'PORTAL SIGNED OUT': 'Signed out by staff', 'PORTAL NEW PIN': 'New first PIN set' };

export async function portalHistory(clientId) {
  const c = await clientOf(clientId);
  const [logs, sessions] = await Promise.all([
    select('audit_log', { select: 'at,type,by,comment', comment: 'ilike.%' + tagOf(c.id) + '%', order: 'at.desc', limit: 50 }),
    select('q1_sessions', { select: 'id,client_id,created_at', client_id: eq(c.id), id: 'ilike.ps_%', order: 'created_at.desc', limit: 20 })
  ]);
  const out = (logs || []).filter(l => LABEL[l.type] || l.type === CLIENT_EVENT.pinReset)
    .map(l => ({ at: l.at, what: LABEL[l.type] || 'Client asked for a PIN reset', by: LABEL[l.type] ? l.by : 'Client' }));
  for (const s of sessions || []) out.push({ at: s.created_at, what: 'Signed in on the website', by: 'Client' });
  return { history: out.filter(x => x.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 30) };
}

async function endSessions(clientId) {
  const nowIso = new Date().toISOString();
  await patchWhere('q1_sessions', { client_id: eq(clientId), id: 'ilike.ps_%', revoked_at: 'is.null' }, { revoked_at: nowIso });
  const b = await borrowerOf(clientId);
  if (b) await patchWhere('q1_otp_challenges', { borrower_id: eq(b.id), consumed_at: 'is.null' }, { consumed_at: nowIso });
}

const ADMIN_ONLY = 'Only a Ledger admin can change portal access.';

export async function changePortalAccess(req, res, body, isAdmin) {
  const action = body && body.action;
  if (!['on', 'off', 'pin', 'signout'].includes(action)) throw new HttpError(400, 'bad action');
  if (action !== 'signout' && !isAdmin) throw new HttpError(403, ADMIN_ONLY);
  const c = await clientOf(body.clientId);
  const row = await switchOf(c.id);
  const by = actor(req);

  if (action === 'signout') {
    await endSessions(c.id);
    await log(req, c, 'PORTAL SIGNED OUT', 'Signed out of the EcoLoans website.');
    return { ok: true };
  }
  if (action === 'off') {
    if (!row || !row.enabled) return { ok: true };
    await setSwitch(c.id, { enabled: false }, by);
    await endSessions(c.id);
    await log(req, c, 'PORTAL OFF', 'Website portal off and signed out. Quik1 is not changed.');
    return { ok: true };
  }

  if (!normaliseCell(c.phone)) throw new HttpError(400, 'Add the client’s cellphone number to their file first. Sign-in codes go to it.');
  if (!(await clientsWithId(c.id)).has(c.id)) throw new HttpError(400, 'Add the client’s 13-digit ID number to their file first. They sign in with it.');
  const b = await borrowerOf(c.id);

  if (action === 'pin') {
    if (!row || !row.enabled) throw new HttpError(409, 'Turn the portal on first.');
    await setLoginPin(req, res, body, { own_pin_required: true });
    await log(req, c, 'PORTAL NEW PIN', 'New first PIN set by staff. It is shared with Quik1, so the client was signed out of both.');
    return { ok: true };
  }

  if (row && row.enabled) return { ok: true };
  if (!hasPin(b)) {
    // Quik1 stays shut for a PIN made here. Close it before the PIN exists, never after.
    await setSwitch(c.id, { enabled: false, quik1_off: true }, by);
    await setLoginPin(req, res, body, { own_pin_required: true });
  }
  await setSwitch(c.id, { enabled: true }, by);
  await log(req, c, 'PORTAL ON', hasPin(b) ? 'Website portal on. The client uses their Quik1 PIN.' : 'Website portal on with a first PIN set by staff. Quik1 stays off.');
  return { ok: true };
}
