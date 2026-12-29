// patch220: the seven-step New client form offers Quik1 activation after it saves a new client. index.html owns the pop-up.
import fs from 'fs';
import {createHash} from 'crypto';
const p=(process.argv[2]||'out')+'/nl87.js'; let s=fs.readFileSync(p,'utf8');
for(const [f,r] of [
["miss.join(', ')+'.':'')};draw();refresh();return}","miss.join(', ')+'.':'')};draw();refresh();q1(cid,base);return}"],
["miss.join(', ')+'.':'')+note};draw();refresh();\n","miss.join(', ')+'.':'')+note};draw();refresh();if(W&&W.isNew)q1(cid,base);\n"],
["function refresh(){var b=","/* patch220: new client saved, offer Quik1 activation (index.html owns the pop-up; the ID number was checked in step 1) */\nfunction q1(id,b){if(window.ledgerQ1Offer)window.ledgerQ1Offer({id:id,name:b.name,phone:b.phone,hasId:true})}\nfunction refresh(){var b="]
]){ if(s.split(f).length!==2) throw new Error('nl87.js: no single match for '+f.slice(0,60)); s=s.replace(f,()=>r); }
fs.writeFileSync(p,s);
// The version tag is stamped by an earlier step from the old file, so it is renewed here.
const h=(process.argv[2]||'out')+'/index.html', v='nl87.js?v='+createHash('sha1').update(s).digest('hex').slice(0,10); let t=fs.readFileSync(h,'utf8');
if((t.match(/nl87\.js\?v=[\w]+/g)||[]).length!==1) throw new Error('index.html: no single nl87.js tag');
fs.writeFileSync(h,t.replace(/nl87\.js\?v=[\w]+/,v)); console.log('Quik1 offer added,',v);
