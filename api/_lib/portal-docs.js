// EcoLoans website client portal: the client's own documents and loan contracts.
// Files are read from where Ledger already keeps them, and new ones are written there, so staff
// see them in the client file. A file is never replaced or deleted. The browser only ever gets
// an opaque id: opening a file looks the id up again in this client's own files.
import { createHash, randomBytes } from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { HttpError } from './http.js';
import { select, selectOne, insert, eq } from './supabase.js';
import { LEDGER_BUCKET, DOC_BUCKET } from './storage.js';
import { isSafeId, cleanText, num } from './validate.js';
import { isSettledStatus } from './quik1-book.js';
import { hashIp } from './contract.js';
import { logClientEvent, CLIENT_EVENT } from './activity.js';

const MAX_UPLOAD = 3 * 1024 * 1024;
const UPLOADS_PER_DAY = 10;
const FROM_CLIENT = 'from-website';
// The affordability assessment and anything unknown stay with staff.
const KINDS = { payslip: 'Payslip', bank: 'Bank statement', id: 'South African ID', address: 'Proof of address', contract: 'Signed contract' };
const UPLOAD_KINDS = ['payslip', 'bank', 'id', 'address'];
const APPLICATION_KINDS = { id: 'South African ID', address: 'Proof of address', payslip: 'Payslip', statements: 'Bank statement', cipc: 'Company registration', affordability: 'Affordability form' };

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function storage(path, init = {}, timeout = 20000) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let res;
  try {
    res = await fetch(`${base}/storage/v1/object/${path}`, {
      ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, ...(init.headers || {}) }, signal: AbortSignal.timeout(timeout)
    });
  } catch { throw new HttpError(502, 'Documents can’t be reached right now'); }
  if (!res.ok) throw new HttpError(502, 'Documents can’t be reached right now');
  return res;
}

const enc = path => path.split('/').map(encodeURIComponent).join('/');
const jsonBody = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function list(prefix) {
  const res = await storage('list/' + LEDGER_BUCKET, jsonBody({ prefix, limit: 200, offset: 0 }));
  return (await res.json()).filter(f => f && f.name && f.id);
}

export const download = async path => Buffer.from(await (await storage(LEDGER_BUCKET + '/' + enc(path), { method: 'GET' })).arrayBuffer());
export const upload = (path, bytes, type) => storage(LEDGER_BUCKET + '/' + enc(path), { method: 'POST', headers: { 'Content-Type': type }, body: bytes });

function file(bucket, path, fields) {
  return { id: sha256(bucket + '|' + path).slice(0, 32), bucket, path, ...fields };
}

const loansOf = async clientId => ((await select('loans', {
  select: 'id,ref,client_id,application_id,principal,status,schedule,instalment_amount,collection_fee,issued_on,origin,deleted_at', client_id: eq(clientId)
})) || []).filter(l => l.client_id === clientId && !l.deleted_at && isSafeId(l.id));

// ledger-docs names are <kind>__<ms>__<original name>
function parts(name) {
  const m = /^([a-z]+)__(\d+)__(.+)$/.exec(name);
  return m ? { kind: m[1], at: Number(m[2]), label: m[3] } : null;
}

// When staff last saved an affordability assessment on this client in Ledger (ms), or 0.
export async function assessedAt(clientId) {
  if (!isSafeId(clientId)) return 0;
  const files = await list('clients/' + clientId);
  return Math.max(0, ...files.map(f => parts(f.name)).filter(p => p && p.kind === 'assessment').map(p => p.at));
}

