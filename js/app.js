let P,SITE=null,CUR=null,TI=0;const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const KES=n=>'KES '+Math.round(Number(n||0)).toLocaleString();
const D=d=>d?new Date(d+'T00:00:00').toLocaleDateString([],{day:'numeric',month:'short',year:'numeric'}):'-';
const sum=(a,k)=>(a||[]).reduce((x,r)=>x+Number(r[k]||0),0),iso=d=>d.toISOString().slice(0,10),today=()=>iso(new Date());
const monday=()=>{const d=new Date();d.setDate(d.getDate()-((d.getDay()+6)%7));return iso(d)};
const kp=a=>`<div class="kpi">${a.map(([l,v])=>`<div>${l}<b>${v}</b></div>`).join('')}</div>`;
const nm=s=>(s||'other').replace(/_/g,' ');
const MODS=[{id:'home',n:'Dashboard',ic:'🏠',d:'Overview and shortcuts to every module'},{id:'overview',n:'Site overview',ic:'📊',d:'Today, next phases, profiles and photos'},{id:'all',n:'All projects',ic:'🏗️',d:'Every project at a glance'},{id:'progress',n:'Progress',ic:'📈',d:'Start date, stages, daily reports, photos'},{id:'reminders',n:'Reminders & Activities',ic:'🔔',d:'Upcoming site work, completion checks and foreman assignments'},{id:'materials',n:'Materials',ic:'🧱',d:'Received, used, stock, cost'},
 {id:'labour',n:'Labour',ic:'👷',d:'Workers, attendance, labour BOQ, pay'},{id:'purchasing',n:'Purchasing',ic:'🛒',d:'Requisitions, supplier quotes, purchase orders, delivery'},{id:'money',n:'Money',ic:'💰',d:'BOQ, M-Pesa, ledger, invoices, payments, bills'},
 {id:'approvals',n:'Approvals',ic:'✅',d:'Requests, cash, bulk approve, charts'},{id:'reports',n:'Reports',ic:'📑',d:'Weekly, monthly, financial, BOQ statements'},{id:'org',n:'Team chart',ic:'🧑‍💼',d:'Foremen, engineers, architects, QS, assignments'},
 {id:'messages',n:'Messages',ic:'💬',d:'Site chat, private chats, requests'},{id:'notif',n:'Notifications',ic:'🔔',d:'Alerts and approvals'},{id:'more',n:'More',ic:'🗂️',d:'Documents, equipment, safety, projects, admin'}];
const TABS={
 overview:[{id:'o',l:'Site overview',f:async el=>{el.innerHTML=''}}],
 reminders:[{id:'list',l:'Reminders & Activities',e:'contractor.html?tab=reminders'}],
 home:[{id:'home',l:'Dashboard',f:homeTab,noSite:1}],
 all:[{id:'ov',l:'All projects',f:portfolioTab,noSite:1}],
 approvals:[{id:'ap',l:'Approvals',f:approvalsTab}],
 progress:[{id:'ov',l:'Overview',f:progOv2},{id:'cal',l:'Calendar',f:calendarTab},{id:'board',l:'Live board',f:boardTab},{id:'bview',l:'Building view',f:el=>buildingTab(el)},{id:'hf',l:'House fittings',f:el=>fittingsTab(el)},{id:'dr',l:'Daily report',e:'foreman.html?tab=report'},{id:'feed',l:'Reports & photos',e:'contractor.html?tab=reports'},{id:'wk',l:'Weekly report',e:'client.html'},{id:'dash',l:'Dashboard',f:dashTab,feat:'dashboard'},{id:'gantt',l:'Timeline',f:ganttTab,feat:'timeline'},{id:'sched',l:'Schedule & Gantt',f:scheduleTab},{id:'plan',l:'Programme',f:programmeTab},{id:'look',l:'3-week lookahead',f:lookaheadTab},{id:'eot',l:'Extension of time',f:eotTab},{id:'scurve',l:'S-curve',f:scurveTab}],
 materials:[{id:'ov',l:'Overview',f:matOv},{id:'fc2',l:'From cost ledger',f:el=>fromCostTab(el)},{id:'as',l:'Assistant',f:assistantTab},{id:'fw',l:'Floor works',f:floorTab},{id:'rc',l:'Received',e:'foreman.html?tab=received'},{id:'qf',l:'Quick fill',f:quickFillTab},{id:'bulk',l:'Ledger sheet',f:ledgerSheetTab},{id:'rec',l:'Delivery → work',f:recTab},{id:'tally',l:'Material tally',f:tallyTab},{id:'st',l:'Stock',e:'contractor.html?tab=stock'},{id:'su',l:'Suppliers',e:'contractor.html?tab=suppliers'},{id:'pr',l:'Prices',e:'contractor.html?tab=prices'},{id:'loss',l:'Loss alerts',f:lossTab,feat:'loss_alerts'}],
 labour:[{id:'ov',l:'Overview',f:labOv},{id:'att',l:'Roll call & workers',e:'attendance.html'},{id:'rev',l:'Attendance review',f:attReviewTab},{id:'log',l:'Attendance log',e:'contractor.html?tab=attendance'},{id:'boq',l:'Labour BOQ',c:'lboq'},{id:'pay',l:'Payments made',c:'lpay'}],
 purchasing:[{id:'rq',l:'Requisitions',f:purReqTab},{id:'qt',l:'Quotes',f:purQuoteTab},{id:'po',l:'Purchase orders',f:purOrderTab},{id:'sup',l:'Suppliers',f:purSupplierTab,noSite:1}],
 money:[{id:'ov',l:'Overview',f:moneyOv},{id:'as',l:'Assistant',f:assistantTab},{id:'sl',l:'Cost ledger',f:siteLedgerTab},{id:'boq',l:'BOQ',c:'boq'},{id:'invl',l:'Invoice ledger',f:invoiceLedgerTab},{id:'inv',l:'Invoices',c:'inv'},{id:'cp',l:'Client payments',c:'cp'},{id:'bills',l:'Site bills',f:billsTab},{id:'cash',l:'Cash requests',f:cashTab,feat:'cash_approval'},{id:'ms',l:'Measurements',f:measureTab},{id:'sm',l:'Smart measure',f:measureSmartTab},{id:'bt',l:'BOQ tracker',f:boqTrackerTab},{id:'pm',l:'Paste M-Pesa',f:mpesaPasteTab,feat:'mpesa'},{id:'led',l:'Payment ledger',f:ledgerTab},{id:'stmt',l:'Payment statements',f:boqStatementTab},{id:'co',l:'Change orders',f:changeOrdersTab},{id:'cert',l:'Payment certificates',f:certificatesTab},{id:'profit',l:'Profit',f:profitTab},{id:'mpesa',l:'M-Pesa records',f:mpesaTab,feat:'mpesa'},{id:'fc',l:'Report & forecast',e:'client.html'}],
 reports:[{id:'rc',l:'Report centre',f:reportsTab,noSite:1},{id:'dreview',l:'Daily review',f:dailyReviewTab},{id:'wkc',l:'Client weekly report',f:weeklyBuilderTab},{id:'cwk',l:'Weekly report',f:clientWeeklyTab},{id:'rect',l:'Rectifications',f:rectTab},{id:'req',l:'Upcoming needs',f:requirementsTab},{id:'guard',l:'Security log',f:guardTab}],
 org:[{id:'chart',l:'Team chart',f:orgChartTab,noSite:1},{id:'people',l:'People',c:'team',noSite:1},{id:'assign',l:'Assign projects',f:assignTab,noSite:1}],
 messages:[{id:'chat',l:'Chat',e:'chat.html',noSite:1}],
 more:[{id:'docs',l:'Documents',c:'docs'},{id:'equip',l:'Equipment',c:'equip'},{id:'safety',l:'Safety',c:'safety'},{id:'subs',l:'Subcontractors',c:'subs'},{id:'subpay',l:'Sub payments',c:'subpay'},{id:'issues',l:'Issues',c:'issues'},{id:'sites',l:'Projects',c:'sites',noSite:1},{id:'users',l:'Users & roles',c:'users',noSite:1},{id:'accts',l:'Accounts',f:accountsTab,noSite:1},{id:'team',l:'Site team',f:teamTab,noSite:1},{id:'audit',l:'Audit log',f:auditTab,feat:'audit'},{id:'features',l:'Features',f:featuresTab,noSite:1}],
 notif:[{id:'n',l:'Notifications',f:notifTab,feat:'notifications',noSite:1}]};
