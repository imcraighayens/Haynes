// Ledger "Withdrawals" screen: Quik1 withdrawal requests with Approve / Decline.
// Served at /api/ledger/withdrawals so it opens on quik1ledger.com (whose /api/* is
// rewritten here) and shares the Ledger's Supabase sign-in from localStorage.
// The page holds no data: every row comes from GET /api/ledger/quik1-withdrawals
// with the staff token, and Approve is refused by the server without a mandate.
export const WITHDRAWALS_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Withdrawals · The Ledger</title>
<link rel="icon" href="/favicon-32.png">
<style>
:root{--bg:#0d0e10;--panel:#16171a;--panel2:#1d1f23;--line:#282a2f;--fg:#f3f4f1;--muted:#8b8f97;--ok:#4ade80;--bad:#ff6b5e;--warn:#f5c451;--accent:#d4f03c;--on:#10110c;--sans:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{font-family:var(--sans);font-size:15px;line-height:1.45;color:var(--fg);background-color:var(--bg);background-image:radial-gradient(125% 105% at 100% 100%,rgba(0,0,254,.4) 0%,rgba(30,70,255,.26) 18%,rgba(20,50,230,.15) 34%,rgba(10,30,180,.07) 50%,rgba(13,14,16,.02) 66%,rgba(13,14,16,0) 80%);background-attachment:fixed;-webkit-font-smoothing:antialiased}
.wrap{max-width:980px;margin:0 auto;padding:max(18px,env(safe-area-inset-top)) clamp(16px,4vw,28px) 48px}
.top{display:flex;align-items:center;gap:12px;margin-bottom:22px}
.back{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:10px;color:var(--fg);text-decoration:none;font-weight:600;background:var(--panel)}
.back:hover{border-color:#3a3d44}
.logo{margin-left:auto;height:24px;width:auto}
h1{font-size:clamp(28px,5vw,40px);font-weight:700;letter-spacing:-.02em;margin:0}
.sub{color:var(--muted);margin:4px 0 18px}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}
.tabs button{min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--panel);color:var(--fg);font:inherit;font-weight:600;cursor:pointer}
.tabs button[aria-pressed="true"]{background:var(--accent);color:var(--on);border-color:var(--accent)}
.list{display:flex;flex-direction:column;gap:10px}
.row{display:grid;grid-template-columns:1fr auto;gap:10px 16px;padding:16px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}
.who{font-weight:700;font-size:16px}
.meta{color:var(--muted);font-size:13px}
.amt{font-weight:700;font-size:20px;text-align:right;white-space:nowrap}
.chips{display:flex;gap:6px;flex-wrap:wrap;grid-column:1/-1}
.sent{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:80;width:min(440px,calc(100% - 24px));display:flex;flex-direction:column;gap:4px;padding:14px 16px;border-radius:14px;background:var(--panel);border:1px solid var(--line);box-shadow:0 18px 44px rgba(0,0,0,.55);font-size:14px}
.sent b{font-size:15px}.sent.ok b{color:var(--ok)}.sent.no b{color:var(--bad)}.sent span{color:var(--muted)}
.ctext{white-space:pre-wrap;font:12px/1.5 ui-monospace,Menlo,monospace;max-height:50vh;overflow:auto;background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:12px;margin:0}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:var(--panel2);border:1px solid var(--line)}
.chip.ok{color:var(--ok);border-color:rgba(74,222,128,.35)}
.chip.warn{color:var(--warn);border-color:rgba(245,196,81,.4)}
.chip.bad{color:var(--bad);border-color:rgba(255,107,94,.4)}
.chip.st-new,.chip.st-reviewing{color:var(--accent);border-color:rgba(212,240,60,.4)}
.acts{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap}
.btn{min-height:44px;padding:0 16px;border-radius:10px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);font:inherit;font-weight:600;cursor:pointer}
.btn.go{background:var(--accent);color:var(--on);border-color:var(--accent)}
.btn.no{color:var(--bad);border-color:rgba(255,107,94,.45)}
.btn[disabled]{opacity:.45;cursor:not-allowed}
.why{grid-column:1/-1;color:var(--warn);font-size:13px;margin:0}
.empty,.msg{padding:28px 16px;text-align:center;color:var(--muted);border:1px dashed var(--line);border-radius:14px}
.msg a{color:var(--accent)}
.pop{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:16px;background:rgba(6,8,12,.55);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.box{width:100%;max-width:420px;display:flex;flex-direction:column;gap:14px;padding:22px 20px 20px;border-radius:18px;background:var(--panel);border:1px solid var(--line);box-shadow:0 24px 60px rgba(0,0,0,.6)}
.box h2{margin:0;font-size:19px}
.box p{margin:0}
.box .acts .btn{flex:1}
.err{color:var(--bad);font-size:13px;min-height:1em}
.box textarea{width:100%;min-height:84px;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);font:inherit;resize:vertical}
.quick{display:flex;gap:6px;flex-wrap:wrap}
.quick button{min-height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);font:inherit;font-size:13px;cursor:pointer}
.kv{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:14px}
.kv dt{color:var(--muted)}.kv dd{margin:0;font-weight:600;word-break:break-all}
.tick{display:flex;gap:10px;align-items:flex-start;font-size:14px}.tick input{width:20px;height:20px;margin-top:1px;accent-color:var(--accent)}
.lim{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;grid-column:1/-1}
.lim div{padding:10px 12px;border-radius:10px;background:var(--panel2);border:1px solid var(--line)}
.lim b{display:block;font-size:16px}
.lim span{color:var(--muted);font-size:12px}
.field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}
.field input{min-height:48px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);font:inherit;font-size:18px;font-weight:600}
.field input:focus{outline:2px solid var(--accent);outline-offset:1px}
.note{color:var(--warn);font-size:12px;margin:0}
button,input{font-family:inherit}
.toast{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--panel2);border:1px solid var(--line);padding:10px 16px;border-radius:12px;font-weight:600;z-index:70}
@media (max-width:560px){.pop{place-items:end center;padding:0 10px calc(10px + env(safe-area-inset-bottom))}.amt{font-size:18px}}
</style>
</head>
<body>
<div class="wrap">
  <div class="top"><a class="back" href="/quik1.html">&larr; Quik1</a><img class="logo" src="/img/logo-word.png" alt="The Ledger"></div>
  <h1>Withdrawals</h1>
  <p class="sub">Requests from the Quik1 app, and what each client may draw. Approve only once a NuPay mandate covers the amount.</p>
  <div class="tabs" role="group" aria-label="Filter">
    <button data-f="waiting" aria-pressed="true">Waiting</button>
    <button data-f="approved" aria-pressed="false">Approved</button>
    <button data-f="declined" aria-pressed="false">Declined</button>
    <button data-f="all" aria-pressed="false">All</button>
    <button data-f="limits" aria-pressed="false">Client limits</button>
  </div>
  <div id="list" class="list"><div class="empty">Loading…</div></div>
