// Ledger Quik1 hub: one page for everything Quik1, behind a floating menu.
// Overview · Access · Withdrawals · To pay out · Limits & rules · Activity.
// Served at /api/ledger/quik1 (and still at /api/ledger/withdrawals).
// Served at /api/ledger/withdrawals so it opens on quik1ledger.com (whose /api/* is
// rewritten here) and shares the Ledger's Supabase sign-in from localStorage.
// The page holds no data: every row comes from GET /api/ledger/quik1-withdrawals
// with the staff token, and Approve is refused by the server without a mandate.
import { LOGO_PATH, LENDER } from './contract.js';

export const WITHDRAWALS_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>Quik1 · The Ledger</title>
<link rel="icon" href="/favicon-32.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@300..700&display=swap">
<style>
:root{--bg:#0d0e10;--panel:#16171a;--panel2:#1d1f23;--line:#282a2f;--fg:#f3f4f1;--muted:#8b8f97;--ok:#4ade80;--bad:#ff6b5e;--warn:#f5c451;--accent:#d4f03c;--on:#10110c;--sans:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
*{box-sizing:border-box}
[hidden]{display:none!important}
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
.pinfo{grid-column:1/-1;flex:1 0 100%;margin:0 0 4px;display:grid;gap:8px;font-size:14px}.pinfo>div{display:grid;grid-template-columns:76px minmax(0,1fr);gap:10px}.pinfo dt{color:var(--muted)}.pinfo dd{margin:0;font-weight:600}.pinfo small{display:block;color:var(--muted);font-size:12.5px;font-weight:500}.field input::placeholder{font-weight:400;opacity:.55}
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
.list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:12px;align-items:start}
.row{height:100%;align-content:start}
.menu{position:sticky;top:10px;z-index:40;display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;padding:5px;margin:0 0 18px;border-radius:999px;background:rgba(22,23,26,.82);border:1px solid var(--line);backdrop-filter:blur(16px) saturate(140%);-webkit-backdrop-filter:blur(16px) saturate(140%);box-shadow:0 14px 36px rgba(0,0,0,.45)}
.menu::-webkit-scrollbar{display:none}
.menu button{flex:0 0 auto;display:inline-flex;align-items:center;gap:7px;min-height:42px;padding:0 15px;border-radius:999px;border:0;background:transparent;color:var(--muted);font:inherit;font-weight:600;font-size:14px;cursor:pointer;white-space:nowrap}
.menu button:hover{color:var(--fg)}
.menu button[aria-current="page"]{background:var(--accent);color:var(--on)}
.menu .n{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--bad);color:#fff;font-size:11px;font-weight:700;display:inline-grid;place-items:center}
.menu button[aria-current="page"] .n{background:var(--on);color:var(--accent)}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,140px),1fr));gap:12px;margin-bottom:22px}
.stat{text-align:left;display:flex;flex-direction:column;gap:6px;padding:16px;border-radius:16px;border:1px solid var(--line);background:var(--panel);color:var(--fg);font:inherit;cursor:pointer;min-height:96px}
.stat:hover{border-color:#3a3d44}
.stat b{font-size:30px;line-height:1;letter-spacing:-.02em}
.stat span{color:var(--muted);font-size:13px}
.stat.hot b{color:var(--accent)}.stat.warn b{color:var(--warn)}.stat.bad b{color:var(--bad)}
h3.sec{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:22px 0 10px;font-weight:700}
.search{width:100%;min-height:46px;padding:0 14px;border-radius:12px;border:1px solid var(--line);background:var(--panel);color:var(--fg);font:inherit;margin-bottom:14px}
.search:focus{outline:2px solid var(--accent);outline-offset:1px}
.ev{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}
.ev .t{font-weight:600;font-size:14px}.ev .w{color:var(--muted);font-size:12px;text-align:right;white-space:nowrap}.ev .c{grid-column:1/-1;color:var(--muted);font-size:13px}
.evs{display:flex;flex-direction:column;gap:8px}
.def{border-color:rgba(212,240,60,.35);grid-column:1/-1;height:auto}
.rules{display:flex;gap:6px;flex-wrap:wrap;grid-column:1/-1}
.linkbox{display:flex;gap:8px}.linkbox input{flex:1;min-width:0;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);font:12px ui-monospace,Menlo,monospace}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}.field input{width:100%;min-width:0}.box{min-width:0}.pop>.box{overflow-y:auto;max-height:calc(100dvh - 24px)}
@media (max-width:560px){.menu{position:fixed;top:auto;bottom:calc(10px + env(safe-area-inset-bottom));left:10px;right:10px;margin:0}.wrap{padding-bottom:110px}.toast,.sent{bottom:calc(84px + env(safe-area-inset-bottom))}}
@media (max-width:560px){.pop{place-items:end center;padding:0 10px calc(10px + env(safe-area-inset-bottom))}.amt{font-size:18px}}
/* Ledger look: same font, type sizes, chips, cards and 75% desktop scale as the main Ledger */
:root{--sans:Geist,Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;--panel:#0c0d10;--line:#222429}
.top{margin-bottom:18px}.back{min-height:38px;padding:0 14px;font-size:14px;font-weight:500}.logo{height:22px}
h1{font-size:24px;font-weight:600;letter-spacing:-.018em;margin:0 0 2px}
.sub{font-size:13px;margin:0 0 16px}
.menu{position:static;background:none;border:0;padding:0;gap:8px;margin:0 0 14px;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:none;border-radius:0}
.menu button,.tabs button{min-height:0;height:auto;padding:6px 14px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--fg);font-size:15px;font-weight:500}
.menu button:hover,.tabs button:hover{border-color:#3a3d44}
.menu button[aria-current="page"],.tabs button[aria-pressed="true"]{background:var(--accent);color:var(--on);border-color:var(--accent);font-weight:700}
.tabs{gap:8px;margin-bottom:14px}
.search{min-height:0;padding:12px 14px;border-radius:14px;font-size:16px;background:linear-gradient(135deg,rgba(255,255,255,.16),rgba(255,255,255,.07));border:1px solid rgba(255,255,255,.18);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.list{grid-template-columns:repeat(auto-fill,minmax(min(100%,380px),1fr));gap:10px}
.row{padding:14px;gap:10px 14px;border-radius:14px;background:var(--panel);border-color:var(--line)}
.who{font-size:18px;font-weight:600}.amt{font-size:20px}
.chip{font-size:12px;font-weight:600;padding:3px 9px}
.btn{min-height:40px;padding:8px 14px;border-radius:10px;font-size:14px;font-weight:500;background:#16171a}
.btn.go{background:var(--accent)}
.stats{grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr));gap:10px}
.stat{background:var(--panel);border-color:var(--line);border-radius:14px;padding:14px;min-height:84px}.stat b{font-size:26px}
h3.sec{font-size:12px}
.ev{background:var(--panel);border-color:var(--line)}
body{background-color:#0d0e10;background-image:url("data:image/svg+xml,%3Csvg%20xmlns%3D'http://www.w3.org/2000/svg'%20width%3D'240'%20height%3D'240'%3E%3Cfilter%20id%3D'n'%3E%3CfeTurbulence%20type%3D'fractalNoise'%20baseFrequency%3D'.8'%20numOctaves%3D'3'%20stitchTiles%3D'stitch'/%3E%3CfeColorMatrix%20values%3D'0%200%200%200%201%200%200%200%200%201%200%200%200%200%201%200%200%200%201.6%20-.55'/%3E%3C/filter%3E%3Crect%20width%3D'100%25'%20height%3D'100%25'%20filter%3D'url%28%23n%29'%20opacity%3D'0.2'/%3E%3C/svg%3E"),radial-gradient(180% 150% at 100% 100%,rgba(0,0,254,.48) 0%,rgba(30,70,255,.34) 20%,rgba(20,50,230,.22) 38%,rgba(10,30,180,.13) 56%,rgba(10,20,120,.06) 74%,rgba(13,14,16,0) 92%);background-attachment:fixed,fixed}
.row.mini{width:100%;text-align:left;font:inherit;color:var(--fg);cursor:pointer;gap:6px 14px;transition:border-color .15s,transform .15s}
.row.mini:hover{border-color:#3a3d44;transform:translateY(-1px)}.row.mini:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.row.mini .more{margin-left:auto;color:var(--muted);font-size:12px;font-weight:600;align-self:center}
.full{display:grid;grid-template-columns:1fr auto;gap:10px 16px}.full .who{font-size:20px}
@media (prefers-reduced-motion:reduce){.row.mini{transition:none}.row.mini:hover{transform:none}}
@media (min-width:900px){html{zoom:.75}.wrap{max-width:1320px}}
/* Inside Ledger, text in a card or chip keeps the card colour in light mode too */
.row .acts .q1pg,.qf-box .q1pg,.chip.q1pg{color:var(--fg)!important}.row .acts .q1pg.q1mu,.qf-box .q1pg.q1mu{color:var(--muted)!important}
/* Seven tabs: on a phone the last one fills its row */
@media (max-width:1000px){.menu[data-qt] button:last-child{grid-column:1/-1}}
/* Contract viewer: Ecoloans letterhead on white paper, inside the app */
.pop>.box.cbox{max-width:820px;padding:0;gap:0;overflow:hidden;display:flex;height:100%;max-height:min(1080px,100%)}
.cscroll:focus{outline:none}.why.stop{color:var(--bad);font-weight:600}
.cbar{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line);flex:none}
.cbar h2{font-size:17px;margin-right:auto;min-width:0}
.cscroll{flex:1;min-height:0;overflow:auto;padding:18px;background:rgba(0,0,0,.28);overscroll-behavior:contain}
.paper{max-width:720px;margin:0 auto;border-radius:6px;overflow:hidden;background:#fff!important;color:#0b1b33!important;font-size:14.5px;line-height:1.55;box-shadow:0 10px 34px rgba(0,0,0,.35)}
.paper .lh{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:28px 40px;background:linear-gradient(100deg,#0b1b33 0%,#0a1e7a 45%,#0000fe 100%);color:#fff!important}
.paper .lh svg{width:190px;max-width:52%;height:auto;fill:#fff}
.paper .lh div{text-align:right;font-size:13px;color:#fff!important}.paper .lh b{display:block;font-size:15px;color:#fff!important}
.paper .bd{padding:30px 40px 34px}.paper .bd *{color:#0b1b33}
.paper h3{margin:0 0 2px;font-size:22px;letter-spacing:-.01em}.paper h4{margin:20px 0 4px;font-size:15px;color:#0000fe!important}
.paper .bd p{margin:0 0 5px;overflow-wrap:anywhere}.paper .cref{color:#5b6577!important}
.paper .sg{margin-top:26px;padding:16px 18px;border-left:3px solid #0000fe;border-radius:0 6px 6px 0;background:#eef1ff}.paper .sg h4{margin-top:0}
.paper .sg.no{border-color:#b45309;background:#fff7e6}.paper .sg.no h4{color:#92400e!important}
.paper .ft{padding:12px 40px 18px;border-top:1px solid #dde2ea;font-size:12px;color:#5b6577!important}
@media (max-width:560px){.cscroll{padding:0}.paper{border-radius:0}.paper .lh{padding:20px}.paper .bd{padding:20px}.paper .ft{padding:12px 20px 18px}.cbar{flex-wrap:wrap}.cbar h2{flex-basis:100%}.cbar .btn{flex:1}}
</style>
</head>
<body>
<div class="wrap">
  <div class="top"><a class="back" href="/">&larr; Ledger</a><img class="logo" src="/img/logo-word.png" alt="The Ledger"></div>
  <h1 id="ttl">Quik1</h1>
  <p class="sub" id="sub">Everything for the Quik1 app in one place.</p>
  <nav class="menu" aria-label="Quik1">
    <button data-s="overview">Overview</button>
    <button data-s="access">Access</button>
    <button data-s="portal"><svg class="qt" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="13" rx="3.5" fill="currentColor" opacity=".42"/><path d="M8 21H16M10 10.500L12 12.500L15 8.500" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>Portal <span class="n" id="n-pt" hidden></span></button>
    <button data-s="withdrawals">Withdrawals <span class="n" id="n-wd" hidden></span></button>
    <button data-s="payout">To pay out <span class="n" id="n-po" hidden></span></button>
    <button data-s="limits">Limits &amp; rules</button>
    <button data-s="activity">Activity</button>
  </nav>
  <div class="tabs" id="wdtabs" role="group" aria-label="Filter" hidden>
    <button data-f="waiting" aria-pressed="true">Waiting</button>
    <button data-f="approved" aria-pressed="false">Approved</button>
    <button data-f="declined" aria-pressed="false">Declined</button>
    <button data-f="all" aria-pressed="false">All</button>
  </div>
  <div id="tools"></div>
  <div id="list" class="list"><div class="empty">Loading…</div></div>
</div>
<script>
(function(){
  var rows = [], filter = 'waiting', sb = null, limits = [], canEdit = false, limitsLoaded = false;
  var rowsLoaded = false, canLift = false, section = /withdrawals\\/?$/.test(location.pathname) ? 'withdrawals' : 'overview';
  var access = [], accessLoaded = false, canPin = false, rules = null, rulesLoaded = false, events = [], eventsLoaded = false, query = '';
  (function(h){ h = String(h || '').slice(1);
    if (h === 'limits' || h === 'rules') section = 'limits';
    else if (h === 'approved' || h === 'declined' || h === 'all' || h === 'waiting') { section = 'withdrawals'; filter = h; }
    else if (['overview','access','portal','withdrawals','payout','activity'].indexOf(h) >= 0) section = h; })(location.hash);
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
  function rulesOf(id){ var c = rules && rules.clients ? rules.clients.find(function(x){ return x.clientId === id; }) : null; return c || {own:{}, effective:(rules && rules.defaults) || {}}; }
  function ruleChips(r, own){
    var out = [];
    if (r.paused) out.push('<span class="chip bad">Paused' + (r.pause_reason ? ': ' + esc(r.pause_reason) : '') + '</span>');
    if (r.max_request != null) out.push('<span class="chip">Max ' + money(r.max_request) + '</span>');
    if (r.min_request != null) out.push('<span class="chip">Min ' + money(r.min_request) + '</span>');
    if (r.min_days_between) out.push('<span class="chip">Every ' + esc(r.min_days_between) + ' days</span>');
    if (!out.length) out.push('<span class="chip">No withdrawal rules</span>');
    if (own) out.push('<span class="chip warn">Own rules</span>');
    return out.join('');
  }
  function hasOwn(o){ return !!o && Object.keys(o).some(function(k){ return o[k] != null && o[k] !== false; }); }
  function renderLimits(){
    if (!limitsLoaded || !rulesLoaded) { $('#list').innerHTML = '<div class="empty">Loading…</div>'; return; }
    var q = query.toLowerCase();
    var list = limits.slice().filter(function(c){ return !q || (c.name + ' ' + c.ref).toLowerCase().indexOf(q) >= 0; })
      .sort(function(a, b){ return (b.quik1 - a.quik1) || a.name.localeCompare(b.name); });
    var d = (rules && rules.defaults) || {};
    var head = '<div class="row def"><div><div class="who">Defaults for all clients</div><div class="meta">Apply unless a client has their own rules.</div></div><div></div>'
      + '<div class="rules">' + ruleChips(d, false) + '</div>'
      + (canEdit ? '<div class="acts"><button class="btn go" data-rule="*">Edit defaults</button></div>' : '<p class="why">Only a Ledger admin can change limits and rules.</p>') + '</div>';
    if (!list.length) { $('#list').innerHTML = head + '<div class="empty">No clients match.</div>'; return; }
    $('#list').innerHTML = head + list.map(function(c){
      var how = c.limitSet == null ? 'Earned limit' : 'Set by admin', R = rulesOf(c.clientId);
      var chips = '<span class="chip ' + (c.quik1 ? 'ok' : '') + '">' + (c.quik1 ? 'On Quik1' : 'Not on Quik1') + '</span><span class="chip">' + how + '</span>'
        + (c.locked ? '<span class="chip bad">' + (c.lockReason === 'arrears' ? 'In arrears: draw locked' : 'Payment due: draw locked') + '</span>' : '');
      return '<div class="row"><div><div class="who">' + esc(c.name) + '</div><div class="meta">' + esc(c.ref) + '</div></div><div></div>'
        + '<div class="lim"><div><b>' + money(c.limit) + '</b><span>Limit</span></div><div><b>' + money(c.outstanding) + '</b><span>Still out</span></div><div><b>' + money(c.available) + '</b><span>Can draw now</span></div></div>'
        + '<div class="chips">' + chips + '</div><div class="rules">' + ruleChips(R.effective || {}, hasOwn(R.own)) + '</div>'
        + (canEdit ? '<div class="acts"><button class="btn go" data-lim="' + esc(c.clientId) + '">Change limit</button><button class="btn" data-rule="' + esc(c.clientId) + '">Withdrawal rules</button></div>' : '') + '</div>';
    }).join('');
  }
  function loadRules(){
    api('quik1-rules').then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ rules = j || {}; if (j && j.canEdit) canEdit = true; rulesLoaded = true; if (section === 'limits') render(); })
      .catch(function(){ rules = {defaults:{}, clients:[]}; rulesLoaded = true; if (section === 'limits') render(); });
  }
  function editRules(id){
    var all = id === '*', c = all ? null : limits.find(function(x){ return x.clientId === id; });
    if (!all && !c) return;
    var d = (rules && rules.defaults) || {}, own = all ? d : (rulesOf(id).own || {});
    function ph(v, fallback){ return all ? fallback : (v != null && v !== '' ? 'Default: ' + v : 'Default: none'); }
    closePop();
    var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = '<form class="box" novalidate><h2>' + (all ? 'Default withdrawal rules' : 'Withdrawal rules') + '</h2>'
      + '<p>' + (all ? 'For every client without their own rules.' : '<b>' + esc(c.name) + '</b> · leave a box empty to use the default.') + '</p>'
      + '<label class="tick"><input type="checkbox" id="rpause"' + (own.paused ? ' checked' : '') + '> Pause withdrawals' + (all ? ' for everyone' : '') + '</label>'
      + '<label class="field">Reason the client sees<input id="rwhy" maxlength="200" autocomplete="off" style="font-size:15px;font-weight:500" value="' + esc(own.pause_reason || '') + '" placeholder="e.g. Account under review"></label>'
      + '<div class="grid2"><label class="field">Largest request (R)<input id="rmax" inputmode="decimal" autocomplete="off" value="' + esc(own.max_request == null ? '' : own.max_request) + '" placeholder="' + esc(ph(d.max_request == null ? null : 'R' + d.max_request, 'No limit')) + '"></label>'
      + '<label class="field">Smallest request (R)<input id="rmin" inputmode="decimal" autocomplete="off" value="' + esc(own.min_request == null ? '' : own.min_request) + '" placeholder="' + esc(ph(d.min_request == null ? null : 'R' + d.min_request, 'None')) + '"></label></div>'
      + '<label class="field">Days between requests<input id="rdays" inputmode="numeric" autocomplete="off" value="' + esc(own.min_days_between == null ? '' : own.min_days_between) + '" placeholder="' + esc(ph(d.min_days_between ? d.min_days_between + ' days' : null, '0 (no wait)')) + '"></label>'
      + '<p class="meta">Days are counted from the client’s last request that was not declined. The credit limit still caps every request.</p>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button type="submit" class="btn go" id="pgo">Save</button>' + (all ? '' : '<button type="button" class="btn" id="pclr">Use defaults</button>') + '<button type="button" class="btn" id="px">Cancel</button></div></form>';
    document.body.append(w);
    $('#px').onclick = closePop;
    w.addEventListener('click', function(e){ if (e.target === w) closePop(); });
    function save(body){
      var b = $('#pgo'); b.disabled = true; b.textContent = 'Saving…';
      api('quik1-rules', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({clientId: all ? null : id, rules: body})})
        .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
        .then(function(){ closePop(); toast(all ? 'Default rules saved.' : 'Rules saved for ' + c.name + '.'); loadRules(); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = 'Save'; });
    }
    if ($('#pclr')) $('#pclr').onclick = function(){ save({}); };
    w.querySelector('form').addEventListener('submit', function(e){ e.preventDefault();
      var paused = $('#rpause').checked, why = $('#rwhy').value.trim();
      if (paused && !why) { $('#perr').textContent = 'Give the client a reason for the pause.'; return; }
      save({paused: paused ? true : (all ? false : null), pause_reason: paused ? why : null, max_request: $('#rmax').value.trim(), min_request: $('#rmin').value.trim(), min_days_between: $('#rdays').value.trim()});
    });
  }
  // ---- Access: invites, revoke, devices, temp PIN (existing staff routes) ----
  var ACCESS = {active:['ok','On Quik1'], invited:['warn','Invite sent'], locked:['bad','Locked'], none:['','Not on Quik1']};
  function loadAccess(){
    api('quik1-clients').then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ access = (j && j.clients) || []; canPin = !!(j && j.canSetPin); accessLoaded = true; if (section === 'access' || section === 'overview') render(); })
      .catch(function(e){ if (section === 'access') $('#list').innerHTML = e && e.signin ? '<div class="msg">Sign in to the Ledger first. <a href="/">Open the Ledger</a></div>' : '<div class="msg">Clients did not load. Try again.</div>'; });
  }
  function renderAccess(){
    if (!accessLoaded) { $('#list').innerHTML = '<div class="empty">Loading…</div>'; return; }
    var q = query.toLowerCase(), order = {active:0, invited:1, locked:2, none:3};
    var list = access.filter(function(c){ return !q || (c.name + ' ' + c.ref).toLowerCase().indexOf(q) >= 0; })
      .sort(function(a, b){ return (order[a.quik1] - order[b.quik1]) || a.name.localeCompare(b.name); });
    if (!list.length) { $('#list').innerHTML = '<div class="empty">No clients match.</div>'; return; }
    $('#list').innerHTML = list.map(function(c){
      var st = ACCESS[c.quik1] || ACCESS.none, id = esc(c.id), on = c.quik1 === 'active', inv = c.quik1 === 'invited';
      return '<div class="row"><div><div class="who">' + esc(c.name) + '</div><div class="meta">' + esc(c.ref) + '</div></div><div></div>'
        + '<div class="chips"><span class="chip ' + st[0] + '">' + st[1] + '</span></div>'
        + '<div class="acts">' + phoneInfo(c, on)
        + (!on && canPin ? '<button class="btn go" data-act="' + id + '"' + (c.hasId ? '' : ' disabled') + '>Activate</button>' : '')
        + '<button class="btn" data-inv="' + id + '">' + (on || inv || c.quik1 === 'locked' ? 'New invite link' : 'Send invite') + '</button>'
        + (on || inv ? '<button class="btn no" data-rev="' + id + '">Revoke access</button>' : '')
        + (on ? '<button class="btn" data-dev="' + id + '">Reset phones</button>' : '')
        + (canPin && (on || c.quik1 === 'locked') ? '<button class="btn" data-pin="' + id + '">Set PIN</button>' : '')
        + (canPin && on ? '<button class="btn" data-num="' + id + '">' + (c.phone ? 'Change number' : 'Add number') + '</button>' : '') + '</div></div>';
    }).join('');
  }
  // Number and phone lines. They sit inside .acts because that block is what the Ledger folder pop-up shows.
  function phoneInfo(c, on){
    var dev = !on ? '' : c.linked ? 'Linked'
      : c.linkUntil ? 'Active, no phone linked yet. The client signs in by ' + esc(when(c.linkUntil)) + '.'
      : 'Active, no phone linked. Tap Reset phones to allow one for 24 hours.';
    return '<dl class="pinfo"><div><dt>Number</dt><dd>' + (c.phone ? esc(c.phone) : 'None on file') + (on && c.activatedAt ? '<small>Activated by staff ' + esc(day(c.activatedAt)) + '</small>' : '') + '</dd></div>'
      + (dev ? '<div><dt>Phone</dt><dd>' + dev + '</dd></div>' : '')
      + (on && c.ownPinRequired ? '<div><dt>PIN</dt><dd>Set by staff. The client chooses their own before the first withdrawal.</dd></div>' : '')
      + (!on && !c.hasId ? '<div><dt>ID number</dt><dd>Missing. Add it to the client file before you activate.</dd></div>' : '') + '</dl>';
  }
  function twoNumbers(){ return '<div class="grid2"><label class="field">Cellphone<input id="pnum" type="tel" inputmode="tel" autocomplete="off" maxlength="16" placeholder="082 123 4567"></label><label class="field">Type it again<input id="pnum2" type="tel" inputmode="tel" autocomplete="off" maxlength="16"></label></div>'; }
  // Activate and Change number share one form. A number that differs from the file needs a second tap.
  function numberForm(id, activate){
    var c = client(id), replace = false, label = activate ? 'Activate' : 'Save number';
    shell('<form class="box" style="padding:0;border:0;box-shadow:none;background:none" novalidate><h2>' + (activate ? 'Activate Quik1' : 'Change number') + '</h2><p><b>' + esc(c.name) + '</b>' + (c.phone ? ' · on file ' + esc(c.phone) : '') + '</p>'
      + '<p class="meta">' + (activate ? 'No code goes to the client, so check the number. Tell the client the PIN yourself; they sign in with their ID number.' : 'No code goes to the client, so check the number. Their PIN and linked phone stay the same.') + '</p>' + twoNumbers()
      + (activate ? '<div class="grid2"><label class="field">First PIN<input id="ppin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label><label class="field">PIN again<input id="ppin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6"></label></div>' : '')
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button type="submit" class="btn go" id="pgo">' + label + '</button><button type="button" class="btn" id="px">Cancel</button></div></form>');
    var b = $('#pgo'); $('#pnum').focus();
    ['#pnum', '#pnum2'].forEach(function(k){ $(k).addEventListener('input', function(){ if (replace) { replace = false; b.textContent = label; $('#perr').textContent = ''; } }); });
    document.querySelector('#pop form').addEventListener('submit', function(e){ e.preventDefault(); b.disabled = true; $('#perr').textContent = '';
      var body = {clientId: id, phone: $('#pnum').value, phoneConfirm: $('#pnum2').value};
      if (activate) { body.pin = $('#ppin').value; body.pinConfirm = $('#ppin2').value; body.replace = replace; }
      api(activate ? 'quik1-activate' : 'quik1-activate/number', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body)})
        .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){
          if (!r.ok) { $('#perr').textContent = j.error || 'That did not work.'; b.disabled = false; if (j.code === 'number_differs') { replace = true; b.textContent = 'Replace and activate'; } return; }
          closePop(); toast(activate ? c.name + ' is active on Quik1.' : 'Number changed for ' + c.name + '.'); loadAccess(); }); })
        .catch(function(){ $('#perr').textContent = 'Could not reach the Ledger. Try again.'; b.disabled = false; }); });
  }
  function client(id){ return access.find(function(x){ return x.id === id; }) || {id:id, name:'this client', ref:''}; }
  function post(path, body){
    return api(path, {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body || {})})
      .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); });
  }
  function shell(html){ closePop(); var w = document.createElement('div'); w.id = 'pop'; w.className = 'pop'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = '<div class="box">' + html + '</div>'; document.body.append(w);
    w.addEventListener('click', function(e){ if (e.target === w) closePop(); }); var x = $('#px'); if (x) x.onclick = closePop; return w; }
  function invite(id){
    var c = client(id);
    shell('<h2>Quik1 invite</h2><p><b>' + esc(c.name) + '</b></p><p class="meta">A new link replaces any open one and stops the old PIN until the client opens it and sets a new PIN.</p>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn go" id="pgo">Create link</button><button class="btn" id="px">Cancel</button></div>');
    $('#pgo').onclick = function(){ var b = $('#pgo'); b.disabled = true; b.textContent = 'Creating…';
      post('quik1-invites', {clientId: id}).then(function(j){
        shell('<h2>Invite link ready</h2><p><b>' + esc(c.name) + '</b> · open until ' + esc(when(j.expiresAt)) + '</p>'
          + '<div class="linkbox"><input id="plink" readonly value="' + esc(j.link) + '"><button class="btn go" id="pcopy">Copy</button></div>'
          + '<p class="meta">Send it to the client yourself (WhatsApp or SMS). Anyone with this link can set the PIN, so send it only to the client’s own number.</p><div class="acts"><button class="btn" id="px">Done</button></div>');
        $('#pcopy').onclick = function(){ var i = $('#plink'); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(function(){ toast('Link copied.'); }, function(){ document.execCommand('copy'); toast('Link copied.'); }); };
        loadAccess();
      }).catch(function(e){ $('#perr').textContent = e.message; b.disabled = false; b.textContent = 'Create link'; }); };
  }
  function confirmAct(id, title, text, label, path, done){
    var c = client(id);
    shell('<h2>' + title + '</h2><p><b>' + esc(c.name) + '</b> · ' + esc(c.ref) + '</p><p class="meta">' + text + '</p>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn no" id="pgo">' + label + '</button><button class="btn" id="px">Cancel</button></div>');
    $('#pgo').onclick = function(){ var b = $('#pgo'); b.disabled = true; b.textContent = 'Working…';
      post(path, {clientId: id}).then(function(j){ closePop(); toast(done(j, c)); loadAccess(); })
        .catch(function(e){ $('#perr').textContent = e.message; b.disabled = false; b.textContent = label; }); };
  }
  function setPin(id){
    var c = client(id);
    shell('<form class="box" style="padding:0;border:0;box-shadow:none;background:none" novalidate><h2>Set a Quik1 PIN</h2><p><b>' + esc(c.name) + '</b></p>'
      + '<p class="meta">Only when the client is with you or on a verified call. Tell them the PIN yourself; they can change it in the app.</p>'
      + '<div class="grid2"><label class="field">PIN<input id="ppin" type="password" inputmode="numeric" autocomplete="off" maxlength="6"></label><label class="field">Again<input id="ppin2" type="password" inputmode="numeric" autocomplete="off" maxlength="6"></label></div>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button type="submit" class="btn go" id="pgo">Set PIN</button><button type="button" class="btn" id="px">Cancel</button></div></form>');
    $('#ppin').focus();
    document.querySelector('#pop form').addEventListener('submit', function(e){ e.preventDefault(); var b = $('#pgo'); b.disabled = true;
      post('quik1-temp-pin', {clientId: id, pin: $('#ppin').value, pinConfirm: $('#ppin2').value}).then(function(){ closePop(); toast('PIN set for ' + c.name + '.'); loadAccess(); })
        .catch(function(e2){ $('#perr').textContent = e2.message; b.disabled = false; }); });
  }
  // ---- Portal: who may use the client dashboard on the EcoLoans website ----
  var portal = [], portalLoaded = false, canPortal = false;
  var PSTATE = {on:['ok','On'], waiting:['warn','Waiting to sign in'], locked:['bad','Locked'], off:['','Off']};
  function loadPortal(){
    return api('portal-clients').then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ portal = (j && j.clients) || []; canPortal = !!(j && j.canEdit); portalLoaded = true; if (section === 'portal') render(); else chrome(); })
      .catch(function(e){ if (section === 'portal' && !portalLoaded) $('#list').innerHTML = e && e.signin ? '<div class="msg">Sign in to the Ledger first. <a href="/">Open the Ledger</a></div>' : '<div class="msg">Portal access did not load. Try again.</div>'; });
  }
  function pclient(id){ return portal.find(function(x){ return x.id === id; }) || {id:id, name:'this client', ref:''}; }
  function line(k, v, small){ return '<div><dt>' + k + '</dt><dd>' + v + (small ? '<small>' + small + '</small>' : '') + '</dd></div>'; }
  function renderPortal(){
    if (!portalLoaded) { $('#list').innerHTML = '<div class="empty">Loading…</div>'; return; }
    var q = query.toLowerCase(), order = {locked:1, waiting:2, on:3, off:4};
    var list = portal.filter(function(c){ return !q || (c.name + ' ' + c.ref).toLowerCase().indexOf(q) >= 0; })
      .sort(function(a, b){ return (b.helpAskedAt ? 1 : 0) - (a.helpAskedAt ? 1 : 0) || order[a.state] - order[b.state] || a.name.localeCompare(b.name); });
    if (!list.length) { $('#list').innerHTML = '<div class="empty">No clients match.</div>'; return; }
    $('#list').innerHTML = list.map(function(c){
      var st = PSTATE[c.state], id = esc(c.id), on = c.state !== 'off', miss = [!c.hasId && 'ID number', !c.phone && 'cellphone number'].filter(Boolean).join(' and ');
      // The hidden marker is what the Ledger looks for to draw these rows as folders.
      return '<div class="row"><i hidden data-rev></i><div><div class="who">' + esc(c.name) + '</div><div class="meta">' + esc(c.ref) + '</div></div><div></div>'
        + '<div class="chips">' + (c.helpAskedAt ? '<span class="chip warn">Needs PIN help</span>' : '') + '<span class="chip ' + st[0] + '">' + st[1] + '</span>' + (c.signedIn ? '<span class="chip ok">Signed in now</span>' : '') + '</div>'
        + '<div class="acts"><dl class="pinfo">'
        + (c.helpAskedAt ? line('PIN help', 'Asked ' + esc(when(c.helpAskedAt)), 'Call the number on file to check it is the client before you set a new PIN.') : '')
        + line('Number', c.phone ? esc(c.phone) : 'None on file') + line('ID number', c.hasId ? 'On file' : 'Missing')
        + (on ? line('Last in', c.lastSignIn ? esc(when(c.lastSignIn)) : 'Not yet', c.lastSignIn ? '' : 'Waiting for the first sign-in.') : '')
        + line('Quik1', c.onQuik1 ? 'On, same PIN' : 'Off')
        + (on && c.mustChoosePin ? line('PIN', 'Set by staff', 'The client chooses their own at the first sign-in.') : '')
        + (c.changedAt ? line('Changed', esc(when(c.changedAt)), c.changedBy ? 'by ' + esc(c.changedBy) : '') : '')
        + (!on && miss ? line('To do', 'Add the ' + miss + ' to the client file first.') : '') + '</dl>'
        + (canPortal && !on ? '<button class="btn go" data-pton="' + id + '"' + (miss ? ' disabled' : '') + '>Turn on</button>' : '')
        + (canPortal && on ? '<button class="btn" data-ptpin="' + id + '">New PIN</button>' : '')
        + (c.signedIn ? '<button class="btn" data-ptout="' + id + '">Sign out</button>' : '')
        + '<button class="btn" data-pthis="' + id + '">History</button>'
        + (canPortal && on ? '<button class="btn no" data-ptoff="' + id + '">Turn off</button>' : '') + '</div></div>';
    }).join('');
  }
  // One pop-up for every portal change. It asks for a PIN only when a first PIN is needed.
  function portalAct(id, o){
    var c = pclient(id);
    shell('<form class="box" style="padding:0;border:0;box-shadow:none;background:none" novalidate><h2>' + o.title + '</h2><p><b>' + esc(c.name) + '</b> · ' + esc(c.ref) + '</p><p class="meta">' + o.text + '</p>'
      + (o.pin ? '<div class="grid2"><label class="field">First PIN (4 digits)<input id="ppin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="4"></label><label class="field">PIN again<input id="ppin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="4"></label></div>' : '')
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button type="submit" class="btn ' + (o.stop ? 'no' : 'go') + '" id="pgo">' + o.label + '</button><button type="button" class="btn" id="px">Cancel</button></div></form>');
    if (o.pin) $('#ppin').focus();
    document.querySelector('#pop form').addEventListener('submit', function(e){ e.preventDefault(); var b = $('#pgo'); b.disabled = true; b.textContent = 'Working…'; $('#perr').textContent = '';
      var body = {clientId: id, action: o.action}; if (o.pin) { body.pin = $('#ppin').value; body.pinConfirm = $('#ppin2').value; }
      post('portal-access', body).then(function(){ closePop(); toast(o.done + ' ' + c.name + '.'); loadPortal(); })
        .catch(function(x){ $('#perr').textContent = x.message; b.disabled = false; b.textContent = o.label; }); });
  }
  function portalOn(id){ var c = pclient(id);
    portalAct(id, {action:'on', label:'Turn on', done:'Portal is on for', title:'Turn on the portal', pin:!c.hasPin, text: c.hasPin
      ? 'They sign in on the EcoLoans website with their ID number and their current Quik1 PIN, then a code sent to ' + esc(c.phone) + '.'
      : 'Tell the client this first PIN yourself. They choose their own at the first sign-in. Quik1 stays off.'}); }
  function portalPin(id){ var c = pclient(id);
    portalAct(id, {action:'pin', pin:true, label:'Set new PIN', done:'New PIN set for', title:'Set a new first PIN', text:'Only after you have checked it is the client, in person or by calling the number on file. ' + (c.onQuik1 ? 'It changes their Quik1 PIN too and signs them out of both.' : 'It signs them out of the website.')}); }
  function portalHist(id){ var c = pclient(id);
    shell('<h2>Portal history</h2><p><b>' + esc(c.name) + '</b> · ' + esc(c.ref) + '</p><div id="phist" style="max-height:50vh;overflow:auto"><p class="meta">Loading…</p></div><div class="acts"><button class="btn" id="px">Close</button></div>');
    api('portal-clients/' + encodeURIComponent(id)).then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ var h = $('#phist'); if (!h) return; h.innerHTML = j.history.length ? '<div class="evs">' + j.history.map(function(x){ return '<div class="ev"><div class="t">' + esc(x.what) + '</div><div class="w">' + esc(when(x.at)) + '</div><div class="c">' + esc(x.by) + '</div></div>'; }).join('') + '</div>' : '<p class="meta">Nothing yet.</p>'; })
      .catch(function(){ var h = $('#phist'); if (h) h.innerHTML = '<p class="meta">History did not load. Try again.</p>'; }); }
  // ---- Activity ----
  var EVT = {'QUIK1 DEVICE RESET':'Phones reset'};
  function label(t){ t = String(t || ''); return EVT[t] || t.replace(/^QUIK1\\s*/, '').replace(/^borrower_/, '').replace(/_/g, ' ').toLowerCase().replace(/^./, function(x){ return x.toUpperCase(); }); }
  function loadEvents(){
    api('quik1-activity').then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ events = (j && j.entries) || []; eventsLoaded = true; if (section === 'activity' || section === 'overview') render(); })
      .catch(function(){ eventsLoaded = true; events = []; if (section === 'activity') $('#list').innerHTML = '<div class="msg">Activity did not load. Try again.</div>'; });
  }
  function evHtml(list){
    return '<div class="evs">' + list.map(function(e){
      return '<div class="ev"><div class="t">' + esc(label(e.type)) + (e.ref && e.ref !== '—' ? ' · ' + esc(e.ref) : '') + (Number(e.amount) ? ' · ' + money(e.amount) : '') + '</div><div class="w">' + esc(when(e.at)) + '</div>'
        + '<div class="c">' + esc(String(e.comment || '').replace(/\\s*\\[client [^\\]]*\\]/g, '')) + (e.by ? ' — ' + esc(e.by) : '') + '</div></div>';
    }).join('') + '</div>';
  }
  function renderActivity(){
    if (!eventsLoaded) { $('#list').innerHTML = '<div class="empty">Loading…</div>'; return; }
    var q = query.toLowerCase();
    var list = events.filter(function(e){ return !q || [e.type, e.ref, e.customer, e.comment, e.by].join(' ').toLowerCase().indexOf(q) >= 0; });
    $('#list').innerHTML = list.length ? evHtml(list.slice(0, 200)) : '<div class="empty">No Quik1 activity' + (q ? ' matches' : ' yet') + '.</div>';
    $('#list').firstChild && ($('#list').style.display = 'block');
  }
  // ---- Overview ----
  function counts(){
    var waiting = rows.filter(function(r){ return isWaiting(r.status); });
    var pay = rows.filter(function(r){ return r.loan && r.loan.status === 'awaiting_payout'; });
    return {waiting: waiting.length, pay: pay.length, ready: pay.filter(function(r){ return r.contract && r.contract.signed; }).length,
      unsigned: pay.filter(function(r){ return !(r.contract && r.contract.signed); }).length,
      hold: rows.filter(function(r){ return !!r.holdUntil; }).length,
      on: access.filter(function(c){ return c.quik1 === 'active'; }).length, invited: access.filter(function(c){ return c.quik1 === 'invited'; }).length};
  }
  function renderOverview(){
    var k = counts();
    var stat = function(cls, n, t, go){ return '<button class="stat ' + cls + '" data-s="' + go + '"><b>' + n + '</b><span>' + t + '</span></button>'; };
    var html = '<div class="stats">' + stat(k.waiting ? 'hot' : '', k.waiting, 'Withdrawals waiting', 'withdrawals')
      + stat(k.ready ? 'hot' : '', k.ready, 'Signed, ready to pay out', 'payout')
      + stat(k.unsigned ? 'warn' : '', k.unsigned, 'Waiting for a signature', 'payout')
      + stat(k.hold ? 'bad' : '', k.hold, 'On a 24h hold', 'withdrawals')
      + stat('', accessLoaded ? k.on : '…', 'Clients on Quik1', 'access')
      + stat('', accessLoaded ? k.invited : '…', 'Invites open', 'access') + '</div>';
    var need = rows.filter(function(r){ return isWaiting(r.status); }).slice(0, 3);
    html += '<h3 class="sec">Needs you now</h3>' + (need.length ? '<div class="list">' + need.map(card).join('') + '</div>' : '<div class="empty">Nothing waiting. New requests show here within seconds.</div>');
    html += '<h3 class="sec">Latest activity</h3>' + (!eventsLoaded ? '<div class="empty">Loading…</div>' : events.length ? evHtml(events.slice(0, 6)) : '<div class="empty">No Quik1 activity yet.</div>');
    $('#list').style.display = 'block'; $('#list').innerHTML = html;
  }
  var TITLES = {overview:['Quik1','Everything for the Quik1 app in one place.'], access:['Access','Who can sign in to Quik1: activate a number, invites, phones and PINs.'],
    portal:['Portal','Who can sign in to the client dashboard on the EcoLoans website.'],
    withdrawals:['Withdrawals','Requests from the Quik1 app. Approve only once a NuPay mandate covers the amount.'], payout:['To pay out','Approved withdrawals. Pay at FNB only after the client signs.'],
    limits:['Limits & rules','What each client may draw, and the withdrawal rules that apply.'], activity:['Activity','Every Quik1 event, newest first.']};
  function chrome(){
    document.querySelectorAll('.menu button').forEach(function(b){ if (b.dataset.s === section) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    var t = TITLES[section]; $('#ttl').textContent = t[0]; $('#sub').textContent = t[1];
    $('#wdtabs').hidden = section !== 'withdrawals';
    var searchable = section === 'access' || section === 'portal' || section === 'limits' || section === 'activity';
    var tools = $('#tools');
    if (searchable && !$('#q')) { tools.innerHTML = '<input id="q" class="search" type="search" placeholder="Search by name or ref" autocomplete="off">'; $('#q').value = query; $('#q').addEventListener('input', function(){ query = this.value; render(); }); }
    if (!searchable) tools.innerHTML = '';
    var k = counts(), nw = $('#n-wd'), np = $('#n-po');
    var npt = $('#n-pt'), hp = portal.filter(function(c){ return c.helpAskedAt; }).length; npt.hidden = !hp; npt.textContent = hp;
    nw.hidden = !k.waiting; nw.textContent = k.waiting; np.hidden = !k.ready; np.textContent = k.ready;
    $('#list').style.display = '';
  }
  function go(s){ if (s === section) return; section = s; query = ''; var q = $('#q'); if (q) q.remove(); history.replaceState(null, '', '#' + s); window.scrollTo(0, 0); ensure(); render(); }
  function ensure(){
    if ((section === 'limits') && !limitsLoaded) loadLimits();
    if (section === 'limits' && !rulesLoaded) loadRules();
    if ((section === 'access' || section === 'overview') && !accessLoaded) loadAccess();
    if (!portalLoaded) loadPortal();
    if ((section === 'activity' || section === 'overview') && !eventsLoaded) loadEvents();
  }
  function loadLimits(){
    api('quik1-limits').then(function(r){ if (!r.ok) throw new Error('load'); return r.json(); })
      .then(function(j){ limits = (j && j.clients) || []; canEdit = !!(j && j.canEdit); limitsLoaded = true; if (section === 'limits' || section === 'overview') render(); })
      .catch(function(e){ if (section === 'limits') $('#list').innerHTML = e && e.signin ? '<div class="msg">Sign in to the Ledger first. <a href="/">Open the Ledger</a></div>' : '<div class="msg">Client limits did not load. Try again.</div>'; });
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
        .then(function(){ closePop(); toast('Limit saved.'); loadLimits(); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = 'Save'; });
    }
    $('#pclr').onclick = function(){ save(''); };
    w.querySelector('form').addEventListener('submit', function(e){ e.preventDefault(); save(input.value.trim()); });
  }
  function render(){
    chrome();
    if (section === 'overview') return renderOverview();
    if (section === 'access') return renderAccess();
    if (section === 'portal') return renderPortal();
    if (section === 'limits') return renderLimits();
    if (section === 'activity') return renderActivity();
    document.querySelectorAll('.tabs button').forEach(function(b){
      var n = b.dataset.f === 'all' ? rows.length : rows.filter(function(r){ return b.dataset.f === 'waiting' ? isWaiting(r.status) : r.status === b.dataset.f; }).length;
      b.textContent = b.dataset.f.charAt(0).toUpperCase() + b.dataset.f.slice(1) + ' (' + n + ')';
      b.setAttribute('aria-pressed', String(b.dataset.f === filter));
    });
    var list = section === 'payout' ? rows.filter(function(r){ return r.loan && r.loan.status === 'awaiting_payout'; }) : shown();
    if (!list.length) { $('#list').innerHTML = '<div class="empty">' + (section === 'payout' ? 'Nothing to pay out. Approved withdrawals land here until you mark them paid.' : 'No ' + (filter === 'all' ? '' : filter + ' ') + 'withdrawals.') + '</div>'; return; }
    $('#list').innerHTML = list.map(card).join('');
  }
  function stName(r){ return r.cancelled ? 'Cancelled before payout' : isWaiting(r.status) ? 'Waiting' : r.status.charAt(0).toUpperCase() + r.status.slice(1); }
  function full(r){
      var m = r.mandate;
      var mandate = m ? '<span class="chip ok">Mandate ' + esc(m.mandateId) + (m.loanRef ? ' · ' + esc(m.loanRef) : '') + '</span>' : '<span class="chip warn">No NuPay mandate</span>';
      var p = r.payout, payReady = !!(p && p.verified && !p.pending);
      var pay = !p ? '<span class="chip bad">No payout account</span>'
        : p.pending ? '<span class="chip warn">New account to check: ' + esc(p.pending.bank) + ' ···· ' + esc(p.pending.last4) + '</span>'
        : p.verified ? '<span class="chip ok">' + (p.recorded ? 'Paid to ' : 'Pays to ') + esc(p.bank) + ' ···· ' + esc(p.last4) + '</span>'
        : '<span class="chip bad">No payout account</span>';
      var hold = r.cancelled ? '' : r.holdUntil ? '<span class="chip bad">On hold until ' + esc(when(r.holdUntil)) + '</span>' : r.holdLifted ? '<span class="chip">Hold lifted</span>' : '';
      var st = hold + '<span class="chip st-' + esc(r.status) + '">' + esc(stName(r)) + '</span>';
      var why = !m ? 'Load a NuPay mandate for this client before approving.'
        : p && p.pending ? 'The client changed their payout account. Check it before approving.'
        : !payReady ? 'The client has not added the account we pay into.' : '';
      var acts = isWaiting(r.status)
        ? '<div class="acts"><button class="btn go" data-ok="' + esc(r.id) + '"' + (m && payReady ? '' : ' disabled') + '>Approve</button><button class="btn no" data-no="' + esc(r.id) + '">Decline</button>'
          + (p && p.pending ? '<button class="btn" data-chk="' + esc(p.pending.id) + '" data-name="' + esc(r.name) + '">Check new account</button>' : '') + '</div>'
          + (why ? '<p class="why">' + esc(why) + '</p>' : '')
        : r.loan ? loanActs(r)
        : (r.cancelled && r.cancelled.contractRef ? '<div class="acts"><button class="btn" data-ct="' + esc(r.cancelled.loanId) + '">View contract</button></div>' : '')
          + (r.note ? '<p class="meta" style="grid-column:1/-1;margin:0">Reason: ' + esc(r.note) + '</p>' : '')
          + (r.holdUntil ? '<div class="acts">' + (canLift ? '<button class="btn" data-lift="' + esc(r.id) + '">Lift 24h hold</button>' : '') + '</div><p class="why">No new requests from this client until ' + esc(when(r.holdUntil)) + (canLift ? '. Lift the hold to allow one now.' : '. A Ledger admin can lift it.') + '</p>' : '');
      var lc = !r.loan ? '' : '<span class="chip">From Quik1 · ' + esc(r.loan.ref) + '</span>'
        + (r.loan.status === 'awaiting_payout' ? '<span class="chip warn">Awaiting payout</span>' : r.loan.status === 'issued' ? '<span class="chip ok">Paid out</span>' : '<span class="chip">' + esc(r.loan.status) + '</span>')
        + (r.contract ? (r.contract.signed ? '<span class="chip ok">Contract ' + esc(r.contract.ref) + ' signed ' + esc(day(r.contract.signedAt)) + '</span>' : '<span class="chip warn">Contract ' + esc(r.contract.ref) + ' not signed yet</span>') : '');
      return '<div><div class="who">' + esc(r.name) + '</div><div class="meta">' + esc(r.ref) + ' · ' + esc(r.purpose || 'No purpose') + ' · ' + esc(day(r.at)) + '</div></div>'
        + '<div class="amt">' + money(r.amount) + '</div><div class="chips">' + st + (r.loan ? lc : r.cancelled ? '<span class="chip">' + esc(r.cancelled.loanRef) + ' archived</span>' : mandate + pay) + '</div>' + acts;
  }
  // Short card on the list; tap it for everything (all checks, notes and buttons) in a popup.
  function card(r){
    var L = r.loan, C = r.contract, chip;
    if (L) chip = L.status === 'awaiting_payout' ? (C && C.signed ? '<span class="chip warn">Awaiting payout</span>' : '<span class="chip warn">Not signed yet</span>')
      : L.status === 'issued' ? '<span class="chip ok">Paid out</span>' : '<span class="chip">' + esc(L.status) + '</span>';
    else chip = (r.holdUntil ? '<span class="chip bad">On hold</span>' : '') + '<span class="chip st-' + esc(r.status) + '">' + esc(stName(r)) + '</span>'
      + (isWaiting(r.status) && !(r.mandate && r.payout && r.payout.verified && !r.payout.pending) ? '<span class="chip bad">Needs a check</span>' : '');
    return '<button type="button" class="row mini" data-open="' + esc(r.id) + '" aria-haspopup="dialog"><div><div class="who">' + esc(r.name) + '</div><div class="meta">' + esc(day(r.at)) + (L ? ' · ' + esc(L.ref) : '') + '</div></div>'
      + '<div class="amt">' + money(r.amount) + '</div><div class="chips">' + chip + '<span class="more">Open ›</span></div></button>';
  }
  function openCard(id){
    var r = rows.find(function(x){ return String(x.id) === String(id); }); if (!r) return;
    shell('<div class="full">' + full(r) + '</div><div class="acts"><button type="button" class="btn" id="px">Close</button></div>');
  }
  function loanActs(r){
    var L = r.loan, C = r.contract, waiting = L.status === 'awaiting_payout', signed = !!(C && C.signed);
    var why = waiting && L.stale ? 'Do not pay this out. The repayment date, ' + esc(day(L.due)) + ', has passed. ' + (canLift ? 'Cancel it and ask the client for a new request.' : 'Ask a Ledger admin to cancel it.')
      : waiting && !signed ? 'Pay out only after the client signs the contract in Quik1.'
      : waiting ? 'Signed. Pay ' + money(r.amount) + ' at FNB, then mark it paid out. Repays ' + money(L.total) + ' on ' + esc(day(L.due)) + '.' : '';
    return '<div class="acts">' + (waiting ? '<button class="btn go" data-paid="' + esc(L.id) + '"' + (signed && !L.stale ? '' : ' disabled') + '>Mark paid out</button>' : '')
      + (C ? '<button class="btn" data-ct="' + esc(L.id) + '">View contract</button>' : '')
      + (waiting && canLift ? '<button class="btn no" data-cxl="' + esc(L.id) + '">Cancel payout</button>' : '') + '</div>'
      + (why ? '<p class="why' + (waiting && L.stale ? ' stop' : '') + '">' + why + '</p>' : '');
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
  function mandateNote(L){
    if (!L.mandateId) return '';
    return L.mandateAlsoFor && L.mandateAlsoFor.length
      ? 'Leave NuPay mandate <b>' + esc(L.mandateId) + '</b> running. It also collects <b>' + esc(L.mandateAlsoFor.join(', ')) + '</b>.'
      : 'This does not change NuPay. No other open loan uses mandate <b>' + esc(L.mandateId) + '</b>, so check it in NuPay and cancel it there too.';
  }
  function cancelPayout(loanId){
    var r = rows.find(function(x){ return x.loan && x.loan.id === loanId; }); if (!r) return;
    var L = r.loan;
    shell('<h2>Cancel payout</h2><p><b>' + esc(r.name) + '</b> · ' + money(r.amount) + ' · ' + esc(L.ref) + '</p>'
      + '<p class="meta">Only if no money has left FNB. The loan is archived, the contract stays on record and the client is told they owe nothing on it.</p>'
      + (L.mandateId ? '<p class="note" style="font-size:13px">' + mandateNote(L) + '</p>' : '')
      + '<div class="quick"><button type="button" data-q="The repayment date passed before we paid out.">Date passed</button><button type="button" data-q="You asked us to cancel it.">Client asked</button><button type="button" data-q="This was a duplicate request.">Duplicate</button></div>'
      + '<textarea id="preason" maxlength="300" aria-label="Reason for the client" placeholder="Reason for the client"></textarea>'
      + '<label class="tick"><input type="checkbox" id="pown"> No money was paid at FNB for this loan</label>'
      + '<div class="err" id="perr" role="alert"></div><div class="acts"><button class="btn no" id="pgo">Cancel payout</button><button class="btn" id="px">Keep it</button></div>');
    if (L.stale) $('#preason').value = 'The repayment date passed before we paid out.';
    document.querySelectorAll('#pop [data-q]').forEach(function(q){ q.onclick = function(){ $('#preason').value = q.dataset.q; }; });
    $('#pgo').onclick = function(){
      var note = String($('#preason').value || '').trim();
      if (!note) { $('#perr').textContent = 'Give the client a reason.'; return; }
      if (!$('#pown').checked) { $('#perr').textContent = 'Check FNB first, then tick the box.'; return; }
      var b = $('#pgo'); b.disabled = true; b.textContent = 'Cancelling…';
      api('quik1-loans/' + encodeURIComponent(loanId) + '/cancel', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({reason: note})})
        .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(j){ if (!res.ok) throw new Error(j.error || 'That did not work.'); return j; }); })
        .then(function(j){
          shell('<h2>Payout cancelled</h2><p>' + esc(j.ref) + ' is archived and ' + esc(r.name) + ' has been told.</p>'
            + (j.mandateId ? '<p class="note" style="font-size:13px">' + mandateNote(j) + '</p>' : '') + '<div class="acts"><button class="btn" id="px">Done</button></div>');
          load(); })
        .catch(function(e){ $('#perr').textContent = e.message || 'That did not work.'; b.disabled = false; b.textContent = 'Cancel payout'; });
    };
  }
  // The contract opens inside Ledger on the Ecoloans letterhead. The words are exactly the ones signed.
  function paper(j){
    var body = String(j.body || '').split('\\n').map(function(t, i){
      if (!t) return '';
      if (i === 0) return '<h3>' + esc(t) + '</h3>';
      if (i === 1) return '<p class="cref">' + esc(t) + '</p>';
      return /^\\d+\\. /.test(t) ? '<h4>' + esc(t) + '</h4>' : '<p>' + esc(t) + '</p>';
    }).join('');
    var at = j.signedAt ? new Date(j.signedAt).toLocaleString('en-ZA', {timeZone:'Africa/Johannesburg', day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit'}) : '';
    var sign = !j.signed ? '<div class="sg no"><h4>Not signed yet</h4><p>This is the text the client sees in Quik1.</p></div>'
      : '<div class="sg"><h4>Signing record</h4><p>Signed electronically in Quik1 by <b>' + esc(j.signedBy || 'the client') + '</b> on ' + esc(at) + ', confirmed with PIN or Face ID.</p><p class="cref">Text fingerprint (SHA-256): ' + esc(j.sha256) + '</p></div>'
        + (j.intact === false ? '<div class="sg no"><h4>Check this contract</h4><p>The stored text no longer matches its fingerprint. Rely on the signed PDF.</p></div>' : '');
    return '<article class="paper"><header class="lh"><svg viewBox="0 0 1560 283" role="img" aria-label="Ecoloans"><path fill-rule="evenodd" d="${LOGO_PATH}"/></svg><div><b>Loan agreement</b>' + esc(j.ref) + '</div></header>'
      + '<div class="bd">' + body + sign + '</div><footer class="ft">${LENDER.name} · Reg ${LENDER.reg} · Registered credit provider ${LENDER.ncr}</footer></article>';
  }
  function viewContract(loanId){
    var from = rows.find(function(x){ return (x.loan && x.loan.id === loanId) || (x.cancelled && x.cancelled.loanId === loanId); });
    api('quik1-loans/' + encodeURIComponent(loanId) + '/contract')
      .then(function(res){ return res.json().then(function(j){ if (!res.ok) throw new Error(j.error || 'load'); return j; }); })
      .then(function(j){
        var w = shell('<div class="cbar"><h2>Contract ' + esc(j.ref) + '</h2>'
          + (j.url ? '<a class="btn" id="cdl" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none" href="' + esc(j.url + (j.url.indexOf('?') < 0 ? '?' : '&') + 'download=' + encodeURIComponent('Contract ' + j.ref + '.pdf')) + '">Download PDF</a>' : '')
          + '<button class="btn" id="px">' + (from ? 'Back' : 'Close') + '</button></div><div class="cscroll" tabindex="0">' + paper(j) + '</div>');
        w.querySelector('.box').classList.add('cbox'); w.setAttribute('aria-label', 'Contract ' + j.ref);
        if (from) $('#px').onclick = function(){ openCard(from.id); };
        w.querySelector('.cscroll').focus();
      })
      .catch(function(){ toast('Could not open the contract. Try again.'); });
  }
  function load(){
    api('quik1-withdrawals').then(function(r){
      if (!r.ok) throw new Error('load');
      return r.json();
    }).then(function(j){ rowsLoaded = true; rows = (j && j.withdrawals) || []; canLift = !!(j && j.canLift); render(); })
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
    var sb2 = e.target.closest('[data-s]'); if (sb2) { go(sb2.dataset.s); return; }
    var t = e.target.closest('[data-f]'); if (t) { filter = t.dataset.f; render(); return; }
    var ru = e.target.closest('[data-rule]'); if (ru) { if (!limitsLoaded) return; editRules(ru.dataset.rule); return; }
    var iv = e.target.closest('[data-inv]'); if (iv) { invite(iv.dataset.inv); return; }
    var pt = e.target.closest('[data-pton]'); if (pt && !pt.disabled) { portalOn(pt.dataset.pton); return; }
    pt = e.target.closest('[data-ptpin]'); if (pt) { portalPin(pt.dataset.ptpin); return; }
    pt = e.target.closest('[data-pthis]'); if (pt) { portalHist(pt.dataset.pthis); return; }
    pt = e.target.closest('[data-ptout]'); if (pt) { portalAct(pt.dataset.ptout, {action:'signout', label:'Sign out', done:'Signed out', title:'Sign out of the website', text:'Ends their website session now. They can sign in again with their PIN and a new code.'}); return; }
    pt = e.target.closest('[data-ptoff]'); if (pt) { portalAct(pt.dataset.ptoff, {action:'off', stop:true, label:'Turn off', done:'Portal is off for', title:'Turn off the portal', text:'They are signed out now and cannot sign in on the website until you turn it on again. Quik1 is not changed.'}); return; }
    var rv = e.target.closest('[data-rev]'); if (rv) { confirmAct(rv.dataset.rev, 'Revoke Quik1 access', 'Open invite links stop working and the current PIN stops at once. The client needs a new invite to come back.', 'Revoke access', 'quik1-invites/revoke-access', function(j, c){ return 'Access revoked for ' + c.name + '.'; }); return; }
    var dv = e.target.closest('[data-dev]'); if (dv) { confirmAct(dv.dataset.dev, 'Reset phones', 'Signs the client out on every phone and removes Face ID. The PIN stays the same; the next phone must be confirmed.', 'Reset phones', 'quik1-devices/reset', function(j, c){ return 'Phones reset for ' + c.name + '.'; }); return; }
    var av = e.target.closest('[data-act]'); if (av && !av.disabled) { numberForm(av.dataset.act, true); return; }
    var nu = e.target.closest('[data-num]'); if (nu) { numberForm(nu.dataset.num, false); return; }
    var pn = e.target.closest('[data-pin]'); if (pn) { setPin(pn.dataset.pin); return; }
    var lim = e.target.closest('[data-lim]'); if (lim) { editLimit(lim.dataset.lim); return; }
    var lf = e.target.closest('[data-lift]'); if (lf && !lf.disabled) { liftHold(lf.dataset.lift, lf); return; }
    var pd = e.target.closest('[data-paid]'); if (pd && !pd.disabled) { paidOut(pd.dataset.paid); return; }
    var cx = e.target.closest('[data-cxl]'); if (cx) { cancelPayout(cx.dataset.cxl); return; }
    var ct = e.target.closest('[data-ct]'); if (ct) { viewContract(ct.dataset.ct); return; }
    var ok = e.target.closest('[data-ok]'); if (ok && !ok.disabled) { ask(ok.dataset.ok, 'approved'); return; }
    var no = e.target.closest('[data-no]'); if (no) { ask(no.dataset.no, 'declined'); return; }
    var op = e.target.closest('[data-open]'); if (op) { openCard(op.dataset.open); }
  });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closePop(); });
  render(); ensure(); load();
  // Live list: every 5 seconds while the page is open, and at once on return. New requests announce themselves.
  var seen = null;
  var baseTitle = document.title;
  function announce(){
    if (!rowsLoaded) return;
    var waiting = rows.filter(function(r){ return isWaiting(r.status); });
    document.title = waiting.length ? '(' + waiting.length + ') ' + baseTitle : baseTitle;
    var ids = rows.map(function(r){ return r.id; });
    if (seen) {
      var fresh = rows.filter(function(r){ return seen.indexOf(r.id) < 0 && isWaiting(r.status); });
      fresh.forEach(function(r){ toast('New withdrawal: ' + r.name + ' \u00b7 ' + money(r.amount)); });
    }
    seen = ids;
  }
  var _load = load; load = function(){ _load(); if (section === 'activity' || section === 'overview') loadEvents(); };
  var _render = render; render = function(){ _render(); announce(); };
  setInterval(function(){ if (!document.hidden && !$('#pop')) load(); }, 5000);
  document.addEventListener('visibilitychange', function(){ if (!document.hidden && !$('#pop')) load(); });
})();
</script>
</body>
</html>
`;
export const QUIK1_HUB_PAGE = WITHDRAWALS_PAGE;
