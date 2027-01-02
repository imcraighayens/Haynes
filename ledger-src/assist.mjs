// patch269 (2 Jan 2027): the assessment advises, it never blocks. Approving, adding a client and making a loan all work without it; Ledger shows advice and writes in the logbook what was and was not on file. Needs 20270102150000_assessment_advises.sql (Haynes). Runs last, after later.mjs.
import fs from 'fs';
const O=process.argv[2]||'out'; let s='', F='';
const open=(f)=>{F=O+'/'+f; s=fs.readFileSync(F,'utf8');}, save=()=>fs.writeFileSync(F,s);
const one=(a,b)=>{const n=s.split(a).length-1; if(n!==1) throw new Error('assist '+F+': '+n+' matches for '+a.slice(0,90)); s=s.replace(a,()=>b);};

/* the step-by-step form: missing pay or a repayment that does not fit is a note, not a stop */
open('nl87.js');
one("if(s===3)return num(c.net_salary)>0?'':'Enter the client\\'s take-home pay.';","if(s===3)return '';");
one("if(k.left<0)return 'The client cannot afford this instalment on these figures. Lower the amount or spread it over more instalments.';","");
one("F('net_salary','Take-home pay',{req:1,im:'decimal'})","F('net_salary','Take-home pay',{im:'decimal'})");
one("The NCA expects this check before you lend.</p>","This is advice for your decision.</p>");
one("+sumLines()","+sumLines()+affNote()");
one("function sumLines(){","function affNote(){var k=calc();return k.a>0&&!(inc()>0)?'<p class=\"nl-warn\">Advice: no income filled in, so Ledger cannot show if the client can afford this.</p>':''}\nfunction sumLines(){");
one("On these figures the client cannot afford this instalment. The NCA does not allow lending that the client cannot afford.","Advice: on these figures the client cannot afford this repayment. You decide.");
one("No saved assessment on this application yet. The NCA expects an affordability assessment before you lend.","Advice: no saved assessment on this application. You can still create the loan.");
one("aff='income '+R(inc())+","aff=!(inc()>0)?'no income on file':'income '+R(inc())+");
one("'; captured on the spot'","(W.app&&!W.assessed?'; no assessment saved':'')+'; captured on the spot'");
save();

open('index.html');
s=s.replace(/\/nl87\.js\?v=[0-9a-z]+/,'/nl87.js?v=p269a');
one("return !!x&&!affOf(x).done;}","return false;}"); // patch269: nothing waits for the assessment
// the card: one line of advice
{const a=s.indexOf("    +(locked?'<p class=\"afl\" role=\"alert\">'"), b=s.indexOf("'</p>':'')\n",a); if(a<0||b<0) throw new Error('assist: advice line'); s=s.slice(0,a)+"    +(open&&affTip(s)?'<p class=\"afl\">Advice: '+affTip(s)+' You decide.</p>':'')\n"+s.slice(b+"'</p>':'')\n".length);}
one("/* patch268: approve now, loan later */\n","/* patch268: approve now, loan later. patch269: advice only */\nconst affTip=(s)=>{const d=String((s.a||{}).decision||'').toUpperCase(); return s.form&&s.pw?'the net pay on the payslip is not confirmed.':!s.form&&!s.assessed?'no affordability form or assessment yet.':!s.form?'no affordability form yet.':s.stale?'the form changed after the last assessment.':!s.assessed?'no assessment yet.':s.a&&d==='DECLINE'?'the assessment says decline.':s.a&&d==='REFER'?'the assessment says refer.':'';};\n");
one("${affOf(x).done?'Ready to create the loan.':'Loan not created. '+ltNeed(x)+'.'}</b></div>","Loan not created yet.</b>${affTip(affOf(x))?' Advice: '+affTip(affOf(x)):''}</div>");
one("return s.done||!amAdmin()?'':'<form","return !amAdmin()?'':'<form");
one("No loan is made and no money goes out until the assessment is done.","Moves to Approved. You create the loan when you are ready.");
one("'Approved. Do the assessment, then create the loan.'","'Approved. Create the loan when you are ready.'");
one("affordability at issue: ${v.aff}","affordability at issue: ${v.aff}${preApp&&!affOf(preApp).assessed?'; no assessment saved':''}");
save();
