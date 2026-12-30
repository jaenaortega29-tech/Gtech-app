// Optional feature screens. Each one is hidden when its switch is off (More > Features).
const APPROVERS=['contractor','site_manager'];
const palette=[(window.THEME?THEME.hex():'#d97706'),'#374151','#0ea5e9','#16a34a','#a855f7','#dc2626','#eab308'];
const ddays=(a,b)=>Math.round((new Date(b)-new Date(a))/864e5);

// ---------- Features admin ----------
async function featuresTab(el){await loadFeatures();
 el.innerHTML=`<p class="sub">Switch optional parts of the system on or off. A switched-off feature disappears from the menus and stops running in the database. Your data is kept.</p>`+
 `<div class="box">${FEATS.map(f=>`<div class="r" style="cursor:default"><div style="flex:1"><b>${esc(f.label)}</b><span>${esc(f.description||'')}</span></div><button class="mini ${f.enabled?'fon':'foff'}" data-f="${f.key}" data-on="${f.enabled?1:0}">${f.enabled?'Enabled':'Disabled'}</button></div>`).join('')||'<p>Run sql/08_features.sql first.</p>'}</div>`;
 el.onclick=async e=>{const k=e.target.dataset.f;if(!k)return;const on=e.target.dataset.on!=='1';
  const {error}=await db.from('app_features').update({enabled:on}).eq('key',k);if(error)return alert(error.message);location.reload()}}

// ---------- Notifications ----------
async function refreshBadge(gen){if(!feat('notifications'))return;
 try{if(gen)await db.rpc('generate_alerts');const {count}=await db.from('notifications').select('id',{count:'exact',head:true}).eq('read',false);
  const s=document.querySelector('#m_notif span');if(s)s.textContent=count?`${count} new`:'Alerts and approvals'}catch(e){}}
async function notifTab(el){const {data,error}=await db.from('notifications').select('*').order('created_at',{ascending:false}).limit(100);if(error)throw error;const N=data||[];
 el.innerHTML=`<div class="box"><button class="mini" id="nall">Mark all as read</button></div>`+(N.map(n=>`<div class="box al ${n.read?'':'unread'}" data-n="${n.id}" style="cursor:pointer"><b>${esc(n.title)}</b><span>${esc(n.body||'')}</span><br><span>${new Date(n.created_at).toLocaleString()}</span></div>`).join('')||'<div class="box">Nothing yet.</div>');
 el.onclick=async e=>{if(e.target.id==='nall'){await db.from('notifications').update({read:true}).eq('read',false);notifTab(el);refreshBadge();return}
  const b=e.target.closest('[data-n]');if(b&&b.classList.contains('unread')){await db.from('notifications').update({read:true}).eq('id',b.dataset.n);b.classList.remove('unread');refreshBadge()}}}

