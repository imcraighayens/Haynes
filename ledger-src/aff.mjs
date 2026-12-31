// aff.mjs (31 Dec 2026): the signed affordability form gets its own "Affordability" card on applications and in the
// loan folder, the document checker ignores it (it is our own form, not a payslip or proof of address), and scroll
// bars are hidden on every page (pages still scroll). Runs last, on the built files.
import fs from 'fs';
import {createHash} from 'crypto';
const dir=process.argv[2]||'out', rd=(f)=>fs.readFileSync(dir+'/'+f,'utf8'), wr=(f,s)=>fs.writeFileSync(dir+'/'+f,s);
const sha=(f)=>createHash('sha1').update(rd(f)).digest('hex').slice(0,10);
function edit(file,f,r){const s=rd(file); if(s.split(f).length!==2) throw new Error('aff: '+file+': no single match for '+f.slice(0,70)); wr(file,s.replace(f,()=>r));}
function rehash(file,name){const s=rd(file), re=new RegExp(name.replace('.','\\.')+'\\?v=\\w+','g'); if(!re.test(s)) throw new Error('aff: '+file+': no '+name+' link'); wr(file,s.replace(re,name+'?v='+sha(name)));}
edit('index.html',"['statements', 'Bank Statement'], ['cipc', 'CIPC']","['statements', 'Bank Statement'], ['affordability', 'Affordability'], ['cipc', 'CIPC']");
edit('index.html',"bank:'Bank statements',contract:'Contract',assessment:'Assessment report',other:'Other'};","bank:'Bank statements',affordability:'Affordability',contract:'Contract',assessment:'Assessment report',other:'Other'};");
edit('index.html',"var ORDER=['id','address','payslip','bank','contract'","var ORDER=['id','address','payslip','bank','affordability','contract'");
edit('index.html',"(k==='assessment'||k==='other')) return '';","(k==='assessment'||k==='affordability'||k==='other')) return '';");
edit('doccheck.js',"function(x){return x&&typeof x==='object'&&x.path;}","function(x){return x&&typeof x==='object'&&x.path&&x.kind!=='affordability';}");
rehash('docread.js','doccheck.js'); rehash('assess.html','doccheck.js'); rehash('index.html','docread.js');
const css='<style id="noscrollbar">*{scrollbar-width:none!important;-ms-overflow-style:none!important}*::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}</style>';
for(const f of fs.readdirSync(dir).filter((x)=>x.endsWith('.html'))){const s=rd(f), i=s.indexOf('</head>'); if(i<0) throw new Error('aff: '+f+': no head'); wr(f,s.slice(0,i)+css+s.slice(i));}
console.log('aff: in place');