async function collect(client) {
  if (!isSafeId(client.id)) throw new HttpError(404, 'Not found');
  const loans = await loansOf(client.id);
  const [own, apps, signed, ...folders] = await Promise.all([
    list('clients/' + client.id),
    select('applications', { select: 'id,client_id,meta,created_at', client_id: eq(client.id) }),
    select('q1_contracts', { select: 'id,loan_id,client_id,accepted_at,signed_path,body,body_sha256', client_id: eq(client.id) }),
    ...loans.map(l => list('loans/' + l.id))
  ]);
  const files = [];
  for (const f of own) {
    const p = parts(f.name);
    if (!p || !KINDS[p.kind]) continue;
    const mine = p.label.includes(FROM_CLIENT);
    const loan = loans.find(l => l.ref && p.label.startsWith(l.ref + '-'));
    files.push(file(LEDGER_BUCKET, `clients/${client.id}/${f.name}`, { title: KINDS[p.kind], kind: p.kind, at: p.at, by: mine ? 'you' : 'EcoLoans', loanId: loan ? loan.id : '' }));
  }
  for (const a of apps || []) {
    if (a.client_id !== client.id) continue;
    const loan = loans.find(l => l.application_id === a.id);
    for (const d of (a.meta && Array.isArray(a.meta.docs) ? a.meta.docs : [])) {
      if (!d || typeof d.path !== 'string' || !d.path.startsWith(`applications/${a.id}/`) || d.path.includes('..')) continue;
      files.push(file(DOC_BUCKET, d.path, { title: APPLICATION_KINDS[d.kind] || 'Document', kind: 'application', at: Number(d.at) || Date.parse(a.created_at) || 0, by: 'you', loanId: loan ? loan.id : '' }));
    }
  }
  const contracts = {};
  loans.forEach((l, i) => {
    const agreements = folders[i].map(f => ({ f, p: parts(f.name) })).filter(x => x.p && x.p.kind === 'agreement').sort((a, b) => b.p.at - a.p.at)
      .map(({ f, p }) => file(LEDGER_BUCKET, `loans/${l.id}/${f.name}`, { title: 'Loan contract', kind: 'agreement', at: p.at, by: 'EcoLoans', loanId: l.id, unsigned: /unsigned/i.test(p.label) }));
    const row = (signed || []).find(c => c.loan_id === l.id && c.client_id === client.id);
    const done = agreements.find(a => !a.unsigned);
    const open = agreements.find(a => a.unsigned);
    const isSigned = !!(row && row.accepted_at) || !!done;
    contracts[l.id] = {
      state: isSigned ? 'signed' : row ? (l.status === 'awaiting_payout' ? 'to_sign' : 'closed') : open && !isSettledStatus(l.status) ? 'to_sign' : open ? 'closed' : 'none',
      signedAt: (row && row.accepted_at) || (done ? new Date(done.at).toISOString() : null),
      // A money request approved in Ledger has its contract as text, shown in full before signing.
      text: row && !isSigned && l.status === 'awaiting_payout' ? { id: row.id, body: row.body, sha256: row.body_sha256 } : null,
      file: done || open || null
    };
  });
  return { loans, files: files.sort((a, b) => b.at - a.at), contracts };
}

const publicFile = f => f && { id: f.id, title: f.title, at: f.at ? new Date(f.at).toISOString() : null, by: f.by, loanId: f.loanId, type: /\.pdf$/i.test(f.path) ? 'PDF' : 'photo' };

export async function portalDocuments(client) {
  const { files, contracts } = await collect(client);
  return {
    documents: files.filter(f => f.kind !== 'contract').map(publicFile),
    contracts: Object.fromEntries(Object.entries(contracts).map(([id, c]) => [id, { state: c.state, signedAt: c.signedAt, file: publicFile(c.file), text: c.text && { body: c.text.body, sha256: c.text.sha256 } }]))
  };
}

export async function openDocument(client, id) {
  const { files, contracts } = await collect(client);
  const hit = [...files, ...Object.values(contracts).map(c => c.file).filter(Boolean)].find(f => f.id === id);
  if (!hit) throw new HttpError(404, 'Document not found');
  const data = await (await storage(`sign/${hit.bucket}/${enc(hit.path)}`, jsonBody({ expiresIn: 120 }))).json();
  const url = data.signedURL || data.signedUrl;
  if (!url) throw new HttpError(502, 'Documents can’t be reached right now');
  const out = { url: /^https?:/.test(url) ? url : `${String(process.env.SUPABASE_URL).replace(/\/+$/, '')}/storage/v1${url}` };
  // The fingerprint of what the client is reading. Signing must send the same one back.
  if (hit.kind === 'agreement') out.sha256 = sha256(await download(hit.path));
  return out;
}

function sniff(b) {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return ['pdf', 'application/pdf'];
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg'];
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ['png', 'image/png'];
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return ['webp', 'image/webp'];
  throw new HttpError(400, 'Upload a PDF or a photo (JPG or PNG)');
}

export async function addDocument(client, body) {
  const kind = String((body && body.kind) || '');
  if (!UPLOAD_KINDS.includes(kind)) throw new HttpError(400, 'Choose what this document is');
  const data = String((body && body.data) || '');
  if (!data || data.length > MAX_UPLOAD * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new HttpError(400, 'That file is too large. The limit is 3 MB.');
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > MAX_UPLOAD) throw new HttpError(400, 'That file is too large. The limit is 3 MB.');
  const [ext, type] = sniff(bytes);
  const loanId = String((body && body.loanId) || '');
  const loan = loanId ? (await loansOf(client.id)).find(l => l.id === loanId) : null;
  if (loanId && !loan) throw new HttpError(404, 'Loan not found');
  const now = Date.now();
  const today = (await list('clients/' + client.id)).map(f => parts(f.name)).filter(p => p && p.label.includes(FROM_CLIENT) && now - p.at < 86400000);
  if (today.length >= UPLOADS_PER_DAY) throw new HttpError(429, 'That’s the most documents for one day. Try again tomorrow.');
  const ref = loan ? cleanText(loan.ref, 40).replace(/[^A-Za-z0-9-]/g, '') + '-' : '';
  await upload(`clients/${client.id}/${kind}__${now}__${ref}${FROM_CLIENT}-${randomBytes(3).toString('hex')}.${ext}`, bytes, type);
  await logClientEvent({ type: 'QUIK1 DOCUMENT ADDED', client, ref: loan ? loan.ref : client.ref, comment: KINDS[kind] + ' sent from the EcoLoans website. It is in the client file.' });
  return { ok: true };
}

