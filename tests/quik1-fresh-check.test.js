// Quik1 saved as a home-screen shortcut: a page left open picks up a new version by itself.
// Craig, 4 Dec 2026: "when we have quick1 saved as a weblink shortcut on screen how can we push
// update without reinstall".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1', 'index.html'), 'utf8');
const start = quik.indexOf("  (function () {\n    var path = location.pathname || '/';\n    var atRoot = path === '/' || path === '/index.html';\n    if (!(atRoot");
const endMark = 'window.__q1FreshCheck = check;\n  })();';
const end = quik.indexOf(endMark, start);
const block = quik.slice(start, end + endMark.length);

function boot({ pathname = '/' } = {}) {
  const w = {
    tag: '"v1"', reloads: 0, heads: [], now: 1_000_000, hidden: false, signedIn: false, fields: [],
    handlers: {}, win: {}, online: true
  };
  const location = { pathname, reload() { w.reloads++; } };
  const document = {
    get hidden() { return w.hidden; },
    addEventListener(name, fn) { (w.handlers[name] = w.handlers[name] || []).push(fn); },
    querySelector(sel) { return sel === '.q-dock:not(.q-auth-dock)' && w.signedIn ? {} : null; },
    querySelectorAll() { return w.fields; }
  };
  const window = { addEventListener(name, fn) { (w.win[name] = w.win[name] || []).push(fn); } };
  const fetch = async (url, init) => {
    w.heads.push({ url, init });
    if (!w.online) throw new Error('offline');
    return { ok: true, headers: { get: (n) => (n === 'etag' ? w.tag : null) } };
  };
  const FakeDate = { now: () => w.now };
  new Function('location', 'document', 'window', 'fetch', 'Date', 'setInterval', block)(location, document, window, fetch, FakeDate, () => 0);
  w.check = async () => { window.__q1FreshCheck(); await new Promise((r) => setTimeout(r, 0)); };
  w.load = async () => { (w.win.load || []).forEach((fn) => fn()); await new Promise((r) => setTimeout(r, 0)); };
  w.later = (ms) => { w.now += ms; };
  w.touch = () => (w.handlers.pointerdown || []).forEach((fn) => fn());
  return w;
}

test('the check is in the page and asks with HEAD, which the service worker leaves alone', () => {
  assert.ok(start > 0 && end > start, 'the new-version check is in quik1/index.html');
  assert.match(block, /fetch\(location\.pathname, \{ method: 'HEAD', cache: 'no-store'/);
  const sw = fs.readFileSync(path.join(root, 'quik1', 'sw.js'), 'utf8');
  assert.match(sw, /if \(req\.method !== 'GET'\) return;/);
});

test('same version on the server: the page is left alone', async () => {
  const w = boot(); await w.load();
  w.later(120000); await w.check();
  assert.equal(w.reloads, 0);
  assert.equal(w.heads.length, 2);
  assert.equal(w.heads[0].init.method, 'HEAD');
});

test('a new version reloads the idle sign-in screen once', async () => {
  const w = boot(); await w.load();
  w.tag = '"v2"'; w.later(120000); await w.check();
  assert.equal(w.reloads, 1);
});

test('a signed-in client is never reloaded; it happens after they sign out', async () => {
  const w = boot(); await w.load();
  w.signedIn = true; w.tag = '"v2"'; w.later(120000); await w.check();
  assert.equal(w.reloads, 0);
  w.signedIn = false; await w.check();
  assert.equal(w.reloads, 1);
});

test('typed text or a tap in the last 15 seconds holds the reload back', async () => {
  const w = boot(); await w.load();
  w.fields = [{ value: '9001' }]; w.tag = '"v2"'; w.later(120000); await w.check();
  assert.equal(w.reloads, 0);
  w.fields = [{ value: '' }]; w.touch(); await w.check();
  assert.equal(w.reloads, 0);
  w.later(16000); await w.check();
  assert.equal(w.reloads, 1);
});

test('offline, hidden, or asked within the last minute: nothing happens', async () => {
  const w = boot(); await w.load();
  await w.check();
  assert.equal(w.heads.length, 2);
  w.tag = '"v2"';
  w.later(1000); await w.check();
  assert.equal(w.heads.length, 2, 'no second request inside a minute');
  w.later(120000); w.hidden = true; await w.check();
  assert.equal(w.heads.length, 2);
  w.hidden = false; w.online = false; await w.check();
  assert.equal(w.heads.length, 3);
  assert.equal(w.reloads, 0);
});

test('the Ledger and other pages on the host do not run the check', async () => {
  const w = boot({ pathname: '/ledger/' });
  assert.deepEqual(Object.keys(w.win), []);
});

test('a signed-in client gets the new page when they come back to the app, not while using it', async () => {
  const w = boot();
  w.signedIn = true;
  await w.load();
  w.tag = '"v2"';
  w.later(120000);
  await w.check();
  assert.equal(w.reloads, 0, 'not while the app is in use');
  w.later(120000);
  (w.handlers.visibilitychange || []).forEach((fn) => fn({ type: 'visibilitychange' }));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.reloads, 1, 'reloads on return');
});

test('a signed-in client with something typed is not reloaded on return', async () => {
  const w = boot();
  w.signedIn = true;
  w.fields = [{ value: '1500' }];
  await w.load();
  w.tag = '"v2"';
  w.later(120000);
  (w.handlers.visibilitychange || []).forEach((fn) => fn({ type: 'visibilitychange' }));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(w.reloads, 0);
});
