// Staff routes accept a Ledger staff member's own Supabase session as a Bearer token.
// GoTrue is mocked: the tokens below are test doubles, not real sessions.
import test from 'node:test';
import assert from 'node:assert/strict';

const STAFF = 'staff.member@test.invalid';
const LEFT = 'left.staff@test.invalid';
const OUTSIDER = 'outsider@test.invalid';
const ADMIN = 'admin.member@test.invalid';

const ENV = {
  SUPABASE_URL: 'https://db.test.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret-NEVER-RETURN',
  LEDGER_KEY: 'ledger-test-key-0123456789abcdef'
};
Object.assign(process.env, ENV);

const handler = (await import('../api/ledger.js')).default;
const { staffIdentity } = await import('../api/_lib/auth.js');

// Three dot-separated parts, like a session token. The mock maps each to a user.
const tok = name => `aaaaaaaaaaaa.${name}.cccccccccccc`;
const USERS = {
  [tok('staff')]: { id: 'u1', role: 'authenticated', email: STAFF, user_metadata: { full_name: 'Staff Member' } },
  [tok('left')]: { id: 'u2', role: 'authenticated', email: LEFT },
  [tok('admin')]: { id: 'u4', role: 'authenticated', email: ADMIN },
  [tok('outsider')]: { id: 'u3', role: 'authenticated', email: OUTSIDER },
  [tok('nouser')]: { role: 'service_role' }
};
const employees = [
  { id: 'e1', name: 'Staff Member', email: STAFF, role: 'agent', active: true },
  { id: 'e2', name: 'Left Staff', email: LEFT, role: 'agent', active: false },
  { id: 'e3', name: 'Admin Member', email: ADMIN, role: 'Admin', active: true }
];

function http(status, body) {
  const text = JSON.stringify(body);
  return { ok: status < 400, status, headers: new Headers(), text: async () => text, json: async () => body };
}
let userCalls = [];
function installFetch() {
  userCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname === '/auth/v1/user') {
      const sent = String(init.headers.Authorization || '').replace(/^Bearer /, '');
      userCalls.push({ apikey: init.headers.apikey, sent });
      return USERS[sent] ? http(200, USERS[sent]) : http(401, { msg: 'invalid JWT' });
    }
    if (u.pathname.endsWith('/employees')) {
      let rows = employees.slice();
      const want = (u.searchParams.get('email') || '').replace(/^ilike\./i, '').toLowerCase();
      if (want) rows = rows.filter(e => e.email.toLowerCase() === want);
      if (u.searchParams.get('active') === 'eq.true') rows = rows.filter(e => e.active === true);
      return http(200, rows);
    }
    return http(200, []);
  };
}
function makeRes() {
  const res = {
    statusCode: 0, headers: {}, body: '', headersSent: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(s) { this.body = s == null ? '' : s; this.headersSent = true; }
  };
  return res;
}
async function call(token, pathParts = ['features'], method = 'GET', body) {
  const req = {
    method, query: { path: pathParts }, url: '/api/ledger/' + pathParts.join('/'), body,
    // The Ledger reaches this API through a proxy, so the request is not same-origin.
    headers: { host: 'ecoloans-six.vercel.app', origin: 'https://quik1ledger.com', ...(token ? { authorization: 'Bearer ' + token } : {}) }
  };
  const res = makeRes();
  await handler(req, res);
  return { res, req };
}

test('an active employee signed in to the Ledger can call a staff route with that session', async () => {
  installFetch();
  const { res, req } = await call(tok('staff'));
  assert.equal(res.statusCode, 200);
  assert.equal(userCalls.length, 1);
  assert.equal(userCalls[0].sent, tok('staff'));
  assert.equal(userCalls[0].apikey, ENV.SUPABASE_SERVICE_ROLE_KEY);
  assert.deepEqual(staffIdentity(req), { email: STAFF, displayName: 'Staff Member' });
  assert.equal(res.body.includes(ENV.SUPABASE_SERVICE_ROLE_KEY), false);
});

test('a session that is not an active employee is refused', async () => {
  for (const name of ['left', 'outsider', 'nouser', 'unknown']) {
    installFetch();
    const { res, req } = await call(tok(name));
    assert.equal(res.statusCode, 401, name);
    assert.equal(staffIdentity(req), null, name);
  }
});

test('a value that is not shaped like a session token is refused without asking GoTrue', async () => {
  for (const bad of ['not-a-token', 'a.b', 'x'.repeat(5000) + '.b.c', 'has space.b.c']) {
    installFetch();
    const { res } = await call(bad);
    assert.equal(res.statusCode, 401);
    assert.equal(userCalls.length, 0);
  }
  installFetch();
  assert.equal((await call('')).res.statusCode, 401);
});

test('the machine key still works and names no user', async () => {
  installFetch();
  const { res, req } = await call(ENV.LEDGER_KEY);
  assert.equal(res.statusCode, 200);
  assert.equal(userCalls.length, 0);
  assert.equal(staffIdentity(req), null);
});

test('GoTrue being unreachable is a refusal, not an error page', async () => {
  globalThis.fetch = async (url) => {
    if (new URL(String(url)).pathname === '/auth/v1/user') throw new Error('network down');
    return http(200, []);
  };
  const { res } = await call(tok('staff'));
  assert.equal(res.statusCode, 401);
});

test('the machine key cannot set a client PIN', async () => {
  installFetch();
  const machine = await call(ENV.LEDGER_KEY, ['quik1-temp-pin'], 'POST', { clientId: 'c_1', pin: '2580', pinConfirm: '2580' });
  assert.equal(machine.res.statusCode, 403);
  assert.match(machine.res.body, /Only a Ledger admin can set a client PIN/);
});

test('only a Ledger admin may set a client PIN; other staff are told so', async () => {
  installFetch();
  const asAgent = await call(tok('staff'), ['quik1-temp-pin'], 'POST', { clientId: 'c_1', pin: '2580', pinConfirm: '2580' });
  assert.equal(asAgent.res.statusCode, 403);
  assert.match(asAgent.res.body, /Only a Ledger admin can set a client PIN/);

  // The admin passes the role check. Borrower sign-in is not switched on in this file, so the
  // request stops at the next gate with a different answer.
  installFetch();
  const asAdmin = await call(tok('admin'), ['quik1-temp-pin'], 'POST', { clientId: 'c_1', pin: '2580', pinConfirm: '2580' });
  assert.notEqual(asAdmin.res.statusCode, 403);
  assert.notEqual(asAdmin.res.statusCode, 401);
  assert.equal(asAdmin.req.staffUser.role, 'admin');
});

test('the client list tells the page whether this staff member may set a PIN', async () => {
  installFetch();
  const agent = await call(tok('staff'), ['quik1-clients']);
  assert.equal(agent.res.statusCode, 200);
  assert.equal(JSON.parse(agent.res.body).canSetPin, false);
  installFetch();
  const admin = await call(tok('admin'), ['quik1-clients']);
  assert.equal(JSON.parse(admin.res.body).canSetPin, true);
  installFetch();
  const machine = await call(ENV.LEDGER_KEY, ['quik1-clients']);
  assert.equal(JSON.parse(machine.res.body).canSetPin, true);
});
