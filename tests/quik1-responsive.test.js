// Short phones scale the login and sign-up screens. 390x844 is unchanged.
// Hit tests run at rest: nothing is scrolled into view first.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, pageWaitFor } from './_boot-helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pw = loadPlaywright();

const viewports = [
  { width: 320, height: 568 },
  { width: 320, height: 600 },
  { width: 320, height: 640 },
  { width: 320, height: 700 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 414, height: 896 },
  { width: 430, height: 932 }
];

const screens = [
  { name: 'known-pin', state: { screen: 'login', loginMode: 'pin', pinPhase: 'sign', otpMode: true }, keys: true },
  { name: 'id-pin', state: { screen: 'login', loginMode: 'pin', pinPhase: 'idpin', otpMode: false }, keys: true },
  { name: 'new-pin', state: { screen: 'login', loginMode: 'pin', pinPhase: 'choose', otpMode: true }, keys: true },
  { name: 'sign-in', state: { screen: 'login', loginMode: 'id', pinPhase: 'sign', otpMode: false }, signin: true },
  { name: 'signup-1', state: { screen: 'signup', su: { step: 1, employment: 'Permanent', payday: '25th' } }, signup: 1 },
  { name: 'signup-2', state: { screen: 'signup', su: { step: 2, employment: 'Permanent', payday: '25th' } }, signup: 2 },
  { name: 'signup-3', state: { screen: 'signup', su: { step: 3, employment: 'Permanent', payday: '25th' } }, signup: 3 }
];

function startHost() {
  const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ enabled: false, ready: false, emailSignIn: false }));
    }
    if (urlPath.includes('..')) { res.writeHead(403); return res.end('forbidden'); }
    let rel = urlPath === '/' ? 'quik1/index.html' : urlPath.replace(/^\//, '');
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(root, rel);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    const ext = file.split('.').pop().toLowerCase();
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: 'http://127.0.0.1:' + server.address().port }));
  });
}

function showScreen(state) {
  const root = document.getElementById('dc-root');
  const key = Object.keys(root).find((k) => k.startsWith('__reactContainer'));
  const stack = [root[key]];
  const seen = new Set();
  let logic = null;
  while (stack.length) {
    const node = stack.pop();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    const sn = node.stateNode;
    if (sn && sn.logic && sn.logic.state && 'screen' in sn.logic.state) logic = sn.logic;
    if (node.child) stack.push(node.child);
    if (node.sibling) stack.push(node.sibling);
  }
  if (!logic) return false;
  clearInterval(logic._splash);
  clearInterval(logic._menuIconT);
  clearTimeout(logic._botT);
  clearInterval(logic._hovT);
  logic.setState(Object.assign({
    splashDone: true, guest: false, inviteCode: '', otp: '', pinNote: '',
    smsChallenge: false, aiOpen: false, menuOpen: false, loginIntro: false
  }, state));
  return true;
}

