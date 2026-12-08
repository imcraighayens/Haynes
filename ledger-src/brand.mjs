// Ledger branding (patch60): builds the app icons from the uploaded Ledger logo (img/logo-word.png), so the home-screen
// icon, favicon and install icons all carry the same wordmark. Runs after the pwa/ copy.
import fs from 'fs'; import zlib from 'zlib';
const BG=[0x0d,0x0e,0x10];
function readPng(buf){
  if(buf.readUInt32BE(0)!==0x89504e47) throw new Error('not a PNG');
  let p=8, w=0, h=0, depth=0, ct=0, il=0, idat=[], pal=null, trns=null;
  while(p<buf.length){const len=buf.readUInt32BE(p), type=buf.toString('ascii',p+4,p+8), d=buf.subarray(p+8,p+8+len);
    if(type==='IHDR'){w=d.readUInt32BE(0); h=d.readUInt32BE(4); depth=d[8]; ct=d[9]; il=d[12];}
    else if(type==='PLTE') pal=d; else if(type==='tRNS') trns=d; else if(type==='IDAT') idat.push(d); else if(type==='IEND') break;
    p+=12+len;}
  if(depth!==8||il!==0) throw new Error('logo must be 8-bit, not interlaced');
  const ch={0:1,2:3,3:1,4:2,6:4}[ct]; if(!ch) throw new Error('colour type '+ct);
  const raw=zlib.inflateSync(Buffer.concat(idat)), stride=w*ch, out=Buffer.alloc(stride*h);
  for(let y=0;y<h;y++){const f=raw[y*(stride+1)], s=y*(stride+1)+1, o=y*stride;
    for(let x=0;x<stride;x++){const a=x>=ch?out[o+x-ch]:0, b=y?out[o-stride+x]:0, c=(x>=ch&&y)?out[o-stride+x-ch]:0, r=raw[s+x];
      let v; if(f===0) v=r; else if(f===1) v=r+a; else if(f===2) v=r+b; else if(f===3) v=r+((a+b)>>1);
      else {const pp=a+b-c, pa=Math.abs(pp-a), pb=Math.abs(pp-b), pc=Math.abs(pp-c); v=r+(pa<=pb&&pa<=pc?a:pb<=pc?b:c);}
      out[o+x]=v&255;}}
  const px=new Float32Array(w*h*4);
  for(let i=0;i<w*h;i++){let R,G,B,A=255; const q=i*ch;
    if(ct===0){R=G=B=out[q];} else if(ct===4){R=G=B=out[q]; A=out[q+1];} else if(ct===2){R=out[q];G=out[q+1];B=out[q+2];}
    else if(ct===6){R=out[q];G=out[q+1];B=out[q+2];A=out[q+3];} else {const k=out[q]; R=pal[k*3];G=pal[k*3+1];B=pal[k*3+2]; A=trns&&k<trns.length?trns[k]:255;}
    px.set([R,G,B,A],i*4);}
  return {w,h,px};
}
// Box-filter resize (premultiplied), good for shrinking a wordmark cleanly.
function resize(img,W,H){const {w,h,px}=img, o=new Float32Array(W*H*4), sx=w/W, sy=h/H;
  for(let Y=0;Y<H;Y++) for(let X=0;X<W;X++){let r=0,g=0,b=0,a=0,t=0; const x0=X*sx, x1=x0+sx, y0=Y*sy, y1=y0+sy;
    for(let y=Math.floor(y0);y<Math.ceil(y1);y++){const wy=Math.min(y+1,y1)-Math.max(y,y0); if(wy<=0||y>=h) continue;
      for(let x=Math.floor(x0);x<Math.ceil(x1);x++){const wx=Math.min(x+1,x1)-Math.max(x,x0); if(wx<=0||x>=w) continue;
        const k=(y*w+x)*4, A=px[k+3]/255, wt=wx*wy; r+=px[k]*A*wt; g+=px[k+1]*A*wt; b+=px[k+2]*A*wt; a+=A*wt; t+=wt;}}
    const i=(Y*W+X)*4; o[i+3]=t?a/t:0; const A=a||1; o[i]=r/A; o[i+1]=g/A; o[i+2]=b/A;}
  return {w:W,h:H,px:o};}
