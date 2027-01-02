// patch268 (2 Jan 2027): "Approve now, loan later". An admin may approve an application before the assessment, with a reason. The loan stays blocked until the form and the assessment are done. Needs 20270102140000_approve_later.sql (Haynes). Runs last, after legal.mjs.
import fs from 'fs';
const O=process.argv[2]||'out', F=O+'/index.html'; let s=fs.readFileSync(F,'utf8');
const one=(a,b)=>{const n=s.split(a).length-1; if(n!==1) throw new Error('later: '+n+' matches for '+a.slice(0,90)); s=s.replace(a,()=>b);};
one("link:meta->link,docs_old","link:meta->link,later:meta->later,docs_old");
one("const appOpen=(x)=>x.status==='new'||x.status==='reviewing';","const appOpen=(x)=>x.status==='new'||x.status==='reviewing', appLater=(x)=>appOpen(x)&&!!(x.later&&x.later.at);");
// waiting counts leave these out
let k=0; s=s.replace(/filter\(appOpen\)/g,()=>{k++; return 'filter((x)=>appOpen(x)&&!appLater(x))';}); if(k<2) throw new Error('later: appOpen filters '+k);
let n=0; s=s.replace(/S\.apps\.filter\(\(a\)=>(a\.status==='new'(?:\|\|a\.status==='reviewing')?)\)/g,(m,c)=>{n++; return 'S.apps.filter((a)=>('+c+')&&!appLater(a))';}); if(n<5) throw new Error('later: waiting counts '+n);
one("all:A.filter((x)=>x.status!=='approved'),approved:A.filter((x)=>x.status==='approved').sort((a,b)=>","all:A.filter((x)=>x.status!=='approved'&&!appLater(x)),approved:A.filter((x)=>x.status==='approved'||appLater(x)).sort((a,b)=>(appLater(b)-appLater(a))||");
one("const open=appOpen(x), pc=x.status==='approved'?'paid'","const open=appOpen(x), lt=appLater(x), pc=x.status==='approved'||lt?'paid'");
one("${esc(x.status==='new'?'Waiting':x.status==='deleted'","${esc(lt?'Approved':x.status==='new'?'Waiting':x.status==='deleted'");
one("    ${x.status==='approved'?`<div class=\"meta\">Approved${x.decided_by","    ${lt?`<div class=\"meta ltm\">Approved by ${esc(x.later.by||'an admin')} · ${esc(D(x.later.at))}. <b>${affOf(x).done?'Ready to create the loan.':'Loan not created. '+ltNeed(x)+'.'}</b></div>`:''}\n    ${x.status==='approved'?`<div class=\"meta\">Approved${x.decided_by");
one("data-appok=\"${esc(x.id)}\">Approve and create loan</button>","data-appok=\"${esc(x.id)}\">${lt?'Create loan':'Approve and create loan'}</button>");
one("'<p class=\"afl\" role=\"alert\">You cannot approve this application yet. '","'<p class=\"afl\" role=\"alert\">'+(appLater(x)?'You cannot create the loan yet. ':'You cannot approve this application yet. ')");
one("<p role=\"alert\"></p></form>':'')+'</div>';\n  document.body.append(b); document.addEventListener('keydown',affKey,true);","<p role=\"alert\"></p></form>':'')+ltCard(x,s,open)+'</div>';\n  document.body.append(b); document.addEventListener('keydown',affKey,true);");
one("S.apps.filter((a)=>a.status==='approved').length,((n)=>","S.apps.filter((a)=>a.status==='approved'||appLater(a)).length,((n,lt)=>lt?lt+' without a loan yet':");
one("(S.apps.filter((a)=>a.status==='approved'&&poWait(poLoan(a))).length)]","(S.apps.filter((a)=>a.status==='approved'&&poWait(poLoan(a))).length,S.apps.filter(appLater).length)]");
// the client file
one("const s=a.status==='approved'?['Approved','g']","const s=appLater(a)?['Approved, no loan yet','w']:a.status==='approved'?['Approved','g']");
one("esc(a.ref||'')+' · '+esc(a.status||'')+' · received '","esc(a.ref||'')+' · '+esc((a.later||(a.meta||{}).later)&&/^(new|reviewing)$/.test(a.status)?'approved, loan later':a.status||'')+' · received '");
one("/* patch267 */\n",`/* patch268: approve now, loan later */
const ltNeed=(x)=>{const s=affOf(x); return s.form&&s.pw?'An admin must confirm the net pay':!s.form&&!s.assessed?'The form and the assessment are still needed':!s.form?'The affordability form is still needed':'The assessment is still needed';};
function ltCard(x,s,open){if(!open) return ''; if(appLater(x)) return '<div class="ltc on"><div><b>Approved, loan later</b><span>'+esc(x.later.by||'An admin')+', '+esc(D(x.later.at))+'. '+esc(x.later.reason||'')+'</span></div>'+(amAdmin()?'<button type="button" class="btn" data-ltback="'+esc(x.id)+'">Back to waiting</button>':'')+'</div>';
  return s.done||!amAdmin()?'':'<form class="afp ltc" data-lt="'+esc(x.id)+'" novalidate><label for="ltw">Approve now, loan later</label><span class="lth">No loan is made and no money goes out until the assessment is done.</span><div><input id="ltw" maxlength="300" autocomplete="off" placeholder="Your reason"><button type="submit" class="btn">Approve now</button></div><p role="alert"></p></form>';}
async function ltDo(id,why,back,B,E){const x=S.apps.find((y)=>String(y.id)===String(id)); if(!x) return; const t=B.textContent; B.disabled=true; B.textContent='Saving\\u2026'; if(E) E.textContent='';
  try{if(DEMO){if(back) delete x.later; else x.later={at:new Date().toISOString(),by:WHO||'Demo',reason:why};} else{const r=await sb.rpc('ledger_approve_later',{p_app:id,p_reason:why,p_undo:!!back}); if(r.error) throw r.error; try{await load();}catch(e){}}
    affShut(); view='applications'; appFilter=back?'new':'approved'; declId=null; render(); toast(back?'Moved back to waiting':'Approved. Do the assessment, then create the loan.');
  }catch(e){B.disabled=false; B.textContent=t; const m=lkErr(e); if(E) E.textContent=m; else toast(m);}}
window.addEventListener('submit',(e)=>{const f=e.target.closest&&e.target.closest('[data-lt]'); if(!f) return; e.preventDefault(); e.stopImmediatePropagation(); const i=f.querySelector('input'), E=f.querySelector('[role=alert]'), w=i.value.trim(); if(w.length<5){E.textContent='Give a short reason. It goes in the logbook.'; i.focus(); return;} ltDo(f.dataset.lt,w,false,f.querySelector('button'),E);},true);
window.addEventListener('click',(e)=>{const b=e.target.closest&&e.target.closest('[data-ltback]'); if(!b) return; e.preventDefault(); e.stopImmediatePropagation(); ltDo(b.dataset.ltback,'',true,b);},true);
document.head.insertAdjacentHTML('beforeend','<style id="p268">.ltc .lth,.ltc.on span{display:block;color:#a3a7af;font-size:13.5px;line-height:1.4}.afp.ltc .lth{margin:2px 0 8px}.ltc.on{display:flex;gap:12px;align-items:center;justify-content:space-between;margin-top:10px;padding:12px;border-radius:12px;background:rgba(74,190,130,.1)}.ltc.on .btn{flex:none}.ltc.on b{font-size:15px}#affp .afp.ltc button{background:#3a3d46!important;color:#fff!important}.ltm b{font-weight:600;color:#e0a046}</style>');
/* patch267 */
`);
fs.writeFileSync(F,s);
