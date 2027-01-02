// The client's affordability form: reading the figures off a signed form that is already on file,
// checking new figures, and writing the signed PDF for a form filled in from a link.
import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { HttpError } from './http.js';
import { INCOME, EXPENSES, DECLARATIONS, TERMS, LOGO, VERSION } from '../../form/terms.js';

const LINES = [...INCOME, ...EXPENSES];
const money = n => (n < 0 ? '-' : '') + 'R' + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, ' ');

// The website writes its PDF without compression, so its words can be read straight off the file.
// Returns null for any other PDF. ledger-side copy: src/easy.mjs (readForm).
export function readForm(bytes) {
  const s = Buffer.from(bytes || []).toString('latin1');
  if (!s.startsWith('%PDF-') || !/Affordability assessment\) Tj/.test(s)) return null;
  const words = [...s.matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map(m => m[1].replace(/\\(.)/g, '$1'));
  const after = label => { const i = words.indexOf(label); return i < 0 ? '' : words[i + 1] || ''; };
  const rand = v => (/^-?R[\d ]+$/.test(v) ? Number(v.replace(/[^\d-]/g, '')) : null);
  const figures = {};
  for (const [k, label] of LINES) { const n = rand(after(label)); if (n != null) figures[k] = n; }
  if (figures.net == null) return null;
  return { figures, employer: after('Employer'), bank: after('Bank'), amount: rand(after('Loan requested')) || 0, term: parseInt(after('Term'), 10) || 0 };
}

export function totals(f) {
  const inn = (f.net || 0) + (f.other || 0);
  const out = EXPENSES.reduce((a, [k]) => a + (f[k] || 0), 0);
  return { in: inn, out, left: inn - out };
}

// Whole rand, same limits and messages as the form on the website.
export function cleanFigures(raw) {
  const f = {};
  for (const [k, label] of LINES) {
    const v = raw && raw[k];
    const n = v === '' || v == null ? 0 : Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 9999999) throw new HttpError(400, `Check the amount for ${label}.`);
    f[k] = n;
  }
  if (!f.gross) throw new HttpError(400, 'Enter your gross pay.');
  if (!f.net) throw new HttpError(400, 'Enter your take-home pay.');
  if (f.gross < f.net) throw new HttpError(400, 'Gross pay can’t be less than take-home pay.');
  if (!totals(f).out) throw new HttpError(400, 'Add your monthly expenses, like groceries and transport.');
  return f;
}

const when = d => d.toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', dateStyle: 'long', timeStyle: 'medium' }) + ' (SAST)';
const plain = s => String(s == null ? '' : s).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s/g, ' ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