const plain = s => String(s || '').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

export async function signedCopy(original, lines) {
  let pdf;
  try { pdf = await PDFDocument.load(original); } catch { throw new HttpError(422, 'This contract can’t be signed here. Please contact EcoLoans.'); }
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  page.drawText('Signing record', { x: 56, y: 770, size: 20, font: bold, color: rgb(0, 0, 0.78) });
  let y = 730;
  for (const [label, value] of lines) {
    page.drawText(label, { x: 56, y, size: 9, font, color: rgb(0.35, 0.37, 0.45) });
    page.drawText(plain(value), { x: 56, y: y - 15, size: 11, font: bold, maxWidth: 480, lineHeight: 14 });
    y -= value.length > 80 ? 60 : 44;
  }
  return Buffer.from(await pdf.save());
}

export async function contractToSign(client, loanId) {
  const { loans, contracts } = await collect(client);
  const loan = loans.find(l => l.id === loanId);
  if (!loan) throw new HttpError(404, 'Contract not found');
  const c = contracts[loan.id];
  if (c.state === 'signed') throw new HttpError(409, 'This contract is already signed', { code: 'signed' });
  if (c.state !== 'to_sign') throw new HttpError(409, 'There is no contract to sign for this loan');
  return { loan, file: c.file, text: c.text };
}

// The client signs the exact PDF they opened. The original stays as it is; the signed copy is the
// same pages plus a signing record, saved on the loan and in the client file.
export async function signContract({ client, session }, { loan, file: f }, body, ip, now = new Date()) {
  const original = await download(f.path);
  const print = sha256(original);
  if (!body || body.sha256 !== print) throw new HttpError(409, 'This contract changed. Open it and read it again before you sign.', { code: 'changed' });
  const at = now.toISOString();
  const pdf = await signedCopy(original, [
    ['Loan', cleanText(loan.ref, 40)],
    ['Signed by', cleanText(client.name, 120)],
    ['Date and time', now.toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', dateStyle: 'long', timeStyle: 'medium' }) + ' (South African time)'],
    ['How', 'On the EcoLoans website: ID number, PIN and a one-time code to sign in, then the box ticked and PIN entered again.'],
    ['Agreed to', 'I have read this contract and I agree to it.'],
    ['Session', String(session.id).slice(0, 12)],
    ['Fingerprint of the contract that was read (SHA-256)', print]
  ]);
  const ref = cleanText(loan.ref, 40).replace(/[^A-Za-z0-9._-]/g, '_');
  const path = `clients/${client.id}/contract__${now.getTime()}__${ref}-signed.pdf`;
  await upload(path, pdf, 'application/pdf');
  const dates = Array.isArray(loan.schedule) ? loan.schedule : [];
  const total = num(loan.instalment_amount) * Math.max(1, dates.length);
  const fee = num(loan.collection_fee);
  const text = `Loan contract ${cleanText(loan.ref, 40)}, signed as a PDF on the EcoLoans website. SHA-256 of the PDF: ${print}`;
  try {
    // One contract per loan (unique loan_id), so two taps cannot sign twice.
    await insert('q1_contracts', [{
      id: 'qc_' + randomBytes(8).toString('hex'), ref: 'WEB-' + ref, loan_id: loan.id, client_id: client.id, application_id: loan.application_id || null,
      terms: { principal: num(loan.principal), collectionFee: fee, total, charge: Math.max(0, Math.round((total - num(loan.principal) - fee) * 100) / 100), dueDate: dates[dates.length - 1] || '', source: 'website', pdfSha256: print },
      body: text, body_sha256: sha256(text), created_by: 'website',
      accepted_at: at, accepted_session: session.id, accepted_ip_hash: hashIp(ip), signed_path: path
    }], { returning: false });
  } catch (err) {
    if (String(err && err.code) === '23505' || (err && err.status === 409)) throw new HttpError(409, 'This contract is already signed', { code: 'signed' });
    throw err;
  }
  // The signature stands from here. A copy on the loan is a convenience for staff.
  let copied = true;
  try { await upload(`loans/${loan.id}/agreement__${now.getTime()}__Contract-${ref}-signed.pdf`, pdf, 'application/pdf'); } catch { copied = false; }
  await logClientEvent({ type: CLIENT_EVENT.contractSigned, client, amount: num(loan.principal), ref: loan.ref,
    comment: 'Signed on the EcoLoans website.' + (copied ? '' : ' The signed copy is in the client file only.') });
  return { ok: true, signedAt: at };
}

export async function portalProfile(client) {
  const c = await selectOne('clients', { select: 'id,name,id_number,phone,email,address,city,province,employer,job_title,bank,account_no,created_at', id: eq(client.id) });
  return c;
}
