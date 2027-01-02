// patch265 (2 Jan 2027): on Applications, the filters, List/Grid switch and search sit in their own floating card above the list, so they stay in view while the list scrolls. Runs last, after trio.mjs.
import fs from 'fs';
const O=process.argv[2]||'out'; let s=fs.readFileSync(O+'/index.html','utf8');
const one=(a,b)=>{const n=s.split(a).length-1; if(n!==1) throw new Error('appbar: '+n+' matches for '+a.slice(0,80)); s=s.replace(a,()=>b);};
one(`<div class="sec"><div class="chips">\${chip('new','Waiting')}`, `<div class="apbar" role="search"><div class="chips">\${chip('new','Waiting')}`);
one(`aria-label="Search applications">\${idNote(appQ,1)}`, `aria-label="Search applications">\${idNote(appQ,1)}</div><div class="sec">`);
// The card moves out of the scrolling frame before the frame measures its height.
one(`  if(!SHT[view]) V.appendChild(body);\n`, `  if(!SHT[view]) V.appendChild(body);\n  const apb=body.querySelector(':scope>.apbar'); if(apb) body.before(apb);\n`);
// A new filter or search starts at the top of its list.
one(`if(af){appFilter=af.dataset.af; appWide=false; declId=null; render(); return;}`, `if(af){appFilter=af.dataset.af; appWide=false; declId=null; shPos=null; render(); shPos=null; apTop(); return;}`);
one(`if(id) idFind(id); appTyped();}`, `if(id) idFind(id); appTyped(); apTop();}`);
one(`function appTyped(){`, `function apTop(){const f=document.querySelector('#view>.sh-body'), c=document.querySelector('#view>.apbar'); if(!f||!c) return; f.scrollTop=0; const d=f.getBoundingClientRect().top-c.getBoundingClientRect().bottom-10; if(d<0) window.scrollBy(0,d);}
function appTyped(){`);
one(`<style id="p246">`, `<style id="p265">
#view>.apbar{position:sticky;top:8px;z-index:20;display:flex;flex-direction:column;gap:12px;margin:12px 0 0;padding:14px 16px;box-sizing:border-box;border-radius:16px;border:1px solid rgba(255,255,255,.75);background:rgba(240,245,252,.82);-webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);box-shadow:0 14px 34px -16px rgba(20,24,40,.45),0 2px 6px rgba(20,24,40,.08)}
html:not(.light) #view>.apbar{background:rgba(26,30,40,.86);border-color:rgba(255,255,255,.16);box-shadow:0 14px 34px -14px rgba(0,0,0,.7)}
#view>.apbar>*{margin:0!important}
#view>.apbar>.chips{min-height:40px;align-items:center}
@media(max-width:899px){#view>.apbar{top:calc(48px + env(safe-area-inset-top,0px));padding:10px 12px;gap:8px;border-radius:14px}
#view>.apbar>.chips{flex-wrap:nowrap!important;overflow-x:auto;scrollbar-width:none;margin:0 -12px!important;padding:0 12px;width:auto!important}
#view>.apbar>.chips::-webkit-scrollbar{display:none}#view>.apbar>.chips>*{flex:0 0 auto;white-space:nowrap}}
</style>
<style id="p246">`);
fs.writeFileSync(O+'/index.html',s);