</div>
<script>
(function(){
  var rows = [], filter = 'waiting', sb = null, limits = [], canEdit = false, limitsLoaded = false;
  var canLift = false;
  if (location.hash === '#limits') filter = 'limits';
  if (location.hash === '#approved') filter = 'approved';
  var $ = function(s){ return document.querySelector(s); };
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function money(n){ var v = Number(n || 0); return 'R' + v.toLocaleString('en-ZA', {minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2}); }
  function when(iso){ var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-ZA', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'}); }
  function day(iso){ var d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString('en-ZA', {day:'2-digit', month:'short', year:'numeric'}) : ''; }
  // A clear "sent" banner that stays a few seconds longer than a toast.
  function sent(m, ok){ var old = document.querySelector('.sent'); if (old) old.remove();
    var t = document.createElement('div'); t.className = 'sent ' + (ok ? 'ok' : 'no'); t.setAttribute('role', 'status');
    t.innerHTML = '<b>' + (ok ? 'Approval sent' : 'Decline sent') + '</b><span></span>'; t.querySelector('span').textContent = m;
    document.body.append(t); setTimeout(function(){ t.remove(); }, 6000); }
  function toast(m){ var t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.append(t); setTimeout(function(){ t.remove(); }, 2600); }

  // The Ledger keeps its Supabase session in localStorage on this origin.
  function storedToken(){
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!/^sb-.+-auth-token$/.test(k)) continue;
        var v = JSON.parse(localStorage.getItem(k) || 'null');
        var s = v && (v.access_token ? v : v.currentSession);
        if (s && s.access_token) return s.access_token;
      }
    } catch (e) {}
    return '';
  }
  // Renew an expired session with the same Supabase client the Quik1 page uses.
  function refreshedToken(){
    return fetch('/quik1.html', {cache:'no-store'}).then(function(r){ return r.text(); }).then(function(h){
      var u = /SB_URL\\s*=\\s*'([^']+)'/.exec(h), k = /SB_KEY\\s*=\\s*'([^']+)'/.exec(h), lib = /import\\('([^']+)'\\)/.exec(h);
      if (!u || !k || !lib) return '';
      return import(lib[1]).then(function(m){ sb = sb || m.createClient(u[1], k[1]); return sb.auth.getSession(); })
        .then(function(r){ var s = r && r.data && r.data.session; return s ? s.access_token : ''; });
    }).catch(function(){ return ''; });
  }
  function api(path, opts, retried){
    var t = storedToken();
    var p = t && !retried ? Promise.resolve(t) : refreshedToken();
    return p.then(function(tok){
      if (!tok) throw Object.assign(new Error('signin'), {signin:true});
      opts = opts || {};
      return fetch('/api/ledger/' + path, Object.assign({cache:'no-store'}, opts, {headers: Object.assign({accept:'application/json', authorization:'Bearer ' + tok}, opts.headers || {})}));
    }).then(function(r){
      if (r.status === 401 && !retried) return api(path, opts, true);
      return r;
    });
  }

  function isWaiting(s){ return s === 'new' || s === 'reviewing'; }
  function shown(){
    return rows.filter(function(r){
      if (filter === 'all') return true;
      if (filter === 'waiting') return isWaiting(r.status);
      return r.status === filter;
    });
  }
  function renderLimits(){
    if (!limitsLoaded) { $('#list').innerHTML = '<div class="empty">Loading…</div>'; return; }
    var list = limits.slice().sort(function(a, b){ return (b.quik1 - a.quik1) || a.name.localeCompare(b.name); });
    if (!list.length) { $('#list').innerHTML = '<div class="empty">No clients yet.</div>'; return; }
    $('#list').innerHTML = (canEdit ? '' : '<div class="msg">Only a Ledger admin can change limits.</div>') + list.map(function(c){
      var how = c.limitSet == null ? 'Earned limit' : 'Set by admin';
      var chips = '<span class="chip ' + (c.quik1 ? 'ok' : '') + '">' + (c.quik1 ? 'On Quik1' : 'Not on Quik1') + '</span><span class="chip">' + how + '</span>'
        + (c.locked ? '<span class="chip bad">' + (c.lockReason === 'arrears' ? 'In arrears: draw locked' : 'Payment due: draw locked') + '</span>' : '');
      return '<div class="row"><div><div class="who">' + esc(c.name) + '</div><div class="meta">' + esc(c.ref) + '</div></div><div></div>'
        + '<div class="lim"><div><b>' + money(c.limit) + '</b><span>Limit</span></div><div><b>' + money(c.outstanding) + '</b><span>Still out</span></div><div><b>' + money(c.available) + '</b><span>Can draw now</span></div></div>'
        + '<div class="chips">' + chips + '</div>'
        + (canEdit ? '<div class="acts"><button class="btn go" data-lim="' + esc(c.clientId) + '">Change limit</button></div>' : '') + '</div>';
    }).join('');
  }
  function loadLimits(){
    api('quik1-limits').then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ limits = (j && j.clients) || []; canEdit = !!(j && j.canEdit); limitsLoaded = true; if (filter === 'limits') render(); })
      .catch(function(e){ if (filter === 'limits') $('#list').innerHTML = e && e.signin ? '<div class="msg">Sign in to the Ledger first. <a href="/">Open the Ledger</a></div>' : '<div class="msg">Client limits did not load. Try again.</div>'; });
  }
  function editLimit(id){
    var c = limits.find(function(x){ return x.clientId === id; }); if (!c) return;
    closePop();
    var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = '<form class="box" novalidate><h2>Quik1 limit</h2><p><b>' + esc(c.name) + '</b> · earned limit ' + money(c.earned) + '</p>'
      + '<label class="field">New limit (R)<input id="limv" inputmode="decimal" autocomplete="off" placeholder="' + esc(String(c.earned)) + '" value="' + (c.limitSet == null ? '' : esc(String(c.limitSet))) + '"></label>'
      + '<p class="meta">Can draw = limit minus ' + money(c.outstanding) + ' still out. Reset goes back to the earned limit.</p>'
      + '<p class="note">Raising a limit extends more credit: check affordability first (NCA).</p>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button type="submit" class="btn go" id="pgo">Save</button><button type="button" class="btn" id="pclr">Reset</button><button type="button" class="btn" id="px">Cancel</button></div></form>';
    document.body.append(w);
    var input = $('#limv'); input.focus(); input.select();
    $('#px').onclick = closePop;
    w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
    function save(v){
      var b = $('#pgo'); b.disabled = true; b.textContent = 'Saving…';
      api('quik1-limits', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({clientId: id, limit: v})})
        .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
        .then(function(){ closePop(); toast('Limit saved.'); limitsLoaded = false; render(); loadLimits(); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = 'Save'; });
    }
    $('#pclr').onclick = function(){ save(''); };
    w.querySelector('form').addEventListener('submit', function(e){ e.preventDefault(); save(input.value.trim()); });
  }
  function render(){
    document.querySelectorAll('.tabs button').forEach(function(b){
      if (b.dataset.f === 'limits') { b.setAttribute('aria-pressed', String(filter === 'limits')); return; }
      var n = b.dataset.f === 'all' ? rows.length : rows.filter(function(r){ return b.dataset.f === 'waiting' ? isWaiting(r.status) : r.status === b.dataset.f; }).length;
      b.textContent = b.dataset.f.charAt(0).toUpperCase() + b.dataset.f.slice(1) + ' (' + n + ')';
      b.setAttribute('aria-pressed', String(b.dataset.f === filter));
    });
    if (filter === 'limits') { renderLimits(); return; }
    var list = shown();
    if (!list.length) { $('#list').innerHTML = '<div class="empty">No ' + (filter === 'all' ? '' : filter + ' ') + 'withdrawals.</div>'; return; }
    $('#list').innerHTML = list.map(function(r){
      var m = r.mandate;
      var mandate = m ? '<span class="chip ok">Mandate ' + esc(m.mandateId) + (m.loanRef ? ' · ' + esc(m.loanRef) : '') + '</span>' : '<span class="chip warn">No NuPay mandate</span>';
      var p = r.payout, payReady = !!(p && p.verified && !p.pending);
      var pay = !p ? '<span class="chip bad">No payout account</span>'
        : p.pending ? '<span class="chip warn">New account to check: ' + esc(p.pending.bank) + ' ···· ' + esc(p.pending.last4) + '</span>'
        : p.verified ? '<span class="chip ok">' + (p.recorded ? 'Paid to ' : 'Pays to ') + esc(p.bank) + ' ···· ' + esc(p.last4) + '</span>'
        : '<span class="chip bad">No payout account</span>';
      var hold = r.holdUntil ? '<span class="chip bad">On hold until ' + esc(when(r.holdUntil)) + '</span>' : r.holdLifted ? '<span class="chip">Hold lifted</span>' : '';
      var st = hold + '<span class="chip st-' + esc(r.status) + '">' + esc(isWaiting(r.status) ? 'Waiting' : r.status.charAt(0).toUpperCase() + r.status.slice(1)) + '</span>';
      var why = !m ? 'Load a NuPay mandate for this client before approving.'
        : p && p.pending ? 'The client changed their payout account. Check it before approving.'
        : !payReady ? 'The client has not added the account we pay into.' : '';
      var acts = isWaiting(r.status)
        ? '<div class="acts"><button class="btn go" data-ok="' + esc(r.id) + '"' + (m && payReady ? '' : ' disabled') + '>Approve</button><button class="btn no" data-no="' + esc(r.id) + '">Decline</button>'
          + (p && p.pending ? '<button class="btn" data-chk="' + esc(p.pending.id) + '" data-name="' + esc(r.name) + '">Check new account</button>' : '') + '</div>'
          + (why ? '<p class="why">' + esc(why) + '</p>' : '')
        : r.loan ? loanActs(r)
        : (r.note ? '<p class="meta" style="grid-column:1/-1;margin:0">Reason: ' + esc(r.note) + '</p>' : '')
          + (r.holdUntil ? '<div class="acts">' + (canLift ? '<button class="btn" data-lift="' + esc(r.id) + '">Lift 24h hold</button>' : '') + '</div><p class="why">No new requests from this client until ' + esc(when(r.holdUntil)) + (canLift ? '. Lift the hold to allow one now.' : '. A Ledger admin can lift it.') + '</p>' : '');
      var lc = !r.loan ? '' : '<span class="chip">From Quik1 · ' + esc(r.loan.ref) + '</span>'
        + (r.loan.status === 'awaiting_payout' ? '<span class="chip warn">Awaiting payout</span>' : r.loan.status === 'issued' ? '<span class="chip ok">Paid out</span>' : '<span class="chip">' + esc(r.loan.status) + '</span>')
        + (r.contract ? (r.contract.signed ? '<span class="chip ok">Contract ' + esc(r.contract.ref) + ' signed ' + esc(day(r.contract.signedAt)) + '</span>' : '<span class="chip warn">Contract ' + esc(r.contract.ref) + ' not signed yet</span>') : '');
      return '<div class="row"><div><div class="who">' + esc(r.name) + '</div><div class="meta">' + esc(r.ref) + ' · ' + esc(r.purpose || 'No purpose') + ' · ' + esc(day(r.at)) + '</div></div>'
        + '<div class="amt">' + money(r.amount) + '</div><div class="chips">' + st + (r.loan ? lc : mandate + pay) + '</div>' + acts + '</div>';
    }).join('');
  }
  function loanActs(r){
    var L = r.loan, C = r.contract, waiting = L.status === 'awaiting_payout', signed = !!(C && C.signed);
    var why = waiting && !signed ? 'Pay out only after the client signs the contract in Quik1.'
      : waiting ? 'Signed. Pay ' + money(r.amount) + ' at FNB, then mark it paid out. Repays ' + money(L.total) + ' on ' + esc(day(L.due)) + '.' : '';
    return '<div class="acts">' + (waiting ? '<button class="btn go" data-paid="' + esc(L.id) + '"' + (signed ? '' : ' disabled') + '>Mark paid out</button>' : '')
      + (C ? '<button class="btn" data-ct="' + esc(L.id) + '">View contract</button>' : '') + '</div>'
      + (why ? '<p class="why">' + why + '</p>' : '');
  }
  function paidOut(loanId){
    var r = rows.find(function(x){ return x.loan && x.loan.id === loanId; }); if (!r) return;
    closePop();
    var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = '<div class="box"><h2>Mark paid out</h2><p><b>' + esc(r.name) + '</b> · ' + money(r.amount) + ' · ' + esc(r.loan.ref) + '</p>'
      + '<p class="meta">Only after the money left FNB to <b>' + esc(r.payout ? r.payout.bank + ' ···· ' + r.payout.last4 : 'the client') + '</b>. The loan becomes Issued and the client is told when it repays.</p>'
      + '<label class="tick"><input type="checkbox" id="pown"> I paid ' + money(r.amount) + ' at FNB</label>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn go" id="pgo">Mark paid out</button><button class="btn" id="px">Cancel</button></div></div>';
    document.body.append(w);
    $('#px').onclick = closePop;
    w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
    $('#pgo').onclick = function(){
      if (!$('#pown').checked) { $('#perr').textContent = 'Tick the box once the payment has gone.'; return; }
      var b = $('#pgo'); b.disabled = true; b.textContent = 'Saving…';
      api('quik1-loans/' + encodeURIComponent(loanId) + '/paid-out', {method:'POST'})
        .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
        .then(function(){ closePop(); toast('Paid out. The client has been told.'); load(); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = 'Mark paid out'; });
    };
  }
  function liftHold(id, btn){
    var r = rows.find(function(x){ return x.id === id; }); if (!r) return;
    btn.disabled = true; btn.textContent = 'Lifting…';
    api('quik1-applications/' + encodeURIComponent(id) + '/lift-hold', {method:'POST'})
      .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
      .then(function(){ toast('Hold lifted. ' + r.name + ' can send a new request now.'); load(); })
      .catch(function(e){ toast(e.message || 'That did not work.'); btn.disabled = false; btn.textContent = 'Lift 24h hold'; });
  }
  function viewContract(loanId){
    api('quik1-loans/' + encodeURIComponent(loanId) + '/contract')
      .then(function(res){ return res.json().then(function(j){ if (!res.ok) throw new Error(j.error || 'load'); return j; }); })
      .then(function(j){
        if (j.url) { window.open(j.url, '_blank', 'noopener'); return; }
        closePop();
        var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
        w.innerHTML = '<div class="box"><h2>Contract ' + esc(j.ref) + '</h2><p class="meta">Not signed yet. This is the text the client sees.</p><pre class="ctext">' + esc(j.body) + '</pre><div class="acts"><button class="btn" id="px">Close</button></div></div>';
        document.body.append(w);
        $('#px').onclick = closePop;
        w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
      })
      .catch(function(){ toast('Could not open the contract. Try again.'); });
  }
  function load(){
    api('quik1-withdrawals').then(function(r){
      if (!r.ok) throw new Error('load');
      return r.json();
    }).then(function(j){ rows = (j && j.withdrawals) || []; canLift = !!(j && j.canLift); render(); })
      .catch(function(e){
        $('#list').innerHTML = e && e.signin
          ? '<div class="msg">Sign in to the Ledger first. <a href="/">Open the Ledger</a></div>'
          : '<div class="msg">Withdrawals did not load. Check your connection and try again.</div>';
      });
  }

  function closePop(){ var p = $('#pop'); if (p) p.remove(); }
  function ask(id, verdict){
    var r = rows.find(function(x){ return x.id === id; }); if (!r) return;
    closePop();
    var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    var approve = verdict === 'approved';
    w.innerHTML = '<div class="box"><h2>' + (approve ? 'Approve' : 'Decline') + ' withdrawal</h2><p><b>' + esc(r.name) + '</b> · ' + money(r.amount) + '</p>'
      + (approve
        ? '<p class="meta">Approving captures a loan under this client, marked From Quik1 and <b>awaiting payout</b> (35% flat, one payment on the next 24th), and sends the client a contract to sign in Quik1. Pay to <b>' + esc(r.payout.bank) + ' ···· ' + esc(r.payout.last4) + '</b> at FNB only after they sign.</p>'
        : '<p class="meta">The client sees this reason in Quik1.</p><div class="quick"><button data-q="Your credit limit does not cover this right now.">Over limit</button><button data-q="An instalment is overdue. Bring your account up to date and ask again.">Arrears</button><button data-q="We could not confirm your payout account.">Account not confirmed</button></div><textarea id="preason" maxlength="300" placeholder="Reason for the client"></textarea>')
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn ' + (approve ? 'go' : 'no') + '" id="pgo">' + (approve ? 'Approve' : 'Decline') + '</button><button class="btn" id="px">Cancel</button></div></div>';
    document.body.append(w);
    $('#pgo').focus();
    w.querySelectorAll('[data-q]').forEach(function(q){ q.onclick = function(){ $('#preason').value = q.dataset.q; }; });
    $('#px').onclick = closePop;
    w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
    $('#pgo').onclick = function(){
      var note = approve ? '' : String(($('#preason') || {}).value || '').trim();
      if (!approve && !note) { $('#perr').textContent = 'Give the client a reason.'; return; }
      var b = $('#pgo'); b.disabled = true; b.textContent = approve ? 'Approving…' : 'Declining…';
      api('quik1-applications/' + encodeURIComponent(id), {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({status: verdict, note: note})})
        .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
        .then(function(j){ r.status = verdict; r.note = note; closePop(); render(); sent(approve
          ? 'Approval sent to ' + r.name + '. Quik1 shows it now; loan ' + ((j && j.loan && j.loan.ref) || '') + ' waits for their signature.'
          : 'Decline sent to ' + r.name + ' with your reason. Quik1 shows it now.', approve); load(); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = approve ? 'Approve' : 'Decline'; });
    };
  }

  function check(changeId, name){
    closePop();
    api('quik1-payout-changes').then(function(res){ return res.json(); }).then(function(j){
      var c = ((j && j.changes) || []).find(function(x){ return x.id === changeId; });
      if (!c) { toast('That request is no longer waiting.'); load(); return; }
      var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
      w.innerHTML = '<div class="box"><h2>Check new payout account</h2>'
        + '<dl class="kv"><dt>Client</dt><dd>' + esc(name) + '</dd><dt>Holder</dt><dd>' + esc(c.holder) + '</dd><dt>Bank</dt><dd>' + esc(c.bank) + '</dd><dt>Account</dt><dd>' + esc(c.account_no) + '</dd><dt>Type</dt><dd>' + esc(c.account_type) + '</dd><dt>Branch</dt><dd>' + esc(c.branch_code) + '</dd></dl>'
        + '<p class="meta">Changing the payout account is how money gets redirected. Verify only when the account is in the client\u2019s own name, confirmed by a bank letter or an account check.</p>'
        + '<label class="tick"><input type="checkbox" id="pown"> In the client\u2019s own name, checked with a bank letter or account check</label>'
        + '<textarea id="preason" maxlength="300" placeholder="Note (required to reject)"></textarea>'
        + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn go" id="pver">Verify</button><button class="btn no" id="prej">Reject</button><button class="btn" id="px">Cancel</button></div></div>';
      document.body.append(w);
      $('#px').onclick = closePop;
      w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
      function send(action){
        var note = String($('#preason').value || '').trim();
        if (action === 'verify' && !$('#pown').checked) { $('#perr').textContent = 'Tick the check first.'; return; }
        if (action === 'reject' && !note) { $('#perr').textContent = 'Say why, so the client knows.'; return; }
        api('quik1-payout-changes/' + encodeURIComponent(changeId), {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({action: action, note: note})})
          .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
          .then(function(){ closePop(); toast(action === 'verify' ? 'Account verified. The client has been told.' : 'Rejected. The client has been told.'); load(); })
          .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; });
      }
      $('#pver').onclick = function(){ send('verify'); };
      $('#prej').onclick = function(){ send('reject'); };
    }).catch(function(){ toast('Could not load the account. Try again.'); });
  }

  document.addEventListener('click', function(e){
    var ck = e.target.closest('[data-chk]'); if (ck) { check(ck.dataset.chk, ck.dataset.name); return; }
    var t = e.target.closest('[data-f]'); if (t) { filter = t.dataset.f; render(); if (filter === 'limits' && !limitsLoaded) loadLimits(); return; }
    var lim = e.target.closest('[data-lim]'); if (lim) { editLimit(lim.dataset.lim); return; }
    var lf = e.target.closest('[data-lift]'); if (lf && !lf.disabled) { liftHold(lf.dataset.lift, lf); return; }
    var pd = e.target.closest('[data-paid]'); if (pd && !pd.disabled) { paidOut(pd.dataset.paid); return; }
    var ct = e.target.closest('[data-ct]'); if (ct) { viewContract(ct.dataset.ct); return; }
    var ok = e.target.closest('[data-ok]'); if (ok && !ok.disabled) { ask(ok.dataset.ok, 'approved'); return; }
    var no = e.target.closest('[data-no]'); if (no) { ask(no.dataset.no, 'declined'); }
  });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closePop(); });
  load();
  if (filter === 'limits') { render(); loadLimits(); }
  // Live list: every 5 seconds while the page is open, and at once on return. New requests announce themselves.
  var seen = null;
  var baseTitle = document.title;
  function announce(){
    var waiting = rows.filter(function(r){ return isWaiting(r.status); });
    document.title = waiting.length ? '(' + waiting.length + ') ' + baseTitle : baseTitle;
    var ids = rows.map(function(r){ return r.id; });
    if (seen) {
      var fresh = rows.filter(function(r){ return seen.indexOf(r.id) < 0 && isWaiting(r.status); });
      fresh.forEach(function(r){ toast('New withdrawal: ' + r.name + ' \u00b7 ' + money(r.amount)); });
    }
    seen = ids;
  }
  var _render = render; render = function(){ _render(); if (filter !== 'limits') announce(); };
  setInterval(function(){ if (!document.hidden && !$('#pop')) load(); }, 5000);
  document.addEventListener('visibilitychange', function(){ if (!document.hidden && !$('#pop')) load(); });
})();
</script>
</body>
</html>
`;