const A='*',ACC={contractor:A,
 site_manager:{reminders:A,purchasing:A,approvals:A,progress:['ov','cal','board','bview','hf','dr','feed','wk','dash','gantt','sched','plan','look','eot','scurve'],materials:A,labour:A,money:['ov','as','sl','boq','ms','sm','bt','pm','led','stmt','co','bills','cash','mpesa','fc'],reports:['rc','dreview','wkc','rect','req','guard'],messages:A,more:['docs','equip','safety','subs','subpay','issues']},
 qs:{purchasing:['rq','po','sup'],approvals:A,progress:['ov','cal','board','bview','hf','feed','dash','gantt','sched','plan','look','eot','scurve'],materials:['ov','fc2','as','fw','qf','rec','tally','st','pr'],labour:['ov','log','rev','boq','pay'],money:['ov','as','sl','boq','ms','sm','bt','pm','led','stmt','co','cert','invl','inv','cp','bills','mpesa','fc'],reports:['rc','dreview','wkc','rect','req'],messages:A,more:['docs','subs','subpay']},
 foreman:{reminders:A,purchasing:['rq','po'],approvals:A,progress:['cal','dr','board','bview','hf','sched','plan','look','eot','scurve'],materials:['as','fw','rc','qf','bulk','rec','tally','st'],labour:['att'],money:['bills','cash'],reports:['dreview','rect','req','guard'],messages:A,more:['equip','safety','issues']},
 client:{purchasing:['rq'],progress:['ov','cal','gantt','sched','eot','scurve'],money:['ov','co','cert','invl','inv','cp','bills'],reports:['cwk','rect','req'],messages:A,more:['docs']}};
Object.values(ACC).forEach(r=>{if(r!==A){r.notif=A;r.home=A;r.overview=A}});
const MGMT=['contractor','site_manager','qs'],FIN=['contractor','qs'],BILLM=['contractor','site_manager'],OPS=r=>r!=='client';
function tabsFor(m){const a=ACC[P.role];let l;if(a===A)l=TABS[m]||[];else{const x=a&&a[m];if(!x)return[];l=x===A?TABS[m]:TABS[m].filter(t=>x.includes(t.id))}l=l.filter(t=>!t.feat||feat(t.feat));if(m==='progress'&&P.role==='foreman')l=[...l].sort((a,b)=>(b.id==='dr')-(a.id==='dr'));if(m==='reminders'&&P.role==='foreman')l=l.map(t=>({...t,e:'foreman.html?tab=activities'}));return l}

