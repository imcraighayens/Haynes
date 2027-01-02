// patch266 (2 Jan 2027): easier assessments. (1) Assess reads the client's affordability form, shows it next to the application, payslip and statement, never suggests more than was asked, and runs without an ID number (still needed before sign-off or saving). (2) "Client link" on an application: the client corrects the form themselves. Needs the migration 20270102130000_client_form_link.sql (Haynes). Runs last, after appbar.mjs.
import fs from 'fs';
const O=process.argv[2]||'out', P=(f)=>O+'/'+f; let s='', F='';
const open=(f)=>{F=f; s=fs.readFileSync(P(f),'utf8');}, save=()=>fs.writeFileSync(P(F),s);
const one=(a,b)=>{const n=s.split(a).length-1; if(n!==1) throw new Error('easy '+F+': '+n+' matches for '+a.slice(0,80)); s=s.replace(a,()=>b);};

/* ---------- the Assess engine ---------- */
open('assess-gen.js');
one("const PRIO={application:0.25,","const SEEN={};\nconst PRIO={application:0.25,'affordability form':0.3,");
one("function setAuto(id,val,src){\n  if(val==null||val==='')return false;","function setAuto(id,val,src){\n  if(val==null||val==='')return false; (SEEN[id]=SEEN[id]||{})[src]=val;");
one("$('go').disabled=!(base&&!p); $('goStatus').textContent=!TX?'Add a statement first.':!base?'Fill in the name and net pay.':p?'Fill in a valid 13-digit SA ID number.':''; }","$('go').disabled=!base; $('goStatus').textContent=!TX?'Add a statement first.':!base?'Fill in the name and net pay.':p?'You can run this now. The ID number is needed before you sign off or save.':''; }");
one("ready(); if(idProblem()){$('goStatus').textContent='Fill in a valid 13-digit SA ID number.';$('idno').focus();return false}","ready();");
one("state:()=>({TX,A,INTEG,INP})};",`state:()=>({TX,A,INTEG,INP}),seen:()=>SEEN};
/* The report runs without an ID number, but it cannot be signed, saved, printed or downloaded without a valid one. */
window.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('#signBtn,#saveApp,#pdfBtn,#print'),p=b&&idProblem();if(!p)return;e.preventDefault();e.stopImmediatePropagation();$('printHint').textContent='Add the ID number first. '+p;$('idno').scrollIntoView({block:'center'});$('idno').focus({preventScroll:true})},true);
$('idno').addEventListener('input',()=>{if(INP&&A&&!idProblem()){INP.idno=$('idno').value;render()}});`);
save();

/* ---------- loading the application ---------- */
open('assess-auto.js');
one("  eco.ready();\n  var docs=",`  eco.setAuto('idno',a.id_number,'application');
  /* Never suggest more, or longer, than the client asked for. */
  if(Number(a.amount)>0){['maxLoan','ovAmt'].forEach(function(i){var e=$(i); if(Number(e.value)>Number(a.amount)) e.value=Math.max(Number($('minLoan').value)||500,Number(a.amount));}); if(Number(a.term_months)>0&&Number($('maxTerm').value)>Number(a.term_months)) $('maxTerm').value=a.term_months;}
  eco.ready();
  var docs=`);
one("  var stmt=docs.filter(function(d){return d.kind==='statements';});\n  var slip=docs.filter(function(d){return d.kind==='payslip';});",`  /* Someone who applied twice has two sets of documents. The form is sent first each time, so the newest set starts at the newest form. */
  function newest(kind){var all=docs.filter(function(d){return d.kind===kind;}), f=docs.filter(function(d){return d.kind==='affordability';}).pop(), n=f&&Number(f.at)?all.filter(function(d){return Number(d.at)>=Number(f.at)-1000;}):[]; return n.length?n:all;}
  var stmt=newest('statements');
  var slip=newest('payslip');`);
