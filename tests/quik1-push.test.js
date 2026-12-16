// Quik1 phone alerts: what the phone shows, what the lock screen may say, and that the
// database change only adds things.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const quik = read('quik1/index.html');
const sw = read('quik1/sw.js');
const sender = read('supabase/functions/quik1-push/index.ts');
const sql = read('supabase/migrations/20261217090000_quik1_client_push.sql');

test('the offer is a pop-up in the Face ID style, with Turn on alerts and Not now', () => {
  assert.match(quik, /<sc-if value="\{\{ showPushOffer \}\}">\s*<div class="q-push-offer" style="position:absolute;inset:0;z-index:50;/);
  assert.match(quik, /role="dialog" aria-modal="true" aria-labelledby="q-push-title"/);
  assert.match(quik, /<h2 id="q-push-title"[^>]*>Turn on alerts\?<\/h2>/);
  assert.match(quik, /data-q-push-yes="1" sc-camel-on-click="\{\{ onEnablePush \}\}"/);
  assert.match(quik, /data-q-push-no="1" sc-camel-on-click="\{\{ onDismissPush \}\}"[^>]*>Not now</);
  // Same card as the Face ID offer: one look for both questions.
  const card = id => (quik.match(new RegExp('<div role="dialog" aria-modal="true" aria-labelledby="' + id + '" style="([^"]+)"')) || [])[1];
  assert.ok(card('q-face-title'));
  assert.equal(card('q-push-title'), card('q-face-title'));
});

test('one question at a time, after the splash, never for a guest, and Not now holds for two weeks', () => {
  assert.match(quik, /showPushOffer:!!s\.pushOpen&&!!s\.pushOffer&&!!s\.splashDone&&!s\.guest&&!faceUp&&s\.screen==='home'&&!s\.decisionPop&&!s\.contractPop&&!s\.payoutPop&&!s\.alertsOpen/);
  assert.match(quik, /localStorage\.setItem\('quik1\.push\.later', String\(Date\.now\(\)\)\)/);
  assert.match(quik, /pushOffer:perm==='default'&&Date\.now\(\)-later>14\*864e5/);
  assert.match(quik, /pushSync\(\)\{\s*if\(this\.state\.guest\) return;/);
  // Closed by default: no offer and no switch until the server says alerts are open for this account.
  assert.match(quik, /if\(!st\.ok\|\|st\.j\.open!==true\)\{ this\.setState\(\{pushOpen:false, pushOn:false, pushOffer:false\}\); return; \}/);
  assert.match(quik, /pushRowOn:!!s\.pushOpen&&!s\.guest&&!!s\.customer&&\(can\|\|ios\),/);
});

test('the phone is asked inside the tap, and a phone that said yes is linked again quietly', () => {
  const enable = quik.slice(quik.indexOf('enablePush(){'), quik.indexOf('disablePush(){'));
  assert.ok(enable.indexOf('Notification.requestPermission()') < enable.indexOf('this.setState({pushBusy:true})'));
  assert.match(quik, /if\(perm==='granted'&&want&&who&&want===who\)\{ this\.setState\(\{pushOpen:true\}\); this\.pushSubscribe\(true\)/);
  assert.match(quik, /userVisibleOnly:true, applicationServerKey:this\.pushKeyBytes\(st\.j\.key\)/);
  assert.match(quik, /this\.startBookPoll\(\);\s*this\.pushSync\(\);/);
});

test('the Notifications pop-up has one Phone alerts switch, and sign out clears it', () => {
  assert.equal((quik.match(/data-q-push-toggle="1"/g) || []).length, 1);
  assert.match(quik, /data-q-push-toggle="1" role="switch" aria-checked="\{\{ pushAria \}\}" sc-camel-on-click="\{\{ onTogglePush \}\}"/);
  assert.match(quik, />Phone alerts<\/span>/);
  const pop = quik.slice(quik.indexOf('<sc-if value="{{ alertsOpen }}">'));
  assert.ok(pop.indexOf('data-q-push-toggle') > 0 && pop.indexOf('data-q-push-toggle') < pop.indexOf('Nothing needs you right now.'));
  assert.match(quik, /this\.dismiss\('panel',\{pushOpen:false,pushOn:false,pushOffer:false,menuOpen:false,/);
});

test('the worker shows plain short text and a tap only ever opens the app', () => {
  assert.match(sw, /self\.addEventListener\('push'/);
  assert.match(sw, /self\.addEventListener\('notificationclick'/);
  assert.match(sw, /const home = scopeBase\(\)\.href;/);
  assert.doesNotMatch(sw, /openWindow\(\s*(data|event\.notification\.data)/);
  assert.doesNotMatch(sw, /data\.url|notification\.data/);
  assert.match(sw, /alertText\(data && data\.body, ALERT_BODY, 140\)/);
  // The offline shell is unchanged: same cache, API still never cached.
  assert.match(sw, /const CACHE = 'quik1-shell-v3';/);
});

test('nothing private can reach a lock screen: the wording is fixed and never built from a record', () => {
  const text = sender.slice(sender.indexOf('const TEXT'), sender.indexOf('// Sent whatever the hour'));
  const lines = [...text.matchAll(/body: "([^"]+)"/g)].map(m => m[1]);
  assert.equal(lines.length, 7);
  for (const line of lines) {
    assert.doesNotMatch(line, /\bR\s?\d|\d{3,}|loan|declin|approv|debt|owe|overdue|arrears|ECL-|Ecoloans/i, line);
  }
  // The payload is the fixed text and a tag. No row value is ever put in it.
  assert.match(sender, /const payload = JSON\.stringify\(\{ title: t\.title, body: t\.body, tag: "quik1-" \+ kind \}\);/);
  assert.doesNotMatch(sender, /ev\.(title|body|name|amount)|client\.name|\.select\("[^"]*(name|body|amount|phone)/);
  assert.match(sender, /if \(!hook \|\| hook !== s\.ledger_push_hook\) return json\(\{ error: "auth" \}, 401\);/);
  // Alerts stop when the client is signed out or revoked.
  assert.match(sender, /\.from\("q1_sessions"\)\.select\("borrower_id"\)\s*\.in\("borrower_id", ids\)\.is\("revoked_at", null\)\.gt\("expires_at"/);
});

test('the database change only adds, is server-only, and cannot block a save', () => {
  assert.doesNotMatch(sql, /\b(drop table|truncate|delete from|alter table public\.(clients|loans|applications)\b|update public\.(clients|loans|applications))/i);
  for (const t of ['q1_push_subscriptions', 'q1_push_events']) {
    assert.match(sql, new RegExp('alter table public\\.' + t + ' enable row level security;'));
    assert.match(sql, new RegExp('revoke all on public\\.' + t + ' from anon, authenticated;'));
  }
  assert.doesNotMatch(sql, /create policy/i);
  for (const fn of ['tg_q1_push_message', 'tg_q1_push_payment', 'tg_q1_push_access']) {
    const body = sql.slice(sql.indexOf('function public.' + fn), sql.indexOf('end $$;', sql.indexOf('function public.' + fn)));
    assert.match(body, /exception when others then return null;/, fn);
    assert.match(body, /return null;/, fn);
  }
  assert.match(sql, /create trigger q1_push_payment after update of instalments_paid on public\.loans/);
  assert.match(sql, /revoke all on function public\.q1_push_public_key\(\) from public, anon, authenticated;/);
  assert.match(sql, /cron\.schedule\('quik1-push-morning', '0 6 \* \* \*'/); // 08:00 SAST
  assert.doesNotMatch(sql, /vapid_private/);
});
