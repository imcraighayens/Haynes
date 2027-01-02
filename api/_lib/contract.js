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

// Ecoloans wordmark as one vector path (1560 x 282, y down), the same mark as the paid-up letter.
export const LOGO_PATH = 'M2 280L0 278L0 264C0 255 0 249 1 249C1 248 2 246 3 244C4 238 9 232 15 228C18 227 23 223 26 221C33 216 38 210 40 203C40 200 40 175 41 120C41 59 41 41 41 40C43 39 79 39 80 40C82 42 81 175 79 180C76 189 73 192 55 203C50 207 47 211 44 216L42 221L41 250C41 270 41 279 40 280C39 283 5 283 2 280ZM82 280C80 277 80 196 83 191C86 183 89 181 100 173C112 165 115 162 118 155L120 151L120 96C120 31 117 39 141 39C164 39 161 33 161 82C160 134 160 136 144 146C142 147 139 149 137 150C130 154 125 161 122 167C121 171 121 176 121 224C122 269 121 277 120 279L119 282L101 282C84 282 83 282 82 280ZM162 280C160 277 160 165 161 148C162 134 165 131 181 120C200 107 200 106 200 69C200 35 198 39 220 39C243 39 241 37 241 58L240 74L238 79C235 85 224 96 220 96C217 96 206 107 203 112L201 117L201 198C201 295 204 282 181 282L163 282L162 280ZM231 278C231 277 231 277 231 276C231 275 230 275 229 274C227 274 226 269 228 268C229 266 231 268 231 271C231 273 231 274 233 274C234 275 236 273 236 271C236 268 239 266 240 268C243 271 234 281 231 278ZM807 259C781 256 764 242 758 216L756 208L755 106C755 51 755 4 756 2L756 0L780 0L803 0L803 97C803 211 803 207 812 215C817 221 836 224 843 220C846 218 846 220 847 237C848 256 848 255 841 257C832 259 821 260 807 259ZM913 258C887 255 862 240 850 219C849 217 847 214 847 214C838 198 833 162 838 143C839 139 840 136 840 135C840 134 841 133 842 131C842 129 843 127 843 127C843 126 845 122 847 118C847 117 848 116 849 115C871 73 948 58 986 89C987 90 989 91 990 92C1037 128 1033 214 983 246C977 250 965 255 962 255C962 255 960 256 958 256C950 259 928 260 913 258ZM1082 258C1058 255 1040 241 1030 219C1026 210 1028 186 1034 178C1034 177 1035 176 1035 176C1035 175 1045 166 1047 164C1052 161 1063 156 1065 156C1065 156 1067 155 1069 155C1071 154 1076 153 1079 153C1083 152 1088 151 1090 151C1097 150 1120 149 1135 149C1153 148 1152 149 1150 133C1146 111 1117 102 1082 113C1073 116 1069 117 1063 120C1059 122 1056 123 1056 123C1056 123 1055 124 1054 124C1051 127 1048 127 1047 123C1046 122 1046 120 1045 119C1044 118 1044 117 1044 116C1044 116 1043 114 1042 112C1042 111 1041 109 1041 109C1041 108 1040 106 1040 105C1036 97 1036 96 1036 95C1037 94 1047 88 1053 85C1056 84 1076 78 1077 78C1078 78 1081 77 1084 77C1143 63 1187 84 1195 129C1197 141 1197 254 1195 255C1194 256 1156 256 1155 255C1155 254 1154 250 1154 240C1154 224 1154 224 1149 232C1136 253 1112 263 1082 258ZM1461 258C1437 256 1402 244 1402 238C1402 238 1405 230 1406 229C1407 228 1407 226 1407 226C1407 225 1408 224 1408 223C1409 222 1410 219 1410 218C1414 208 1415 207 1418 208C1447 227 1499 231 1513 216C1524 204 1514 189 1494 186C1491 186 1484 185 1466 182C1461 181 1456 180 1455 180C1413 180 1391 126 1421 95C1432 83 1448 76 1470 74C1489 72 1516 74 1529 80C1530 80 1532 81 1533 81C1534 81 1547 87 1550 90C1555 93 1555 94 1553 98C1552 101 1550 106 1546 114C1542 125 1542 125 1537 122C1505 100 1449 104 1449 128C1449 141 1457 145 1488 150C1492 150 1496 151 1497 151C1499 152 1501 152 1504 153C1532 156 1554 170 1557 188C1558 189 1558 191 1559 191C1560 193 1561 212 1559 214C1558 214 1558 216 1557 217C1557 220 1554 226 1552 231C1549 235 1540 244 1535 246C1526 251 1524 252 1521 253C1505 259 1484 261 1461 258ZM302 255C292 254 282 248 274 240C253 219 251 184 269 145C280 119 301 93 320 80C336 70 343 66 359 62C396 52 431 76 418 103C414 111 413 113 410 118C400 134 378 149 354 157C338 162 327 164 302 166C295 167 295 167 294 174C285 233 337 255 387 213C394 207 394 207 397 209C399 212 399 213 392 219C369 239 354 248 330 254C325 255 308 256 302 255ZM461 255C397 243 406 134 477 83C478 82 480 81 481 80C526 45 587 59 574 102C566 127 535 126 540 101C540 99 542 96 547 91C558 79 556 71 541 68C518 64 495 82 473 119C472 121 468 129 467 133C466 135 465 137 464 139C459 149 454 169 453 180C447 242 500 259 544 210C551 203 550 203 554 206L556 208L554 211C523 245 490 261 461 255ZM613 255C598 253 584 242 574 225C565 209 564 180 572 159C576 147 579 141 584 130C628 51 721 35 742 104C745 112 745 140 743 144C743 144 742 147 742 150C741 155 739 161 736 168C734 175 732 180 731 181C730 181 729 183 728 185C709 227 652 261 613 255ZM1218 255C1218 254 1218 78 1218 77C1219 76 1261 76 1262 77C1263 78 1263 82 1263 92C1263 107 1263 107 1267 102C1289 67 1351 63 1376 93C1382 102 1385 108 1388 122C1391 132 1392 253 1390 255C1389 256 1346 256 1344 255C1343 255 1343 242 1343 198C1343 148 1343 141 1342 136C1333 97 1276 104 1266 146C1266 147 1266 171 1266 200C1266 233 1266 254 1265 254C1264 256 1219 257 1218 255ZM642 244C655 240 672 226 678 212C679 212 680 210 681 208C686 200 694 181 697 172C698 169 700 164 700 162C717 118 714 81 694 71C674 63 651 74 634 102C632 105 630 108 629 109C628 112 618 132 618 133C618 133 618 135 617 135C616 136 616 138 615 139C615 140 614 142 614 144C590 210 602 254 642 244ZM1116 225C1136 222 1148 206 1151 182C1152 168 1084 177 1077 191C1066 211 1088 230 1116 225ZM944 220C983 207 987 132 950 115C945 112 943 112 937 111C921 109 911 112 900 121C895 125 888 135 888 138C888 139 887 141 887 142C885 146 883 163 884 175C887 202 899 217 922 222C926 222 939 221 944 220ZM308 157C327 154 343 150 351 145C385 124 401 86 383 72C378 68 366 67 359 71C357 71 355 72 355 72C350 72 329 92 320 106C318 110 310 124 310 124C310 124 309 127 308 129C304 137 303 139 303 140C303 140 302 142 302 144C298 154 297 158 299 158C299 158 303 158 308 157Z';
export const LOGO_W = 1560;