function atRest() {
  const frame = document.querySelector('.q-frame') || document.documentElement;
  const nodes = [...document.querySelectorAll('.q-keys button, .q-signin button, .q-signin input, .q-signup button, .q-signup input, .q-su-cta button')];
  const bad = [];
  let minTap = 999;
  for (const el of nodes) {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none' || parseFloat(style.opacity) < 0.05) continue;
    if (box.width < 4 || box.height < 4) continue;
    const label = ((el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName) + '').replace(/\s+/g, ' ').trim().slice(0, 36);
    const form = el.closest('[data-q-signup-scroll]');
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const formBox = form ? form.getBoundingClientRect() : null;
    const inVisibleForm = !!(formBox && y >= formBox.top + 1 && y <= formBox.bottom - 1 && x >= formBox.left && x <= formBox.right);
    const onScreen = y >= 1 && y <= window.innerHeight - 1 && x >= 1 && x <= window.innerWidth - 1;
    if (!onScreen || (form && !inVisibleForm)) {
      if (!form) bad.push(label + ' offscreen');
      continue;
    }
    const hit = document.elementFromPoint(x, y);
    if (!(hit && (hit === el || el.contains(hit)))) {
      bad.push(label + ' missed');
      continue;
    }
    const floor = window.innerHeight <= 820 || el.closest('.q-keys');
    if ((el.tagName === 'BUTTON' || el.tagName === 'INPUT') && box.height < minTap) minTap = box.height;
    if (floor && !el.classList.contains('q-slop') && (el.tagName === 'BUTTON' || el.tagName === 'INPUT') && box.height < 44) bad.push(label + ' ' + Math.round(box.height) + 'px');
  }
  const scroll = document.querySelector('[data-q-signup-scroll]');
  const cta = document.querySelector('.q-su-cta button');
  let ctaHit = true;
  if (cta) {
    const box = cta.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    ctaHit = !!(hit && (hit === cta || cta.contains(hit))) && box.bottom <= window.innerHeight + 0.5 && box.top >= 0;
  }
  const keys = [...document.querySelectorAll('.q-keys button')].map((el) => {
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      label: (el.innerText || el.getAttribute('aria-label') || 'key').trim().slice(0, 8),
      w: box.width,
      h: box.height,
      hit: !!(hit && (hit === el || el.contains(hit)))
    };
  });
  const ctaBox = cta ? cta.getBoundingClientRect() : null;
  const formControls = () => [...document.querySelectorAll('[data-q-signup-scroll] input, [data-q-signup-scroll] button')].filter((el) => {
    const box = el.getBoundingClientRect();
    return box.width > 4 && box.height > 4;
  }).filter((el) => el.getBoundingClientRect().bottom > ctaBox.top + 0.5).map((el) => ((el.innerText || el.getAttribute('placeholder') || el.tagName) + '').replace(/\s+/g, ' ').trim().slice(0, 28));
  const coveredAtRest = ctaBox ? formControls() : [];
  if (scroll) scroll.scrollTop = scroll.scrollHeight;
  const coveredAtEnd = ctaBox ? formControls() : [];
  if (scroll) scroll.scrollTop = 0;
  const key = document.querySelector('.q-keys button');
  return {
    bad: bad.slice(0, 8),
    overflowX: frame.scrollWidth > frame.clientWidth + 1,
    formOverflow: scroll ? Math.round(scroll.scrollHeight - scroll.clientHeight) : 0,
    ctaHit,
    keyH: key ? Math.round(key.getBoundingClientRect().height) : 0,
    minTap: minTap === 999 ? 0 : Math.round(minTap),
    keys,
    coveredAtRest,
    coveredAtEnd
  };
}

function readFit() {
  const text = (el) => el ? Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10 : 0;
  const fonts = {
    terms: text(document.querySelector('.q-legal')),
    reset: text(document.querySelector('[data-q-pin-reset]')),
    badge: text(document.querySelector('.q-badge')),
    step: text(document.querySelector('.q-kicker')),
    help: text(document.querySelector('.q-help')),
    label: text(document.querySelector('[data-q-signup-scroll] label > span')),
    check: text(document.querySelector('[data-q-signup-scroll] button[style*="flex-start"] > span:last-child, [data-q-signup-scroll] button[style*="flex-start"] span:last-child')),
    sub: text(document.querySelector('.q-login-head p')),
    h1: text(document.querySelector('.q-login-head h1')),
    intro: text(document.querySelector('.q-intro-title')),
    h2: text(document.querySelector('.q-su-head h2')),
    key: text(document.querySelector('.q-keys button'))
  };
  const link = [...document.querySelectorAll('button')].find((el) => /New here/.test(el.innerText || ''));
  const legal = document.querySelector('.q-legal');
  let signUp = null;
  if (link && legal) {
    const box = link.getBoundingClientRect();
    const foot = legal.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const slop = getComputedStyle(link, '::before');
    signUp = {
      above: box.bottom <= foot.top + 0.5 && box.top >= -0.5 && box.bottom <= window.innerHeight + 0.5,
      hit: !!(hit && (hit === link || link.contains(hit))),
      bottom: Math.round(box.bottom),
      foot: Math.round(foot.top),
      gap: Math.round(foot.top - box.bottom),
      visualW: Math.round(box.width),
      visualH: Math.round(box.height),
      slopW: Math.round(parseFloat(slop.width)),
      slopH: Math.round(parseFloat(slop.height))
    };
  }
  function hitRect(el) {
    const box = el.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) return null;
    const width = Math.max(box.width, 44);
    const height = Math.max(box.height, 44);
    const cx = box.left + box.width / 2;
    const lift = window.innerHeight >= 821 && el.closest('.q-pad-links') ? 6 : 0;
    const cy = box.top + box.height / 2 - lift;
    return { left: cx - width / 2, right: cx + width / 2, top: cy - height / 2, bottom: cy + height / 2, cx, cy, label: (el.innerText || el.getAttribute('aria-label') || 'key').replace(/\s+/g, ' ').trim().slice(0, 24), el };
  }
  const areas = [...document.querySelectorAll('.q-slop, .q-keys button')].map(hitRect).filter(Boolean);
  const missed = [];
  const overlap = [];
  for (const area of areas) {
    for (const dx of [-21, 0, 21]) {
      for (const dy of [-21, 0, 21]) {
        const x = area.cx + dx;
        const y = area.cy + dy;
        if (x < 1 || y < 1 || x > window.innerWidth - 1 || y > window.innerHeight - 1) continue;
        if (x < area.left + 1 || x > area.right - 1 || y < area.top + 1 || y > area.bottom - 1) continue;
        const hit = document.elementFromPoint(x, y);
        if (!(hit && (hit === area.el || area.el.contains(hit)))) missed.push(area.label);
      }
    }
  }
  for (let i = 0; i < areas.length; i++) {
    for (let j = i + 1; j < areas.length; j++) {
      const a = areas[i];
      const b = areas[j];
      const cross = a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
      if (cross) overlap.push(a.label + ' / ' + b.label);
    }
  }
  return {
    fonts,
    signUp,
    missed: [...new Set(missed)].slice(0, 6),
    overlap: overlap.slice(0, 6)
  };
}

