// Minimal PostgREST client over global fetch using the service-role key. The service role
// bypasses RLS, so the discipline the database enforces for staff (no DELETE, append-only
// audit_log) is enforced here in code: there is deliberately no `remove()` method.
import { HttpError } from './http.js';

function env() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(503, 'Server not configured');
  return { url: url.replace(/\/+$/, ''), key };
}

function qs(query) {
  if (!query) return '';
  if (typeof query === 'string') return query.replace(/^\?/, '');
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) v.forEach(x => sp.append(k, String(x)));
    else sp.append(k, String(v));
  }
  return sp.toString();
}

// PostgREST filter value: `eq.<value>` with the value percent-encoded by URLSearchParams.
export function eq(value) { return `eq.${String(value)}`; }

// One database call may take this long before it is abandoned.
const DB_TIMEOUT_MS = 12000;

async function request(method, table, query, { body, prefer, headers } = {}) {
  const { url, key } = env();
  const q = qs(query);
  // A database function is addressed as rpc/<name>; only the name is encoded.
  const path = table.startsWith('rpc/') ? 'rpc/' + encodeURIComponent(table.slice(4)) : encodeURIComponent(table);
  const target = `${url}/rest/v1/${path}${q ? '?' + q : ''}`;
  const h = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(prefer ? { Prefer: prefer } : {}),
    ...(headers || {})
  };
  let res;
  let text = '';
  try {
    res = await fetch(target, {
      method, headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(DB_TIMEOUT_MS)
    });
    // The body is read inside the same guard: a reply that starts and then stalls is cut off
    // by the same time limit and gets the same answer.
    text = typeof res.text === 'function' ? await res.text() : '';
  } catch (err) {
    // A stalled database call is cut off here so the page gets an answer it can retry,
    // instead of hanging until the platform kills the function.
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      const slow = new HttpError(504, 'Database timed out');
      slow.code = 'timeout';
      throw slow;
    }
    throw new HttpError(502, 'Database unreachable');
  }
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) {
    // Surface the PostgREST error code (23505 duplicate, 42P01 missing relation, PGRST205
    // table absent from the schema cache) but never its message/details, which can echo row values.
    const code = data && typeof data === 'object' && data.code ? String(data.code) : String(res.status);
    const err = new HttpError(502, `Database error ${code}`);
    err.code = code; err.upstream = res.status;
    throw err;
  }
  const get = name => (res.headers && typeof res.headers.get === 'function') ? res.headers.get(name) : (res.headers && res.headers[name]) || null;
  return { data, status: res.status, contentRange: get('content-range') };
}

function rowsOf(data) { return Array.isArray(data) ? data : (data == null ? [] : [data]); }

// Supabase caps every response at db-max-rows (1000 by default) and answers 2xx with a partial
// page, so an unlimited select pages through with limit/offset and checks the exact total from
// the first page's Content-Range. A snapshot that cannot be completed is refused (503) rather
// than returned truncated: the clients tolerate a failed /state, not a silently incomplete one.
const PAGE = 1000;
const PAGE_BY_ID = new Set(['clients', 'loans', 'employees', 'applications', 'audit_log', 'bank_tx', 'petty_cash', 'expenses']);
const MAX_PAGES = 100;
export async function select(table, query) {
  const q = typeof query === 'string' ? Object.fromEntries(new URLSearchParams(query)) : { ...(query || {}) };
  if (q.limit != null) {
    const { data } = await request('GET', table, q);
    return rowsOf(data);
  }
  // Paging by offset only works on a fixed order. A caller that gave none is paged by id, and one
  // that sorts on a column with repeats (a date, a name) gets id as the tie-break, so a book of
  // more than one page can never skip or repeat a row between pages.
  if (PAGE_BY_ID.has(table)) {
    if (q.order == null) q.order = 'id.asc';
    else if (!/(^|,)id(\.|,|$)/.test(String(q.order))) q.order = String(q.order) + ',id.asc';
  }
  const out = [];
  let total = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, contentRange } = await request('GET', table, { ...q, limit: PAGE, offset: page * PAGE }, page === 0 ? { prefer: 'count=exact' } : {});
    const rows = rowsOf(data);
    out.push(...rows);
    if (page === 0) { const m = contentRange && /\/(\d+)\s*$/.exec(String(contentRange)); total = m ? Number(m[1]) : null; }
    if (!rows.length || (total != null ? out.length >= total : rows.length < PAGE)) break;
  }
  if (total != null && out.length < total) throw new HttpError(503, 'partial state');
  return out;
}

