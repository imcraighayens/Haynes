// The server's database client: a stalled call is cut off, and paged reads use a fixed order.
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = 'https://db.example.test';

async function withFetch(fn, run) {
  const real = globalThis.fetch;
  const env = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = BASE;
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key-for-tests';
  globalThis.fetch = fn;
  try { return await run(await import('../api/_lib/supabase.js')); }
  finally {
    globalThis.fetch = real;
    if (env.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = env.url;
    if (env.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = env.key;
  }
}

function page(rows, total) {
  return {
    ok: true, status: 200,
    headers: { get: n => (String(n).toLowerCase() === 'content-range' ? `0-${Math.max(rows.length - 1, 0)}/${total == null ? rows.length : total}` : null) },
    text: async () => JSON.stringify(rows)
  };
}

test('a database call that stalls is cut off with a 504 the page can retry', async () => {
  let signal = null;
  await withFetch(async (_url, init) => {
    signal = init.signal;
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    throw err;
  }, async (db) => {
    await assert.rejects(() => db.select('loans', { select: 'id', limit: 1 }), (err) => {
      assert.equal(err.status, 504);
      assert.equal(err.code, 'timeout');
      assert.equal(err.message, 'Database timed out');
      return true;
    });
  });
  assert.ok(signal, 'every database call carries a time limit');
});

test('a network failure is still a 502 and never echoes the cause', async () => {
  await withFetch(async () => { throw new Error('getaddrinfo ENOTFOUND secret-host'); }, async (db) => {
    await assert.rejects(() => db.select('loans', { select: 'id', limit: 1 }), (err) => {
      assert.equal(err.status, 502);
      assert.equal(err.message, 'Database unreachable');
      return true;
    });
  });
});

test('a full read with no order is paged by id', async () => {
  const seen = [];
  await withFetch(async (url) => { seen.push(new URL(url)); return page([{ id: 'a' }]); }, async (db) => {
    await db.select('loans', { select: 'id' });
  });
  assert.equal(seen[0].searchParams.get('order'), 'id.asc');
});

test('a full read sorted on a column with repeats gets id as the tie-break', async () => {
  const seen = [];
  await withFetch(async (url) => { seen.push(new URL(url)); return page([{ id: 'a' }]); }, async (db) => {
    await db.select('petty_cash', { select: '*', order: 'date.desc' });
    await db.select('clients', { select: '*', order: 'created_at.asc,id.asc' });
  });
  assert.equal(seen[0].searchParams.get('order'), 'date.desc,id.asc');
  assert.equal(seen[1].searchParams.get('order'), 'created_at.asc,id.asc');
});

test('a limited read and a table without an id column keep the order they were given', async () => {
  const seen = [];
  await withFetch(async (url) => { seen.push(new URL(url)); return page([]); }, async (db) => {
    await db.select('audit_log', { select: '*', order: 'at.desc', limit: 50 });
    await db.select('q1_borrowers', { select: 'client_id' });
  });
  assert.equal(seen[0].searchParams.get('order'), 'at.desc');
  assert.equal(seen[1].searchParams.get('order'), null);
});

test('two pages of a big book join with no row skipped or repeated', async () => {
  const all = Array.from({ length: 1500 }, (_, i) => ({ id: 'L' + String(i).padStart(4, '0') }));
  await withFetch(async (url) => {
    const u = new URL(url);
    const off = Number(u.searchParams.get('offset') || 0), lim = Number(u.searchParams.get('limit'));
    return page(all.slice(off, off + lim), all.length);
  }, async (db) => {
    const rows = await db.select('loans', { select: 'id' });
    assert.equal(rows.length, 1500);
    assert.equal(new Set(rows.map(r => r.id)).size, 1500);
  });
});

test('a reply that starts and then stalls is also a 504, not an internal error', async () => {
  await withFetch(async () => ({
    ok: true, status: 200, headers: { get: () => null },
    text: async () => { const err = new Error('The operation was aborted due to timeout'); err.name = 'TimeoutError'; throw err; }
  }), async (db) => {
    await assert.rejects(() => db.select('loans', { select: 'id', limit: 1 }), (err) => {
      assert.equal(err.status, 504);
      assert.equal(err.code, 'timeout');
      return true;
    });
  });
});
