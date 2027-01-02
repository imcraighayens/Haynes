/* patch267: the legal price of a month-to-month loan (National Credit Act, GN R1080 of 6 Nov 2015).
   One copy for the whole Ledger. Same rule as ledger_legal_charge in the database; change both together.
   First short-term loan in a calendar year 5% a month, later ones 3%. Initiation fee R165 plus 10% of the amount above
   R1 000, never above R1 050 or 15% of the loan. Service fee R60. Interest runs by the day when the loan is shorter than
   a month, and stops at one month. VAT is not added. Above R8 000 a loan is not short-term credit, so there is no price here. */
(function(w){
  var DAY=864e5, t=function(d){return Date.parse(String(d).slice(0,10)+'T00:00:00Z');}, c=function(n){return Math.floor(n*100+1e-6)/100;};
  function month(d){var x=new Date(t(d)), day=x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth()+1); var last=new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0)).getUTCDate(); x.setUTCDate(Math.min(day,last)); return Math.round((x-t(d))/DAY);}
  function calc(p,first,start,due){p=Math.round((Number(p)||0)*100)/100; if(!(p>0)||p>8000) return null;
    var rate=first?5:3, full=start?month(start):30, days=start&&due?Math.round((t(due)-t(start))/DAY):full, part=Math.max(0,Math.min(1,days/full));
    var interest=c(p*rate/100*part), init=c(Math.min(165+0.1*Math.max(0,p-1000),1050,0.15*p)), svc=60, charge=Math.round((interest+init+svc)*100)/100;
    return {p:p,rate:rate,first:!!first,days:days,part:part,interest:interest,init:init,svc:svc,charge:charge,total:Math.round((p+charge)*100)/100,pct:Math.round(charge/p*1e5)/1e3};}
  /* Split a saved loan back into its parts. Null when it was not priced this way (the old 35% loans). */
  function split(p,total,fee,n,first){p=Number(p)||0; total=Number(total)||0; if(!(p>0)||p>8000||Number(fee)||Number(n)!==1) return null;
    var m=calc(p,first), i=Math.round((total-p-m.init-60)*100)/100; if(i<-0.005||i>c(p*m.rate/100)+0.011) return null; return {rate:m.rate,interest:Math.max(0,i),init:m.init,svc:60,total:total};}
  w.LGP={calc:calc,split:split,MAX:8000};
})(typeof window==='undefined'?globalThis:window);