(async()=>{P=await requireRole();if(!P)return;
 await loadFeatures();const {data}=await cq('sites',()=>db.from('sites').select('id,name,status,project_type').order('name'));const S=(data||[]).filter(s=>s.status!=='archived');
 const isC=P.role==='contractor';let lock=null;try{const [u,s]=(localStorage.getItem('csmis_lock')||'').split('|');if(u===P.id)lock=s}catch(_){}
 let pick=(!isC&&lock)||sessionStorage.getItem('csmis_site');if(!S.find(x=>x.id==pick))pick=null;
 if(!pick&&S.length)pick=S.length===1?S[0].id:await chooseSite(S);
 if(!isC&&pick){S.splice(0,S.length,...S.filter(x=>x.id==pick));try{localStorage.setItem('csmis_lock',P.id+'|'+pick)}catch(_){}$('site').disabled=true}
 $('site').innerHTML=S.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')||'<option value="">No site yet</option>';
 SITE=pick;if(SITE){$('site').value=SITE;sessionStorage.setItem('csmis_site',SITE)}
 await siteIntro();
 {const b=document.getElementById('swb');if(b)b.style.display='none'}
 $('site').onchange=()=>{SITE=$('site').value;sessionStorage.setItem('csmis_site',SITE);if(CUR)show()};
 $('mods').innerHTML='<h6>Modules</h6>'+MODS.filter(m=>tabsFor(m.id).length).map(m=>`<div class="r" id="m_${m.id}" title="${esc(m.d)}" onclick="openMod('${m.id}')"><span class="ic">${m.ic}</span><b>${m.n}</b></div>`).join('');
 openMod('home');refreshBadge(true)})();

function openMod(id){CUR=id;document.body.classList.toggle('ov',id==='overview');document.body.classList.remove('menu');MODS.forEach(m=>{const e=$('m_'+m.id);if(e)e.classList.toggle('on',m.id==id)});
 const t=tabsFor(id);$('tabs').innerHTML=t.length>1?t.map((x,i)=>`<button id="tb${i}" onclick="showTab(${i})">${x.l}</button>`).join(''):'';showTab(0)}
function home(){openMod('home')}
async function homeTab(el){const ms=MODS.filter(m=>m.id!=='home'&&tabsFor(m.id).length);
 el.innerHTML=`<div class="tiles">${ms.map(m=>`<div class="tile" onclick="openMod('${m.id}')"><span class="ic">${m.ic}</span><b>${m.n}</b><small>${esc(m.d)}</small></div>`).join('')}</div>`;const d=document.createElement('div');el.prepend(d);dashExtra(d)}
function showTab(i){TI=i;document.querySelectorAll('#tabs button').forEach((b,j)=>b.classList.toggle('on',j==i));show()}
async function show(){const t=tabsFor(CUR)[TI];if(!t)return;track();const el=document.createElement('div');el._proj='';$('tab').replaceChildren(el);
 if(!SITE&&!t.noSite){el.innerHTML='<div class="box">No site selected. '+(P.role==='contractor'?'Create one in More, then Projects.':'You are not on any project yet. Ask the contractor to add you in More, Site team.')+'</div>';return}
 if(t.e){el.innerHTML=`<iframe src="${t.e}${t.e.includes('?')?'&':'?'}embed=1${t.noSite?'':'&site='+SITE}"></iframe>`;return}
 el.innerHTML='<div class="box">Loading...</div>';try{t.f?await t.f(el):await crud(el,CFG[t.c])}catch(e){el.innerHTML='<div class="box err">'+esc(e.message)+'</div>'}}

async function progOv(el){const [s,r]=await Promise.all([db.from('sites').select('*').eq('id',SITE).single(),
  db.from('daily_reports').select('report_date,stage,progress_pct,work_done,daily_report_photos(storage_path)').eq('site_id',SITE).order('report_date')]);
 const S=s.data||{},R=r.data||[],L=R[R.length-1],dd=(a,b)=>Math.round((new Date(b)-new Date(a))/864e5);
 const el0=S.start_date?Math.max(0,dd(S.start_date,today())):null,tot=S.start_date&&S.planned_end?dd(S.start_date,S.planned_end):null,tp=el0!=null&&tot>0?Math.min(100,Math.round(el0/tot*100)):null;
 const wp=L&&L.progress_pct!=null?Number(L.progress_pct):null,st={};R.forEach(x=>{const k=x.stage||'other',o=st[k]=st[k]||{a:x.report_date,b:x.report_date,n:0};o.b=x.report_date;o.n++});
 const ph=R.slice(-6).flatMap(x=>x.daily_report_photos.map(p=>p.storage_path)).slice(-4);
 el.innerHTML=kp([['Start date',D(S.start_date)],['Planned end',D(S.planned_end)],['Days on site',el0!=null?el0+(tot?' of '+tot:''):'-'],['Work complete',wp!=null?wp+'%':'-'],['Current stage',L?nm(L.stage):'-'],['Reports filed',R.length]])+
 `<div class="box"><h3>Time vs work</h3>Time used ${tp!=null?tp+'%':'(set start and end dates in More, Projects)'}<div class="bar"><i style="width:${tp||0}%"></i></div>Work done ${wp!=null?wp+'%':'-'}<div class="bar"><i style="width:${wp||0}%"></i></div>${tp!=null&&wp!=null&&tp-wp>15?'<p class="warn">Work is behind the time used. Check with the foreman.</p>':''}</div>`+
 `<div class="box scroll"><h3>Stage timeline</h3><table><tr><th>Stage</th><th>First report</th><th>Last report</th><th>Days</th></tr>${Object.entries(st).map(([k,o])=>`<tr><td>${nm(k)}</td><td>${D(o.a)}</td><td>${D(o.b)}</td><td>${o.n}</td></tr>`).join('')||'<tr><td colspan=4>No reports yet</td></tr>'}</table></div>`+
 (L?`<div class="box"><h3>Latest work (${D(L.report_date)})</h3>${esc(L.work_done)}</div>`:'')+
 (ph.length?`<div class="box"><h3>Latest photos</h3><div class="ph">${ph.map(p=>`<img src="${db.storage.from('site-photos').getPublicUrl(p).data.publicUrl}">`).join('')}</div></div>`:'')}

