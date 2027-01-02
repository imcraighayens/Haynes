'use strict';
{
const $ = i => document.getElementById(i);
const SCREENS = ['load', 'in', 'code', 'pin', 'help', 'sent', 'dash', 'loan', 'prof'];
const INSIDE = ['dash', 'loan', 'prof'];
const IDLE = 15 * 60 * 1000;
let S = null, at = '', forced = false, sign = null, last = Date.now(), inside = false;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const group = s => s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const money = n => { const [a, b] = Number(n || 0).toFixed(2).split('.'); return 'R' + group(a) + '.' + b; };
const R = n => money(n).replace(/\.00$/, '');
const day = (v, o) => v ? new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? v + 'T12:00:00' : v).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg', ...o }) : 'Not on file';
const long = v => day(v, { month: 'long' });
const err = (k, t) => { const e = $('e-' + k); e.textContent = t || ''; e.hidden = !t; };
const row = (k, v, c) => `<div${c ? ` class="${c}"` : ''}><dt>${k}</dt><dd>${esc(v || 'Not on file')}</dd></div>`;

async function api(path, body) {
  let res, data = {};
  try {
    res = await fetch('/api/portal/' + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    data = await res.json().catch(() => ({}));
  } catch { throw Object.assign(new Error('No connection. Check your internet and try again.'), { status: 0 }); }
  if (!res.ok) throw Object.assign(new Error(res.status >= 500 ? 'Something went wrong on our side. Try again in a moment.' : data.error || 'Try again.'), { status: res.status, code: data.code });
  return data;
}

function show(s) {
  SCREENS.forEach(x => { $('s-' + x).hidden = x !== s; });
  const d = INSIDE.includes(s);
  if (d) inside = true;
  $('out').hidden = !(d || (s === 'pin' && inside)); $('me').hidden = !d;
  ['sign', 'req'].forEach(d => { if ($(d).open) $(d).close(); });
  const f = !d && $('s-' + s).querySelector('input');
  if (f && matchMedia('(min-width:761px)').matches) f.focus();
  scrollTo(0, 0);
}
// Nothing of the client's stays in the page after sign-out.
function leave(text) {
  S = null; inside = false; at = ''; sign = null;
  ['hi', 'av', 'avp', 'cur', 'list', 'todo', 'ln', 'ld', 'lc', 'lf', 'pr-me', 'pr-co', 'pr-ba', 'all', 'sg-d', 'sg-text', 'wacode'].forEach(i => { $(i).textContent = ''; });
  ['s-in', 's-code', 's-pin', 's-help', 'sgf', 'rqf'].forEach(i => $(i).reset());
  err('in', text); show('in');
}
// Runs a form once at a time and puts any refusal under it.
async function run(key, button, fn) {
  if (button.disabled) return;
  const was = button.textContent;
  button.disabled = true; button.textContent = 'One moment…'; err(key);
  try { await fn(); } catch (e) {
    if (e.status === 401 && (inside || e.code === 'restart')) leave(inside && !/PIN/.test(e.message) ? 'You’ve been signed out. Sign in again.' : e.message);
    else err(key, e.message);
  } finally { button.disabled = false; button.textContent = was; if (key === 'sign') ready(); }
}
const submit = (id, key, fn) => { $(id).onsubmit = e => { e.preventDefault(); run(key, $(id).querySelector('.btn'), fn); }; };

async function load() { S = await api('me'); draw(); }
function codeStep(r) {
  $('to').textContent = r.sentTo; $('wa').hidden = !r.testCode; $('wacode').textContent = r.testCode || '';
  $('code').value = ''; err('code'); show('code');
}
function choosePin(must) {
  forced = must; $('s-pin').reset(); err('pin'); $('pin-x').hidden = must;
  $('pin-p').textContent = must ? 'Your first PIN came from EcoLoans. Pick a new one that only you know.' : 'This also changes the PIN you use in the Quik1 app.';
  inside = true; show('pin');
}
const enter = async r => {
  $('s-in').reset(); $('wacode').textContent = ''; last = Date.now();
  if (r.mustChoosePin) return choosePin(true);
  await load(); show('dash');
};
submit('s-in', 'in', async () => { const r = await api('signin', { idNumber: $('cid').value, pin: $('cpin').value }); $('cpin').value = ''; return r.step === 'code' ? codeStep(r) : enter(r); });
submit('s-code', 'code', async () => enter(await api('signin/code', { code: $('code').value })));
$('resend').onclick = () => run('code', $('resend'), async () => codeStep(await api('signin/resend', {})));
submit('s-pin', 'pin', async () => {
  if ($('p1').value !== $('p2').value) throw new Error('The two new PINs don’t match.');
  await api('pin', { currentPin: $('p0').value, pin: $('p1').value, pinConfirm: $('p2').value });
  const back = forced ? 'dash' : 'prof';
  await load(); show(back);
});
$('pin-x').onclick = () => show('prof');
$('chpin').onclick = () => choosePin(false);
$('forgot').onclick = () => { $('hid').value = $('cid').value; err('help'); show('help'); };
submit('s-help', 'help', async () => { await api('forgot', { idNumber: $('hid').value }); show('sent'); });
document.querySelectorAll('[data-in]').forEach(b => { b.onclick = () => leave(); });
document.querySelectorAll('[data-home]').forEach(b => { b.onclick = () => show('dash'); });
$('me').onclick = () => show('prof');
$('out').onclick = async () => { try { await api('signout', {}); leave('You’re signed out.'); } catch { leave('We couldn’t reach EcoLoans to sign you out. You’ll be signed out within 15 minutes.'); } };

const DOC=`<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 17H16" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path><path d="M8 13H12" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path><path d="M13 2.5V3C13 5.82843 13 7.24264 13.8787 8.12132C14.7574 9 16.1716 9 19 9H19.5M20 10.6569V14C20 17.7712 20 19.6569 18.8284 20.8284C17.6569 22 15.7712 22 12 22C8.22876 22 6.34315 22 5.17157 20.8284C4 19.6569 4 17.7712 4 14V9.45584C4 6.21082 4 4.58831 4.88607 3.48933C5.06508 3.26731 5.26731 3.06508 5.48933 2.88607C6.58831 2 8.21082 2 11.4558 2C12.1614 2 12.5141 2 12.8372 2.11401C12.9044 2.13772 12.9702 2.165 13.0345 2.19575C13.3436 2.34355 13.593 2.593 14.0919 3.09188L18.8284 7.82843C19.4065 8.40649 19.6955 8.69552 19.8478 9.06306C20 9.4306 20 9.83935 20 10.6569Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path></svg>`,MAIL=`<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21.5 7.99976L14.0518 11.5596C12.747 12.1468 11.253 12.1468 9.94818 11.5596L2.5 7.99976" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path><path d="M9 4H15C18.2998 4 19.9497 4 20.9749 5.02513C22 6.05025 22 7.70017 22 11V13C22 16.2998 22 17.9497 20.9749 18.9749C19.9497 20 18.2998 20 15 20H9C5.70017 20 4.05025 20 3.02513 18.9749C2 17.9497 2 16.2998 2 13V11C2 7.70017 2 6.05025 3.02513 5.02513C4.05025 4 5.70017 4 9 4Z" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"></path></svg>`;
const files = (list, empty) => list.length ? list.map(f => `<li>${DOC}<span>${esc(f.title)} (${f.type})<small>${f.by === 'you' ? 'You sent it' : 'Added by EcoLoans'} ${day(f.at)}</small></span><button class="txt" type="button" data-open="${f.id}" aria-label="Open ${esc(f.title)}">Open</button></li>`).join('') : `<li><span><small>${empty}</small></span></li>`;
const isPaid = l => l.status === 'settled';
const totalOf = l => (l.instalment || 0) * Math.max(1, l.instalments_total || 1);

function draw() {
  const a = S.account, p = S.profile, loans = [...a.loans].sort((x, y) => String(y.taken_at).localeCompare(String(x.taken_at)));
  S.loans = loans;
  $('hi').textContent = 'Hello, ' + (p.name.split(/\s+/)[0] || 'there');
  $('av').textContent = R(a.available);
  $('avp').textContent = a.lock_reason ? 'A payment is due, so nothing is available until it’s settled.' : a.available ? 'Your limit is ' + R(a.credit_limit) + '. Every new loan needs an affordability check.' : 'Your ' + R(a.credit_limit) + ' limit is in use. It opens again once your loan is paid.';
  const wait = (S.requests || []).find(q => ['new', 'reviewing'].includes(q.status)), last = (S.requests || [])[0];
  $('ask').disabled = !S.canRequest || !!wait || !S.hasBank || a.available <= 0;
  $('ask').textContent = wait ? 'Request sent' : S.canRequest ? 'Request money' : 'Request money: opening soon';
  if (wait) $('avp').textContent = 'You asked for ' + R(wait.amount) + ' on ' + day(wait.created_at) + '. EcoLoans is checking it.';
  else if (!S.canRequest) { /* the limit text above is enough */ }
  else if (!S.hasBank && a.available > 0) $('avp').textContent = 'EcoLoans needs your bank account on file before you can ask for money. Please contact us.';
  else if (last && last.verdict === 'declined' && last.holdUntil) $('avp').textContent = 'Your last request wasn’t approved.' + (last.note ? ' ' + last.note : '') + ' You can ask again after ' + day(last.holdUntil) + '.';
  const n = a.next_due ? Math.round((new Date(a.next_due + 'T12:00:00Z') - new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' }) + 'T12:00:00Z')) / 864e5) : 0;
  $('cur').innerHTML = a.next_due ? `<h2>Next payment</h2><div class="due"><b>${long(a.next_due)}</b><span class="pill">${n > 1 ? 'in ' + n + ' days' : n === 1 ? 'tomorrow' : n === 0 ? 'today' : 'date passed'}</span></div><dl>${row('Loan amount still open', money(a.outstanding_principal))}${row('To be debited', money(a.next_debit), 'tot')}</dl>`
    : '<h2>Next payment</h2><div class="due"><b>No open loan</b></div><p style="color:var(--ink2)">There’s nothing to pay right now.</p>';
  $('list').innerHTML = loans.map(l => `<li><button type="button" data-loan="${esc(l.id)}"><span><b>${R(l.principal)}</b><small>${esc(l.ref)}, taken ${day(l.taken_at)}</small></span><span class="pill${isPaid(l) ? ' ok' : ''}">${isPaid(l) ? 'Paid' : 'Open'} ›</span></button></li>`).join('') || '<li><span><small>You don’t have any loans yet.</small></span></li>';
  const todo = loans.filter(l => (S.contracts[l.id] || {}).state === 'to_sign');
  $('todo').innerHTML = todo.length ? '<ul>' + todo.map(l => `<li><p>Your contract for loan ${esc(l.ref)} isn’t signed yet.</p><button class="btn sm" type="button" data-sign="${esc(l.id)}">Sign</button></li>`).join('') + '</ul>' : '<p>Nothing to do right now. When EcoLoans needs a signature, it shows here.</p>';
  $('pr-me').innerHTML = row('Name', p.name) + row('ID number', p.idMasked) + row('Client since', p.since && long(p.since));
  $('pr-co').innerHTML = row('WhatsApp', p.phone) + row('Email', p.email) + row('Address', p.address) + row('Employer', p.employer);
  $('pr-ba').innerHTML = row('Bank', p.bank) + row('Account', p.account);
  $('all').innerHTML = files(S.documents, 'No documents yet.');
  if (at) loan(at);
}
function loan(id) {
  const l = S.loans.find(x => x.id === id); if (!l) { at = ''; return; }
  at = id;
  const c = S.contracts[id] || { state: 'none' }, paid = isPaid(l);
  $('ln').textContent = 'Loan ' + l.ref; $('ls').textContent = paid ? 'Paid' : 'Open'; $('ls').className = 'pill' + (paid ? ' ok' : '');
  $('ld').innerHTML = row('Taken', day(l.taken_at)) + row(paid ? 'Was due' : 'Due', day(l.due_date || l.schedule[l.schedule.length - 1])) + row('Loan', money(l.principal)) + row('Interest and fees', money(Math.max(0, totalOf(l) - l.principal))) + row(paid ? 'Total' : 'Total to pay', money(totalOf(l)), 'tot');
  const say = { signed: 'Signed ' + (c.signedAt ? day(c.signedAt) : ''), to_sign: 'Not signed yet', closed: 'Loan is paid. It was never signed here.', none: 'EcoLoans hasn’t added a contract yet' }[c.state];
  $('lc').innerHTML = `<li>${DOC}<span>Loan contract<small>${say}</small></span>${c.state === 'to_sign' ? `<button class="btn sm" type="button" data-sign="${esc(id)}">Sign</button>` : c.file ? `<button class="txt" type="button" data-open="${c.file.id}">Open</button>` : ''}</li>`;
  $('lf').innerHTML = files(S.documents.filter(f => f.loanId === id), 'No documents for this loan yet.');
}

// The tab opens on the tap itself; phones block one that opens after a wait.
async function openFile(id) {
  const w = window.open('', '_blank');
  if (w) w.opener = null;
  try {
    const r = await api('documents/' + encodeURIComponent(id));
    if (w) w.location.replace(r.url); else location.assign(r.url);
    return r;
  } catch (e) { if (w) w.close(); throw e; }
}
function toast(text) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 6000); }
const failed = e => { if (e.status === 401) leave('You’ve been signed out. Sign in again.'); else toast(e.message); };
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.loan) { loan(b.dataset.loan); show('loan'); }
  else if (b.dataset.open) { b.disabled = true; openFile(b.dataset.open).catch(failed).finally(() => { b.disabled = false; }); }
  else if (b.dataset.sign) startSign(b.dataset.sign);
});

