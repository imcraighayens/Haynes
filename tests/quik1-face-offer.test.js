// After sign-in, Face ID is offered once as a pop-up over the home screen.
// "Use Face ID" turns it on and confirms it. "Not now" hides it until the next sign-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quik = fs.readFileSync(path.join(root, 'quik1/index.html'), 'utf8');

test('the Face ID offer is a pop-up, not a banner under the greeting', () => {
  assert.equal(quik.includes('>Use Face ID next time</button>'), false);
  assert.match(quik, /<sc-if value="\{\{ showFaceOffer \}\}">\s*<div class="q-face-offer" style="position:absolute;inset:0;z-index:50;/);
  assert.match(quik, /role="dialog" aria-modal="true" aria-labelledby="q-face-title"/);
  assert.match(quik, /data-q-face-yes="1" sc-camel-on-click="\{\{ onEnrolFace \}\}"/);
  assert.match(quik, /data-q-face-no="1" sc-camel-on-click="\{\{ onDismissFace \}\}"[^>]*>Not now</);
});

test('Not now lasts for this sign-in only; set up confirms and never asks again on this phone', () => {
  assert.match(quik, /onDismissFace:\(\)=>this\.setState\(\{biometricOffer:false\}\)/);
  // Offered at sign-in only when this phone has no Face ID saved for the account.
  assert.match(quik, /const offer=!!this\.state\.platformAuth&&!!this\.state\.biometricLive&&!\(saved&&saved\.accountRef===j\.accountRef\);/);
  assert.match(quik, /biometricOffer:false, sentNote:'Saved\. Next time, sign in with '/);
  assert.match(quik, /biometricOffer:false, sentNote:msg\}\);/);
});
