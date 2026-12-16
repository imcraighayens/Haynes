// The sign-in screens follow the v5 design: logo, heading and pad sit at the
// bottom above the 4-item dock. Headings, the ID field and the keys stay clear
// of the dock on short phones, and sign-up plus the estimate scroll clear of it.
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
  assert.match(quik, /width:96px;height:auto;display:block;margin-bottom:18px/);
  assert.match(quik, /font-size:36px;font-weight:500;line-height:1\.08;letter-spacing:-\.035em;text-wrap:balance">\{\{ loginHead \}\}/);
  // v5 landing copy, bottom-anchored, with the helper line in its own block above the dock.
  assert.match(quik, />Short before payday<span style="color:#FDD10D">\?<\/span> We've got you</);
  assert.equal(quik.includes('Are you short before payday'), false);
  assert.match(quik, /class="q-login-head" style="[^"]*justify-content:flex-end;/);
  assert.match(quik, /class="q-intro" style="[^"]*gap:16px;padding-bottom:92px;/);
  assert.match(quik, /One flat fee, no hidden costs, and you'll know in minutes\./);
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
  // The dock sits at the v5 height. The v5 footer sits under it on the landing screen only.
  assert.match(quik, /q-auth-dock" style="[^"]*padding-bottom:calc\(40px \+ env\(safe-area-inset-bottom\)\)"/);
  assert.match(quik, /<sc-if value="\{\{ loginIntroStep \}\}">\s*<div class="q-foot" style="[^"]*bottom:calc\(10px \+ env\(safe-area-inset-bottom\)\);z-index:46;/);
  assert.match(quik, />Terms<\/a>[\s\S]{0,400}>Privacy<\/a>[\s\S]{0,400}>PAIA<\/a>/);
  // The footer names the lender and its NCR number (as on the contract and ecoloan.co.za). The design's NCRCP00000 placeholder never shows.
  assert.match(quik, /© 2026 Quik1 is part of Ecoloans \(Pty\) Ltd, NCRCP18811\.<\/p>/);
  assert.equal(quik.includes('NCRCP00000'), false);
  assert.equal(quik.includes('class="q-legal"'), false);
  assert.equal(quik.includes('By continuing you agree'), false);
  assert.match(quik, /inviteCode:code, screen:'login', loginMode:'pin', pinPhase:'choose'/);
  // The dock has the design's four items. Sign in opens ID number + PIN, never ID + cellphone.
  assert.match(quik, /\.filter\(d=>d\.k!=='id'\|\|Q1_ID_PIN\|\|Q1_ID_SIGNIN\)/);
  assert.match(quik, /idTab:true,pinPhase:'idpin',keyTarget:'',pinFirst:'',pinNote:'',liId:''\}\)\},/);
  // A sign-in link from staff names the account and opens the PIN screen. It carries no PIN.
  assert.match(quik, /\/\^#account=\(qb_\[0-9a-f\]\{32\}\)\$\//);
  assert.match(quik, /else if\(acct\) this\.setState\(\{deviceRef:acct, accountLink:true, screen:'login', loginMode:'pin', pinPhase:'sign'/);
  assert.match(quik, /Invite code/);
  // The PIN pad is the v5 pad: boxes and keys, with the ID field in the design's pill above the boxes.
  assert.match(quik, /class="q-auth-pad q-step" style="[^"]*padding-bottom:92px;gap:16px;/);
  assert.match(quik, /<span class="q-pill" data-q-idpill="1" sc-camel-on-click="\{\{ onIdTarget \}\}" style="display:flex;align-items:center;gap:10px;height:60px;padding:0 22px;border-radius:999px;background:rgba\(255,255,255,\.06\);border:1px solid \{\{ pinIdBd \}\};cursor:pointer">\s*<svg [^>]*>[\s\S]{0,260}<\/svg>\s*<input data-q-idpin="1"/);
  // The design's ID field: grey border, green with a tick at 13 digits, red with the reason under it.
  assert.match(quik, /pinIdBd:\(s\.pinPhase==='idpin'&&s\.pinNote\)\?'rgba\(255,138,122,\.6\)':\(this\.keyTarget\(s\)==='id'\?'rgba\(253,209,13,\.7\)':\(\/\^\\d\{13\}\$\/\.test\(s\.liId\|\|''\)\?'rgba\(61,220,132,\.55\)':'rgba\(255,255,255,\.12\)'\)\),/);
  assert.match(quik, /<sc-if value="\{\{ pinIdErr \}\}"><span class="q-id-err" role="alert" style="padding-left:22px;font-size:12\.5px;line-height:1\.45;color:#FF8A7A;/);
  assert.match(quik, /s\.pinPhase==='idpin'\?'Enter your ID and PIN':/);
  assert.match(quik, /'Your SA ID finds your account\. Your '\+PIN_LENGTH\+'-digit PIN unlocks it\.'/);
  assert.match(quik, /pinNote:'Enter your 13-digit SA ID first, then your PIN\.'/);
  // One sign-in for everyone: the PIN screen asks for ID number + PIN. Only a phone that opened a staff link is asked for the PIN alone.
  // A phone that signed in before opens on the PIN pad (PIN only); a new phone uses ID + PIN.
  assert.match(quik, /if\(\/\^qb_\[0-9a-f\]\{32\}\$\/\.test\(s\.deviceRef\|\|''\)\) return 'sign';/);
  assert.match(quik, /height:60px;border-radius:16px;background:rgba\(255,255,255,\.07\);border:1\.5px solid \{\{ cell\.bd \}\};/);
  assert.match(quik, /height:52px;border-radius:14px;border:1px solid \{\{ key\.border \}\};/);
  assert.match(quik, /border:isEnter\?\(ready\?'#FDD10D':'rgba\(253,209,13,\.28\)'\):'rgba\(255,255,255,\.14\)'/);
  assert.equal(quik.includes('New 4-number PIN'), false);
  assert.equal(quik.includes('data-q-pin-reset'), false);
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
  const nodes = [...document.querySelectorAll('h1,h2,button,input')];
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
    for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 812 }]) {
      const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true });
      try {
        await page.goto(host.origin + '/quik1/', { waitUntil: 'domcontentloaded' });
        await pageWaitFor(page, () => !!document.querySelector('#dc-root'), null, { timeoutMs: 20000 });
        assert.equal(await page.evaluate(showPhase, { screen: 'login', pinPhase: 'sign', loginMode: 'pin' }), true);
        await pageWaitFor(page, () => /Enter your PIN/.test((document.querySelector('h1') || {}).textContent || ''), null, { timeoutMs: 8000 });
        const knownHead = await page.evaluate(place, 'Enter your PIN.');
        assert.equal(knownHead.fully, true, JSON.stringify(knownHead));
        assert.equal(await page.evaluate(() => document.querySelectorAll('.q-cells > div').length), 4);
        for (const key of ['1', '0']) {
          const keyBox = await page.evaluate(place, key);
          assert.equal(keyBox.fully, true, JSON.stringify(keyBox));
          assert.equal(keyBox.clickable, true, JSON.stringify(keyBox));
        }
        // The dock stays on screen under the keys. A phone that already has access gets Face ID and PIN, not ID.
        const dockState = await page.evaluate(() => {
          const dock = document.querySelector('.q-auth-dock');
          const box = dock.firstElementChild.getBoundingClientRect();
          return { shown: getComputedStyle(dock).display !== 'none', items: [...dock.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')), bottom: box.bottom, vh: window.innerHeight };
        });
        assert.equal(dockState.shown, true);
        assert.deepEqual(dockState.items, ['Face ID', 'PIN', 'Sign up']);
        assert.ok(dockState.bottom <= dockState.vh, JSON.stringify(dockState));
        assert.equal(knownHead.overflow === 'auto' || knownHead.overflow === 'scroll' || knownHead.overflow === 'visible' || knownHead.overflow === 'hidden', true, knownHead.overflow);

        assert.equal(await page.evaluate(showPhase, { screen: 'login', pinPhase: 'idpin', loginMode: 'pin' }), true);
        await pageWaitFor(page, () => !!document.querySelector('input[data-q-idpin]'), null, { timeoutMs: 8000 });
        const newHead = await page.evaluate(place, 'Enter your ID and PIN.');
        assert.equal(newHead.missing, undefined, JSON.stringify(newHead));
        assert.equal(newHead.fully, true, JSON.stringify(newHead));
        const idField = await page.evaluate(place, '13 digits');
        assert.equal(idField.missing, undefined, JSON.stringify(idField));
        assert.equal(idField.fully, true, JSON.stringify(idField));
        assert.equal(idField.clickable, true, JSON.stringify(idField));
        const lastKey = await page.evaluate(place, '0');
        assert.equal(lastKey.fully, true, JSON.stringify(lastKey));
        assert.equal(lastKey.clickable, true, JSON.stringify(lastKey));
        // Sign-up is greyed out for now: the dock item is marked off and a tap goes nowhere.
        const signUpLink = page.locator('.q-auth-dock button[aria-label="Sign up"]');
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

test('the ID box uses the on-screen keypad, never the phone keyboard', () => {
  const quik = fs.readFileSync(path.join(root, 'quik1', 'index.html'), 'utf8');
  assert.match(quik, /<input data-q-idpin="1" value="\{\{ liId \}\}" readonly inputmode="none"/);
  assert.match(quik, /if\(this\.keyTarget\(st\)==='id'\)\{ const id=/);
});
