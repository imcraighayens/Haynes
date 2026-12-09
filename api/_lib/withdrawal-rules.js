// Quik1 withdrawal rules. Defaults for every client live in q1_settings ('withdrawal_rules');
// a client's own rules (clients.quik1_rules) override them field by field.
//   paused + pause_reason  no new requests until staff lift it
//   max_request            largest single request (R)
//   min_request            smallest single request (R)
//   min_days_between       days that must pass after the last request that was not declined
import { HttpError } from './http.js';
import { select, selectOne, update, upsert, eq } from './supabase.js';
import { cleanText, isSafeId } from './validate.js';
import { logClientEvent, CLIENT_EVENT } from './activity.js';

export const RULES_KEY = 'withdrawal_rules';
const MAX_AMOUNT = 1000000;
const FIELDS = ['paused', 'pause_reason', 'max_request', 'min_request', 'min_days_between'];

function money(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[\s,R]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) throw new HttpError(400, 'Amounts must be between R0 and R1,000,000');
  return Math.round(n * 100) / 100;
}

function days(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 365) throw new HttpError(400, 'Days between requests must be 0 to 365');
  return n;
}

// Clean one rules object. Missing fields stay null ("use the default").
export function cleanRules(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {
    paused: r.paused === true ? true : (r.paused === false ? false : null),
    pause_reason: cleanText(r.pause_reason, 200) || null,
    max_request: money(r.max_request),
    min_request: money(r.min_request),
    min_days_between: days(r.min_days_between)
  };
  if (out.max_request != null && out.min_request != null && out.min_request > out.max_request) {
    throw new HttpError(400, 'The smallest request cannot be more than the largest');
  }
  return out;
}

function stored(raw) {
  try { return cleanRules(raw); } catch { return cleanRules({}); }
}

// Field by field: the client's own value, else the default, else none.
export function effectiveRules(defaults, own) {
  const d = stored(defaults), o = stored(own), out = {};
  for (const f of FIELDS) out[f] = o[f] != null ? o[f] : d[f];
  if (!out.paused) out.pause_reason = null;
  return out;
}

export async function loadDefaults() {
  try {
    const row = await selectOne('q1_settings', { select: 'key,value', key: eq(RULES_KEY) });
    return stored(row && row.value);
  } catch {
    return stored({});
  }
}

export async function rulesFor(clientId) {
  const [defaults, client] = await Promise.all([
    loadDefaults(),
    selectOne('clients', { select: 'id,quik1_rules', id: eq(clientId) }).catch(() => null)
  ]);
  return effectiveRules(defaults, client && client.quik1_rules);
}

const DECLINED = new Set(['declined', 'deleted']);

// When the client may next send a request under min_days_between, or null.
export function nextAllowedAt(rules, apps, now = Date.now()) {
  if (!rules || !rules.min_days_between) return null;
  const last = (apps || [])
    .filter(a => a && !DECLINED.has(String(a.status || '').toLowerCase()) && a.meta && a.meta.kind === 'withdrawal')
    .map(a => Date.parse(a.created_at || ''))
    .filter(Number.isFinite)
    .sort((x, y) => y - x)[0];
  if (!last) return null;
  const next = last + rules.min_days_between * 86400000;
  return next > now ? new Date(next).toISOString() : null;
}

function saTime(iso) {
  return new Date(iso).toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function rand(n) {
  return 'R' + Number(n).toLocaleString('en-ZA', { maximumFractionDigits: 2 });
}

// Throws the reason a request breaks the rules; returns nothing when it is allowed.
export function assertRules(rules, amount, apps, now = Date.now()) {
  if (rules.paused) {
    throw new HttpError(409, 'Withdrawals are paused on your account.' + (rules.pause_reason ? ' ' + rules.pause_reason : '') + ' Contact Ecoloans.', { code: 'paused' });
  }
  const next = nextAllowedAt(rules, apps, now);
  if (next) throw new HttpError(409, `You can send your next request after ${saTime(next)}.`, { code: 'frequency', until: next });
  if (rules.max_request != null && amount > rules.max_request + 0.001) {
    throw new HttpError(400, `The most you can ask for at a time is ${rand(rules.max_request)}.`, { code: 'max' });
  }
  if (rules.min_request != null && amount < rules.min_request - 0.001) {
    throw new HttpError(400, `The least you can ask for is ${rand(rules.min_request)}.`, { code: 'min' });
  }
}

// What the app needs to show and cap: no internals.
export function publicRules(rules, apps, now = Date.now()) {
  return {
    paused: !!rules.paused,
    pauseReason: rules.paused ? (rules.pause_reason || '') : '',
    maxRequest: rules.max_request,
    minRequest: rules.min_request,
    nextAllowedAt: nextAllowedAt(rules, apps, now)
  };
}

// ---- staff ----

export async function staffRules() {
  const [defaults, clients] = await Promise.all([
    loadDefaults(),
    select('clients', { select: 'id,ref,name,quik1_rules,deleted_at', order: 'name.asc' }).catch(() => [])
  ]);
  return {
    defaults,
    clients: (clients || []).filter(c => c && !c.deleted_at).map(c => ({
      clientId: c.id,
      own: stored(c.quik1_rules),
      effective: effectiveRules(defaults, c.quik1_rules)
    }))
  };
}

function describe(r) {
  const bits = [];
  if (r.paused) bits.push('paused' + (r.pause_reason ? ' (' + r.pause_reason + ')' : ''));
  if (r.max_request != null) bits.push('max ' + rand(r.max_request));
  if (r.min_request != null) bits.push('min ' + rand(r.min_request));
  if (r.min_days_between) bits.push('every ' + r.min_days_between + ' days');
  return bits.join(', ') || 'no own rules';
}

// clientId null or '' sets the defaults for everyone.
export async function setRules(clientId, raw, by) {
  const rules = cleanRules(raw);
  const who = cleanText(by, 120) || 'admin';
  if (!clientId) {
    await upsert('q1_settings', [{ key: RULES_KEY, value: rules, updated_at: new Date().toISOString(), updated_by: who }], 'key', { returning: false });
    await logClientEvent({ type: CLIENT_EVENT.rulesSet, client: { id: '', ref: 'All clients', name: 'All clients' }, amount: 0, comment: 'Default withdrawal rules: ' + describe(rules) + ' by ' + who });
    return { clientId: null, rules };
  }
  if (!isSafeId(clientId)) throw new HttpError(400, 'bad id');
  const client = await selectOne('clients', { select: 'id,ref,name,deleted_at', id: eq(clientId) });
  if (!client || client.deleted_at) throw new HttpError(404, 'Client not found');
  const empty = Object.values(rules).every(v => v === null);
  await update('clients', { id: clientId }, { quik1_rules: empty ? null : rules });
  await logClientEvent({ type: CLIENT_EVENT.rulesSet, client, amount: rules.max_request || 0, comment: 'Withdrawal rules: ' + describe(rules) + ' by ' + who });
  return { clientId, rules };
}