one("  function pdfLib(){",`  /* The figures on the form. The website writes its PDF as plain words, so they are read straight off it. */
  var LINES=[['gross','Gross pay'],['net','Take-home pay'],['other','Other income'],['bond','Bond'],['rent','Rent'],['car','Car repayments'],['water','Water and lights'],['food','Groceries'],['transport','Transport'],['school','School payments'],['family','Dependants'],['insurance','Insurance'],['clothing','Clothing accounts'],['loans','Other loans'],['cards','Credit cards'],['rest','Anything else']];
  function readForm(buf){
    var s=new TextDecoder('windows-1252').decode(buf); if(!/Affordability assessment\\) Tj/.test(s)) return null;
    var w=[], re=/\\(((?:\\\\.|[^\\\\()])*)\\) Tj/g, m; while((m=re.exec(s))) w.push(m[1].replace(/\\\\(.)/g,'$1'));
    function after(l){var i=w.indexOf(l); return i<0?'':w[i+1]||'';} function rand(v){return /^-?R[\\d ]+$/.test(v)?Number(v.replace(/[^\\d-]/g,'')):null;}
    var f={}; LINES.forEach(function(l){var n=rand(after(l[1])); if(n!=null) f[l[0]]=n;});
    return f.net==null?null:{figures:f,employer:after('Employer'),bank:after('Bank'),amount:rand(after('Loan requested'))};
  }
  async function loadForm(){
    if(!affd) return null; var f=a.affordability&&a.affordability.figures&&a.affordability.path===affd.path?a.affordability:null;
    if(!f){affBytes=await (await getFile(affd)).arrayBuffer(); f=readForm(affBytes);} if(!f) return null;
    window.__ecoForm=f; eco.setAuto('gross',f.figures.gross,'affordability form'); eco.setAuto('net',f.figures.net,'affordability form'); return f;
  }
  window.__ecoApp=a;
  function pdfLib(){`);
one("    if(docs.length) step(affd?'Affordability form: found. It will be attached behind the report.':'Affordability form: not sent with this application. The report will go without it.',affd?'ok':'warn');",`    if(docs.length){var fo=null; try{fo=await loadForm();}catch(e){} var RR=function(n){return 'R'+Number(n||0).toLocaleString('en-ZA').replace(/[,\\u00a0]/g,' ');};
      step(!affd?'Affordability form: not sent with this application. The report will go without it.':fo?'Affordability form: read. Gross pay '+RR(fo.figures.gross)+', take-home '+RR(fo.figures.net)+'. It will be attached behind the report.':'Affordability form: found, but its figures could not be read. Open it to compare. It will be attached behind the report.',affd?fo?'ok':'warn':'warn');}`);
one("var meta=Object.assign({},row.meta||{},{assessment:summary});","var idn=$('idno').value; var meta=Object.assign({},row.meta||{},{assessment:summary});");
one("body:JSON.stringify({meta:meta,updated_at:new Date().toISOString(),updated_by:me})});\n        var msg=","body:JSON.stringify(Object.assign({meta:meta,updated_at:new Date().toISOString(),updated_by:me},a.id_number||!idn?{}:{id_number:idn}))});\n        var msg=");
save();