const ready = () => { $('sg-ok').disabled = !(sign && sign.sha256); $('sg-go').disabled = !(sign && sign.sha256 && $('sg-ok').checked && $('sg-pin').value.length === 4); };
function startSign(id) {
  const l = S.loans.find(x => x.id === id);
  const c = S.contracts[id];
  sign = { id, file: c.file ? c.file.id : '', sha256: c.text ? c.text.sha256 : '' };
  $('sg-open').hidden = !!c.text; $('sg-text').hidden = !c.text; $('sg-text').textContent = c.text ? c.text.body : '';
  $('sgf').reset(); err('sign'); $('sg-t').textContent = 'Sign contract ' + l.ref;
  $('sg-d').innerHTML = row('Loan', money(l.principal)) + row('Interest and fees', money(Math.max(0, totalOf(l) - l.principal))) + row('Due', long(l.due_date)) + row('Total to pay', money(totalOf(l)), 'tot');
  ready(); $('sign').showModal();
}
$('sg-open').onclick = () => run('sign', $('sg-open'), async () => { const r = await openFile(sign.file); if (sign) sign.sha256 = r.sha256; });
$('sg-ok').onchange = $('sg-pin').oninput = ready;
$('sg-x').onclick = () => $('sign').close();
$('sgf').onsubmit = e => {
  e.preventDefault();
  run('sign', $('sg-go'), async () => {
    const job = sign;
    try { await api('contracts/' + encodeURIComponent(job.id), { agree: $('sg-ok').checked, pin: $('sg-pin').value, sha256: job.sha256 }); }
    catch (x) { $('sg-pin').value = ''; if (x.code === 'changed') { job.sha256 = ''; $('sg-ok').checked = false; } if (x.code !== 'signed') throw x; }
    $('sign').close(); await load(); loan(job.id); show('loan'); toast('Contract signed. EcoLoans has been told.');
  });
};

