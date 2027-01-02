// node --test tests/api/form-link.test.js: a client's own link to correct the affordability form.
// The database rules (who may make a link, five wrong numbers, used once) live in the migration
// 20270102130000_client_form_link.sql; here the database answers are stubbed.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, { SUPABASE_URL: 'https://db.test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret-NEVER-RETURN', ECOLOANS_UPLOAD_SECRET: 's'.repeat(40) });
const handler = (await import('../../api/ecoloans.js')).default;
const { ecoloansLimiter } = await import('../../api/ecoloans.js');
const { validId } = await import('../../api/_lib/form-link.js');
const { readForm } = await import('../../api/_lib/aff-form.js');

const LINK = '11111111-2222-3333-4444-555555555555', CODE = 'a'.repeat(32);
const APP = { id: 'ew_aaaaaaaaaaaa', ref: 'EW-1', name: 'Thandi Sample', phone: '0820000000', employer: 'Mine', bank: 'Absa', amount: 1500, term: 1, hasId: false, docs: [{ kind: 'id', path: 'applications/ew_aaaaaaaaaaaa/id.jpg' }] };
let rpcs, stored, alive, opened;
beforeEach(() => {
  rpcs = []; stored = []; alive = { ok: true, kind: 'form', ...APP }; opened = { state: 'open', link: LINK, app: APP }; ecoloansLimiter.reset();
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url)); let out = {};
    if (u.pathname.includes('/rpc/')) { const fn = u.pathname.split('/').pop(); rpcs.push([fn, JSON.parse(init.body)]); out = fn === 'app_link_open' ? opened : fn === 'app_link_alive' ? alive : { ok: true, ref: 'EW-1' }; }
    else if (u.pathname.includes('/storage/')) stored.push(decodeURIComponent(u.pathname));
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(out), arrayBuffer: async () => new ArrayBuffer(0) };
  };
});
async function call(step, body, headers = {}) {
  const res = { h: {}, setHeader(k, v) { this.h[k] = v; }, end(b) { this.b = b; } };
  await handler({ method: 'POST', query: { path: 'link/' + step }, url: '/api/ecoloans/link/' + step, headers: { host: 'my.ecoloan.co.za', 'sec-fetch-site': 'same-origin', ...headers }, body }, res);
  return { status: res.statusCode, body: JSON.parse(res.b || '{}') };
}
const figures = { gross: 14000, net: 11561, other: 0, food: 1300 };
const answers = pass => ({ pass, figures, employer: 'Mine', bank: 'Absa', amount: 1000, idNumber: '8001015009087', agreed: ['true', 'credit', 'popia', 'terms', 'esign'], signedName: 'thandi  sample', docs: [] });

test('opening sends only the hash of the code and gives back no file paths', async () => {
  const r = await call('open', { code: CODE, phone: '082 000 0000' });
  assert.equal(r.status, 200); assert.match(rpcs[0][1].p_hash, /^[0-9a-f]{64}$/); assert.ok(!JSON.stringify(rpcs).includes(CODE));
  assert.deepEqual(r.body.docs, { id: 1, address: 0, payslip: 0, statements: 0 }); assert.ok(!JSON.stringify(r.body).includes('applications/'));
});
test('refused: wrong number, ended, used, another site', async () => {
  opened = { state: 'wrong', left: 4 }; assert.equal((await call('open', { code: CODE, phone: '0820000000' })).status, 403);
  opened = { state: 'closed' }; assert.equal((await call('open', { code: CODE, phone: '0820000000' })).body.code, 'closed');
  opened = { state: 'used' }; assert.equal((await call('open', { code: CODE, phone: '0820000000' })).status, 409);
  assert.equal((await call('open', { code: CODE, phone: '0820000000' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
});
test('submit stores a signed PDF and passes the new answers on', async () => {
  const { body: { pass } } = await call('open', { code: CODE, phone: '0820000000' });
  const r = await call('submit', answers(pass)); assert.equal(r.status, 200, JSON.stringify(r.body));
  const [fn, a] = rpcs.at(-1); assert.equal(fn, 'app_link_submit'); assert.equal(a.p_form.figures.net, 11561); assert.equal(a.p_form.amount, 1000); assert.equal(a.p_docs[0].kind, 'affordability');
  assert.match(stored.at(-1), /applications\/ew_aaaaaaaaaaaa\/affordability-[0-9a-f]{12}\.pdf$/); assert.equal(Buffer.from(r.body.pdf, 'base64').subarray(0, 5).toString(), '%PDF-');
});
test('submit refuses a changed pass, bad answers and files it did not store', async () => {
  const { body: { pass } } = await call('open', { code: CODE, phone: '0820000000' }), good = answers(pass);
  const bad = [{ pass: pass + 'x' }, { amount: 5000 }, { amount: 550 }, { idNumber: '8001015009088' }, { signedName: 'Other Name' }, { agreed: ['true'] }, { bank: 'Nope' }, { figures: { gross: 5, net: 9, food: 1 } }, { figures: { ...figures, rent: 1.5 } }, { docs: [{ kind: 'id', name: 'x', path: 'applications/ew_bbbbbbbbbbbb/x.pdf', at: 1, sig: 'x' }] }];
  for (const x of bad) assert.ok((await call('submit', { ...good, ...x })).status >= 400, JSON.stringify(x));
  assert.ok(!rpcs.some(r => r[0] === 'app_link_submit')); alive = { ok: false }; assert.equal((await call('submit', good)).status, 403);
});
test('ID numbers and the website form reader', () => {
  assert.ok(validId('8001015009087')); assert.ok(!validId('8013015009087')); assert.ok(!validId('123'));
  assert.equal(readForm(Buffer.from('%PDF-1.4 nothing')), null);
  const f = readForm(Buffer.from('%PDF-1.4 (Affordability assessment) Tj (Loan requested) Tj (R1 500) Tj (Gross pay) Tj (R61 200) Tj (Take-home pay) Tj (R19 500) Tj', 'latin1'));
  assert.deepEqual([f.figures.gross, f.figures.net, f.amount], [61200, 19500, 1500]);
});