export async function selectOne(table, query) {
  const rows = await select(table, { ...(typeof query === 'string' ? Object.fromEntries(new URLSearchParams(query)) : query), limit: 1 });
  return rows[0] || null;
}

// Exact row count for a filter; falls back to the page length if the header is absent.
export async function count(table, query) {
  const { data, contentRange } = await request('GET', table, { select: 'id', ...(query || {}), limit: 1 }, { prefer: 'count=exact' });
  const m = contentRange && /\/(\d+)\s*$/.exec(String(contentRange));
  if (m) return Number(m[1]);
  return Array.isArray(data) ? data.length : 0;
}

export async function insert(table, rows, { returning = true } = {}) {
  const list = Array.isArray(rows) ? rows : [rows];
  const { data } = await request('POST', table, undefined, { body: list, prefer: returning ? 'return=representation' : 'return=minimal' });
  return Array.isArray(data) ? data : [];
}

export async function upsert(table, rows, onConflict = 'id', { ignoreDuplicates = false, returning = true } = {}) {
  const list = Array.isArray(rows) ? rows : [rows];
  const resolution = ignoreDuplicates ? 'ignore-duplicates' : 'merge-duplicates';
  const { data } = await request('POST', table, { on_conflict: onConflict }, {
    body: list, prefer: `resolution=${resolution},return=${returning ? 'representation' : 'minimal'}`
  });
  return Array.isArray(data) ? data : [];
}

// Calls one database function by name and returns what it returns.
export async function rpc(fn, args) {
  const { data } = await request('POST', 'rpc/' + String(fn), undefined, { body: args || {} });
  return data;
}

// Same project URL and service-role headers as the table client. Used for GoTrue
// (POST /auth/v1/token). The key never leaves the server. Callers must not forward `data`.
export async function staffFetch(path, { method = 'POST', body, timeoutMs = 8000 } = {}) {
  const { url, key } = env();
  const target = url + (String(path).charAt(0) === '/' ? path : '/' + path);
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
  };
  const res = await fetch(target, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = typeof res.text === 'function' ? await res.text() : '';
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  return { ok: !!res.ok, status: res.status, data };
}

// Ask GoTrue who a signed-in user's access token belongs to. The project key goes in
// `apikey`; the user's own token goes in Authorization, so GoTrue checks its signature
// and expiry. Returns { ok, status, data }.
export async function userFetch(path, accessToken, { timeoutMs = 8000 } = {}) {
  const { url, key } = env();
  const target = url + (String(path).charAt(0) === '/' ? path : '/' + path);
  const res = await fetch(target, {
    method: 'GET',
    headers: { apikey: key, Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = typeof res.text === 'function' ? await res.text() : '';
  let data = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  return { ok: !!res.ok, status: res.status, data };
}

// match: { col: value } → `col=eq.value` filters. Returns the updated rows.
export async function update(table, match, patch) {
  if (!match || !Object.keys(match).length) throw new HttpError(400, 'update needs a match');
  const query = {};
  for (const [k, v] of Object.entries(match)) query[k] = eq(v);
  return patchWhere(table, query, patch);
}

// query values are already PostgREST filters (`eq.id`, `is.null`, `gt.timestamp`).
export async function patchWhere(table, query, patch) {
  if (!query || !Object.keys(query).length) throw new HttpError(400, 'update needs a match');
  const { data } = await request('PATCH', table, query, { body: patch, prefer: 'return=representation' });
  return Array.isArray(data) ? data : [];
}