async function matOv(el){const [rc,sk]=await Promise.all([db.from('v_receipt_costs').select('category,total_cost,received_date,supplier_name').eq('site_id',SITE),db.from('v_site_stock').select('*').eq('site_id',SITE)]);
 const R=rc.data||[],K=sk.data||[],wk=monday(),cat={};R.forEach(r=>cat[r.category]=(cat[r.category]||0)+Number(r.total_cost));
 const low=K.filter(x=>Number(x.in_stock)<=0).length;
 el.innerHTML=kp([['Spent on materials',KES(sum(R,'total_cost'))],['Spent this week',KES(sum(R.filter(r=>r.received_date>=wk),'total_cost'))],['Suppliers used',new Set(R.map(r=>r.supplier_name)).size],['Out of stock',low]])+
 `<div class="box scroll"><h3>Cost by category</h3><table>${Object.entries(cat).map(([c,v])=>`<tr><td>${nm(c)}</td><td>${KES(v)}</td></tr>`).join('')||'<tr><td>No purchases yet</td></tr>'}</table></div>`+
 `<div class="box scroll"><h3>Stock (lowest first)</h3><table><tr><th>Material</th><th>Received</th><th>Used</th><th>In stock</th></tr>${K.sort((a,b)=>a.in_stock-b.in_stock).slice(0,10).map(x=>`<tr><td>${esc(x.material_name)}</td><td>${x.received}</td><td>${x.used}</td><td class="${x.in_stock<=0?'warn':''}"><b>${x.in_stock}</b></td></tr>`).join('')||'<tr><td colspan=4>Nothing received yet</td></tr>'}</table></div>`}

async function labOv(el){const wk=monday();const [w,a,dl,lp,lb]=await Promise.all([db.from('workers').select('id').eq('site_id',SITE).eq('active',true),
 db.from('attendance').select('id').eq('site_id',SITE).eq('work_date',today()).not('time_in','is',null),db.from('daily_labour').select('amount_paid,worked_on').eq('site_id',SITE),
 db.from('labour_payments').select('amount,paid_on').eq('site_id',SITE),db.from('boq_items').select('amount').eq('site_id',SITE).eq('kind','labour')]);
 const D1=dl.data||[],P1=lp.data||[],paid=sum(D1,'amount_paid')+sum(P1,'amount'),bq=sum(lb.data,'amount'),w1=sum(D1.filter(x=>x.worked_on>=wk),'amount_paid')+sum(P1.filter(x=>x.paid_on>=wk),'amount');
 el.innerHTML=kp([['Registered workers',(w.data||[]).length],['On site today',(a.data||[]).length],['Labour paid this week',KES(w1)],['Labour paid in total',KES(paid)],['Labour BOQ',KES(bq)],['BOQ balance',KES(bq-paid)]])}

async function moneyOv(el){const cl=P.role==='client';
 const q=[db.from('sites').select('contract_value').eq('id',SITE).single(),db.from('invoices').select('*').eq('site_id',SITE),db.from('client_payments').select('amount').eq('site_id',SITE)];
 if(!cl)q.push(db.from('boq_items').select('amount,kind').eq('site_id',SITE),db.from('v_receipt_costs').select('total_cost').eq('site_id',SITE),db.from('daily_labour').select('amount_paid').eq('site_id',SITE),db.from('labour_payments').select('amount').eq('site_id',SITE),db.from('subcontract_payments').select('amount').eq('site_id',SITE));
 q.push(db.from('site_bills').select('bill_type,amount,amount_paid,paid_by,status,due_date').eq('site_id',SITE));
 const r=await Promise.all(q),bl=r[r.length-1].data||[],cv=Number(r[0].data?.contract_value||0),inv=r[1].data||[],rec=sum(r[2].data,'amount'),invd=sum(inv,'amount');
 const od=inv.filter(i=>i.status!=='paid'&&i.due_date&&i.due_date<today());let h;
 if(cl)h=kp([['Contract value',KES(cv)],['Invoiced',KES(invd)],['Paid so far',KES(rec)],['Balance due',KES(invd-rec)]]);
 else{const bq=sum((r[3].data||[]).filter(x=>x.kind==='main'),'amount'),mt=sum(r[4].data,'total_cost'),lb=sum(r[5].data,'amount_paid'),lo=sum(r[6].data,'amount'),sb=sum(r[7].data,'amount'),bp=sum(bl.filter(b=>b.paid_by==='contractor'),'amount_paid'),sp=mt+lb+lo+sb+bp;
  const bpd=sum((await db.from('boq_payments').select('amount').eq('site_id',SITE)).data,'amount');
  h=kp([['Contract amount',KES(cv)],['BOQ total',KES(bq)],['Invoiced',KES(invd)],['Received',KES(rec)],['Outstanding',KES(invd-rec)],['Spent so far',KES(sp)],['Budget left (BOQ)',KES(bq-sp)],['Cash position',KES(rec-sp)],['Paid on BOQ lines (ledger)',KES(bpd)],['BOQ balance (ledger)',KES(bq-bpd)]])+
  `<div class="box scroll"><h3>Where the money went</h3><table><tr><td>Materials</td><td>${KES(mt)}</td></tr><tr><td>Labour (daily pay)</td><td>${KES(lb)}</td></tr><tr><td>Labour (other payments)</td><td>${KES(lo)}</td></tr><tr><td>Subcontractors</td><td>${KES(sb)}</td></tr><tr><td>Site bills (water, power, security, hire)</td><td>${KES(bp)}</td></tr></table></div>`}
 const ob=bl.filter(b=>b.status!=='paid'&&b.due_date&&b.due_date<today());
 el.innerHTML=h+(ob.length?`<div class="box"><h3 class="warn">Overdue site bills</h3>${ob.map(b=>`<p>${nm(b.bill_type)}: ${KES(b.amount-b.amount_paid)} due ${D(b.due_date)} (paid by ${b.paid_by})</p>`).join('')}</div>`:'')+(od.length?`<div class="box"><h3 class="warn">Overdue invoices</h3>${od.map(i=>`<p>${esc(i.invoice_no||'Invoice')}: ${KES(i.amount)} due ${D(i.due_date)}</p>`).join('')}</div>`:'')}