/* ---------- do the figures match? ---------- */
fs.writeFileSync(P('assess-match.js'),`/* patch266: the application, the client's form, the payslip and the statement side by side. */
(function(){
  var eco=window.__eco, a=window.__ecoApp; if(!eco||!a) return;
  var $=function(i){return document.getElementById(i);}, esc=function(v){return String(v==null?'':v).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});};
  var R=function(n){return 'R'+String(Math.round(n)).replace(/\\B(?=(\\d{3})+$)/g,' ');};
  var css=document.createElement('style'); css.textContent='.mt{margin:0 0 18px}.mt h2{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.mt h2 i{font-style:normal;font-size:13.5px;font-weight:600;padding:3px 11px;border-radius:99px;background:#e3f6ec;color:#12663c}.mt h2 i.no{background:#ffe5e3;color:#b4151b}.mt h2 i.wait{background:#eef1f7;color:var(--mute)}.mt table{width:100%;border-collapse:collapse;margin-top:10px;font-size:15px;table-layout:fixed}.mt th{text-align:left;font-size:13px;font-weight:600;color:var(--mute);padding:7px 10px}.mt td{padding:9px 10px;border-top:1px solid var(--line);overflow-wrap:anywhere}.mt td:first-child{font-weight:600}.mt td.bad{color:#c4121a;font-weight:700;background:#fff1f0}.mt td.none{color:#8a91a3}.mt .acts{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}.mt .btn{min-height:44px;padding:0 20px;font-size:15px}@media(max-width:640px){.mt thead{display:none}.mt table,.mt tbody{display:block}.mt tr{display:grid;grid-template-columns:1fr 1fr;border-top:1px solid var(--line);padding:9px 0;gap:2px 12px}.mt td{border:0;padding:3px 6px;border-radius:6px}.mt td:first-child{grid-column:1/-1}.mt td:not(:first-child):before{content:attr(data-h);display:block;font-size:12.5px;font-weight:500;color:var(--mute)}.mt td.none{display:none}}'; document.head.appendChild(css);
  var box=document.createElement('div'); box.className='card mt'; box.id='matchBox'; var at=document.querySelector('.autobox'); if(!at) return; at.parentNode.insertBefore(box,at.nextSibling);
  function words(s){return String(s||'').toLowerCase().replace(/\\b(pty|ltd|limited|cc|inc|the|of|and|sa)\\b/g,' ').replace(/[^a-z0-9 ]/g,' ').split(/\\s+/).filter(function(w){return w.length>2;});}
  function sameText(x,y){var p=words(x),q=words(y); if(!p.length||!q.length) return true; return p.some(function(w){return q.some(function(v){return v.indexOf(w)===0||w.indexOf(v)===0;});});}
  function near(x,y,pct,min){return Math.abs(x-y)<=Math.max(min,pct*Math.max(Math.abs(x),Math.abs(y)));}
  function slip(o){return o&&(o['payslip check']||o.payslip||o['payslip photo'])||null;}
  var last='';
  function draw(){
    var f=window.__ecoForm, g=f&&f.figures||{}, s=eco.seen(), st=eco.state(), num=function(v){v=Number(v); return v>0?v:null;}, done=!/loading…|reading/.test(($('autoSteps')||{}).textContent||'');
    var own=f?(g.bond||0)+(g.car||0)+(g.clothing||0)+(g.loans||0)+(g.cards||0):null, seenDebt=st.A?Math.max(0,st.A.commit-(Number($('otherDed').value)||0)):null;
    /* [row, application, form, payslip, statement, is number, most trusted first, tolerance] */
    var rows=[['Employer',a.employer,f&&f.employer,slip(s.employer),null,0,[3,2,1]],['Bank',a.bank,f&&f.bank,null,s.bank&&s.bank.statement,0,[4,2,1]],
      ['Loan asked for',num(a.amount),f&&num(f.amount),null,null,1,[1,2],0,0],['Gross pay',null,f&&num(g.gross),num(slip(s.gross)),null,1,[3,2],.1,50],
      ['Take-home pay',num(a.net_income),f&&num(g.net),num(slip(s.net)),num(s.net&&s.net.statement),1,[3,4,2,1],.1,50],['Debts each month',null,own,null,seenDebt,1,[4,2],.2,150]];
    var bad=0, ask=0, known=0, body=rows.map(function(r){var base=null; r[6].some(function(i){if(r[i]!=null&&r[i]!==''){base=r[i]; return true;} return false;});
      return '<tr><td>'+r[0]+'</td>'+[1,2,3,4].map(function(i){var v=r[i], no=v==null||v==='', off=!no&&(r[5]?!near(v,base,r[7],r[8]):!sameText(v,base)); if(!no) known++; if(off){bad++; if(i<3) ask++;}
        return '<td data-h="'+['','Application','Client’s form','Payslip','Bank statement'][i]+'" class="'+(no?'none':off?'bad':'')+'">'+(no?'–':esc(r[5]?R(v):v)+(off?' <span class="vh">(different)</span>':''))+'</td>';}).join('')+'</tr>';}).join('');
    var gap=own!=null&&seenDebt!=null&&own-seenDebt>150&&!(Number($('otherDed').value)>0)?Math.round(own-seenDebt):0;
    var html='<h2>Do the details match? <i class="'+(!done&&!bad?'wait':bad?'no':'')+'">'+(!done&&!bad?'Checking…':bad?bad+' different':'They match')+'</i></h2><table><thead><tr><th></th><th>Application</th><th>Client’s form</th><th>Payslip</th><th>Bank statement</th></tr></thead><tbody>'+body+'</tbody></table>'
      +(ask||gap?'<div class="acts">'+(ask&&parent!==window&&parent.ledgerAff?'<button type="button" class="btn" id="mtAsk">Ask the client to correct it</button>':'')+(gap?'<button type="button" class="btn ghost" id="mtDebt">Count the extra '+R(gap)+' of debt</button>':'')+'</div>':'');
    if(html===last) return; last=html; box.innerHTML=html;
    if($('mtAsk')) $('mtAsk').onclick=function(){parent.ledgerAff.link(a.id);};
    if($('mtDebt')) $('mtDebt').onclick=function(){var o=$('otherDed'); o.value=gap; o.dispatchEvent(new Event('input',{bubbles:true})); eco.runAnalysis(); draw();};
  }
  var vh=document.createElement('style'); vh.textContent='.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}'; document.head.appendChild(vh);
  new MutationObserver(draw).observe($('autoSteps'),{childList:true,subtree:true,characterData:true,attributes:true}); new MutationObserver(draw).observe($('report'),{childList:true}); draw();
})();
`);
open('assess.html');
s=s.replace(/(assess-gen|assess-auto)\.js\?v=[0-9a-f]+/g,'$1.js?v=p266a'); one('<script src="/doccheck.js','<script src="/assess-match.js?v=p266a"></script>\n<script src="/doccheck.js'); save();

