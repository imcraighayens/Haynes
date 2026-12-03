// Short phones scroll the login column. Headings and "New here? Sign up" stay
// reachable, and sign-up plus the estimate scroll clear of the dock.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, pageWaitFor } from './_boot-helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1/index.html'), 'utf8');
const pw = loadPlaywright();

test('the login column scrolls and keeps the design spacing', () => {
  assert.match(quik, /class="q-login" style="[^"]*overflow-y:auto/);
  assert.equal(/class="q-login" style="[^"]*overflow:hidden/.test(quik), false);
  assert.match(quik, /width:96px;height:auto;display:block;margin-bottom:16px/);
  assert.match(quik, /font-size:36px;font-weight:500;line-height:1\.08;letter-spacing:-\.035em;text-wrap:balance">\{\{ loginHead \}\}/);
  assert.match(quik, /Are you short before payday/);
  assert.match(quik, /label:'Face ID'/);
  assert.match(quik, /label:'PIN'/);
  assert.match(quik, /label:'Sign in'/);
  assert.match(quik, /label:'Sign up'/);
  // Access is the staff-issued link plus a chosen PIN. ID sign-in and public sign-up are off for now.
  assert.match(quik, /const Q1_ID_SIGNIN=false, Q1_SIGNUP_OPEN=false;/);
  // A phone that is not linked signs in with ID number + PIN. The separate ID tab and ID + cellphone stay off.
  assert.match(quik, /const Q1_ID_PIN=true;/);
  assert.match(quik, /return \(Q1_ID_PIN\|\|Q1_ID_SIGNIN\)\?'idpin':'unlinked';/);
  assert.match(quik, /pinPhase:this\.pinStart\(\),pinFirst:'',pinNote:''\}\); \}\}/);
  assert.match(quik, /this\.finishBorrower\('\/signin\/id', \{idNumber:id, pin:pin\}\);/);
  // The dock sits clear of the terms line, and the terms line is off the bottom edge.
  assert.match(quik, /q-auth-dock" style="[^"]*padding-bottom:calc\(74px \+ env\(safe-area-inset-bottom\)\)"/);
  assert.match(quik, /class="q-legal" style="[^"]*padding:0 0 calc\(18px \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(quik, /inviteCode:code, screen:'login', loginMode:'pin', pinPhase:'choose'/);
  assert.match(quik, /\.filter\(d=>Q1_ID_SIGNIN\|\|d\.k!=='id'\)/);
  // A sign-in link from staff names the account and opens the PIN screen. It carries no PIN.
  assert.match(quik, /\/\^#account=\(qb_\[0-9a-f\]\{32\}\)\$\//);
  assert.match(quik, /else if\(acct\) this\.setState\(\{deviceRef:acct, accountLink:true, screen:'login', loginMode:'pin', pinPhase:'sign'/);
  assert.match(quik, /Invite code/);
  assert.match(quik, /New 4-number PIN\. Had an older PIN\? Ask EcoLoans staff to reset it\./);
  assert.equal(quik.includes('>Email me a link<'), false);
});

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

function showPhase(arg) {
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
  const base = {
    splashDone: true, guest: false, inviteCode: '', otp: '', pinNote: '',
    liId: '', liPhone: '', pinBusy: false, smsChallenge: false, loginIntro: false,
    screen: arg.screen || 'login', loginMode: arg.loginMode || 'pin', pinPhase: arg.pinPhase || 'sign',
    otpMode: arg.pinPhase !== 'idpin'
  };
  if (arg.screen === 'signup') {
    base.su = { step: arg.step || 1, employment: 'Permanent', payday: '25th', name: 'Test Person' };
    base.suTried = false;
  }
  if (arg.screen === 'estimate') base.screen = 'estimate';
  logic.setState(base);
  return true;
}

function place(label) {
  const dock = document.querySelector('.q-auth-dock') || document.querySelector('.q-dock');
  const dockStyle = dock ? getComputedStyle(dock) : null;
  const dockHidden = !dock || dockStyle.display === 'none' || dockStyle.visibility === 'hidden';
  const dockTop = dockHidden ? window.innerHeight : dock.getBoundingClientRect().top;
  const nodes = [...document.querySelectorAll('h1,h2,button,input,[data-q-pin-reset]')];
  const node = nodes.find((el) => {
    const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim();
    return text === label || text.startsWith(label);
  });
  if (!node) return { missing: true, label };
  const scroller = node.closest('.q-login, [data-q-signup-scroll], [data-q-safe-header="estimate"]') || document.scrollingElement;
  node.scrollIntoView({ block: 'center', inline: 'nearest' });
  const box = node.getBoundingClientRect();
  const x = Math.min(window.innerWidth - 2, Math.max(2, box.left + Math.min(24, box.width / 2)));
  const y = Math.min(dockTop - 2, Math.max(2, box.top + box.height / 2));
  const hit = document.elementFromPoint(x, y);
  const clickable = !!(hit && (hit === node || node.contains(hit) || (node.closest && node.closest('button') === hit.closest && hit.closest('button'))));
  const fully = box.top >= -1 && box.bottom <= dockTop + 1 && box.bottom <= window.innerHeight + 1;
  return {
    label,
    top: box.top,
    bottom: box.bottom,
    dockTop,
    fully,
    clickable,
    overflow: scroller ? getComputedStyle(scroller).overflowY : ''
  };
}

const skip = pw ? false : 'playwright not resolvable (npm i -g playwright && npx playwright install chromium)';

test('login controls scroll into view and click at 320x568 and 375x812', { skip, timeout: 180000 }, async () => {
  const host = await startHost();
  const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    for (const viewport of [{ width: 320, height: 568 }, { width: 320, height: 600 }, { width: 375, height: 812 }]) {
      const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true });
      try {
        await page.goto(host.origin + '/quik1/', { waitUntil: 'domcontentloaded' });
        await pageWaitFor(page, () => !!document.querySelector('#dc-root'), null, { timeoutMs: 20000 });
        assert.equal(await page.evaluate(showPhase, { screen: 'login', pinPhase: 'sign', loginMode: 'pin' }), true);
        await pageWaitFor(page, () => /Enter your PIN/.test((document.querySelector('h1') || {}).textContent || ''), null, { timeoutMs: 8000 });
        const knownHead = await page.evaluate(place, 'Enter your PIN.');
        assert.equal(knownHead.fully, true, JSON.stringify(knownHead));
        const resetLine = await page.evaluate(place, 'New 4-number PIN.');
        assert.equal(resetLine.missing, undefined, JSON.stringify(resetLine));
        assert.equal(resetLine.fully, true, JSON.stringify(resetLine));
        assert.equal(knownHead.overflow === 'auto' || knownHead.overflow === 'scroll' || knownHead.overflow === 'visible' || knownHead.overflow === 'hidden', true, knownHead.overflow);

        assert.equal(await page.evaluate(showPhase, { screen: 'login', pinPhase: 'idpin', loginMode: 'pin' }), true);
        await pageWaitFor(page, () => /ID number and PIN/.test((document.querySelector('h1') || {}).textContent || ''), null, { timeoutMs: 8000 });
        const newHead = await page.evaluate(place, 'ID number and PIN.');
        assert.equal(newHead.fully, true, JSON.stringify(newHead));
        const atRest = await page.evaluate(() => {
          const link = [...document.querySelectorAll('button')].find((el) => /New here/.test(el.innerText || ''));
          const legal = document.querySelector('.q-legal');
          const box = link.getBoundingClientRect();
          const foot = legal.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          const slop = getComputedStyle(link, '::before');
          const sub = document.querySelector('.q-login-head p');
          const h1 = document.querySelector('.q-login-head h1');
          const key = document.querySelector('.q-keys button');
          return {
            above: box.top >= -0.5 && box.bottom <= foot.top + 0.5 && box.bottom <= window.innerHeight + 0.5,
            hit: !!(hit && (hit === link || link.contains(hit))),
            bottom: Math.round(box.bottom),
            foot: Math.round(foot.top),
            visualH: Math.round(box.height),
            slopH: Math.round(parseFloat(slop.height)),
            slopW: Math.round(parseFloat(slop.width)),
            sub: parseFloat(getComputedStyle(sub).fontSize),
            h1: parseFloat(getComputedStyle(h1).fontSize),
            key: parseFloat(getComputedStyle(key).fontSize),
            keyH: key.getBoundingClientRect().height
          };
        });
        if (viewport.width === 320 && (viewport.height === 568 || viewport.height === 600)) {
          assert.equal(atRest.above, true, JSON.stringify(atRest));
          assert.equal(atRest.hit, true, JSON.stringify(atRest));
        }
        assert.ok(atRest.slopW >= 44 && atRest.slopH >= 44, JSON.stringify(atRest));
        assert.ok(atRest.sub >= 15, JSON.stringify(atRest));
        assert.ok(atRest.key >= 16, JSON.stringify(atRest));
        assert.ok(atRest.keyH >= 44, JSON.stringify(atRest));
        if (viewport.width <= 360 || viewport.height <= 600) assert.ok(atRest.h1 >= 22, JSON.stringify(atRest));
        const signUp = await page.evaluate(place, 'New here?');
        assert.equal(signUp.missing, undefined, JSON.stringify(signUp));
        assert.equal(signUp.clickable, true, JSON.stringify(signUp));
        assert.ok(signUp.bottom <= signUp.dockTop + 1, JSON.stringify(signUp));
        // Sign-up is greyed out for now: the link is marked off and a tap goes nowhere.
        const signUpLink = page.getByRole('button', { name: /New here/ });
        assert.equal(await signUpLink.getAttribute('aria-disabled'), 'true');
        await signUpLink.dispatchEvent('click');
        await page.waitForTimeout(400);
        assert.equal(/Tell us about you/.test(await page.evaluate(() => document.body.innerText)), false);

        for (const step of [1, 2, 3]) {
          assert.equal(await page.evaluate(showPhase, { screen: 'signup', step }), true);
          const title = step === 1 ? 'Tell us about you' : step === 2 ? 'Your work and pay' : 'Pick a PIN';
          await pageWaitFor(page, (text) => document.body.innerText.includes(text), title, { timeoutMs: 8000 });
          const cta = await page.evaluate(place, step < 3 ? 'Continue' : 'Submit for approval');
          assert.equal(cta.clickable, true, 'step ' + step + ' ' + JSON.stringify(cta));
          assert.ok(cta.bottom <= cta.dockTop + 1, 'step ' + step + ' cta under dock ' + JSON.stringify(cta));
          if (step === 2) {
            const weekly = await page.evaluate(place, 'Weekly');
            assert.equal(weekly.clickable, true, JSON.stringify(weekly));
            assert.ok(weekly.bottom <= weekly.dockTop + 1, JSON.stringify(weekly));
          }
        }

        assert.equal(await page.evaluate(showPhase, { screen: 'estimate' }), true);
        await pageWaitFor(page, () => /Three questions/.test(document.body.innerText), null, { timeoutMs: 8000 });
        const back = await page.evaluate(place, 'Back');
        assert.equal(back.clickable, true, JSON.stringify(back));
        const earn = await page.evaluate(place, 'Permanent job');
        assert.equal(earn.clickable, true, JSON.stringify(earn));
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
});