const PAY=['mpesa','bank','cash','cheque'],T=(k,l,x={})=>({k,l,...x});
const CFG={
 boq:{title:'Bill of quantities',table:'boq_items',where:{kind:'main'},same:['section','item_no','description'],defaults:{kind:'main'},asc:1,order:'created_at',reload:1,total:'amount',edit:()=>FIN.includes(P.role),fields:[T('section','Section',{inline:1}),T('item_no','Item',{inline:1}),T('description','Description',{req:1,inline:1}),T('unit','Unit',{inline:1}),T('qty','Qty',{t:'number',inline:1}),T('rate','Rate',{t:'number',inline:1}),T('amount','Amount',{t:'number',add:0})]},
 lboq:{title:'Labour BOQ',table:'boq_items',where:{kind:'labour'},same:['section','item_no','description'],defaults:{kind:'labour'},asc:1,reload:1,total:'amount',edit:()=>FIN.includes(P.role),fields:[T('section','Section',{inline:1}),T('item_no','Item',{inline:1}),T('description','Description',{req:1,inline:1}),T('unit','Unit',{inline:1}),T('qty','Qty',{t:'number',inline:1}),T('rate','Rate',{t:'number',inline:1}),T('amount','Amount',{t:'number',add:0})]},
 inv:{title:'Invoices',table:'invoices',total:'amount',edit:()=>FIN.includes(P.role),fields:[T('invoice_no','Invoice no.',{req:1}),T('issue_date','Issued',{t:'date'}),T('due_date','Due',{t:'date'}),T('description','Description'),T('amount','Amount',{t:'number',req:1}),T('status','Status',{t:'select',o:['draft','sent','paid','overdue'],inline:1}),T('id','PDF',{add:0,r:x=>P.role==='client'&&x.status!=='paid'?'<small class="sub">After payment</small>':`<button class="mini" data-invpdf="${x.id}">${x.status==='paid'?'Receipt PDF':'PDF'}</button>${FIN.includes(P.role)?` <button class="mini" data-wd="${x.id}">Work done</button>`:''}`})]},
 cp:{title:'Client payments received',table:'client_payments',total:'amount',edit:()=>FIN.includes(P.role),fields:[T('received_on','Received',{t:'date'}),T('amount','Amount',{t:'number',req:1}),T('method','Method',{t:'select',o:PAY}),T('ref','Reference / cheque no.'),T('bank_name','Bank'),T('confirmation_text','Confirmation message / details'),T('proof_path','Proof (photo)',{file:1}),T('invoice_id','Invoice',{t:'ref',ref:{table:'invoices',label:'invoice_no'}}),T('note','Note')]},
 lpay:{title:'Labour payments (other than daily pay)',note:'Daily pay comes from the daily reports. Record piecework, advances and other labour payments here.',table:'labour_payments',total:'amount',edit:()=>MGMT.includes(P.role),fields:[T('paid_on','Paid on',{t:'date'}),T('payee','Paid to',{req:1}),T('description','For'),T('amount','Amount',{t:'number',req:1}),T('method','Method',{t:'select',o:PAY}),T('ref','Reference')]},
 docs:{title:'Documents',table:'documents',edit:()=>OPS(P.role),fields:[T('title','Title',{req:1}),T('category','Type',{t:'select',o:['drawing','contract','permit','approval','instruction','delivery_note','other']}),T('storage_path','File',{file:1,nameKey:'file_name',req:1}),T('shared_with_client','Share with client',{t:'bool',inline:1})]},
 equip:{title:'Equipment and tools',table:'equipment',total:'daily_cost',totalLabel:'Daily hire cost',edit:()=>OPS(P.role),fields:[T('name','Item',{req:1}),T('kind','Owned or hired',{t:'select',o:['owned','hired']}),T('supplier','Supplier'),T('daily_cost','Cost per day',{t:'number'}),T('date_in','On site from',{t:'date'}),T('date_out','Returned on',{t:'date',inline:1}),T('status','Status',{t:'select',o:['on_site','returned','faulty'],inline:1})]},
 safety:{title:'Safety records',table:'safety_records',edit:()=>OPS(P.role),fields:[T('record_date','Date',{t:'date'}),T('type','Type',{t:'select',o:['incident','near_miss','toolbox_talk','ppe_issue'],req:1}),T('description','What happened',{req:1}),T('people_involved','People involved'),T('action_taken','Action taken')]},
 subs:{title:'Subcontractors',table:'subcontractors',total:'agreed_amount',edit:()=>MGMT.includes(P.role),fields:[T('name','Name',{req:1}),T('trade','Trade'),T('phone','Phone'),T('agreed_amount','Agreed amount',{t:'number',inline:1})]},
 subpay:{title:'Subcontractor payments',table:'subcontract_payments',total:'amount',edit:()=>MGMT.includes(P.role),fields:[T('subcontractor_id','Subcontractor',{t:'ref',req:1,ref:{table:'subcontractors',label:'name'}}),T('paid_on','Paid on',{t:'date'}),T('amount','Amount',{t:'number',req:1}),T('note','Note')]},
 issues:{title:'Issues and snags',table:'issues',edit:()=>OPS(P.role),fields:[T('title','Issue',{req:1}),T('description','Details'),T('photo_path','Photo',{file:1}),T('owner','Owner',{inline:1}),T('status','Status',{t:'select',o:['open','in_progress','closed'],inline:1})]},
 sites:{title:'Projects',note:'Any kind of contract: building, road or tarmac, civil works, drainage and more. Set the contract amount, dates and the client.',table:'sites',all:1,order:'name',asc:1,edit:()=>P.role==='contractor',fields:[T('name','Project name',{req:1}),T('project_type','Type',{t:'select',o:PROJECT_TYPES,inline:1}),T('location','Location'),T('contract_value','Contract amount (KES)',{t:'number',inline:1}),T('contract_ref','Contract ref / LPO no.',{inline:1}),T('contract_signed_on','Contract signed',{t:'date',inline:1}),T('start_date','Start date',{t:'date',inline:1}),T('planned_end','Planned end',{t:'date',inline:1}),T('client_id','Client',{t:'ref',inline:1,ref:{table:'profiles',label:'full_name',all:1,where:{role:'client'}}}),T('status','Status',{t:'select',o:['active','completed','archived'],inline:1}),T('scope','Scope of work',{inline:1})]},
 team:{title:'People on the contractor\'s team',note:'Add everyone who works for you. A login is not needed. To give someone access to the app, set their role under Users and roles, then pick their login here.',table:'team_members',all:1,order:'full_name',asc:1,edit:()=>P.role==='contractor',fields:[T('full_name','Name',{req:1}),T('member_type','Type',{t:'select',o:TEAM_OPT,req:1,inline:1}),T('job_title','Job title',{inline:1}),T('phone','Phone',{inline:1}),T('email','Email',{inline:1}),T('reports_to','Reports to',{t:'ref',inline:1,ref:{table:'team_members',label:'full_name',all:1}}),T('profile_id','Login account',{t:'ref',inline:1,ref:{table:'profiles',label:'full_name',all:1}}),T('active','Active',{t:'bool',inline:1})]},
 users:{title:'Users and roles',note:'New signups start as clients. Set each person\'s role here, then add them to their sites under Site team.',table:'profiles',all:1,order:'created_at',asc:1,noAdd:1,noDel:1,edit:()=>P.role==='contractor',fields:[T('full_name','Name'),T('role','Role',{t:'select',inline:1,o:['contractor','site_manager','qs','foreman','client']})]}};