const skip = pw ? false : 'playwright not resolvable (npm i -g playwright && npx playwright install chromium)';

test('login and sign-up controls are tappable at rest on phone sizes', { skip, timeout: 240000 }, async () => {
  const host = await startHost();
  const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const shortfalls = [];
  const fonts = {};
  try {
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true });
      try {
        await page.goto(host.origin + '/quik1/', { waitUntil: 'domcontentloaded' });
        await pageWaitFor(page, () => !!document.querySelector('#dc-root'), null, { timeoutMs: 20000 });
        const smallScreen = viewport.width <= 360 || viewport.height <= 600;
        assert.equal(await page.evaluate(showScreen, { screen: 'login', loginIntro: true, loginMode: 'new', otpMode: false, pinPhase: 'sign' }), true);
        await page.waitForTimeout(300);
        const intro = await page.evaluate(readFit);
        assert.ok(intro.fonts.sub >= 15, viewport.width + ' intro body ' + intro.fonts.sub);
        if (smallScreen) assert.ok(intro.fonts.intro >= 22, viewport.width + ' intro heading ' + intro.fonts.intro);
        if (viewport.width === 390 && viewport.height === 844) assert.equal(intro.fonts.intro, 46, '390 intro heading ' + intro.fonts.intro);
        for (const screen of screens) {
          assert.equal(await page.evaluate(showScreen, screen.state), true, screen.name);
          await page.waitForTimeout(500);
          const result = await page.evaluate(atRest);
          assert.equal(result.overflowX, false, screen.name + ' scrolls sideways at ' + viewport.width);
          assert.deepEqual(result.bad, [], screen.name + ' at ' + viewport.width + 'x' + viewport.height + ' ' + JSON.stringify(result.bad));
          if (screen.signup) {
            assert.equal(result.ctaHit, true, 'Continue is covered on step ' + screen.signup);
            if (result.formOverflow > 2) {
              shortfalls.push({ step: screen.signup, viewport: viewport.width + 'x' + viewport.height, px: result.formOverflow });
            }
          }
          const checkKeys = screen.keys && ((viewport.width === 320 && viewport.height === 568) || (viewport.width === 375 && viewport.height === 812));
          if (checkKeys) {
            assert.equal(result.keys.length, 12, screen.name + ' keys');
            for (const key of result.keys) {
              assert.ok(key.w >= 44 && key.h >= 44, screen.name + ' ' + key.label + ' ' + key.w + 'x' + key.h);
              assert.equal(key.hit, true, screen.name + ' ' + key.label + ' missed');
            }
            if (viewport.width === 320) console.log('KEY_320 ' + Math.min(...result.keys.map((key) => key.h)));
          }
          const shortSignup = screen.signup && (
            (viewport.width === 320 && (viewport.height === 568 || viewport.height === 600))
            || (viewport.width === 390 && viewport.height === 844)
            || (viewport.width === 375 && viewport.height === 812)
          );
          if (shortSignup) {
            assert.deepEqual(result.coveredAtRest, [], 'step ' + screen.signup + ' under Continue at rest ' + JSON.stringify(result.coveredAtRest));
            assert.deepEqual(result.coveredAtEnd, [], 'step ' + screen.signup + ' under Continue when scrolled ' + JSON.stringify(result.coveredAtEnd));
          }
          if (viewport.width === 390 && viewport.height === 844 && screen.keys) {
            assert.equal(result.keyH, 52, '390 key size changed');
          }
          const sized = viewport.width === 320
            || (viewport.width === 375 && (viewport.height === 667 || viewport.height === 812))
            || (viewport.width === 390 && viewport.height === 844);
          if (sized && (screen.name === 'id-pin' || screen.name === 'signup-1' || screen.name === 'signup-2' || screen.name === 'signup-3' || screen.name === 'sign-in')) {
            const fit = await page.evaluate(readFit);
            const slot = viewport.width + 'x' + viewport.height;
            fonts[slot] = fonts[slot] || {};
            for (const name of Object.keys(fit.fonts)) {
              if (fit.fonts[name]) fonts[slot][name] = fit.fonts[name];
            }
            assert.deepEqual(fit.missed, [], screen.name + ' hit area ' + slot + ' ' + JSON.stringify(fit.missed));
            assert.deepEqual(fit.overlap, [], screen.name + ' hit overlap ' + slot + ' ' + JSON.stringify(fit.overlap));
            if (screen.name === 'id-pin') {
              assert.ok(fit.fonts.sub >= 15, slot + ' subtitle ' + fit.fonts.sub);
              assert.ok(fit.fonts.key >= 16, slot + ' key digit ' + fit.fonts.key);
              assert.ok(fit.signUp.slopW >= 44 && fit.signUp.slopH >= 44, slot + ' hit ' + JSON.stringify(fit.signUp));
              if (viewport.width === 320 && (viewport.height === 568 || viewport.height === 600)) {
                assert.equal(fit.signUp.above, true, 'Sign up under the Terms ' + JSON.stringify(fit.signUp));
                assert.equal(fit.signUp.hit, true, 'Sign up is not the hit target ' + JSON.stringify(fit.signUp));
                console.log('SIGNUP_LINK ' + slot + ' ' + JSON.stringify(fit.signUp));
              }
              if (smallScreen) assert.ok(fit.fonts.h1 >= 22, slot + ' heading ' + fit.fonts.h1);
              if (!smallScreen) assert.equal(fit.fonts.h1, 36, slot + ' heading ' + fit.fonts.h1);
              if (viewport.width === 390) {
                assert.equal(fit.signUp.visualW, 117, JSON.stringify(fit.signUp));
                assert.equal(fit.signUp.visualH, 31, JSON.stringify(fit.signUp));
                assert.equal(fit.fonts.h1, 36, '390 heading ' + fit.fonts.h1);
                assert.equal(fit.fonts.key, 19, '390 key digit ' + fit.fonts.key);
              }
            }
            if (screen.signup && smallScreen) assert.ok(fit.fonts.h2 >= 22, slot + ' signup heading ' + fit.fonts.h2);
            if (screen.signup && viewport.width === 390) assert.equal(fit.fonts.h2, 28, '390 signup heading ' + fit.fonts.h2);
          }
        }
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => {
      host.server.close(resolve);
      if (host.server.closeAllConnections) host.server.closeAllConnections();
    });
  }
  if (shortfalls.length) console.log('SIGNUP_SCROLL ' + JSON.stringify(shortfalls));
  const design = fonts['390x844'];
  const exempt = new Set(['h1', 'intro', 'h2', 'key']);
  for (const slot of ['320x568', '320x600', '320x640', '320x700', '375x667', '375x812']) {
    if (!fonts[slot]) continue;
    for (const name of Object.keys(design)) {
      if (exempt.has(name) || !design[name] || !fonts[slot][name]) continue;
      assert.ok(fonts[slot][name] >= design[name] - 0.1, slot + ' ' + name + ' ' + fonts[slot][name] + ' < ' + design[name]);
    }
  }
});