// The path as PDF drawing operators, `width` points wide with its top left corner at x, yTop.
function logoOps(x, yTop, width) {
  const k = width / LOGO_W;
  const n = v => v.toFixed(2);
  let s = '1 1 1 rg\n';
  for (const [, cmd, args] of LOGO_PATH.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    if (cmd === 'Z') { s += 'h\n'; continue; }
    const pts = (args.match(/-?[\d.]+/g) || []).map(Number).map((v, i) => n(i % 2 ? yTop - v * k : x + v * k));
    const size = cmd === 'C' ? 6 : 2;
    for (let i = 0; i + size <= pts.length; i += size) {
      s += pts.slice(i, i + size).join(' ') + (cmd === 'C' ? ' c' : cmd === 'M' && i === 0 ? ' m' : ' l') + '\n';
    }
  }
  return s + 'f*\n';
}

// Helvetica widths (per 1000) for the few right-aligned lines in the letterhead.
function textWidth(text, size) {
  let w = 0;
  for (const ch of String(text)) w += /[ijl.,:;'|!]/.test(ch) ? 250 : /[ftrI\-() ]/.test(ch) ? 300 : /[mwMW]/.test(ch) ? 830 : /[A-Z]/.test(ch) ? 690 : 550;
  return w * size / 1000;
}

// `footer` lines are printed after the body (the signing record). Branding is layout only:
// every word of `body` is printed as it was signed, so its fingerprint still matches.
export function contractPdf(body, footer = []) {
  const W = 595, H = 842, M = 56, LH = 14, MAX = 92, BAND = 100, FOOT = 64;
  const NAVY = '0.043 0.106 0.200', BLUE = '0 0 0.996', GREY = '0.357 0.396 0.467';
  const raws = String(body).split('\n');
  const lines = [];
  const push = (raw, sign) => {
    const title = raw === 'QUIK1 LOAN AGREEMENT' || raw === 'ECOLOANS LOAN AGREEMENT';
    const heading = /^\d+\. /.test(raw) || raw === 'SIGNING RECORD';
    if (!raw) { lines.push({ text: '', h: 8 }); return; }
    wrapLine(raw, title ? 40 : sign ? 86 : MAX).forEach(piece => lines.push({ text: piece, title, heading, sign, h: title ? 24 : heading ? 17 : LH }));
  };
  raws.forEach(raw => push(raw, false));
  if (footer.length) { lines.push({ text: '', h: 14 }); footer.forEach(raw => push(raw, true)); }

  // Fill pages. A heading never sits alone at the foot, and the signing record stays in one piece.
  const signH = lines.filter(l => l.sign).reduce((n, l) => n + l.h, 0);
  const pages = [[]];
  let y = H - BAND - 34;
  lines.forEach((l, i) => {
    const startsSign = l.sign && !(lines[i - 1] && lines[i - 1].sign);
    const need = startsSign ? signH + 12 : l.heading ? l.h + 2 * LH : l.h;
    if (y - need < FOOT && pages[pages.length - 1].length) { pages.push([]); y = H - 58; }
    if (!l.text && !pages[pages.length - 1].length) return;
    pages[pages.length - 1].push({ ...l, y });
    y -= l.h;
  });

  const ref = (/^Contract (\S+)/.exec(raws[1] || '') || [])[1] || '';
  const objs = [];
  const add = s => { objs.push(s); return objs.length; };
  const catalog = add(null), pagesObj = add(null);
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const shade = add('<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 ' + H + ' ' + W + ' ' + (H - BAND) + '] /Extend [true true] /Function << /FunctionType 3 /Domain [0 1] /Bounds [0.45] /Encode [0 1 0 1] /Functions ['
    + '<< /FunctionType 2 /Domain [0 1] /C0 [' + NAVY + '] /C1 [0.039 0.118 0.478] /N 1 >> << /FunctionType 2 /Domain [0 1] /C0 [0.039 0.118 0.478] /C1 [' + BLUE + '] /N 1 >>] >> >>');
  const put = (t, x, yy, size, f, rgb) => 'BT ' + rgb + ' rg /' + f + ' ' + size + ' Tf ' + x.toFixed(2) + ' ' + yy.toFixed(2) + ' Td (' + pdfEscape(t) + ') Tj ET\n';
  const right = (t, yy, size, f, rgb) => put(t, W - M - textWidth(t, size), yy, size, f, rgb);
  const kids = [];
  pages.forEach((pg, n) => {
    const band = n === 0 ? BAND : 14;
    let s = 'q 0 ' + (H - band) + ' ' + W + ' ' + band + ' re W n /S1 sh Q\n';
    if (n === 0) {
      s += 'q\n' + logoOps(M, H - 34, 166) + 'Q\n';
      s += right('Loan agreement', H - 47, 11, 'F2', '1 1 1');
      if (ref) s += right(ref, H - 62, 9, 'F1', '1 1 1');
    }
    const sign = pg.filter(l => l.sign);
    if (sign.length) {
      const top = sign[0].y + 18, bottom = sign[sign.length - 1].y - 10;
      s += '0.933 0.945 1 rg ' + (M - 12) + ' ' + bottom + ' ' + (W - 2 * M + 24) + ' ' + (top - bottom) + ' re f\n';
      s += BLUE + ' rg ' + (M - 12) + ' ' + bottom + ' 3 ' + (top - bottom) + ' re f\n';
    }
    for (const l of pg) {
      if (!l.text) continue;
      s += l.title ? put(l.text, M, l.y, 17, 'F2', NAVY) : put(l.text, M, l.y, l.heading ? 11 : 10, l.heading ? 'F2' : 'F1', l.heading ? BLUE : NAVY);
    }
    s += '0.867 0.886 0.918 RG 0.7 w ' + M + ' 46 m ' + (W - M) + ' 46 l S\n';
    s += put(LENDER.name + ' · Reg ' + LENDER.reg + ' · Registered credit provider ' + LENDER.ncr, M, 32, 8, 'F1', GREY);
    s += right('Page ' + (n + 1) + ' of ' + pages.length, 32, 8, 'F1', GREY);
    const content = add('<< /Length ' + Buffer.byteLength(s, 'latin1') + ' >>\nstream\n' + s + 'endstream');
    kids.push(add('<< /Type /Page /Parent ' + pagesObj + ' 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 ' + font + ' 0 R /F2 ' + bold + ' 0 R >> /Shading << /S1 ' + shade + ' 0 R >> >> /Contents ' + content + ' 0 R >>'));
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

// The same agreement for a request made on the EcoLoans website. Only the words that name the
// Quik1 app change; the parties, amounts, dates and terms are untouched.
const WEBSITE_WORDS = [
  ['QUIK1 LOAN AGREEMENT', 'ECOLOANS LOAN AGREEMENT'],
  ['the bank account you confirmed in Quik1', 'the bank account Ecoloans has on file for you'],
  ['your Quik1 limit', 'your Ecoloans limit'],
  ['saved in your Quik1 app', 'saved in your account on the Ecoloans website'],
  ['complain to Ecoloans through Quik1 chat', 'complain to Ecoloans directly'],
  ['confirming it in Quik1 with your PIN or Face ID', 'confirming it on the Ecoloans website with your PIN']
];
export function websiteWording(body) {
  return WEBSITE_WORDS.reduce((text, [from, to]) => text.replace(from, to), body);
}