async function crud(el,c){const refs={};
 for(const f of c.fields.filter(f=>f.ref)){let q=db.from(f.ref.table).select('id,'+f.ref.label);if(!f.ref.all)q=q.eq('site_id',SITE);if(f.ref.where)q=q.match(f.ref.where);refs[f.k]=(await q).data||[]}
 let q=db.from(c.table).select('*');if(!c.all)q=q.eq('site_id',SITE);if(c.where)q=q.match(c.where);
 const {data,error}=await q.order(c.order||'created_at',{ascending:!!c.asc});if(error)throw error;const rows=data||[],can=c.edit?c.edit():false;
 const ctl=(f,v,id)=>{const a=id?` data-u="${id}" data-k="${f.k}" data-t="${f.t||'text'}"`:` id="f_${f.k}"`,val=v==null?'':v;
  if(f.file)return `<input type="file"${a}>`;
  if(f.t==='select')return `<select${a}>${id?'':'<option value="">Select...</option>'}${f.o.map(o=>`<option value="${o}" ${o==val?'selected':''}>${nm(o)}</option>`).join('')}</select>`;
  if(f.t==='ref')return `<select${a}><option value="">-</option>${refs[f.k].map(r=>`<option value="${r.id}" ${r.id==val?'selected':''}>${esc(r[f.ref.label])}</option>`).join('')}</select>`;
  if(f.t==='bool')return `<input type="checkbox"${a} ${val?'checked':''} style="width:auto">`;
  return `<input type="${f.t||'text'}"${f.t==='number'?' step="any"':''}${a} value="${esc(val)}">`};
 const cell=(f,r)=>{const v=r[f.k];if(f.r)return f.r(r);if(can&&f.inline)return ctl(f,v,r.id);if(f.file)return v?`<a href="#" data-open="${esc(v)}">View</a>`:'-';
  if(f.t==='ref'){const o=refs[f.k].find(x=>x.id==v);return esc(o?o[f.ref.label]:'-')}if(f.t==='number')return v==null?'-':Number(v).toLocaleString();if(f.t==='date')return D(v);if(f.t==='bool')return v?'Yes':'No';return esc(f.t==='select'?nm(v):v)};
 const add=can&&!c.noAdd?`<div class="box"><b>Add</b><div class="row">${c.fields.filter(f=>f.add!==0).map(f=>`<div><label>${f.l}</label>${ctl(f,'')}</div>`).join('')}</div><div class="err" id="cerr"></div><button class="mini" id="cadd">Save</button></div>`:'';
 const tot=c.total?`<tr><th colspan="${c.fields.length}" style="text-align:right">${c.totalLabel||'Total'}: ${Number(sum(rows,c.total)).toLocaleString()}</th>${can&&!c.noDel?'<th></th>':''}</tr>`:'';
 if(c.after)setTimeout(c.after,0);
 el.innerHTML=`${c.note?`<p class="sub">${esc(c.note)}</p>`:''}${add}<div class="box scroll"><h3>${c.title}</h3><table><tr>${c.fields.map(f=>`<th>${f.l}</th>`).join('')}${can&&!c.noDel?'<th></th>':''}</tr>${rows.map(r=>`<tr>${c.fields.map(f=>`<td>${cell(f,r)}</td>`).join('')}${can&&!c.noDel?`<td><button class="mini" data-del="${r.id}">Delete</button></td>`:''}</tr>`).join('')||`<tr><td colspan="${c.fields.length}">Nothing here yet.</td></tr>`}${tot}</table></div>`;
 if(feat('exports')){const cols=c.fields.filter(f=>!f.file&&f.k!=='id'),xv=(f,r)=>{const v=r[f.k];if(f.t==='ref'){const o=(refs[f.k]||[]).find(x=>x.id==v);return o?o[f.ref.label]:''}if(f.t==='bool')return v?'Yes':'No';return v==null?'':v},hd=cols.map(f=>f.l),rw=rows.map(r=>cols.map(f=>xv(f,r)));
  const h3=el.querySelector('h3');if(h3){h3.insertAdjacentHTML('beforeend',' <button class="mini" id="xcsv">Excel (CSV)</button> <button class="mini" id="xpdf">PDF / Print</button>');
  el.querySelector('#xcsv').onclick=()=>exportCSV(c.title,hd,rw);el.querySelector('#xpdf').onclick=()=>printHTML(c.title,tableHTML(hd,rw))}}
 const b=el.querySelector('#cadd');
 if(b)b.onclick=async()=>{const row={...(c.defaults||{})};if(!c.all)row.site_id=SITE;
  for(const f of c.fields){if(f.add===0)continue;const i=el.querySelector('#f_'+f.k);if(!i)continue;
   if(f.file){const file=i.files[0];if(file){const path=`${SITE||'x'}/${Date.now()}_${file.name.replace(/[^\w.\-]/g,'_')}`,up=await db.storage.from('site-docs').upload(path,await shrink(file));if(up.error)return $('cerr').textContent=up.error.message;row[f.k]=path;if(f.nameKey)row[f.nameKey]=file.name}else if(f.req)return $('cerr').textContent='Choose a file';continue}
   let v=f.t==='bool'?i.checked:i.value;if(f.t==='number')v=v===''?null:+v;if(v==='')v=null;if(f.req&&v==null)return $('cerr').textContent=f.l+' is required';row[f.k]=v}
  const norm=v=>String(v??'').trim().toLowerCase(),old=c.same&&rows.find(r=>c.same.every(k=>norm(r[k])===norm(row[k])));
  if(old){if(!confirm('This line is already in the list. Update it with the new figures?'))return;
   const patch=Object.fromEntries(Object.entries(row).filter(([k,v])=>v!=null));const u=await db.from(c.table).update(patch).eq('id',old.id);
   if(u.error)return $('cerr').textContent=u.error.message;return crud(el,c)}
  const {error,queued}=await insertOrQueue(c.table,row);if(error)return $('cerr').textContent=error.message;if(queued)return $('cerr').innerHTML='<span class="ok">Saved on this phone. It uploads when you are online.</span>';crud(el,c)};
 el.onchange=async e=>{const t=e.target,id=t.dataset.u;if(!id)return;let v=t.dataset.t==='bool'?t.checked:t.value;if(t.dataset.t==='number')v=v===''?null:+v;if(v==='')v=null;
  const {error}=await db.from(c.table).update({[t.dataset.k]:v}).eq('id',id);if(error)alert(error.message);else if(c.reload)crud(el,c)};
 el.onclick=async e=>{const t=e.target;
  if(t.dataset.open){e.preventDefault();const s=await db.storage.from('site-docs').createSignedUrl(t.dataset.open,3600);if(s.error)alert(s.error.message);else window.open(s.data.signedUrl,'_blank')}
  if(t.dataset.del&&confirm('Delete this record?')){const {error}=await db.from(c.table).delete().eq('id',t.dataset.del);if(error)alert(error.message);else crud(el,c)}}}

