// The words of a Ledger loan contract, read straight off its PDF, so a phone shows them as normal
// text. Ledger writes these PDFs without compression (lp-contract.js), one line of text at a time.
// The PDF itself is what the client signs; this is only a way to read it. Null for any other PDF.
const LINE = /BT \/(F[12]) ([\d.]+) Tf ([\d.-]+) ([\d.-]+) Td \(((?:\\.|[^\\()])*)\) Tj ET/g;

export function contractBlocks(bytes) {
  const s = Buffer.from(bytes || []).toString('latin1');
  if (!s.startsWith('%PDF-') || !s.includes('(Small Credit Agreement) Tj')) return null;
  const out = []; let last = null;
  for (const page of s.split(/\d+ 0 obj\n/).filter(o => o.includes('BT /F1 7.5 Tf'))) {
    const lines = [...page.matchAll(LINE)].map(m => ({ bold: m[1] === 'F2', size: +m[2], x: +m[3], y: +m[4], t: m[5].replace(/\\(.)/g, '$1') })).filter(l => l.size !== 7.5 && l.size !== 20);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], n = lines[i + 1];
      if (l.bold && l.size === 11 && l.t === 'Signatures') return out;
      if (n && n.y === l.y && n.x > l.x) { out.push({ row: [l.t, n.t], strong: n.bold }); last = null; i++; continue; }
      const type = l.size === 11 && l.bold ? 'h' : l.size === 15 ? 'title' : 'p';
      // The next line of the same paragraph sits one line height down, or at the top of a new page mid-sentence.
      const same = last && last.type === type && last.size === l.size && last.bold === l.bold && (last.y > l.y ? last.y - l.y < l.size * 1.38 + 0.6 : !/[.:?]$/.test(out[out.length - 1][type]));
      if (same) out[out.length - 1][type] += ' ' + l.t;
      else out.push({ [type]: l.t, ...(type === 'p' && l.bold ? { strong: true } : {}) });
      last = { type, size: l.size, bold: l.bold, y: l.y };
    }
    if (last) last = { ...last, y: -1 };
  }
  return out.length > 10 ? out : null;
}