function crc(b){let c=~0; for(const x of b){c^=x; for(let k=0;k<8;k++) c=(c>>>1)^(0xEDB88320&-(c&1));} return (~c)>>>0;}
function chunk(t,d){const l=Buffer.alloc(4); l.writeUInt32BE(d.length); const td=Buffer.concat([Buffer.from(t),d]); const c=Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l,td,c]);}
function writePng(file,S,rgb){const ih=Buffer.alloc(13); ih.writeUInt32BE(S,0); ih.writeUInt32BE(S,4); ih[8]=8; ih[9]=2;
  const raw=Buffer.alloc((S*3+1)*S); for(let y=0;y<S;y++){raw[y*(S*3+1)]=0; rgb.copy(raw,y*(S*3+1)+1,y*S*3,(y+1)*S*3);}
  fs.writeFileSync(file,Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]));}
// Square tile in the Ledger background colour with the logo centred at `frac` of the width.
function icon(file,S,frac,logo){const W=Math.max(1,Math.round(S*frac)), H=Math.max(1,Math.round(W*logo.h/logo.w)), L=resize(logo,W,H);
  const rgb=Buffer.alloc(S*S*3); for(let i=0;i<S*S;i++){rgb[i*3]=BG[0];rgb[i*3+1]=BG[1];rgb[i*3+2]=BG[2];}
  const ox=Math.round((S-W)/2), oy=Math.round((S-H)/2);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){const k=(y*W+x)*4, a=L.px[k+3], q=((oy+y)*S+ox+x)*3;
    for(let c=0;c<3;c++) rgb[q+c]=Math.round(L.px[k+c]*a+BG[c]*(1-a));}
  writePng(file,S,rgb); console.log('icon',file,S+'px');}
const logo=readPng(fs.readFileSync('img/logo-word.png'));
const dir=process.argv[2]||'out';
icon(dir+"/icon-512.png",512,400/512,logo);
icon(dir+'/icon-192.png',192,.80,logo);
icon(dir+'/icon-maskable-512.png',512,.62,logo);
icon(dir+'/apple-touch-icon.png',180,.80,logo);
icon(dir+'/favicon-32.png',32,.94,logo);
// The Quik1 access page and the Assess page show the same logo in their headers.
const SWAP="(function(){var src='img/logo-word.png';function img(h){var i=document.createElement('img');i.src=src;i.alt='The Ledger';i.style.cssText='height:'+h+'px;width:auto;display:block';return i;}var t=document.querySelector('.bar .ttl');if(t){var n=[].find.call(t.childNodes,function(x){return x.nodeType===3&&/The Ledger/.test(x.nodeValue);});  if(n){var a=img(20);a.style.display='inline-block';a.style.verticalAlign='-4px';a.style.marginRight='8px';t.replaceChild(a,n);}}var top=document.querySelector('.wrap > .top');if(top&&!top.querySelector('.brandlogo')){var b=img(24);b.className='brandlogo';b.style.marginLeft='auto';top.appendChild(b);}})();";
for(const f of ['quik1.html','assess.html']){const p=dir+'/'+f; if(!fs.existsSync(p)) continue; let h=fs.readFileSync(p,'utf8');
  if(!h.includes('id="brand-logo"')){const tag='<script id="brand-logo">'+SWAP+'</script>'; h=/<\/body>/i.test(h)?h.replace(/<\/body>(?![\s\S]*<\/body>)/i,tag+'</body>'):h+tag; fs.writeFileSync(p,h); console.log('logo added to',f);}}
// New icons must not be served from an old offline copy: bump the service worker cache name.
const swp=dir+'/sw.js'; if(fs.existsSync(swp)){const s=fs.readFileSync(swp,'utf8').replace("const V='ledger-v1';","const V='ledger-v2';"); fs.writeFileSync(swp,s); console.log('sw cache', s.includes("'ledger-v2'")?'bumped':'unchanged');}

