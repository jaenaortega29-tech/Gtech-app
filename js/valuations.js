// Change orders (variations) and interim payment certificates with retention.
const COST = { draft: 'Draft', submitted: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected' };
const num = n => Math.round(Number(n || 0)).toLocaleString();
async function contractFigures() {
  const [s, c] = await Promise.all([db.from('sites').select('name,location,contract_value,contract_ref').eq('id', SITE).single(), db.from('change_orders').select('amount,status').eq('site_id', SITE)]);
  const site = s.data || {}, orig = Number(site.contract_value || 0), vars = sum((c.data || []).filter(x => x.status === 'approved'), 'amount');
  return { site, orig, vars, revised: orig + vars };
}

// ---------- Change orders ----------
async function changeOrdersTab(el) {
  const [cf, r] = await Promise.all([contractFigures(), db.from('change_orders').select('*').eq('site_id', SITE).order('created_at', { ascending: true })]);
  if (r.error) throw r.error;
  const rows = r.data || [], mg = MGMT.includes(P.role), fin = FIN.includes(P.role), nextNo = 'CO-' + (rows.length + 1);
  el.innerHTML = kp([['Original contract', KES(cf.orig)], ['Approved changes', (cf.vars >= 0 ? '+' : '-') + KES(Math.abs(cf.vars))], ['Revised contract sum', KES(cf.revised)], ['Waiting for approval', rows.filter(x => x.status === 'submitted').length]]) +
    (mg ? `<div class="box"><b>New change order</b><p class="sub">Extra work is a positive amount. Work taken out is a negative amount. Once approved it changes the contract sum.</p>
 <div class="row"><div><label>No.</label><input id="co_no" value="${nextNo}"></div><div style="grid-column:span 2"><label>Title</label><input id="co_t" placeholder="e.g. Extra retaining wall"></div><div><label>Amount (KES)</label><input id="co_a" type="number" step="any"></div><div><label>Date</label><input id="co_d" type="date" value="${today()}"></div></div>
 <label>Details</label><textarea id="co_x" rows="2" style="width:100%"></textarea><div class="err" id="co_e"></div><button class="mini" id="co_go">Save as draft</button></div>` : '') +
    `<div class="box scroll"><h3>Change orders</h3><table><tr><th>No.</th><th>Title</th><th>Date</th><th>Amount</th><th>Status</th><th></th></tr>${rows.map(x => `<tr><td>${esc(x.co_no || '')}</td><td>${esc(x.title)}${x.description ? `<br><small class="sub">${esc(x.description)}</small>` : ''}</td><td>${D(x.requested_on)}</td><td class="${x.amount < 0 ? 'warn' : ''}">${x.amount >= 0 ? '+' : ''}${num(x.amount)}</td><td>${COST[x.status]}${x.decided_on ? `<br><small class="sub">${D(x.decided_on)}</small>` : ''}</td>
 <td style="white-space:nowrap">${mg && x.status === 'draft' ? `<button class="mini" data-co="submit" data-id="${x.id}">Submit</button> ` : ''}${fin && x.status === 'submitted' ? `<button class="mini" data-co="approve" data-id="${x.id}">Approve</button> <button class="mini" data-co="reject" data-id="${x.id}">Reject</button> ` : ''}<button class="mini" data-co="pdf" data-id="${x.id}">PDF</button>${fin && x.status !== 'approved' ? ` <button class="mini" data-co="del" data-id="${x.id}">Delete</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">No change orders yet.</td></tr>'}</table></div>`;
  const go = el.querySelector('#co_go');
  if (go) go.onclick = async () => { const t = $('co_t').value.trim(), a = parseFloat($('co_a').value); $('co_e').textContent = '';
    if (!t) return $('co_e').textContent = 'Enter a title'; if (isNaN(a) || a === 0) return $('co_e').textContent = 'Enter the amount (negative if work is taken out)';
    const { error } = await db.from('change_orders').insert({ site_id: SITE, co_no: $('co_no').value.trim() || nextNo, title: t, description: $('co_x').value.trim() || null, amount: a, requested_on: $('co_d').value || today() });
    if (error) return $('co_e').textContent = error.message; changeOrdersTab(el); };
  el.onclick = async e => { const act = e.target.dataset.co, id = e.target.dataset.id; if (!act) return; const x = rows.find(y => y.id === id);
    if (act === 'pdf') return changeOrderPDF(x, cf);
    if (act === 'del') { if (!confirm('Delete this change order?')) return; const { error } = await db.from('change_orders').delete().eq('id', id); if (error) return alert(error.message); return changeOrdersTab(el); }
    const st = { submit: 'submitted', approve: 'approved', reject: 'rejected' }[act], upd = { status: st };
    if (act !== 'submit') { upd.decided_on = today(); upd.decided_by = P.id; }
    const { error } = await db.from('change_orders').update(upd).eq('id', id); if (error) return alert(error.message); changeOrdersTab(el); };
}
function changeOrderPDF(x, cf) {
  const after = cf.revised + (x.status === 'approved' ? 0 : x.amount);
  printHTML('Change order ' + (x.co_no || ''), `<div class="meta"><div>Project<b>${esc(cf.site.name || '')}</b></div><div>Change order<b>${esc(x.co_no || '')}</b></div><div>Date<b>${D(x.requested_on)}</b></div><div>Status<b>${COST[x.status]}</b></div></div>
 <h3>${esc(x.title)}</h3><p>${esc(x.description || '')}</p>
 <table><tr><th>Contract sum</th><th class="n">KES</th></tr><tr><td>Original contract sum</td><td class="n">${num(cf.orig)}</td></tr><tr><td>Previously approved changes</td><td class="n">${num(cf.vars - (x.status === 'approved' ? x.amount : 0))}</td></tr><tr><td>This change order</td><td class="n">${x.amount >= 0 ? '+' : ''}${num(x.amount)}</td></tr><tr class="tot"><td>Contract sum if approved</td><td class="n">${num(cf.orig + (cf.vars - (x.status === 'approved' ? x.amount : 0)) + x.amount)}</td></tr></table>
 <p style="margin-top:40px">Contractor: ______________________ &nbsp; Date: __________</p><p style="margin-top:28px">Client: ______________________ &nbsp; Date: __________</p>`, {});
}

// ---------- Payment certificates ----------
async function certificatesTab(el) {
  const [cf, r, pg] = await Promise.all([contractFigures(), db.from('payment_certificates').select('*').eq('site_id', SITE).order('cert_no'), db.from('v_boq_progress').select('value_done').eq('site_id', SITE)]);
  if (r.error) throw r.error;
  const rows = r.data || [], fin = FIN.includes(P.role), last = rows[rows.length - 1], suggest = Math.round(sum(pg.data || [], 'value_done')), nextNo = last ? last.cert_no + 1 : 1;
  const issued = rows.filter(x => x.status !== 'draft');
  el.innerHTML = kp([['Revised contract sum', KES(cf.revised)], ['Gross certified', KES(last ? last.gross_to_date : 0)], ['Retention held', KES(last ? last.retention_amount : 0)], ['Net certified', KES(last ? last.net_to_date : 0)], ['Certificates', rows.length]]) +
    (fin ? `<div class="box"><b>New certificate no. ${nextNo}</b><p class="sub">Gross value of work done to date, less retention, less what earlier certificates already certified, gives the amount due now.${suggest ? ` Work measured so far on the BOQ is worth about ${KES(suggest)}.` : ''}</p>
 <div class="row"><div><label>Work done to (date)</label><input type="date" id="ce_d" value="${today()}"></div><div><label>Gross value of work to date</label><input type="number" step="any" id="ce_g" value="${suggest || ''}"></div><div><label>Retention %</label><input type="number" step="any" id="ce_r" value="${last ? last.retention_pct : 10}"></div></div>
 <label>Note</label><input id="ce_n" style="width:100%"><div id="ce_pv" class="sum"></div><div class="err" id="ce_e"></div><button class="mini" id="ce_go">Save certificate</button></div>` : '') +
    `<div class="box scroll"><h3>Payment certificates</h3><table><tr><th>No.</th><th>Date</th><th>Gross to date</th><th>Retention</th><th>Net to date</th><th>Previous</th><th>Due now</th><th>Status</th><th></th></tr>${rows.map(x => `<tr><td>${x.cert_no}</td><td>${D(x.cert_date)}</td><td>${num(x.gross_to_date)}</td><td>${num(x.retention_amount)}</td><td>${num(x.net_to_date)}</td><td>${num(x.previous_net)}</td><td><b>${num(x.amount_due)}</b></td>
 <td>${fin ? `<select data-cst="${x.id}" style="width:auto;margin:0;padding:4px">${['draft', 'issued', 'paid'].map(o => `<option value="${o}" ${o === x.status ? 'selected' : ''}>${nm(o)}</option>`).join('')}</select>` : nm(x.status)}</td><td style="white-space:nowrap"><button class="mini" data-cpdf="${x.id}">PDF</button>${fin && x.status === 'draft' ? ` <button class="mini" data-cdel="${x.id}">Delete</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="9">No certificates yet.</td></tr>'}</table></div>`;
  const calc = () => { const g = parseFloat($('ce_g').value) || 0, p = parseFloat($('ce_r').value) || 0, ret = g * p / 100, net = g - ret, prev = last ? Number(last.net_to_date) : 0;
    $('ce_pv').innerHTML = `<p>Retention ${p}%: <b>${num(ret)}</b> · Net to date: <b>${num(net)}</b> · Less previous: <b>${num(prev)}</b></p><p><b>Amount due on this certificate: KES ${num(net - prev)}</b>${g > cf.revised && cf.revised ? ' <span class="warn">(more than the revised contract sum)</span>' : ''}</p>`; };
  if ($('ce_g')) { ['ce_g', 'ce_r'].forEach(i => $(i).oninput = calc); calc();
    $('ce_go').onclick = async () => { const g = parseFloat($('ce_g').value), p = parseFloat($('ce_r').value) || 0; $('ce_e').textContent = ''; if (!(g > 0)) return $('ce_e').textContent = 'Enter the gross value of work done';
      const ret = Math.round(g * p) / 100, net = g - ret, prev = last ? Number(last.net_to_date) : 0;
      const { error } = await db.from('payment_certificates').insert({ site_id: SITE, cert_no: nextNo, period_to: $('ce_d').value || today(), gross_to_date: g, retention_pct: p, retention_amount: ret, net_to_date: net, previous_net: prev, amount_due: net - prev, note: $('ce_n').value.trim() || null });
      if (error) return $('ce_e').textContent = error.message; certificatesTab(el); }; }
  el.onchange = async e => { const id = e.target.dataset.cst; if (!id) return; const { error } = await db.from('payment_certificates').update({ status: e.target.value }).eq('id', id); if (error) alert(error.message); };
  el.onclick = async e => { const pd = e.target.dataset.cpdf, dl = e.target.dataset.cdel;
    if (pd) return certificatePDF(rows.find(x => x.id === pd), cf);
    if (dl && confirm('Delete this draft certificate?')) { const { error } = await db.from('payment_certificates').delete().eq('id', dl); if (error) return alert(error.message); certificatesTab(el); } };
}
function certificatePDF(x, cf) {
  const pct1 = cf.revised > 0 ? Math.round(x.gross_to_date / cf.revised * 1000) / 10 : 0;
  printHTML('Payment certificate ' + x.cert_no, `<div class="meta"><div>Project<b>${esc(cf.site.name || '')}</b></div><div>Certificate no.<b>${x.cert_no}</b></div><div>Date<b>${D(x.cert_date)}</b></div><div>Work done to<b>${D(x.period_to)}</b></div><div>Status<b>${nm(x.status)}</b></div></div>
 <table><tr><th>Contract</th><th class="n">KES</th></tr><tr><td>Original contract sum${cf.site.contract_ref ? ' (' + esc(cf.site.contract_ref) + ')' : ''}</td><td class="n">${num(cf.orig)}</td></tr><tr><td>Approved change orders</td><td class="n">${cf.vars >= 0 ? '+' : ''}${num(cf.vars)}</td></tr><tr class="tot"><td>Revised contract sum</td><td class="n">${num(cf.revised)}</td></tr></table>
 <table><tr><th>Valuation</th><th class="n">KES</th></tr><tr><td>Gross value of work done to date (${pct1}% of revised sum)</td><td class="n">${num(x.gross_to_date)}</td></tr><tr><td>Less retention at ${x.retention_pct}%</td><td class="n">-${num(x.retention_amount)}</td></tr><tr><td>Net value to date</td><td class="n">${num(x.net_to_date)}</td></tr><tr><td>Less amount certified in earlier certificates</td><td class="n">-${num(x.previous_net)}</td></tr><tr class="tot"><td>Amount due on this certificate</td><td class="n">${num(x.amount_due)}</td></tr></table>
 ${x.note ? `<p class="sub">${esc(x.note)}</p>` : ''}<div class="sum"><p><b>Retention held to date: KES ${num(x.retention_amount)}</b></p></div>
 <p style="margin-top:40px">Certified by (QS): ______________________ &nbsp; Date: __________</p><p style="margin-top:28px">Approved by (Client): ______________________ &nbsp; Date: __________</p>`, {});
}