// ---------- Site bills: water, electricity, security, hired equipment ----------
const BILLT=['water','electricity','security','hired_equipment','other'];
const billSt=r=>r.status!=='paid'&&r.due_date&&r.due_date<today()?'overdue':r.status;
function billsCfg(after){const mg=BILLM.includes(P.role),f=[
 T('bill_type','Bill',{t:'select',o:BILLT,req:1}),T('provider','Provider / supplier'),T('period_label','Period (e.g. Oct 2026)'),
 T('amount','Amount',{t:'number',req:1,inline:mg}),T('due_date','Due',{t:'date',inline:mg}),T('paid_by','Paid by',{t:'select',o:['contractor','client'],req:1}),
 T('equipment_id','Hired item',{t:'ref',ref:{table:'equipment',label:'name'}}),T('notes','Notes')];
 if(mg)f.push(T('amount_paid','Paid so far',{t:'number',inline:1}),T('paid_on','Paid on',{t:'date',inline:1}),T('method','Method',{t:'select',o:PAY,inline:1}),T('ref','Reference',{inline:1}),T('proof_path','Receipt / proof',{file:1}));
 f.push(T('status','Status',{add:0,r:x=>{const s=billSt(x);return `<span class="${s==='overdue'?'warn':''}">${nm(s)}</span>`}}),
  T('updated_by','Updated by',{t:'ref',add:0,ref:{table:'profiles',label:'full_name',all:1}}));
 if(mg)f.push(T('id','',{add:0,r:x=>x.status!=='paid'?`<button class="mini" data-pay="${x.id}" data-amt="${x.amount}">${x.status==='awaiting_confirmation'?'Confirm paid':'Mark paid'}</button>`:''}));
 return {title:'Site bills',note:'Water, electricity, security and hired equipment. Whoever has the bill records it; the site manager or contractor records payment. Choose who pays: contractor or client.',
  table:'site_bills',order:'due_date',asc:1,total:'amount',totalLabel:'Total billed',edit:()=>mg||P.role==='foreman',noDel:!mg,reload:1,fields:f,after}}
