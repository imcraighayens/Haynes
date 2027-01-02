// The phone view of a contract must hold every word of the PDF the client signs.
import test from 'node:test'; import assert from 'node:assert/strict';
import { contractBlocks } from '../../api/_lib/contract-text.js';
const line = (f, size, x, y, t) => `BT /${f} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${t}) Tj ET`;
const pdf = pages => Buffer.from('%PDF-1.4\n' + pages.map((p, i) => `${i + 5} 0 obj\n<< >>\nstream\n${[...p, line('F1', 7.5, 50, 34, 'footer')].join('\n')}\nendstream\nendobj\n`).join(''), 'latin1');
const rows = Array.from({ length: 9 }, (_, i) => [line('F1', 9.5, 50, 700 - i * 15, 'Row ' + i), line('F1', 9.5, 480, 700 - i * 15, 'R' + i)]).flat();
test('rows, headings and paragraphs, also across a page break', () => {
  const b = contractBlocks(pdf([[line('F2', 15, 50, 760, 'Small Credit Agreement'), ...rows, line('F2', 11, 50, 200, '1  Terms'), line('F1', 9.5, 50, 180, 'You pay \\(once\\)'), line('F1', 9.5, 50, 166.9, 'on the')], [line('F1', 9.5, 50, 778, 'date.'), line('F2', 11, 50, 700, 'Signatures'), line('F1', 8.5, 50, 600, 'Consumer')]]));
  assert.equal(b[0].title, 'Small Credit Agreement'); assert.deepEqual(b[1].row, ['Row 0', 'R0']); assert.equal(b.at(-1).p, 'You pay (once) on the date.');
});
test('any other file is refused', () => { assert.equal(contractBlocks(Buffer.from('%PDF-1.4 hello')), null); assert.equal(contractBlocks(null), null); });
