// Quik1 loan contract: the terms, the exact text the client accepts, and a plain PDF of it.
// All contract wording lives in this one file so a legal review changes one place.
import { createHash } from 'node:crypto';

export const LENDER = {
  name: 'Ecoloans',
  reg: '2023/848161/07',
  address: '4533 Ext 7 East, Jouberton, Klerksdorp 2574',
  ncr: 'NCRCP18811'
};
export const RETURN_RATE_PCT = 35;        // flat charge on the amount drawn
export const COLLECTION_FEE_PCT = 2.234;  // NuPay collection fee, as on every Ecoloans loan
export const SALARY_DAY = 25;             // Quik1 repays the day before payday (the 24th)
export const CONTRACT_VERSION = 'Q1-C1';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// Same rule the Quik1 app shows: the 24th of this month, or next month once it has passed.
export function nextRepayDate(todayYmd) {
  const [y, m, d] = String(todayYmd).split('-').map(Number);
  let due = new Date(y, m - 1, SALARY_DAY - 1);
  if (due <= new Date(y, m - 1, d)) due = new Date(y, m, SALARY_DAY - 1);
  return ymd(due);
}

export function quik1Terms(principal, todayYmd) {
  const p = round2(principal);
  const charge = round2(p * RETURN_RATE_PCT / 100);
  const fee = round2((p + charge) * COLLECTION_FEE_PCT / 100);
  return {
    principal: p,
    ratePct: RETURN_RATE_PCT,
    charge,
    collectionFee: fee,
    total: round2(p + charge + fee),
    instalments: 1,
    dueDate: nextRepayDate(todayYmd),
    version: CONTRACT_VERSION
  };
}

export function rand(n) {
  const [whole, cents] = round2(n).toFixed(2).split('.');
  return 'R ' + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + cents;
}

function longDate(v) {
  const [y, m, d] = String(v).split('-').map(Number);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return d + ' ' + months[m - 1] + ' ' + y;
}

// The contract text. `facts` = { ref, loanRef, clientName, clientRef, mandateId, date, purpose }.
export function contractBody(terms, facts) {
  const t = terms, f = facts;
  return [
    'QUIK1 LOAN AGREEMENT',
    'Contract ' + f.ref + ' · Loan ' + f.loanRef + ' · Version ' + t.version,
    '',
    '1. The parties',
    'Lender: ' + LENDER.name + ', company registration ' + LENDER.reg + ', registered credit provider ' + LENDER.ncr + ', ' + LENDER.address + ' ("Ecoloans").',
    'Borrower: ' + f.clientName + ', Ecoloans client ' + f.clientRef + ' ("you").',
    '',
    '2. The loan',
    'Amount paid to you: ' + rand(t.principal) + '.',
    'Purpose you gave: ' + (f.purpose || 'Personal') + '.',
    'Date of this agreement: ' + longDate(f.date) + '.',
    '',
    '3. What it costs',
    'Charge: ' + t.ratePct + '% of the amount, ' + rand(t.charge) + '.',
    'Collection fee: ' + rand(t.collectionFee) + '.',
    'Total you repay: ' + rand(t.total) + ', in one payment on ' + longDate(t.dueDate) + '.',
    'There are no other fees for this loan.',
    '',
    '4. How you repay',
    'Ecoloans collects the total by DebiCheck debit order under your NuPay mandate ' + (f.mandateId || 'on file') + ', on the date above.',
    'If that date falls on a weekend or public holiday, the collection may run on the next business day.',
    'You may pay early at any time. Ask Ecoloans for a settlement amount; you will not pay charges for days after you settle.',
    '',
    '5. When the money is paid',
    'Ecoloans pays the amount into the bank account you confirmed in Quik1 after you accept this agreement.',
    'This agreement starts on the day the money is paid out. If it is never paid out, you owe nothing.',
    '',
    '6. If a payment is missed',
    'Ecoloans will contact you to agree a way to pay. Any further cost is limited to what the National Credit Act allows.',
    'A missed payment may be reported to a credit bureau and may lower your Quik1 limit.',
    '',
    '7. Your rights',
    'You may ask for a copy of this agreement at any time. It is also saved in your Quik1 app.',
    'You may complain to Ecoloans through Quik1 chat. If it is not resolved, you may contact the National Credit Regulator (www.ncr.org.za, 0860 627 627).',
    'Ecoloans processes your personal information only to give and collect this loan, as the Protection of Personal Information Act requires.',
    '',
    '8. Signing',
    'You sign this agreement electronically by confirming it in Quik1 with your PIN or Face ID.',
    'Under the Electronic Communications and Transactions Act 25 of 2002, that confirmation is your signature and has the same effect as signing on paper.',
    'Ecoloans keeps a fingerprint (SHA-256) of this exact text with the time you confirmed it.'
  ].join('\n');
}

export function sha256Hex(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

export function hashIp(ip) {
  const v = String(ip || '').trim();
  return v ? sha256Hex('q1-ip:' + v).slice(0, 32) : null;
}

// ---- A small, dependency-free PDF (Helvetica, A4, text only) ----

function pdfEscape(s) {
  // Helvetica's WinAnsi set: keep printable ASCII, map the middle dot, drop the rest.
  return String(s)
    .replace(/·/g, '·')
    .replace(/[^\x20-\x7e·]/g, '')
    .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    .replace(/·/g, '\\267');
}

function wrapLine(line, max) {
  if (line.length <= max) return [line];
  const out = [];
  let cur = '';
  for (const word of line.split(' ')) {
    if ((cur + ' ' + word).trim().length > max) { if (cur) out.push(cur); cur = word; }
    else cur = (cur + ' ' + word).trim();
  }
  if (cur) out.push(cur);
  return out;
}

// `footer` lines are printed after the body (the signing record).
export function contractPdf(body, footer = []) {
  const W = 595, H = 842, M = 56, LH = 14, MAX = 92;
  const lines = [];
  for (const raw of String(body).split('\n').concat(footer.length ? [''].concat(footer) : [])) {
    const heading = /^\d+\. /.test(raw) || raw === 'QUIK1 LOAN AGREEMENT';
    for (const piece of wrapLine(raw, MAX)) lines.push({ text: piece, bold: heading });
    if (!raw) lines.push({ text: '', bold: false, half: true });
  }
  const perPage = Math.floor((H - 2 * M) / LH);
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));

  const objs = [];
  const add = s => { objs.push(s); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids = [];
  pages.forEach((pg, n) => {
    let y = H - M;
    let s = '';
    for (const l of pg) {
      if (l.half) continue;
      if (l.text) s += 'BT /' + (l.bold ? 'F2' : 'F1') + ' ' + (l.bold ? 11 : 10) + ' Tf ' + M + ' ' + y + ' Td (' + pdfEscape(l.text) + ') Tj ET\n';
      y -= LH;
    }
    s += 'BT /F1 8 Tf ' + M + ' 30 Td (' + pdfEscape('Page ' + (n + 1) + ' of ' + pages.length) + ') Tj ET\n';
    const content = add('<< /Length ' + Buffer.byteLength(s, 'latin1') + ' >>\nstream\n' + s + 'endstream');
    kids.push(add('<< /Type /Page /Parent ' + pagesObj + ' 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 ' + font + ' 0 R /F2 ' + bold + ' 0 R >> >> /Contents ' + content + ' 0 R >>'));
  });
  objs[catalog - 1] = '<< /Type /Catalog /Pages ' + pagesObj + ' 0 R >>';
  objs[pagesObj - 1] = '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';

  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (const off of offsets) out += String(off).padStart(10, '0') + ' 00000 n \n';
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalog + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}
