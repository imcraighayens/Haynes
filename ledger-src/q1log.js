(function(){
  'use strict';
  // Quik1 access page: an Activity card beside Clients and Access that shows who did what
  // and when for the chosen client. Read-only: it reads the Ledger logbook (audit_log) with the
  // signed-in staff session and never writes anything.
  var SB_URL = 'https://rcektqecduuzqqmcsgat.supabase.co';
  var SB_KEY = 'sb_publishable_B5ZseGFYa_qdTkjmJfUWWA_Bbmmch93';
  var grid = document.querySelector('.grid'), detail = document.getElementById('detail'), list = document.getElementById('list');
  if (!grid || !detail || !list || document.getElementById('q1log')) return;
  var esc = function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  var st = document.createElement('style');
  st.textContent =
    '.wrap{max-width:1320px!important}' +
    '.grid.g3{grid-template-columns:minmax(0,1fr) minmax(0,1.15fr) minmax(0,1fr)}' +
    '@media (max-width:1180px){.grid.g3{grid-template-columns:minmax(0,1fr) minmax(0,1.15fr)}.grid.g3 #q1log{grid-column:1/-1}}' +
    '@media (max-width:760px){.grid.g3{grid-template-columns:minmax(0,1fr)}}' +
    '#q1log .lhead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px}#q1log .lhead h2{margin:0}' +
    '#q1log .lhead button{min-height:34px;padding:0 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}' +
    '#q1log ol{list-style:none;margin:0;padding:0;max-height:62vh;overflow:auto}' +
    '#q1log li{position:relative;padding:10px 4px 10px 18px;border-top:1px solid var(--line)}#q1log li:first-child{border-top:0}' +
    '#q1log li::before{content:"";position:absolute;left:3px;top:16px;width:7px;height:7px;border-radius:50%;background:var(--muted)}' +
    '#q1log li.cl::before{background:var(--accent)}#q1log li.warn::before{background:var(--warn)}' +
    '#q1log li b{display:block;font-size:14px;font-weight:600}' +
    '#q1log .meta{font-size:12.5px;color:var(--muted);margin-top:2px}' +
    '#q1log .who{display:inline-block;padding:0 7px;border-radius:999px;border:1px solid var(--line);font-size:11.5px;line-height:18px;margin-left:4px}' +
    '#q1log .who.cl{border-color:var(--accent);color:var(--accent)}' +
    '#q1log .why{font-size:12.5px;color:var(--muted);margin-top:3px}';
  document.head.appendChild(st);
  grid.classList.add('g3');
  var card = document.createElement('section');
  card.className = 'card'; card.id = 'q1log'; card.setAttribute('aria-label', 'Activity'); card.setAttribute('aria-live', 'polite');
  card.innerHTML = '<div class="lhead"><h2>Activity</h2></div><p class="empty">Choose a client to see who did what and when.</p>';
  grid.appendChild(card);

  var NAMES = {
    'borrower_temp_pin_set': 'Staff set a Quik1 PIN', 'QUIK1 DEVICE RESET': 'Staff reset the phone',
    'QUIK1 PIN RESET REQUESTED': 'Asked for a PIN reset', 'QUIK1 NEW PHONE': 'Signed in on a new phone',
    'QUIK1 WRONG PIN': 'Wrong PIN, 3 tries in a row', 'QUIK1 LOCKED': 'Quik1 locked after wrong PINs',
    'QUIK1 FACE ID ON': 'Turned on Face ID', 'QUIK1 DRAW REQUESTED': 'Asked for a draw',
    'CLIENT ADDED': 'Client added', 'CLIENT EDITED': 'Client details changed', 'DOCUMENT UPLOADED': 'Document uploaded'
  };
  var WARN = { 'QUIK1 PIN RESET REQUESTED': 1, 'QUIK1 WRONG PIN': 1, 'QUIK1 LOCKED': 1 };
  var label = function(t){ return NAMES[t] || String(t || 'Change').toLowerCase().replace(/(^|\s)\S/g, function(m){ return m.toUpperCase(); }); };
  var when = function(iso){ var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  // Internal ids are not for people: drop them from the note.
  var note = function(g){ var c = String(g.comment || ''); if (/^q1_borrower=/.test(c)) return ''; return c.replace(/\s*\[client [^\]]+\]\s*$/, '').trim(); };
  function token(){
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i); if (!/^sb-.+-auth-token$/.test(k)) continue;
        var v = JSON.parse(localStorage.getItem(k) || 'null'), s = v && (v.access_token ? v : v.currentSession);
        if (s && s.access_token) return s.access_token;
      }
    } catch (e) {}
    return '';
  }
  function chosen(){
    var b = list.querySelector('.row[aria-current="true"]'); if (!b) return null;
    return { name: ((b.querySelector('b') || {}).textContent || '').trim(), ref: ((b.querySelector('small') || {}).textContent || '').trim() };
  }
  var shown = '', seq = 0;
  function render(c, rows, err){
    var head = '<div class="lhead"><h2>Activity' + (c ? ' \u00b7 ' + esc(c.name) : '') + '</h2>' + (c ? '<button type="button" data-logrefresh>Refresh</button>' : '') + '</div>';
    if (!c) { card.innerHTML = head + '<p class="empty">Choose a client to see who did what and when.</p>'; return; }
    if (err) { card.innerHTML = head + '<p class="empty">' + esc(err) + '</p>'; return; }
    if (!rows) { card.innerHTML = head + '<p class="empty">Loading&hellip;</p>'; return; }
    if (!rows.length) { card.innerHTML = head + '<p class="empty">Nothing logged for this client yet.</p>'; return; }
    card.innerHTML = head + '<ol>' + rows.map(function(g){
      var by = String(g.by || 'Unknown'), cl = /^Client: /.test(by), why = note(g);
      return '<li class="' + (WARN[g.type] ? 'warn' : cl ? 'cl' : '') + '"><b>' + esc(label(g.type)) + '</b>' +
        '<div class="meta">' + esc(when(g.at)) + ' <span class="who' + (cl ? ' cl' : '') + '">' + esc(cl ? 'Client' : by) + '</span></div>' +
        (why ? '<div class="why">' + esc(why) + '</div>' : '') + '</li>';
    }).join('') + '</ol><p class="note">Newest first, the latest 40 entries. From the Ledger logbook.</p>';
  }
  function load(force){
    var c = chosen(), key = c ? c.ref + '|' + c.name : '';
    if (!force && key === shown) return; shown = key;
    if (!c) return render(null);
    if (!c.ref) return render(c, null, 'This client has no reference, so their activity cannot be matched.');
    var t = token(); if (!t) return render(c, null, 'Sign in to the Ledger to see activity.');
    var mine = ++seq; render(c, null);
    fetch(SB_URL + '/rest/v1/audit_log?select=at,type,by,comment&ref=eq.' + encodeURIComponent(c.ref) + '&type=neq.ACTIVITY%20SEEN&order=at.desc&limit=40', {
      headers: { apikey: SB_KEY, Authorization: 'Bearer ' + t, Accept: 'application/json' }, cache: 'no-store'
    }).then(function(r){ return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function(rows){ if (mine === seq) render(c, Array.isArray(rows) ? rows : []); })
      .catch(function(s){ if (mine === seq) render(c, null, s === 401 ? 'Your sign-in expired. Refresh the page.' : 'Activity could not be loaded. Try Refresh.'); });
  }
  card.addEventListener('click', function(e){ if (e.target.closest('[data-logrefresh]')) load(true); });
  var tm = 0, kick = function(force){ clearTimeout(tm); tm = setTimeout(function(){ load(force); }, 250); };
  new MutationObserver(function(){ kick(false); }).observe(list, { subtree: true, attributes: true, attributeFilter: ['aria-current'], childList: true });
  // After an action (new PIN, phone reset, code sent) the page shows a message: read the log again.
  var alertBox = document.getElementById('alert');
  if (alertBox) new MutationObserver(function(){ if (!/Working/.test(alertBox.textContent)) kick(true); }).observe(alertBox, { childList: true, subtree: true, characterData: true });
})();