// ---------- Dashboard ----------
let CH=[];
function loadChart(){return window.Chart?Promise.resolve():new Promise((res,rej)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';s.onload=res;s.onerror=()=>rej(new Error('Could not load the chart library. Check your internet connection.'));document.head.appendChild(s)})}
async function dashTab(el){await loadChart();CH.forEach(c=>c.destroy());CH=[];
 const T=t=>db.from(t),R=await Promise.all([T('sites').select('contract_value,start_date,planned_end').eq('id',SITE).single(),T('daily_reports').select('report_date,progress_pct').eq('site_id',SITE).order('report_date'),
  T('v_weekly_report').select('week_start,material_spend,labour_spend').eq('site_id',SITE).order('week_start'),T('v_receipt_costs').select('total_cost').eq('site_id',SITE),
  T('daily_labour').select('amount_paid').eq('site_id',SITE),T('labour_payments').select('amount').eq('site_id',SITE),T('subcontract_payments').select('amount').eq('site_id',SITE),
  T('site_bills').select('amount_paid,paid_by').eq('site_id',SITE),T('invoices').select('amount').eq('site_id',SITE),T('client_payments').select('amount').eq('site_id',SITE),
  T('boq_items').select('amount').eq('site_id',SITE).eq('kind','main')]);
 const g=i=>R[i].data||[],S=R[0].data||{},reps=g(1),wk=g(2),mt=sum(g(3),'total_cost'),lb=sum(g(4),'amount_paid'),lo=sum(g(5),'amount'),sb=sum(g(6),'amount'),
  bp=sum(g(7).filter(b=>b.paid_by==='contractor'),'amount_paid'),spent=mt+lb+lo+sb+bp,bq=sum(g(10),'amount'),cv=Number(S.contract_value||0),inv=sum(g(8),'amount'),rec=sum(g(9),'amount'),
  L=reps[reps.length-1],prog=L&&L.progress_pct!=null?Number(L.progress_pct):null,
  tot=S.start_date&&S.planned_end?ddays(S.start_date,S.planned_end):null,els=S.start_date?Math.max(0,ddays(S.start_date,today())):null,tp=tot>0&&els!=null?Math.min(100,els/tot*100):null,
  ev=prog!=null?bq*prog/100:null,cpi=ev!=null&&spent>0?ev/spent:null,spi=prog!=null&&tp>0?prog/tp:null,eac=prog>0?spent/(prog/100):null;
 el.innerHTML=kp([['Budget (BOQ)',KES(bq)],['Spent so far',KES(spent)],['Forecast final cost',eac!=null?KES(eac):'-'],['Work complete',prog!=null?prog+'%':'-'],['Cost index (CPI)',cpi!=null?cpi.toFixed(2):'-'],['Schedule index (SPI)',spi!=null?spi.toFixed(2):'-']])+
 `<div class="box">${cpi==null&&spi==null?'Add BOQ items, daily reports and site dates to see performance.':[cpi!=null?(cpi>=1?'Cost: the money spent is in line with the work done.':'<span class="warn">Cost: spending is ahead of the work done. Check materials and labour.</span>'):'',spi!=null?(spi>=1?'Schedule: on or ahead of plan.':'<span class="warn">Schedule: behind plan.</span>'):''].filter(Boolean).join('<br>')}<p class="sub">CPI = value of work done (BOQ x progress) / money spent. SPI = work complete / time used. Above 1.00 is good.</p></div>`+
 `<div class="row"><div class="box"><h3>Spend by category</h3><div class="chartbox"><canvas id="c1"></canvas></div></div><div class="box"><h3>Weekly spend</h3><div class="chartbox"><canvas id="c2"></canvas></div></div></div>`+
 `<div class="row"><div class="box"><h3>Progress against plan</h3><div class="chartbox"><canvas id="c3"></canvas></div></div><div class="box"><h3>Budget and cash</h3><div class="chartbox"><canvas id="c4"></canvas></div></div></div>`+
 (feat('exports')?'<button class="mini" id="dprint">Print / save as PDF</button>':'');
 const mk=(id,cfg)=>CH.push(new Chart($(id),{...cfg,options:{maintainAspectRatio:false,...(cfg.options||{})}}));
 mk('c1',{type:'doughnut',data:{labels:['Materials','Labour (daily)','Labour (other)','Subcontractors','Site bills'],datasets:[{data:[mt,lb,lo,sb,bp],backgroundColor:palette}]}});
 mk('c2',{type:'bar',data:{labels:wk.map(w=>D(w.week_start)),datasets:[{label:'Materials',data:wk.map(w=>+w.material_spend),backgroundColor:(window.THEME?THEME.hex():'#d97706')},{label:'Labour',data:wk.map(w=>+w.labour_spend),backgroundColor:'#374151'}]},options:{scales:{x:{stacked:true},y:{stacked:true}}}});
 const plan=d=>S.start_date&&tot>0?Math.max(0,Math.min(100,ddays(S.start_date,d)/tot*100)):null,ds=[{label:'Actual %',data:reps.map(r=>r.progress_pct==null?null:+r.progress_pct),borderColor:(window.THEME?THEME.hex():'#d97706'),backgroundColor:(window.THEME?THEME.hex():'#d97706'),tension:.2,spanGaps:true}];
 if(tot>0)ds.push({label:'Planned %',data:reps.map(r=>plan(r.report_date)),borderColor:'#9ca3af',borderDash:[6,4],pointRadius:0});
 mk('c3',{type:'line',data:{labels:reps.map(r=>D(r.report_date)),datasets:ds},options:{scales:{y:{min:0,max:100}}}});
 mk('c4',{type:'bar',data:{labels:['Contract','BOQ budget','Spent','Invoiced','Received'],datasets:[{data:[cv,bq,spent,inv,rec],backgroundColor:['#374151','#9ca3af','#dc2626','#0ea5e9','#16a34a']}]},options:{plugins:{legend:{display:false}}}});
 const pb=$('dprint');if(pb)pb.onclick=()=>printHTML('Site summary',kp([['Budget (BOQ)',KES(bq)],['Spent',KES(spent)],['Forecast final cost',eac!=null?KES(eac):'-'],['Work complete',prog!=null?prog+'%':'-'],['CPI',cpi!=null?cpi.toFixed(2):'-'],['SPI',spi!=null?spi.toFixed(2):'-']])+
  tableHTML(['Item','Amount (KES)'],[['Materials',mt],['Labour (daily pay)',lb],['Labour (other)',lo],['Subcontractors',sb],['Site bills',bp],['Contract value',cv],['Invoiced',inv],['Received',rec]].map(r=>[r[0],Math.round(r[1]).toLocaleString()])))}

// ---------- Material loss alerts ----------
async function lossTab(el){const [us,rc,ma,sk]=await Promise.all([db.from('daily_material_usage').select('material_id,qty_used,used_on').eq('site_id',SITE),
  db.from('v_receipt_costs').select('material_id,material_name,qty,unit_price,received_date,delivery_note_no,supplier_name').eq('site_id',SITE),
  db.from('materials').select('id,name,default_price,unit'),db.from('v_site_stock').select('*').eq('site_id',SITE)]);
 const U=us.data||[],Rc=rc.data||[],M=Object.fromEntries((ma.data||[]).map(m=>[m.id,m])),K=sk.data||[],A=[];let risk=0;
 K.forEach(k=>{const m=M[k.material_id],dp=m?Number(m.default_price):0;
  if(Number(k.in_stock)<0){const v=-k.in_stock*dp;risk+=v;A.push({s:3,t:`${k.material_name}: used ${-k.in_stock} more than was received`,d:`Usage is recorded without a matching delivery (about ${KES(v)}). A delivery may be missing, or usage was over-reported.`})}
  else if(Number(k.received)>0&&Number(k.in_stock)<=Number(k.received)*0.1)A.push({s:1,t:`${k.material_name}: running low`,d:`${k.in_stock} left of ${k.received} received. Plan the next delivery.`})});
 const by={};U.forEach(u=>{const d=(by[u.material_id]=by[u.material_id]||{});d[u.used_on]=(d[u.used_on]||0)+Number(u.qty_used)});
 Object.entries(by).forEach(([id,days])=>{const v=Object.values(days);if(v.length<4)return;const avg=v.reduce((a,b)=>a+b,0)/v.length;
  Object.entries(days).forEach(([d,q])=>{if(q>avg*2.5)A.push({s:2,t:`${M[id]?M[id].name:'Material'}: unusual usage on ${D(d)}`,d:`${q} used that day against a usual ${avg.toFixed(1)}. Check the work done and the stock count.`})})});
 Rc.forEach(r=>{const m=M[r.material_id],dp=m?Number(m.default_price):0,up=Number(r.unit_price);if(dp>0&&up>0&&Math.abs(up-dp)/dp>0.15)A.push({s:2,t:`${r.material_name}: price ${up>dp?'above':'below'} the usual on ${D(r.received_date)}`,d:`${KES(up)} against ${KES(dp)} from ${r.supplier_name}. Confirm the invoice.`})});
 const dn={};Rc.forEach(r=>{if(r.delivery_note_no)(dn[r.delivery_note_no]=dn[r.delivery_note_no]||[]).push(r)});
 Object.entries(dn).forEach(([n,a])=>{if(a.length>1)A.push({s:3,t:`Delivery note ${n} used ${a.length} times`,d:'The same note may have been entered twice, or reused for different deliveries.'})});
 const sm={};Rc.forEach(r=>{const k=[r.material_id,r.received_date,r.supplier_name,r.qty].join('|');(sm[k]=sm[k]||[]).push(r)});
 Object.values(sm).forEach(a=>{if(a.length>1&&!a[0].delivery_note_no)A.push({s:2,t:`${a[0].material_name}: same delivery entered ${a.length} times on ${D(a[0].received_date)}`,d:'Same material, supplier and quantity on one day with no delivery note.'})});
 A.sort((a,b)=>b.s-a.s);const cls=['lo','','','hi'];
 el.innerHTML=kp([['High priority',A.filter(a=>a.s===3).length],['To check',A.filter(a=>a.s===2).length],['Notices',A.filter(a=>a.s===1).length],['Possible loss (priced)',KES(risk)]])+
 (A.map(a=>`<div class="box al ${cls[a.s]}"><b>${esc(a.t)}</b><span>${esc(a.d)}</span></div>`).join('')||'<div class="box">No problems found in the current records.</div>')}

// ---------- Cash requests ----------
async function cashTab(el){const mg=APPROVERS.includes(P.role);
 const [r,pf]=await Promise.all([db.from('cash_requests').select('*').eq('site_id',SITE).order('created_at',{ascending:false}),db.from('profiles').select('id,full_name')]);if(r.error)throw r.error;
 const C=r.data||[],N=Object.fromEntries((pf.data||[]).map(p=>[p.id,p.full_name||'-'])),pend=C.filter(c=>c.status==='pending'),st={pending:'Waiting',approved:'Approved',rejected:'Rejected',disbursed:'Sent'};
 el.innerHTML=kp([['Waiting for approval',pend.length],['Amount waiting',KES(sum(pend,'amount'))],['Approved, not sent',KES(sum(C.filter(c=>c.status==='approved'),'amount'))],['Sent in total',KES(sum(C.filter(c=>c.status==='disbursed'),'amount'))]])+
 `<div class="box"><b>New cash request</b><div class="row"><div><label>Needed on</label><input type="date" id="cn" value="${iso(new Date(Date.now()+864e5))}"></div><div><label>Amount (KES)</label><input type="number" id="ca"></div><div><label>What for</label><input id="cp"></div></div><div class="err" id="cerr2"></div><button class="mini" id="cgo">Send request</button></div>`+
 `<div class="box scroll"><h3>Requests</h3><table><tr><th>Needed</th><th>Amount</th><th>For</th><th>By</th><th>Status</th><th>Note</th>${mg?'<th></th>':''}</tr>${C.map(c=>`<tr><td>${D(c.needed_for)}</td><td>${Number(c.amount).toLocaleString()}</td><td>${esc(c.purpose)}${c.report_id?' <small>(daily report)</small>':''}</td><td>${esc(N[c.requested_by])}</td><td class="${c.status==='rejected'?'warn':''}">${st[c.status]}</td><td>${esc(c.decision_note||c.disbursed_ref||'')}</td>`+
  (mg?`<td>${c.status==='pending'?`<button class="mini" data-d="approved" data-id="${c.id}">Approve</button> <button class="mini" data-d="rejected" data-id="${c.id}">Reject</button>`:c.status==='approved'?`<button class="mini" data-d="disbursed" data-id="${c.id}">Mark sent</button>`:''}</td>`:'')+`</tr>`).join('')||'<tr><td colspan=7>No requests yet.</td></tr>'}</table></div>`;
 el.onclick=async e=>{const t=e.target;
  if(t.id==='cgo'){const a=+$('ca').value;if(!(a>0))return $('cerr2').textContent='Enter the amount';
   const {error,queued}=await insertOrQueue('cash_requests',{site_id:SITE,needed_for:$('cn').value,amount:a,purpose:$('cp').value||null,requested_by:P.id});
   if(error)return $('cerr2').textContent=error.message;if(queued)return $('cerr2').innerHTML='<span class="ok">Saved on this phone. It sends when you are online.</span>';return cashTab(el)}
  if(t.dataset.d){const s=t.dataset.d,u={status:s};
   if(s==='rejected'){const n=prompt('Reason for rejecting (optional)');if(n===null)return;u.decision_note=n||null}
   if(s==='disbursed'){const n=prompt('How was it sent? e.g. M-Pesa code (optional)');if(n===null)return;u.disbursed_ref=n||null}
   const {error}=await db.from('cash_requests').update(u).eq('id',t.dataset.id);if(error)alert(error.message);else cashTab(el)}}}

// ---------- M-Pesa ----------
async function mpesaTab(el){
 const t=await db.from('mpesa_transactions').select('*').eq('site_id',SITE).order('created_at',{ascending:false}).limit(200);if(t.error)throw t.error;
 const X=t.data||[],inn=sum(X.filter(x=>x.direction==='in'),'amount'),out=sum(X.filter(x=>x.direction==='out'),'amount');
 el.innerHTML=kp([['Received by M-Pesa',KES(inn)],['Paid out by M-Pesa',KES(out)],['Transactions',X.length]])+
 `<div class="box"><b>Record an M-Pesa transaction</b><div class="row"><div><label>M-Pesa code</label><input id="mc" maxlength="10" placeholder="e.g. SGL4X7K2QP" style="text-transform:uppercase"></div><div><label>Direction</label><select id="md"><option value="in">Received</option><option value="out">Paid out</option></select></div>
 <div><label>Amount</label><input type="number" id="ma"></div><div><label>Phone</label><input id="mp"></div><div><label>For</label><select id="mu">${['client_payment','boq_payment','labour','supplier','bill','other'].map(o=>`<option value="${o}">${nm(o)}</option>`).join('')}</select></div></div>
 <div><label>Note</label><input id="mn"></div><div class="err" id="merr"></div><button class="mini" id="mgo">Save</button></div>`+
 `<div class="box scroll"><h3>Transactions</h3><table><tr><th>Date</th><th>Code</th><th></th><th>Amount</th><th>Name / phone</th><th>For</th><th>Source</th></tr>${X.map(x=>`<tr><td>${D(x.txn_date||x.created_at.slice(0,10))}</td><td>${esc(x.code)}</td><td>${x.direction==='in'?'In':'Out'}</td><td>${Number(x.amount).toLocaleString()}</td><td>${esc([x.payee,x.phone].filter(Boolean).join(' · '))}</td><td>${nm(x.purpose)}</td><td>${esc(x.source)}</td></tr>`).join('')||'<tr><td colspan=7>Nothing recorded yet.</td></tr>'}</table></div>`;
 el.onclick=async e=>{const id=e.target.id;
  if(id==='mgo'){const code=$('mc').value.trim().toUpperCase(),a=+$('ma').value,er=m=>$('merr').textContent=m;er('');
   if(!/^[A-Z0-9]{10}$/.test(code))return er('An M-Pesa code has 10 letters and numbers.');if(!(a>0))return er('Enter the amount');
   const [c1,c2,c3]=await Promise.all([db.from('client_payments').select('id').eq('ref',code).limit(1),db.from('labour_payments').select('id').eq('ref',code).limit(1),db.from('site_bills').select('id').eq('ref',code).limit(1)]);
   const used=(c1.data||[]).length?'Client payments':(c2.data||[]).length?'Labour payments':(c3.data||[]).length?'Site bills':null;
   if(used&&!confirm(`This code is already used as a reference in ${used}. Save it here anyway?`))return;
   const {error}=await db.from('mpesa_transactions').insert({site_id:SITE,direction:$('md').value,code,amount:a,phone:$('mp').value||null,purpose:$('mu').value,note:$('mn').value||null});
   if(error)return er(error.code==='23505'?'This M-Pesa code is already recorded. It cannot be entered twice.':error.message);return mpesaTab(el)}}}

// ---------- Audit log ----------
async function auditTab(el){const {data,error}=await db.from('audit_log').select('*').or(`site_id.eq.${SITE},site_id.is.null`).order('at',{ascending:false}).limit(300);if(error)throw error;const L=data||[];
 const names=[...new Set(L.map(l=>l.table_name))].sort(),skip=['updated_at','updated_by','created_at','id'];
 const what=l=>{const o=l.old_data||{},n=l.new_data||{};
  if(l.action==='UPDATE')return Object.keys(n).filter(k=>!skip.includes(k)&&JSON.stringify(n[k])!==JSON.stringify(o[k])).map(k=>`${nm(k)}: ${o[k]??'-'} to ${n[k]??'-'}`).join('; ');
  return Object.entries(l.action==='DELETE'?o:n).filter(([k,v])=>v!=null&&!skip.includes(k)&&!/_id$|path/.test(k)).slice(0,6).map(([k,v])=>`${nm(k)}: ${v}`).join('; ')};
 const draw=f=>{$('alog').innerHTML=L.filter(l=>!f||l.table_name===f).map(l=>`<tr><td>${new Date(l.at).toLocaleString()}</td><td>${esc(l.user_name||'-')}</td><td>${nm(l.table_name)}</td><td>${l.action.toLowerCase()}</td><td>${esc(what(l)).slice(0,300)}</td></tr>`).join('')||'<tr><td colspan=5>No records.</td></tr>'};
 el.innerHTML=`<div class="box"><label>Show</label><select id="af"><option value="">All records</option>${names.map(n=>`<option value="${n}">${nm(n)}</option>`).join('')}</select></div><div class="box scroll"><h3>Audit log</h3><table><tr><th>When</th><th>Who</th><th>Record</th><th>Action</th><th>What changed</th></tr><tbody id="alog"></tbody></table></div>`;
 $('af').onchange=()=>draw($('af').value);draw('')}

// ---------- Timeline ----------
async function ganttTab(el){const [s,r]=await Promise.all([db.from('sites').select('start_date,planned_end').eq('id',SITE).single(),db.from('daily_reports').select('report_date,stage,progress_pct').eq('site_id',SITE).order('report_date')]);
 const S=s.data||{},R=r.data||[];if(!R.length&&!S.start_date){el.innerHTML='<div class="box">Set the start and planned end dates (More, Projects) and file daily reports to see the timeline.</div>';return}
 const st={};R.forEach(x=>{const k=x.stage||'other',o=st[k]=st[k]||{a:x.report_date,b:x.report_date};o.b=x.report_date});
 const L=R[R.length-1],prog=L&&L.progress_pct!=null?Number(L.progress_pct):null,start=S.start_date||R[0].report_date,t0=today();
 let proj=null;if(prog>0){const e=Math.max(1,ddays(start,t0));proj=iso(new Date(new Date(start).getTime()+e/(prog/100)*864e5))}
 const ds=[start,S.planned_end,R.length?R[R.length-1].report_date:null,t0,proj].filter(Boolean).sort(),min=ds[0],max=ds[ds.length-1],span=Math.max(1,ddays(min,max)),
  pc=d=>Math.max(0,Math.min(100,ddays(min,d)/span*100)),bar=(a,b,c)=>`<i class="${c||''}" style="left:${pc(a)}%;width:${Math.max(0.8,pc(b)-pc(a))}%"></i>`,td=`<b class="td" style="left:${pc(t0)}%"></b>`;
 const ticks=[];for(let i=0;i<=4;i++){const d=iso(new Date(new Date(min).getTime()+span*i/4*864e5));ticks.push(`<span style="left:${i*25}%">${D(d)}</span>`)}
 const late=proj&&S.planned_end&&proj>S.planned_end?ddays(S.planned_end,proj):null;
 el.innerHTML=kp([['Start',D(start)],['Planned end',D(S.planned_end)],['Projected finish',proj?D(proj):'-'],['Against plan',late==null?'-':late>0?late+' days late':'On time']])+
 `<div class="box gt"><div class="axis"><div style="position:relative;width:100%">${ticks.join('')}</div></div>`+
 (S.planned_end?`<div class="gr"><span>Planned</span><div class="trk">${bar(start,S.planned_end,'pl')}${td}</div></div>`:'')+
 Object.entries(st).sort((a,b)=>a[1].a<b[1].a?-1:1).map(([k,o])=>`<div class="gr"><span>${nm(k)}</span><div class="trk">${bar(o.a,o.b)}${td}</div></div>`).join('')+
 (proj?`<div class="gr"><span>Projected</span><div class="trk">${bar(start,proj,'pj')}${td}</div></div>`:'')+
 `<p class="sub">Red line is today. The projected finish assumes the work continues at the pace so far (${prog??'-'}% done).</p></div>`}

// ---------- Site gate (everyone except the contractor picks their site) ----------
function chooseSite(S){return new Promise(res=>{const d=document.createElement('div');d.style.cssText='position:fixed;inset:0;background:#f4f5f7;z-index:100;display:flex;align-items:center;justify-content:center;padding:16px';
 d.innerHTML=`<div class="box" style="max-width:420px;width:100%"><h3>Select your site</h3><p class="sub">Choose the site you are working on. You will only see that site's records.</p>${S.map(s=>`<button class="mini" style="display:block;width:100%;margin:6px 0;padding:12px" data-s="${s.id}">${esc(s.name)}</button>`).join('')}<button class="mini" style="background:#6b7280" id="gcl">Log out</button></div>`;
 d.onclick=e=>{const id=e.target.dataset.s;if(id){d.remove();res(id)}if(e.target.id==='gcl')logout()};document.body.appendChild(d)})}

// ---------- All sites overview (contractor only) ----------
async function portfolioTab(el){const T=t=>db.from(t);
 const R=await Promise.all([T('sites').select('id,name,location,start_date,planned_end,contract_value,status,project_type').order('name'),T('daily_reports').select('site_id,report_date,progress_pct').order('report_date',{ascending:false}).limit(2000),
  T('v_receipt_costs').select('site_id,total_cost'),T('daily_labour').select('site_id,amount_paid'),T('labour_payments').select('site_id,amount'),T('subcontract_payments').select('site_id,amount'),
  T('site_bills').select('site_id,amount_paid,paid_by,status,due_date'),T('cash_requests').select('site_id,status'),T('issues').select('site_id,status'),T('invoices').select('site_id,amount'),T('client_payments').select('site_id,amount')]);
 const g=i=>R[i].data||[],S=g(0).filter(s=>s.status!=='archived'),by=(a,k)=>a.reduce((o,r)=>(o[r.site_id]=(o[r.site_id]||0)+Number(r[k]||0),o),{}),
  last={};g(1).forEach(r=>{if(!last[r.site_id])last[r.site_id]=r});
 const mt=by(g(2),'total_cost'),lb=by(g(3),'amount_paid'),lo=by(g(4),'amount'),sb=by(g(5),'amount'),iv=by(g(9),'amount'),cp=by(g(10),'amount'),
  bp=by(g(6).filter(b=>b.paid_by==='contractor'),'amount_paid'),od={},cw={},oi={};
 g(6).forEach(b=>{if(b.status!=='paid'&&b.due_date&&b.due_date<today())od[b.site_id]=(od[b.site_id]||0)+1});
 g(7).forEach(c=>{if(c.status==='pending')cw[c.site_id]=(cw[c.site_id]||0)+1});g(8).forEach(i=>{if(i.status!=='closed')oi[i.site_id]=(oi[i.site_id]||0)+1});
 const sp=s=>(mt[s]||0)+(lb[s]||0)+(lo[s]||0)+(sb[s]||0)+(bp[s]||0),tp=s=>s.start_date&&s.planned_end&&new Date(s.planned_end)>new Date(s.start_date)?Math.max(0,Math.min(100,Math.round((new Date(today())-new Date(s.start_date))/(new Date(s.planned_end)-new Date(s.start_date))*100))):null;
 if(!S.length){el.innerHTML='<div class="box">No projects yet. Create one in More, then Projects.</div>';return}
 el.innerHTML=kp([['Projects',S.length],['Total contract amount',KES(S.reduce((a,s)=>a+(+s.contract_value||0),0))],['Spent on all sites',KES(S.reduce((a,s)=>a+sp(s.id),0))],['Invoiced',KES(S.reduce((a,s)=>a+(iv[s.id]||0),0))],['Received',KES(S.reduce((a,s)=>a+(cp[s.id]||0),0))],
  ['Overdue bills',Object.values(od).reduce((a,b)=>a+b,0)],['Cash requests waiting',Object.values(cw).reduce((a,b)=>a+b,0)]])+
 `<div class="box scroll"><h3>All projects</h3><table><tr><th>Project</th><th>Contract amount</th><th>Work done</th><th>Time used</th><th>Spent</th><th>Invoiced</th><th>Received</th><th>Overdue bills</th><th>Cash waiting</th><th>Open issues</th><th></th></tr>`+
 S.map(s=>{const l=last[s.id],w=l&&l.progress_pct!=null?Number(l.progress_pct):null,t=tp(s);return `<tr><td><b>${esc(s.name)}</b><br><small>${nm(s.project_type||'building')}${s.location?' · '+esc(s.location):''}</small></td><td>${s.contract_value?KES(s.contract_value):'-'}</td><td>${w!=null?w+'%':'-'}</td><td class="${t!=null&&w!=null&&t-w>15?'warn':''}">${t!=null?t+'%':'-'}</td><td>${KES(sp(s.id))}</td><td>${KES(iv[s.id])}</td><td>${KES(cp[s.id])}</td><td class="${od[s.id]?'warn':''}">${od[s.id]||0}</td><td>${cw[s.id]||0}</td><td>${oi[s.id]||0}</td><td><button class="mini" data-site="${s.id}">Open</button></td></tr>`}).join('')+`</table></div>`;
 el.onclick=e=>{const id=e.target.dataset.site;if(!id)return;SITE=id;$('site').value=id;sessionStorage.setItem('csmis_site',id);openMod('progress')}}

// ---------- Site team (contractor): who works on which site, and who the client is ----------
async function teamTab(el,sel){const [s,pf,mm]=await Promise.all([db.from('sites').select('id,name,client_id').order('name'),db.from('profiles').select('id,full_name,role').order('full_name'),db.from('site_members').select('site_id,user_id')]);
 const S=s.data||[],Pp=pf.data||[];if(!S.length){el.innerHTML='<div class="box">Create a project first (More, Projects).</div>';return}
 const cur=sel||sessionStorage.getItem('csmis_team')||S[0].id,site=S.find(x=>x.id==cur)||S[0],mem=new Set((mm.data||[]).filter(m=>m.site_id==site.id).map(m=>m.user_id)),
  team=Pp.filter(p=>['site_manager','qs','foreman'].includes(p.role)),clients=Pp.filter(p=>p.role==='client');
 el.innerHTML=`<p class="sub">Only the people ticked here can open this site. Set each person's role first under Users and roles. You, the contractor, can open every site.</p>`+
 `<div class="box"><label>Site</label><select id="ts">${S.map(x=>`<option value="${x.id}" ${x.id==site.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select>`+
 `<label>Client for this site</label><select id="tc"><option value="">-</option>${clients.map(c=>`<option value="${c.id}" ${c.id==site.client_id?'selected':''}>${esc(c.full_name||'Unnamed')}</option>`).join('')}</select></div>`+
 `<div class="box scroll"><h3>Team on ${esc(site.name)}</h3><table><tr><th>Name</th><th>Role</th><th>On this site</th></tr>${team.map(p=>`<tr><td>${esc(p.full_name||'Unnamed')}</td><td>${nm(p.role)}</td><td><input type="checkbox" style="width:auto" data-u="${p.id}" ${mem.has(p.id)?'checked':''}></td></tr>`).join('')||'<tr><td colspan=3>No site managers, QS or foremen yet. Ask them to sign up, then set their role under Users and roles.</td></tr>'}</table></div>`;
 $('ts').onchange=()=>{sessionStorage.setItem('csmis_team',$('ts').value);teamTab(el,$('ts').value)};
 $('tc').onchange=async()=>{const {error}=await db.from('sites').update({client_id:$('tc').value||null}).eq('id',site.id);if(error)alert(error.message)};
 el.onchange=async e=>{const u=e.target.dataset.u;if(!u)return;const {error}=e.target.checked?await db.from('site_members').insert({site_id:site.id,user_id:u}):await db.from('site_members').delete().eq('site_id',site.id).eq('user_id',u);if(error){alert(error.message);e.target.checked=!e.target.checked}}}

// ---------- Quick ledger: log many items in one list, the system adds them up ----------
function parseLedger(text){const out=[],dt=/^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})$/,num=v=>{const n=parseFloat(String(v||'').replace(/,/g,''));return isNaN(n)?null:n};
 const fixd=d=>{const m=(d||'').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:(d||'')};
 text.split(/\n/).map(l=>l.trim().replace(/(\d),(\d{3})(?!\d)/g,'$1$2')).filter(Boolean).forEach(l=>{let item=null,q=null,p=null,d='';
  if(/[,;\t]/.test(l)){const a=l.split(/[,;\t]+/).map(x=>x.trim());if(dt.test(a[a.length-1]))d=fixd(a.pop());
   if(num(a[0])!=null&&num(a[1])==null){q=num(a[0]);item=a[1];p=num(a[2])}else{item=a[0];q=num(a[1]);p=num(a[2])}}
  else{const m=l.match(/^(\d[\d,]*(?:\.\d+)?)\s*(?:x|×|trips?|bags?|pcs|pieces?|lengths?|rolls?)?\s+(.+?)(?:\s+(?:@|at)\s*(\d[\d,]*(?:\.\d+)?))?(?:\s+(\d{4}-\d{2}-\d{2}))?$/i);
   if(m){q=num(m[1]);item=m[2];p=num(m[3]);d=m[4]||''}}
  if(item&&q>0)out.push({item:item.trim(),q,p,d})});return out}

async function bulkTab(el){
 const [ma,su,rc]=await Promise.all([db.from('materials').select('*').order('name'),db.from('suppliers').select('id,name').order('name'),
  db.from('v_receipt_costs').select('received_date,material_name,qty,unit,unit_price,total_cost,supplier_name').eq('site_id',SITE).order('created_at',{ascending:false}).limit(12)]);
 let M=ma.data||[];const canNew=['contractor','site_manager'].includes(P.role),k=s=>String(s||'').toLowerCase().trim(),
  find=q=>{q=k(q);if(!q)return null;return M.find(m=>k(m.name)===q)||M.find(m=>k(m.name).includes(q))||M.find(m=>q.split(/\s+/).every(w=>k(m.name).includes(w)))||null};
 el.innerHTML=`<div class="box"><b>Quick ledger</b><p class="sub">List everything in one go. The system works out each line and the grand total, then saves them all with their dates.</p>
 <div class="row"><div><label>This list is</label><select id="bm"><option value="in">Delivered / bought</option><option value="out">Used on site</option></select></div>
 <div><label>Date for new rows</label><input type="date" id="bd" value="${today()}"></div>
 <div id="bsw"><label>Supplier (optional)</label><select id="bs"><option value="">Not stated</option>${(su.data||[]).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
 <div id="bdw"><label>Delivery note no. (optional)</label><input id="bdn"></div></div>
 <div class="scroll"><table><thead><tr><th>Date</th><th>Item</th><th>Qty</th><th>Unit</th><th>Unit price</th><th>Total</th><th></th></tr></thead><tbody id="bb"></tbody>
 <tfoot><tr><th colspan="5" style="text-align:right" id="bgl">Grand total</th><th id="bg">0</th><th></th></tr></tfoot></table></div>
 <datalist id="bl">${M.map(m=>`<option value="${esc(m.name)}">`).join('')}</datalist>
 <button class="mini" id="badd">+ Add row</button>
 <details style="margin:10px 0"><summary>Paste a list instead</summary><p class="sub">One item per line, for example:<br>4 ballast @ 30000<br>600 cement @ 850<br>Steel bar D12, 200, 1100, 2026-11-18</p><textarea id="bp" rows="5" style="width:100%"></textarea><button class="mini" id="bpa">Add these to the list</button></details>
 <div class="err" id="berr3"></div><button class="mini" id="bsave">Save all</button></div>
 <div class="box scroll"><h3>Latest deliveries</h3><table><tr><th>Date</th><th>Item</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Supplier</th></tr>${(rc.data||[]).map(r=>`<tr><td>${D(r.received_date)}</td><td>${esc(r.material_name)}</td><td>${r.qty} ${esc(r.unit)}</td><td>${Number(r.unit_price||0).toLocaleString()}</td><td>${Number(r.total_cost||0).toLocaleString()}</td><td>${esc(r.supplier_name)}</td></tr>`).join('')||'<tr><td colspan=6>Nothing yet.</td></tr>'}</table></div>`;
 const bb=$('bb'),err=m=>$('berr3').innerHTML=m,r2=n=>Math.round(n*100)/100;
 const total=()=>{const t=[...bb.querySelectorAll('.t')].reduce((a,i)=>a+(+i.value||0),0);$('bg').textContent=Math.round(t).toLocaleString()};
 const addRow=(d={})=>{const tr=document.createElement('tr');tr.innerHTML=`<td><input type="date" class="d" value="${d.d||$('bd').value}"></td><td><input class="i" list="bl" placeholder="e.g. Ballast" value="${esc(d.item||'')}"></td><td><input class="q" type="number" step="any" value="${d.q||''}" style="width:80px"></td><td class="u">-</td><td><input class="p" type="number" step="any" value="${d.p??''}" style="width:100px"></td><td><input class="t" type="number" step="any" style="width:110px"></td><td><button class="mini x">x</button></td>`;
  bb.appendChild(tr);fill(tr,true);return tr};
 const fill=(tr,init)=>{const i=tr.querySelector('.i'),q=tr.querySelector('.q'),p=tr.querySelector('.p'),t=tr.querySelector('.t'),m=find(i.value);tr.querySelector('.u').textContent=m?m.unit:(i.value?'new item':'-');
  if(m&&(p.value===''||init&&p.value==='')){p.value=m.default_price}if(q.value&&p.value!=='')t.value=r2(q.value*p.value);total()};
 bb.oninput=e=>{const tr=e.target.closest('tr'),c=e.target.className;if(c==='t'){const q=+tr.querySelector('.q').value;if(q>0)tr.querySelector('.p').value=r2(e.target.value/q);total()}
  else if(c==='i'){tr.querySelector('.p').value=tr.querySelector('.p').dataset.set?tr.querySelector('.p').value:'';fill(tr)}else{if(c==='p')e.target.dataset.set=1;fill(tr)}};
 bb.onclick=e=>{if(e.target.classList.contains('x')){e.target.closest('tr').remove();total()}};
 $('badd').onclick=()=>addRow();$('bpa').onclick=()=>{const L=parseLedger($('bp').value);if(!L.length)return err('Nothing could be read. Use lines like: 4 ballast @ 30000');L.forEach(x=>addRow(x));$('bp').value='';err('')};
 $('bm').onchange=()=>{const o=$('bm').value==='out';$('bsw').style.display=$('bdw').style.display=o?'none':'';$('bgl').textContent=o?'Estimated value used (catalog prices)':'Grand total'};
 addRow();addRow();
 $('bsave').onclick=async()=>{err('');const mode=$('bm').value,rows=[...bb.children].map(tr=>({d:tr.querySelector('.d').value||$('bd').value,item:tr.querySelector('.i').value.trim(),q:+tr.querySelector('.q').value,p:+tr.querySelector('.p').value||0})).filter(r=>r.item||r.q);
  if(!rows.length)return err('Add at least one item');if(rows.some(r=>!r.item||!(r.q>0)))return err('Every row needs an item and a quantity');
  const miss=[...new Set(rows.filter(r=>!find(r.item)).map(r=>r.item))];
  if(miss.length){if(!canNew)return err('These items are not in the catalog: '+esc(miss.join(', '))+'. Ask the site manager to add them.');
   if(!confirm('Add these new items to the catalog?\n'+miss.join('\n')))return;
   for(const n of miss){const r=rows.find(x=>x.item===n),unit=/trip|ballast|sand|stone|hardcore/i.test(n)?'trip':/cement|bag/i.test(n)?'bag':'piece';
    const {error}=await db.from('materials').insert({name:n,category:'other',unit,default_price:r.p||0});if(error)return err(esc(error.message))}
   M=(await db.from('materials').select('*').order('name')).data||M}
  const sup=$('bs').value||null,dn=$('bdn').value.trim()||null,tbl=mode==='in'?'material_receipts':'daily_material_usage',
   pay=rows.map(r=>{const m=find(r.item);return mode==='in'?{site_id:SITE,material_id:m.id,supplier_id:sup,received_date:r.d,qty:r.q,unit_price:r.p>0?r.p:null,delivery_note_no:dn,received_by:P.id}:{site_id:SITE,material_id:m.id,qty_used:r.q,used_on:r.d}});
  const tot=rows.reduce((a,r)=>a+r.q*(r.p||0),0);let queued=false;
  const queueAll=async()=>{for(const r of pay)await OQ.add({kind:'insert',table:tbl,row:r});banner();queued=true};
  if(feat('offline')&&!navigator.onLine)await queueAll();
  else{const {error}=await db.from(tbl).insert(pay);if(error){if(feat('offline')&&isNet(error))await queueAll();else return err(esc(error.message))}}
  const msg=`<span class="ok">${queued?'Saved on this phone, it uploads when you are online. ':'Saved. '}${rows.length} item${rows.length>1?'s':''}, ${mode==='in'?'total':'estimated value'} ${KES(tot)}.</span>`;
  if(queued){bb.innerHTML='';addRow();addRow();total();err(msg)}else{await bulkTab(el);$('berr3').innerHTML=msg}}}
