// A client's own link, made by staff in Ledger. Two uses: fill in or correct the affordability form
// (ledger_make_link, ledger_make_client_link), or read and sign a loan contract
// (ledger_make_contract_link). The link holds a random code; the database keeps only its hash.
// Opening it needs the client's cell number, and a contract needs their ID number too. Five wrong
// answers end the link. After that the browser holds a two-hour pass for this one link, used once.
// A form link can never read a document. A contract link shows only its own contract.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { json, HttpError } from './http.js';
import { rpc } from './supabase.js';
import { isSameOrigin } from './auth.js';
import { decodeDocument, uploadPrivate, DOC_BUCKET } from './storage.js';
import { cleanText } from './validate.js';
import { luhnOk, idHmac } from './sa-id.js';
import { clientIp } from './ratelimit.js';
import { hashIp } from './contract.js';
import { download, upload, signedCopy, sha256 } from './portal-docs.js';
import { contractBlocks } from './contract-text.js';
import { readForm, cleanFigures, signedFormPdf } from './aff-form.js';
import { BANKS, DECLARATIONS, SIGN_LINES } from '../../form/terms.js';

const PASS_MS = 2 * 3600_000;
const KINDS = { id: 'South African ID', address: 'Proof of address', payslip: 'Payslip', statements: 'Bank statement' };
const PER_KIND = 3;
const GONE = 'This link no longer works. Please ask Ecoloans for a new one on 079 101 0243.';
const MIN = 500, MAX = 2000;

function secret() {
  const s = process.env.ECOLOANS_UPLOAD_SECRET;
  if (!s || s.length < 32) throw new HttpError(503, 'This page is not switched on yet');
  return s;
}
const sign = (...parts) => createHmac('sha256', secret()).update(parts.join('\n')).digest('base64url');
function same(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
}
function makePass(link, now) { const exp = now + PASS_MS; return `${link}.${exp}.${sign('ecoloan-link', link, exp)}`; }
function readPass(pass, now) {
  const [link, exp, sig] = String(pass || '').split('.');
  if (!/^[0-9a-f-]{36}$/.test(link || '') || !same(sig, sign('ecoloan-link', link, exp))) throw new HttpError(403, GONE, { code: 'closed' });
  if (!(Number(exp) > now)) throw new HttpError(403, 'You were away for a while. Open your link again to carry on.', { code: 'closed' });
  return link;
}

