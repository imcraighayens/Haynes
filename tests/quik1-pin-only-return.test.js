// node --test tests/quik1-pin-only-return.test.js
// A phone that has signed in once keeps its account reference, so the next sign-in is the PIN
// alone. A phone that has never signed in still asks for the SA ID number and the PIN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOT_TIMEOUT_MS, loadPlaywright, launchBrowser, withMockApi, pageWaitFor, isKnownPageError } from './_boot-helpers.js';
import { QUIK1_PIN_LENGTH } from '../shared/pin-length.js';

const INTRO_COPY = /Short before payday/;
const PIN = '2468135790'.slice(0, QUIK1_PIN_LENGTH);
const REF = 'qb_' + 'cd'.repeat(16);
const pw = loadPlaywright();
const skip = pw ? false : 'playwright not resolvable (npm i -g playwright && npx playwright install chromium)';

function openSignIn(page) {
  return page.evaluate(() => {
    const root = document.getElementById('dc-root');
    const key = Object.keys(root).find((k) => k.startsWith('__reactContainer'));
    const stack = [root[key]];
    const seen = new Set();
    while (stack.length) {
      const node = stack.pop();
      if (!node || seen.has(node)) continue;
      seen.add(node);
      const sn = node.stateNode;
      if (sn && sn.logic && sn.logic.state && 'screen' in sn.logic.state) {
        const logic = sn.logic;
        logic.setState({ screen: 'login', loginMode: 'pin', otpMode: true, loginIntro: false, splashDone: true, smsChallenge: false, pinPhase: logic.pinStart() });
        return;
      }
      if (node.child) stack.push(node.child);
      if (node.sibling) stack.push(node.sibling);
    }
    throw new Error('app logic not found');
  });
}

async function tap(page, label) {
  await page.evaluate(label => {
    const button = [...document.querySelectorAll('button')].find(el => (el.textContent || '').trim() === label);
    if (!button) throw new Error('missing button ' + label);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, label);
}

test('a phone that signed in before asks only for the PIN', { skip, timeout: 120000 }, async () => {
  await withMockApi(async api => {
    const { browser, page, pageErrors } = await launchBrowser(pw.chromium, { width: 440, height: 940 });
    try {
      await page.addInitScript(ref => localStorage.setItem('quik1.device.v1', JSON.stringify({ accountRef: ref })), REF);
      let sent = null;
      await page.route('**/api/quik1/login', route => {
        sent = JSON.parse(route.request().postData() || '{}');
        route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'PIN not accepted' }) });
      });
      await page.goto(api.origin + '/quik1/', { waitUntil: 'load' });
      await pageWaitFor(page, (copy) => copy.test(document.body.innerText), INTRO_COPY, { timeoutMs: BOOT_TIMEOUT_MS });
      await openSignIn(page);
      await pageWaitFor(page, () => !!document.querySelector('.q-keys'), null, { timeoutMs: BOOT_TIMEOUT_MS });

      const screen = await page.evaluate(() => ({
        idField: !!document.querySelector('input[data-q-idpin]')
      }));
      assert.equal(screen.idField, false, 'no ID number field on a remembered phone');

      for (const d of PIN) await tap(page, d);
      await tap(page, 'Enter');
      await pageWaitFor(page, () => /PIN not accepted/.test(document.body.innerText), null, { timeoutMs: BOOT_TIMEOUT_MS });
      assert.deepEqual(sent, { accountRef: REF, pin: PIN }, 'the PIN goes with the saved account reference, no ID number');

      // The dock's Sign in tab is the way back to ID number + PIN.
      await tap(page, 'Sign in');
      await pageWaitFor(page, () => !!document.querySelector('input[data-q-idpin]'), null, { timeoutMs: BOOT_TIMEOUT_MS });
      assert.deepEqual(pageErrors.filter(e => !isKnownPageError(e)), []);
    } finally {
      await browser.close();
    }
  });
});

test('a phone that never signed in asks for the ID number and the PIN', { skip, timeout: 120000 }, async () => {
  await withMockApi(async api => {
    const { browser, page, pageErrors } = await launchBrowser(pw.chromium, { width: 440, height: 940 });
    try {
      await page.goto(api.origin + '/quik1/', { waitUntil: 'load' });
      await pageWaitFor(page, (copy) => copy.test(document.body.innerText), INTRO_COPY, { timeoutMs: BOOT_TIMEOUT_MS });
      await openSignIn(page);
      await pageWaitFor(page, () => !!document.querySelector('input[data-q-idpin]'), null, { timeoutMs: BOOT_TIMEOUT_MS });
      assert.deepEqual(pageErrors.filter(e => !isKnownPageError(e)), []);
    } finally {
      await browser.close();
    }
  });
});