$('ask').onclick = () => { $('rqf').reset(); err('req'); $('rq-p').textContent = 'You can ask for up to ' + R(S.account.available) + '.'; $('req').showModal(); };
$('rq-x').onclick = () => $('req').close();
$('rqf').onsubmit = e => {
  e.preventDefault();
  run('req', $('rq-go'), async () => {
    const amount = Number($('rq-a').value.replace(/[\sR,]/g, ''));
    if (!(amount > 0)) throw new Error('Enter an amount.');
    if (amount > S.account.available) throw new Error('The most you can ask for is ' + R(S.account.available) + '.');
    if (!$('rq-w').value) throw new Error('Choose what the money is for.');
    try { await api('requests', { amount, purpose: $('rq-w').value, pin: $('rq-pin').value }); } finally { $('rq-pin').value = ''; }
    $('req').close(); await load(); toast('Request sent. EcoLoans has been told.');
  });
};

document.querySelectorAll('.upl').forEach((u, i) => {
  u.innerHTML = `<div class="f"><label>What is it?<select><option value="payslip">Payslip</option><option value="bank">Bank statement</option><option value="id">South African ID</option><option value="address">Proof of address</option></select></label><label class="up">Add a PDF or photo<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp"></label></div><p class="note" role="status">Up to 3 MB. EcoLoans gets it straight away.</p>`;
  const input = u.querySelector('input'), note = u.querySelector('.note');
  input.onchange = async () => {
    const f = input.files[0]; input.value = '';
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { note.textContent = 'That file is bigger than 3 MB. Send a smaller photo or a PDF.'; return; }
    input.disabled = true; note.textContent = 'Sending…';
    try {
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('That file couldn’t be read.')); r.readAsDataURL(f); });
      await api('documents', { kind: u.querySelector('select').value, loanId: i === 0 ? at : '', data });
      await load(); note.textContent = 'Sent to EcoLoans.';
    } catch (e) { if (e.status === 401) leave('You’ve been signed out. Sign in again.'); else note.textContent = e.message; } finally { input.disabled = false; }
  };
});

['pointerdown', 'keydown'].forEach(t => addEventListener(t, () => { last = Date.now(); }, { passive: true }));
const idle = () => { if (inside && Date.now() - last > IDLE) { api('signout', {}).catch(() => {}); leave('You were signed out after 15 minutes without activity.'); } };
setInterval(idle, 15000); document.addEventListener('visibilitychange', idle);
// The back button must not bring a signed-out page back.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

const root = document.documentElement, KEY = 'eco-portal-mode';
let mode = ''; try { mode = localStorage.getItem(KEY) || ''; } catch { /* private window */ }
root.dataset.mode = mode || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
$('mode').onclick = () => { root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark'; try { localStorage.setItem(KEY, root.dataset.mode); } catch { /* private window */ } };

load().then(() => show('dash')).catch(e => { if (e.code === 'choose_pin') choosePin(true); else leave(e.status === 401 ? '' : e.message); });
}
