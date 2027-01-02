// Postgres regular expressions allow at most 255 repeats in {m,n}. A larger count compiles in
// JavaScript but fails in the database with 2201B on every write (Face ID, 8 Dec 2026).
// Only the newest definition of each constraint counts, so the fixed one supersedes the old one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');

test('no constraint or function in the migrations uses a regex repeat count above 255', () => {
  const latest = new Map();
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const m of sql.matchAll(/constraint\s+([a-z0-9_]+)\s+check\s*\(([^;]*?)\)\s*[,;)]/gi)) latest.set(m[1], { file, body: m[2] });
    for (const m of sql.matchAll(/'[^']*\{\d*,?\d+\}[^']*'/g)) {
      if (/\{\d*,?(\d+)\}/.test(m[0]) && !/constraint\s+[a-z0-9_]+\s+check/i.test(sql.slice(Math.max(0, m.index - 200), m.index))) latest.set(`${file}@${m.index}`, { file, body: m[0] });
    }
  }
  const bad = [];
  for (const [name, { file, body }] of latest) {
    for (const r of body.matchAll(/\{(\d*),?(\d*)\}/g)) {
      if (Math.max(Number(r[1] || 0), Number(r[2] || 0)) > 255) bad.push(`${name} in ${file}: ${r[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});