export async function signedFormPdf({ ref, name, phone, employer, bank, amount, term, figures, signedName, at }) {
  const hash = createHash('sha256').update(JSON.stringify({ ref, name, phone, employer, bank, amount, term, figures, signedName, at: at.toISOString(), declarations: DECLARATIONS, terms: TERMS, version: VERSION })).digest('hex');
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Affordability form ${ref}`);
  const F = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold), S = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const NAVY = rgb(0.043, 0.106, 0.2), BLUE = rgb(0, 0, 0.996), GREY = rgb(0.357, 0.396, 0.467), WHITE = rgb(1, 1, 1);
  let p; const pages = [];
  const T = (x, y, s, size, font = F, color = NAVY) => p.drawText(plain(s), { x, y: 842 - y, size, font, color });
  const right = (x, y, s, size, font = F, color = NAVY) => T(x - font.widthOfTextAtSize(plain(s), size), y, s, size, font, color);
  const rule = y => p.drawLine({ start: { x: 48, y: 842 - y }, end: { x: 547, y: 842 - y }, thickness: 0.7, color: rgb(0.867, 0.886, 0.918) });
  const wrapText = (x, y, s, size, w) => {
    let line = '', n = 0;
    for (const word of plain(s).split(' ')) {
      if (line && F.widthOfTextAtSize(line + word, size) > w) { T(x, y + n * (size + 3.5), line.trim(), size); n++; line = ''; }
      line += word + ' ';
    }
    T(x, y + n * (size + 3.5), line.trim(), size);
    return (n + 1) * (size + 3.5);
  };
  const page = () => {
    p = pdf.addPage([595, 842]); pages.push(p);
    const h = pages.length === 1 ? 88 : 14;
    for (let i = 0; i < 60; i++) { const t = i / 59; p.drawRectangle({ x: i * 595 / 60, y: 842 - h, width: 595 / 60 + 0.5, height: h, color: rgb(0.043 * (1 - t), 0.106 * (1 - t), 0.2 + 0.796 * t) }); }
    if (h > 14) {
      p.drawSvgPath(LOGO, { x: 48, y: 842 - 31, scale: 158 / 1560, color: WHITE });
      right(547, 43, 'Affordability form', 11.5, B, WHITE); right(547, 59, 'Reference ' + ref, 9, F, WHITE);
    }
    rule(796);
    T(48, 810, 'Ecoloans (Pty) Ltd · Reg 2023/848161/07 · Registered credit provider NCRCP18811', 8, F, GREY);
    T(48, 821, '4533 Ext 7 East, Jouberton, Klerksdorp, 2574 · 079 101 0243 · info@ecoloan.co.za', 8, F, GREY);
  };
  page();
  T(48, 116, 'Affordability assessment', 16, B);
  T(48, 131, 'Updated by the client from a link sent by Ecoloans. It replaces the earlier form.', 9.5, F, GREY);
  // A client already in the book fills the form on its own, so there is no loan request to print.
  [['Name', name], ['Cell', phone], ['Employer', employer], ['Bank', bank], ...(amount ? [['Loan requested', money(amount)], ['Term', `${term} month${term === 1 ? '' : 's'}`]] : [])].forEach(([k, v], i) => {
    const x = i % 2 ? 310 : 48, y = 153 + Math.floor(i / 2) * 15;
    T(x, y, k, 9.5, F, GREY); T(x + 84, y, String(v || '').slice(0, 32), 9.5, B);
  });
  let y = 208; rule(y - 12);
  T(48, y + 3, 'Money in, per month', 11, B, BLUE); T(310, y + 3, 'Money out, per month', 11, B, BLUE);
  INCOME.forEach(([k, l], i) => { T(48, y + 20 + i * 14, l, 9.5); right(285, y + 20 + i * 14, money(figures[k] || 0), 9.5); });
  EXPENSES.forEach(([k, l], i) => { T(310, y + 20 + i * 14, l, 9.5); right(547, y + 20 + i * 14, money(figures[k] || 0), 9.5); });
  const t = totals(figures);
  y += 24 + EXPENSES.length * 14; rule(y - 10);
  [['Total money in (take-home plus other)', t.in], ['Total money out', t.out], ['Left over to repay a loan', t.left]].forEach(([l, v], i) => { T(48, y + 5 + i * 15, l, 10, B); right(547, y + 5 + i * 15, money(v), 10, B); });
  y += 60; rule(y - 12);
  T(48, y + 4, 'Declarations and consent', 11, B, BLUE); y += 20;
  for (const [, text] of DECLARATIONS) { T(48, y, '[X]', 9.5, B); y += wrapText(70, y, text, 9.5, 470); T(70, y - 1.5, 'Agreed ' + when(at), 7.5, F, GREY); y += 12; }
  y += 2;
  p.drawRectangle({ x: 36, y: 842 - y - 78, width: 523, height: 78, color: rgb(0.933, 0.945, 1) });
  p.drawRectangle({ x: 36, y: 842 - y - 78, width: 3, height: 78, color: BLUE });
  T(48, y + 15, 'Electronic signature', 10, B, BLUE); T(48, y + 40, signedName, 22, S);
  T(48, y + 56, `Signed by ${signedName}, by typing their name and ticking "I agree"`, 9);
  T(48, y + 69, when(at) + ', on my.ecoloan.co.za', 9);
  T(48, 787, `Form version ${VERSION} · Record check (SHA-256): ${hash}`, 6.8, F, GREY);
  page();
  T(48, 50, 'Terms and conditions', 16, B);
  T(48, 65, `Accepted by ${signedName} on ${when(at)} · Reference ${ref}`, 9, F, GREY);
  y = 90;
  TERMS.forEach(([h, text], i) => { T(48, y, `${i + 1}. ${h}`, 10.5, B, BLUE); y += 14; y += wrapText(48, y, text, 9.5, 499) + 9; });
  pages.forEach((q, i) => { p = q; right(547, 810, `Page ${i + 1} of ${pages.length}`, 8, F, GREY); });
  return { bytes: Buffer.from(await pdf.save()), hash };
}