export const validId = v => {
  if (!/^\d{13}$/.test(v) || !luhnOk(v)) return false;
  const [y, m, d] = [v.slice(0, 2), v.slice(2, 4), v.slice(4, 6)].map(Number);
  return [1900 + y, 2000 + y].some(Y => { const t = new Date(Date.UTC(Y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d; });
};

async function lastForm(app) {
  if (app.affordability && app.affordability.figures) return app.affordability.figures;
  const d = (Array.isArray(app.docs) ? app.docs : []).filter(x => x && x.kind === 'affordability' && typeof x.path === 'string').pop();
  if (!d || !d.path.startsWith('applications/') || d.path.includes('..')) return null;
  // Only to save the client typing. Without it the form simply opens empty.
  try {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const r = await fetch(`${process.env.SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/${DOC_BUCKET}/${d.path.split('/').map(encodeURIComponent).join('/')}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const f = readForm(Buffer.from(await r.arrayBuffer()));
    return f && f.figures;
  } catch { return null; }
}

async function open(req, res, body, now) {
  const code = String(body.code || ''), phone = String(body.phone || '').replace(/\D/g, '');
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) throw new HttpError(404, GONE, { code: 'closed' });
  if (phone.length < 9 || phone.length > 12) throw new HttpError(400, 'Type your full cell number.');
  const idn = String(body.idNumber || '').replace(/\D/g, '');
  if (body.idNumber != null && idn.length !== 13) throw new HttpError(400, 'Type your 13-digit ID number.');
  const out = await rpc('app_link_open', { p_hash: createHash('sha256').update(code).digest('hex'), p_phone: phone, p_id: idn || null });
  if (!out || out.state === 'closed') throw new HttpError(404, GONE, { code: 'closed' });
  const contract = out.kind === 'contract';
  if (out.state === 'used') throw new HttpError(409, contract ? 'This contract is already signed. Thank you. Ask Ecoloans if you need a copy.' : 'You have already sent this form. Thank you. If something is still wrong, ask Ecoloans for a new link.', { code: 'used' });
  if (out.state === 'need_id') return json(res, 200, { needId: true }, req);
  const left = out.left === 1 ? '1 try' : `${out.left} tries`;
  if (out.state !== 'open') throw new HttpError(403, contract ? `Those don’t match what we have for this loan. Check both numbers. ${left} left.` : `That isn’t the cell number we have for you. ${left} left.`, { code: 'wrong' });
  if (out.app.kind === 'contract') return openContract(req, res, out, now);
  const a = out.app, docs = (Array.isArray(a.docs) ? a.docs : []).filter(d => d && typeof d === 'object' && d.path);
  json(res, 200, {
    pass: makePass(out.link, now), ref: a.ref, name: a.name, phone: a.phone, employer: a.employer || '', bank: a.bank || '',
    amount: Number(a.amount) || 0, term: a.term || 1, hasId: a.hasId === true, client: !!a.client,
    figures: await lastForm(a), docs: Object.fromEntries(Object.keys(KINDS).map(k => [k, docs.filter(d => d.kind === k).length]))
  }, req);
}

// The client reads the exact PDF staff made: its words as text for a phone, and the PDF itself.
async function openContract(req, res, out, now) {
  const a = out.app, pdf = await download(a.path), blocks = contractBlocks(pdf);
  if (!blocks) throw new HttpError(422, 'This contract can’t be shown here. Please ask Ecoloans for a new link.', { code: 'closed' });
  json(res, 200, { contract: true, pass: makePass(out.link, now), ref: a.ref, name: a.name, principal: Number(a.principal), total: Number(a.total), due: a.due, blocks, sha256: sha256(pdf), pdf: pdf.toString('base64') }, req);
}

async function signContract(req, res, body, now) {
  const link = readPass(body.pass, now), a = await rpc('app_link_alive', { p_link: link, p_upload: false });
  if (!a || !a.ok || a.kind !== 'contract') throw new HttpError(403, GONE, { code: 'closed' });
  if (!Array.isArray(body.agreed) || SIGN_LINES.some(d => !body.agreed.includes(d[0]))) throw new HttpError(400, 'Tick every statement to sign.');
  const signedName = cleanText(body.signedName, 120);
  if (squash(signedName) !== squash(a.name)) throw new HttpError(400, `Type your full name exactly as it is on the contract: ${a.name}.`);
  const original = await download(a.path), print = sha256(original);
  if (body.sha256 !== print) throw new HttpError(409, 'This contract changed. Open your link and read it again before you sign.', { code: 'changed' });
  const at = new Date(now), ref = cleanText(a.ref, 40).replace(/[^A-Za-z0-9._-]/g, '_');
  const pdf = await signedCopy(original, [
    ['Loan', cleanText(a.ref, 40)], ['Signed by', `${cleanText(a.name, 120)}, by typing the name "${signedName}"`],
    ['Date and time', at.toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', dateStyle: 'long', timeStyle: 'medium' }) + ' (South African time)'],
    ['How', 'On my.ecoloan.co.za, from a private link. Opened with the cell number and ID number on file.'],
    ...SIGN_LINES.map(([, t], i) => [`Agreed to (${i + 1})`, t]),
    ...(a.by ? [['Approved for Ecoloans by', cleanText(a.by, 80)]] : []),
    ['Record', link], ['Fingerprint of the contract that was read (SHA-256)', print]
  ]);
  const path = `clients/${a.client}/contract__${now}__${ref}-signed.pdf`;
  await upload(path, pdf, 'application/pdf');
  const text = `Loan contract ${a.ref}, signed as a PDF from a contract link. SHA-256 of the PDF: ${print}`;
  const out = await rpc('app_link_sign', { p_link: link, p: { at: at.toISOString(), sha256: print, body: text, body_sha256: sha256(text), path, ip_hash: hashIp(clientIp(req)) } });
  if (!out || !out.ok) throw new HttpError(403, GONE, { code: 'closed' });
  // The signature stands from here. The copy on the loan is so staff see it there too.
  try { await upload(`loans/${a.loan}/agreement__${now}__Contract-${ref}-signed.pdf`, pdf, 'application/pdf'); } catch { /* it is in the client file */ }
  json(res, 200, { ok: true, ref: a.ref, pdf: pdf.toString('base64') }, req);
}

async function document(req, res, body, now) {
  const link = readPass(body.pass, now), kind = String(body.kind || '');
  if (!KINDS[kind]) throw new HttpError(400, 'Choose what this document is');
  const file = decodeDocument(body.data, body.contentType);
  const a = await rpc('app_link_alive', { p_link: link, p_upload: true });
  if (!a || !a.ok) throw new HttpError(a && a.full ? 429 : 403, a && a.full ? 'That’s the most files for one link. Please send your form now.' : GONE, a && a.full ? undefined : { code: 'closed' });
  // A client in the book keeps their documents in the client file, where Ledger already looks.
  const path = a.client ? `clients/${a.client}/${kind === 'statements' ? 'bank' : kind}__${now}__from-link-${randomBytes(3).toString('hex')}.${file.ext}` : `applications/${a.id}/${kind}-${randomBytes(6).toString('hex')}.${file.ext}`;
  await (a.client ? upload : uploadPrivate)(path, file.bytes, file.contentType);
  const name = cleanText(body.name, 80) || KINDS[kind];
  json(res, 201, { ok: true, doc: { kind, name, path, at: now, sig: sign('ecoloan-doc', link, kind, name, path, now) } }, req);
}

const squash = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

async function submit(req, res, body, now) {
  const link = readPass(body.pass, now);
  const a = await rpc('app_link_alive', { p_link: link, p_upload: false });
  if (!a || !a.ok || a.kind !== 'form') throw new HttpError(403, GONE, { code: 'closed' });
  const figures = cleanFigures(body.figures);
  const employer = cleanText(body.employer, 120); if (employer.length < 2) throw new HttpError(400, 'Enter your employer.');
  const bank = BANKS.find(b => b === body.bank); if (!bank) throw new HttpError(400, 'Choose your bank.');
  const amount = a.client ? 0 : Number(body.amount), was = Number(a.amount) || 0;
  // The amount already asked for may stay; a new one must be inside the personal loan range.
  if (!a.client && (!Number.isInteger(amount) || (amount !== was && (amount < MIN || amount > MAX || amount % 100)))) throw new HttpError(400, 'Choose an amount from R500 to R2 000.');
  const idNumber = String(body.idNumber || '').replace(/\D/g, '');
  if (!a.hasId && !validId(idNumber)) throw new HttpError(400, 'Check your ID number. It has 13 digits.');
  if (!Array.isArray(body.agreed) || DECLARATIONS.some(d => !body.agreed.includes(d[0]))) throw new HttpError(400, 'Tick every statement to sign.');
  const signedName = cleanText(body.signedName, 120);
  if (squash(signedName) !== squash(a.name)) throw new HttpError(400, `Type your name exactly as we have it: ${a.name}.`);
  const docs = (Array.isArray(body.docs) ? body.docs : []).slice(0, 12).map(d => {
    const at = Number(d && d.at);
    if (!d || !KINDS[d.kind] || !same(d.sig, sign('ecoloan-doc', link, d.kind, d.name, d.path, at))) throw new HttpError(400, 'One of your documents could not be used. Please add it again.');
    return { kind: d.kind, name: d.name, path: d.path, at, via: 'link' };
  });
  if (Object.keys(KINDS).some(k => docs.filter(d => d.kind === k).length > PER_KIND)) throw new HttpError(400, 'Send up to 3 files for each document.');
  const at = new Date(now), term = Number(a.term) || 1;
  const pdf = await signedFormPdf({ ref: a.ref, name: a.name, phone: a.phone, employer, bank, amount, term, figures, signedName, at });
  const path = a.client ? `clients/${a.client}/affordability__${now}__Affordability-signed.pdf` : `applications/${a.id}/affordability-${randomBytes(6).toString('hex')}.pdf`;
  await (a.client ? upload : uploadPrivate)(path, pdf.bytes, 'application/pdf');
  const out = await rpc('app_link_submit', {
    p_link: link,
    p_form: { at: at.toISOString(), via: 'link', figures, employer, bank, amount, term, signed: signedName, check: pdf.hash, path, ...(a.hasId ? {} : { idNumber, ...(a.client ? { idHmac: idHmac(idNumber) } : {}) }) },
    p_docs: [{ kind: 'affordability', name: 'Signed affordability form.pdf', path, at: now, via: 'link' }, ...docs]
  });
  if (!out || !out.ok) throw new HttpError(403, GONE, { code: 'closed' });
  json(res, 200, { ok: true, ref: a.ref, pdf: pdf.bytes.toString('base64') }, req);
}

export async function linkRoute(req, res, step, body, now = Date.now()) {
  if (!isSameOrigin(req)) throw new HttpError(403, 'Not allowed');
  secret();
  if (step === 'open') return open(req, res, body, now);
  if (step === 'document') return document(req, res, body, now);
  if (step === 'sign') return signContract(req, res, body, now);
  if (step === 'submit') return submit(req, res, body, now);
  throw new HttpError(404, 'Not found');
}
