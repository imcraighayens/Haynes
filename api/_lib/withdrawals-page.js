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
.toast{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--panel2);border:1px solid var(--line);padding:10px 16px;border-radius:12px;font-weight:600;z-index:70}
@media (max-width:560px){.pop{place-items:end center;padding:0 10px calc(10px + env(safe-area-inset-bottom))}.amt{font-size:18px}}
</style>
</head>
<body>
<div class="wrap">
  <div class="top"><a class="back" href="/quik1.html">&larr; Quik1</a><img class="logo" src="/img/logo-word.png" alt="The Ledger"></div>
  <h1>Withdrawals</h1>
  <p class="sub">Requests from the Quik1 app. Approve only once a NuPay mandate covers the amount.</p>
  <div class="tabs" role="group" aria-label="Filter">
    <button data-f="waiting" aria-pressed="true">Waiting</button>
    <button data-f="approved" aria-pressed="false">Approved</button>
    <button data-f="declined" aria-pressed="false">Declined</button>
    <button data-f="all" aria-pressed="false">All</button>
  </div>
  <div id="list" class="list"><div class="empty">Loading…</div></div>
</div>
<script>
(function(){
  var rows = [], filter = 'waiting', sb = null;
  var $ = function(s){ return document.querySelector(s); };
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function money(n){ return 'R' + Number(n || 0).toLocaleString('en-ZA', {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function day(iso){ var d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString('en-ZA', {day:'2-digit', month:'short', year:'numeric'}) : ''; }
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
  function render(){
    document.querySelectorAll('.tabs button').forEach(function(b){
      var n = b.dataset.f === 'all' ? rows.length : rows.filter(function(r){ return b.dataset.f === 'waiting' ? isWaiting(r.status) : r.status === b.dataset.f; }).length;
      b.textContent = b.dataset.f.charAt(0).toUpperCase() + b.dataset.f.slice(1) + ' (' + n + ')';
      b.setAttribute('aria-pressed', String(b.dataset.f === filter));
    });
    var list = shown();
    if (!list.length) { $('#list').innerHTML = '<div class="empty">No ' + (filter === 'all' ? '' : filter + ' ') + 'withdrawals.</div>'; return; }
    $('#list').innerHTML = list.map(function(r){
      var m = r.mandate;
      var mandate = m ? '<span class="chip ok">Mandate ' + esc(m.mandateId) + (m.loanRef ? ' · ' + esc(m.loanRef) : '') + '</span>' : '<span class="chip warn">No NuPay mandate</span>';
      var st = '<span class="chip st-' + esc(r.status) + '">' + esc(isWaiting(r.status) ? 'Waiting' : r.status.charAt(0).toUpperCase() + r.status.slice(1)) + '</span>';
      var acts = isWaiting(r.status)
        ? '<div class="acts"><button class="btn go" data-ok="' + esc(r.id) + '"' + (m ? '' : ' disabled') + '>Approve</button><button class="btn no" data-no="' + esc(r.id) + '">Decline</button></div>' + (m ? '' : '<p class="why">Load a NuPay mandate for this client before approving.</p>')
        : '';
      return '<div class="row"><div><div class="who">' + esc(r.name) + '</div><div class="meta">' + esc(r.ref) + ' · ' + esc(r.purpose || 'No purpose') + ' · ' + esc(day(r.at)) + '</div></div>'
        + '<div class="amt">' + money(r.amount) + '</div><div class="chips">' + st + mandate + '</div>' + acts + '</div>';
    }).join('');
  }
  function load(){
    api('quik1-withdrawals').then(function(r){
      if (!r.ok) throw new Error('load');
      return r.json();
    }).then(function(j){ rows = (j && j.withdrawals) || []; render(); })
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
      + '<p class="meta">' + (approve ? 'The client sees it as approved. No money moves from here: pay it out at FNB once the mandate is in place.' : 'The client sees it as declined.') + '</p>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn ' + (approve ? 'go' : 'no') + '" id="pgo">' + (approve ? 'Approve' : 'Decline') + '</button><button class="btn" id="px">Cancel</button></div></div>';
    document.body.append(w);
    $('#pgo').focus();
    $('#px').onclick = closePop;
    w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
    $('#pgo').onclick = function(){
      var b = $('#pgo'); b.disabled = true; b.textContent = approve ? 'Approving…' : 'Declining…';
      api('quik1-applications/' + encodeURIComponent(id), {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({status: verdict})})
        .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
        .then(function(){ r.status = verdict; closePop(); render(); toast(approve ? 'Approved.' : 'Declined.'); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = approve ? 'Approve' : 'Decline'; });
    };
  }

  document.addEventListener('click', function(e){
    var t = e.target.closest('[data-f]'); if (t) { filter = t.dataset.f; render(); return; }
    var ok = e.target.closest('[data-ok]'); if (ok && !ok.disabled) { ask(ok.dataset.ok, 'approved'); return; }
    var no = e.target.closest('[data-no]'); if (no) { ask(no.dataset.no, 'declined'); }
  });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closePop(); });
  load();
  setInterval(function(){ if (!document.hidden && !$('#pop')) load(); }, 60000);
})();
</script>
</body>
</html>
`;