// Quik1 access page: the Activity card (who did what and when) beside Clients and Access.
// Kept in q1log.js; injected here so the page itself stays as it is.
{ const p=dir+'/quik1.html', js=fs.existsSync('q1log.js')?fs.readFileSync('q1log.js','utf8'):'';
  if(js&&fs.existsSync(p)){ let h=fs.readFileSync(p,'utf8');
    if(!h.includes('id="q1-log"')){ const tag='<script id="q1-log">'+js.replace(/<\/script/gi,'<\\/script')+'</script>'; h=/<\/body>/i.test(h)?h.replace(/<\/body>(?![\s\S]*<\/body>)/i,tag+'</body>'):h+tag; fs.writeFileSync(p,h); console.log('activity card added to quik1.html'); } } }

// Quik1 access page: the three "Are you sure?" questions (new access code, reset phone, remove
// access) use the page's own pop-up instead of the browser's confirm box. The browser box freezes
// the page while it is open, so nothing else can run and Vercel reports the wait as a slow button.
{ const p=dir+'/quik1.html';
  if(fs.existsSync(p)){ let h=fs.readFileSync(p,'utf8');
    const ask=`  // The page's own "Are you sure?" pop-up. The first tap opens it; Confirm runs the same
  // action again with the question already answered.
  function askOk(name, text, okLabel, danger){
    if (state.okFor === name) { state.okFor = ''; return true; }
    var old = document.getElementById('q1ask'); if (old) old.remove();
    var back = document.createElement('div');
    back.id = 'q1ask'; back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-labelledby', 'q1askt');
    back.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(6,8,12,.62);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)';
    back.innerHTML = '<div style="width:100%;max-width:420px;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.5)">' +
      '<p id="q1askt" style="margin:0 0 18px;font-size:15px;line-height:1.5">' + esc(text) + '</p>' +
      '<div class="btns" style="justify-content:flex-end"><button class="btn" type="button" data-ask="no">Cancel</button>' +
      '<button class="btn ' + (danger ? 'danger' : 'primary') + '" type="button" data-ask="yes">' + esc(okLabel) + '</button></div></div>';
    var shut = function(){ back.remove(); document.removeEventListener('keydown', key, true); var b = document.querySelector('#detail [data-act="' + name + '"]'); if (b) b.focus(); };
    var key = function(e){ if (e.key === 'Escape') { e.preventDefault(); shut(); } };
    back.addEventListener('click', function(e){
      var b = e.target.closest('[data-ask]');
      if (e.target === back || (b && b.getAttribute('data-ask') === 'no')) { shut(); return; }
      if (b) { shut(); state.okFor = name; act(name); }
    });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(back);
    var c = back.querySelector('[data-ask="no"]'); if (c) c.focus();
    return false;
  }
  function act(name){`;
    const swaps=[
      ["  function act(name){", ask],
      ["!confirm('Send a new access code? The client is signed out until they use it, and their current PIN stops working.')",
       "!askOk('issue', 'Send a new access code? The client is signed out until they use it, and their current PIN stops working.', 'Send new code', false)"],
      ["!confirm('Remove Quik1 access for this client? They will need a new code or PIN to sign in again.')",
       "!askOk('revoke-access', 'Remove Quik1 access for this client? They will need a new code or PIN to sign in again.', 'Remove access', true)"],
      ["!confirm('Reset this client\\'s phone? They are signed out and can then sign in on a new phone with their PIN.')",
       "!askOk('reset-device', 'Reset this client\\'s phone? They are signed out and can then sign in on a new phone with their PIN.', 'Reset phone', false)"]
    ];
    if(!h.includes('function askOk(')){
      const ok=swaps.every(([a])=>h.split(a).length===2);
      if(ok){ for(const [a,b] of swaps) h=h.split(a).join(b); fs.writeFileSync(p,h); console.log('quik1.html: confirm boxes replaced'); }
      else console.log('quik1.html: confirm boxes NOT replaced (page changed)', swaps.map(([a])=>h.split(a).length-1).join(','));
    } } }