/* ---------- Ledger ---------- */
open('index.html');
one("assessment:meta->assessment,override:meta->override',(x)=>x.neq('status','merged')","assessment:meta->assessment,override:meta->override,affordability:meta->affordability,link:meta->link,docs_old:meta->docs_old',(x)=>x.neq('status','merged')");
one("employer,job_title,net_income,bank,amount,term_months,docs:meta->docs',{headers","employer,job_title,net_income,bank,amount,term_months,id_number,docs:meta->docs,affordability:meta->affordability',{headers");
// A form that came in after the assessment means the assessment must be done again.
one("const form=!!f||old, assessed=!!(a||o),","const stale=!!(f&&a&&appOpen(x)&&Number(f.at)>Date.parse(a.at)&&!(o&&Date.parse(o.at)>Number(f.at))), form=!!f||old, assessed=!!(a||o)&&!stale,");
one("return {f,a,o,old,form,assessed,","return {f,a,o,old,stale,form,assessed,");
one("pc=a&&a.payCheck||null,","pc=!stale&&a&&a.payCheck||null,");
one("d.doc.src=demoDoc(d.kind);","d.doc.src=demoDoc(d.kind==='old'?'affordability':d.kind);");
one(":part?'form received, assessment still to do':",":s.stale?'new form received, assess again':part?'form received, assessment still to do':");
one("s.a?'Result: '+esc(dec)","s.stale?'The client sent a new form after the last assessment ('+esc(dec)+', '+esc(D(s.a.at))+').':s.a?'Result: '+esc(dec)");
one("(s.assessed?'Assess again':'Assess now')","(s.assessed||s.stale?'Assess again':'Assess now')");
one("  add('affordability','Form','Affordability document.pdf');","  add('affordability','Form','Affordability document.pdf'); (Array.isArray(x.docs_old)?x.docs_old:[]).filter((d)=>d&&d.path&&d.kind==='affordability').reverse().forEach((d,i)=>L.push({key:'old'+i,kind:'old',label:'Earlier form'+(i?' '+(i+1):''),doc:Object.assign({},d,{name:'Earlier affordability form.pdf'})}));");
one("const slipDoc=(x)=>(Array.isArray(x.docs)?x.docs:[]).find((d)=>d&&d.path&&d.kind==='payslip')||null;","const slipDoc=(x)=>{const D=(Array.isArray(x.docs)?x.docs:[]).filter((d)=>d&&d.path), f=D.filter((d)=>d.kind==='affordability').pop(), S=D.filter((d)=>d.kind==='payslip'); return S.find((d)=>f&&Number(d.at)>=Number(f.at)-1000)||S[0]||null;};");
one("    +(!s.pc&&slipDoc(x)?'<li class=\"plain\">","    +lnkRow(x)+(!s.pc&&slipDoc(x)?'<li class=\"plain\">");
one("  b.onclick=(e)=>{if(e.target===b||e.target.closest('[data-affx]')) return affShut();","  b.onclick=(e)=>{if(e.target===b||e.target.closest('[data-affx]')) return affShut(); const lk=e.target.closest('[data-lnk]'); if(lk){lnkDo(x,lk); return;}");
one("window.ledgerAff={",`/* The client's own link. The database gives the code once and keeps only its fingerprint. */
const LNK={}, lnkWhen=(d)=>new Date(d).toLocaleString('en-ZA',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}), lnkCan=(x)=>appOpen(x)&&x.source==='ecoloan_web'&&/\\d{9}/.test(String(x.phone||'').replace(/\\D/g,''));
function lnkMsg(x){const L=LNK[x.id]; return 'Hi '+String(x.name||'').trim().split(/\\s+/)[0]+', this is Ecoloans about your application '+(x.ref||'')+'. Please check and correct your affordability form here:\\n\\nhttps://my.ecoloan.co.za/form/#'+L.token+'\\n\\nHave your payslip and ID with you. It asks for your cell number first. The link works until '+D(L.expires)+'.\\n\\nEcoloans, NCRCP18811';}
function lnkRow(x){if(!lnkCan(x)) return ''; const k=x.link&&typeof x.link==='object'?x.link:null, n=LNK[x.id], live=k&&!k.used&&!k.cancelled&&Date.parse(k.expires)>Date.now();
  if(n){const p=String(x.phone).replace(/\\D/g,'').replace(/^0/,'27'); return '<li class="plain lnk" id="lnkrow"><div><b>Client link is ready</b><textarea readonly rows="7" aria-label="Message to the client">'+esc(lnkMsg(x))+'</textarea><span class="afbs"><a class="btn primary" target="_blank" rel="noopener" href="https://wa.me/'+esc(p)+'?text='+encodeURIComponent(lnkMsg(x))+'">Open WhatsApp</a><button type="button" class="btn" data-lnk="copy">Copy message</button></span></div></li>';}
  const t=!k?'The client corrects their form, adds their ID number and replaces documents.':k.used?'New form received '+esc(lnkWhen(k.used))+'.':k.cancelled?'The last link was cancelled.':!live?'The last link expired without an answer.':'Made '+esc(lnkWhen(k.at))+(k.by?' by '+esc(k.by):'')+'. '+(k.opened?'Opened '+esc(lnkWhen(k.opened))+', not sent yet.':'Not opened yet.')+' Ends '+esc(D(k.expires))+'.';
  return '<li class="plain lnk" id="lnkrow"><div><b>Client link</b><span>'+t+'</span></div><span class="afbs">'+(live?'<button type="button" class="btn" data-lnk="cancel">Cancel</button>':'')+'<button type="button" class="btn" data-lnk="make">'+(k?'New link':'Make link')+'</button></span></li>';}
async function lnkDo(x,b){const what=b.dataset.lnk, again=()=>{const r=document.getElementById('lnkrow'); if(r) r.outerHTML=lnkRow(x);};
  if(what==='copy'){const t=document.querySelector('#lnkrow textarea'); try{await navigator.clipboard.writeText(t.value);}catch(e){t.select(); document.execCommand('copy');} toast('Message copied'); return;}
  b.disabled=true;
  try{
    if(what==='make'){let d; if(DEMO) d={token:'sample'+'0'.repeat(26),expires:new Date(Date.now()+6048e5).toISOString()}; else{const r=await sb.rpc('ledger_make_link',{p_app:x.id}); if(r.error) throw r.error; d=r.data;}
      LNK[x.id]=d; x.link={at:new Date().toISOString(),by:WHO||'',expires:d.expires}; again(); const a=document.querySelector('#lnkrow a'); if(a) a.focus();}
    else{if(!DEMO){const r=await sb.rpc('ledger_cancel_link',{p_app:x.id}); if(r.error) throw r.error;} delete LNK[x.id]; x.link=Object.assign({},x.link,{cancelled:new Date().toISOString()}); again(); toast('Link cancelled');}
  }catch(e){b.disabled=false; toast(/schema cache|does not exist|PGRST202/i.test((e.message||'')+(e.code||''))?'Client links are not switched on yet.':e.message||'That did not work. Try again.');}}
document.addEventListener('click',(e)=>{const b=e.target.closest&&e.target.closest('[data-aflink]'); if(!b) return; e.preventDefault(); e.stopPropagation(); affOpen(b.dataset.aflink,false); const r=document.querySelector('#lnkrow [data-lnk=make],#lnkrow a'); if(r){r.scrollIntoView({block:'center'}); r.focus({preventScroll:true});}},true);
document.head.insertAdjacentHTML('beforeend','<style id="p266">#view .acts>.btn[data-aflink]{display:none!important}.afb li.lnk textarea{display:block;width:100%;box-sizing:border-box;margin:8px 0 10px;padding:10px 12px;border:1px solid #3a3e47;border-radius:10px;background:#14161a;color:#fff;font:inherit;font-size:14px;line-height:1.45;resize:none}.afb li.lnk .afbs{display:flex;color:#fff}.afb li.lnk .afbs .btn{display:inline-flex;align-items:center;justify-content:center;color:#fff;text-decoration:none}</style>');
window.ledgerAff={link:(id)=>{affOpen(id,false); const r=document.querySelector('#lnkrow [data-lnk=make]'); if(r) r.focus();},`);
one("<button class=\"btn\" data-appno=\"${esc(x.id)}\">Decline</button>`:''}${appDelCan(x)","<button class=\"btn\" data-appno=\"${esc(x.id)}\">Decline</button>${lnkCan(x)?`<button class=\"btn\" data-aflink=\"${esc(x.id)}\">Client link</button>`:''}`:''}${appDelCan(x)");
one("[/^affordability/i,'aff',0],","[/^affordability/i,'aff',0],[/^client link/i,'link',0],");
one("    del:'<path class=\"t\" d=\"m6 7 .9 12","    link:'<path class=\"t\" d=\"M9.500 14.500a4 4 0 0 1 0-5.700l2.800-2.800a4 4 0 0 1 5.700 5.700l-1.200 1.200\"/><path d=\"M14.500 9.500a4 4 0 0 1 0 5.700l-2.800 2.800a4 4 0 0 1-5.700-5.700l1.200-1.200\"/>',\n    del:'<path class=\"t\" d=\"m6 7 .9 12");
save();