async function billsTab(el){if(P.role==='client')return billsClient(el);
 el.innerHTML='<div id="bk"></div><div id="bc"></div>';const bc=$('bc');
 const k=async()=>{const {data}=await db.from('site_bills').select('amount,amount_paid,status,due_date,paid_by').eq('site_id',SITE),B=data||[],cl=B.filter(b=>b.paid_by==='client');
  $('bk').innerHTML=kp([['Total billed',KES(sum(B,'amount'))],['Paid',KES(sum(B,'amount_paid'))],['Balance',KES(sum(B,'amount')-sum(B,'amount_paid'))],
   ['Overdue bills',B.filter(b=>b.status!=='paid'&&b.due_date&&b.due_date<today()).length],['Client still to pay',KES(sum(cl,'amount')-sum(cl,'amount_paid'))],['Awaiting confirmation',B.filter(b=>b.status==='awaiting_confirmation').length]])};
 const cfg=billsCfg(k);
 bc.addEventListener('click',async e=>{const id=e.target.dataset.pay;if(!id)return;
  const {error}=await db.from('site_bills').update({amount_paid:+e.target.dataset.amt,paid_on:today()}).eq('id',id);if(error)alert(error.message);else crud(bc,cfg)});
 await crud(bc,cfg)}
async function billsClient(el){const {data,error}=await db.from('site_bills').select('*').eq('site_id',SITE).eq('paid_by','client').order('due_date',{ascending:true});if(error)throw error;
 const B=data||[],open=B.filter(b=>b.status==='pending'||b.status==='partly_paid');
 el.innerHTML=kp([['Bills for you to pay',KES(sum(B,'amount')-sum(B,'amount_paid'))],['Paid',KES(sum(B,'amount_paid'))],['Overdue',B.filter(b=>b.status!=='paid'&&b.due_date&&b.due_date<today()).length],['Awaiting confirmation',B.filter(b=>b.status==='awaiting_confirmation').length]])+
 (open.length?`<div class="box"><b>I have paid a bill</b><div class="row"><div><label>Bill</label><select id="bb">${open.map(b=>`<option value="${b.id}">${nm(b.bill_type)} ${esc(b.period_label||'')} - ${KES(b.amount-b.amount_paid)}</option>`).join('')}</select></div>
  <div><label>Method</label><select id="bm">${PAY.map(o=>`<option value="${o}">${nm(o)}</option>`).join('')}</select></div><div><label>Reference</label><input id="br"></div><div><label>Receipt (photo or PDF)</label><input type="file" id="bf"></div></div>
  <div class="err" id="berr"></div><button class="mini" id="bgo">Send to contractor</button></div>`:'')+
 `<div class="box scroll"><h3>Bills for you to pay</h3><table><tr><th>Bill</th><th>Provider</th><th>Period</th><th>Amount</th><th>Paid so far</th><th>Due</th><th>Status</th><th>Proof</th></tr>${B.map(b=>`<tr><td>${nm(b.bill_type)}</td><td>${esc(b.provider)}</td><td>${esc(b.period_label)}</td><td>${Number(b.amount).toLocaleString()}</td><td>${Number(b.amount_paid).toLocaleString()}</td><td>${D(b.due_date)}</td><td class="${billSt(b)==='overdue'?'warn':''}">${nm(billSt(b))}</td><td>${b.proof_path?`<a href="#" data-open="${esc(b.proof_path)}">View</a>`:'-'}</td></tr>`).join('')||'<tr><td colspan=8>No bills assigned to you.</td></tr>'}</table></div>`;
 const go=el.querySelector('#bgo');
 if(go)go.onclick=async()=>{let path=null;const file=$('bf').files[0];$('berr').textContent='';
  if(file){path=`${SITE}/bills/${Date.now()}_${file.name.replace(/[^\w.\-]/g,'_')}`;const up=await db.storage.from('site-docs').upload(path,await shrink(file));if(up.error)return $('berr').textContent=up.error.message}
  const {error}=await db.rpc('submit_bill_payment',{p_bill:$('bb').value,p_method:$('bm').value,p_ref:$('br').value||null,p_proof:path});
  if(error)return $('berr').textContent=error.message;billsClient(el)};
 el.onclick=async e=>{const o=e.target.dataset.open;if(o){e.preventDefault();const s=await db.storage.from('site-docs').createSignedUrl(o,3600);if(s.error)alert(s.error.message);else window.open(s.data.signedUrl,'_blank')}}}

// Back button: remembers each module and tab, so it (and the phone's back swipe) returns to the previous screen
history.replaceState(null,'');
const backB=document.createElement('button');backB.className='mini';backB.textContent='← Back';backB.disabled=true;backB.style.marginBottom='10px';backB.onclick=()=>history.back();$('content').prepend(backB);
let trackT;
function track(){clearTimeout(trackT);trackT=setTimeout(()=>{const s=history.state;
 if(!s)history.replaceState({m:CUR,t:TI,n:0},'');else if(s.m!==CUR||s.t!==TI)history.pushState({m:CUR,t:TI,n:s.n+1},'');
 backB.disabled=!history.state.n},0)}
addEventListener('popstate',e=>{const s=e.state;if(!s)return;openMod(s.m);if(s.t)showTab(s.t)});
