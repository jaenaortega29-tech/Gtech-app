// Invoice PDF (for the client once paid) and payment statements by BOQ item (for the QS).
// Work done for an invoice: daily reports since the previous invoice, rewritten in formal wording by FW.
async function invoiceWorkText(inv, site) {
  const to = inv.issue_date || today();
  const pv = await db.from('invoices').select('issue_date').eq('site_id', inv.site_id).lt('issue_date', to).order('issue_date', { ascending: false }).limit(1);
  let from = site && site.start_date || null; if (pv.data && pv.data[0]) { const d = new Date(pv.data[0].issue_date + 'T00:00:00'); d.setDate(d.getDate() + 1); from = iso(d); }
  let q = db.from('daily_reports').select('report_date,stage,progress_pct,work_done').eq('site_id', inv.site_id).lte('report_date', to).order('report_date'); if (from) q = q.gte('report_date', from);
  const { data } = await q, R = (data || []).filter(r => (r.work_done || '').trim());
  const span = (from ? D(from) : 'the start of the project') + ' to ' + D(to);
  if (!R.length) return 'No daily site reports were filed for the period ' + span + '.';
  const stages = [...new Set(R.map(r => nm(r.stage)))], last = R[R.length - 1];
  const head = `During the period ${span}, the Contractor carried out works under the following stage${stages.length > 1 ? 's' : ''}: ${stages.join(', ')}.` + (last.progress_pct != null ? ` The most recent site report records overall progress at ${last.progress_pct}%.` : '');
  return [head, ...R.map((r, i) => `${D(r.report_date)} (${nm(r.stage)}): ${FW.sentences(r.work_done, i).join(' ')}`)].join('\n');
}
async function workDoneEditor(id) {
  const { data: inv, error } = await db.from('invoices').select('*').eq('id', id).single(); if (error) return alert(error.message);
  const s = await db.from('sites').select('start_date').eq('id', inv.site_id).single();
  const gen = () => invoiceWorkText(inv, s.data), box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;background:#0007;z-index:100;display:flex;align-items:center;justify-content:center;padding:14px';
  box.innerHTML = `<div class="box" style="max-width:760px;width:100%;max-height:92vh;overflow:auto;margin:0"><h3>Work done for invoice ${esc(inv.invoice_no || '')}</h3><p class="sub">Written from the daily reports in formal wording. Edit anything, then save. It appears on the invoice PDF.</p>
 <textarea id="wd_t" rows="14" style="width:100%">Loading...</textarea><div class="err" id="wd_e"></div><button class="mini" id="wd_s">Save</button> <button class="mini" id="wd_r">Rewrite from reports</button> <button class="mini" id="wd_c">Close</button></div>`;
  document.body.appendChild(box); const t = box.querySelector('#wd_t');
  t.value = inv.work_description || await gen();
  box.querySelector('#wd_r').onclick = async () => { if (!inv.work_description || confirm('Replace the text with a fresh version from the reports?')) t.value = await gen(); };
  box.querySelector('#wd_c').onclick = () => box.remove();
  box.querySelector('#wd_s').onclick = async () => { const { error: e } = await db.from('invoices').update({ work_description: t.value.trim() || null }).eq('id', id);
    if (e) return box.querySelector('#wd_e').textContent = e.message + ' (run sql/18_invoice_work_done.sql first)'; box.remove(); };
}
const invPaidOf = (inv, pays) => pays.reduce((a, p) => a + Number(p.amount || 0), 0);
async function invoicePDF(id) {
  const { data: inv, error } = await db.from('invoices').select('*').eq('id', id).single(); if (error) return alert(error.message);
  const [s, p] = await Promise.all([db.from('sites').select('name,location,contract_ref,client_id,start_date').eq('id', inv.site_id).single(), db.from('client_payments').select('*').eq('invoice_id', id).order('received_on')]);
  const pays = p.data || [], paid = invPaidOf(inv, pays), amt = Number(inv.amount || 0), isPaid = inv.status === 'paid' || (amt > 0 && paid >= amt);
  if (P.role === 'client' && !isPaid) return alert('The PDF of this invoice is available once it has been paid in full.');
  const site = s.data || {}, bal = Math.max(0, amt - paid), work = inv.work_description || await invoiceWorkText(inv, site);
  const rows = pays.map(x => [D(x.received_on), nm(x.method), [x.ref, x.bank_name].filter(Boolean).join(' · '), Math.round(x.amount).toLocaleString()]);
  const html = `<div class="meta"><div>Project<b>${esc(site.name || '')}</b></div><div>Invoice no.<b>${esc(inv.invoice_no || '-')}</b></div><div>Issued<b>${D(inv.issue_date)}</b></div><div>Due<b>${D(inv.due_date)}</b></div><div>Status<b>${isPaid ? 'PAID' : nm(inv.status)}</b></div></div>
 <p>${esc(inv.description || '')}</p>
 <table><tr><th>Description</th><th class="n">Amount (KES)</th></tr><tr><td>${esc(inv.description || 'Works as invoiced')}</td><td class="n">${Math.round(amt).toLocaleString()}</td></tr>
 <tr class="tot"><td>Total invoiced</td><td class="n">${Math.round(amt).toLocaleString()}</td></tr></table>
 <h3>Work done</h3>${work.split('\n').map(l => `<p>${esc(l)}</p>`).join('')}
 <h3>Payments received</h3>${rows.length ? `<table><tr><th>Date</th><th>Method</th><th>Reference</th><th class="n">Amount (KES)</th></tr>${rows.map(r => `<tr><td>${r[0]}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td class="n">${r[3]}</td></tr>`).join('')}<tr class="tot"><td colspan="3">Total received</td><td class="n">${Math.round(paid).toLocaleString()}</td></tr></table>` : '<p class="sub">No payments linked to this invoice.</p>'}
 <div class="sum"><p><b>Balance due: KES ${Math.round(bal).toLocaleString()}</b>${isPaid ? ' &nbsp; ✔ Paid in full, thank you.' : ''}</p></div>`;
  printHTML((isPaid ? 'Receipt - Invoice ' : 'Invoice ') + (inv.invoice_no || ''), html, {});
}
document.addEventListener('click', e => { const id = e.target.dataset && e.target.dataset.invpdf; if (id) { e.preventDefault(); invoicePDF(id); } const w = e.target.dataset && e.target.dataset.wd; if (w) { e.preventDefault(); workDoneEditor(w); } });

// ---------- Payment statements: by BOQ item / section / labour, with balances and the trace of payments ----------
async function boqStatementTab(el) {
  const st = el._st || { kind: '', sec: '', item: '', from: '', to: '', due: false }; el._st = st;
  const [all, pr, sr] = await Promise.all([boqStatus(), db.from('boq_payments').select('*').eq('site_id', SITE).not('boq_item_id', 'is', null).order('paid_on').order('created_at'), db.from('sites').select('name,location').eq('id', SITE).single()]);
  if (pr.error) throw pr.error;
  const pays = pr.data || [], site = sr.data || {}, byItem = {}; pays.forEach(x => (byItem[x.boq_item_id] = byItem[x.boq_item_id] || []).push(x));
  const scope = all.filter(b => !st.kind || b.kind === st.kind), secs = [...new Set(scope.map(b => b.section || 'No section'))];
  let items = scope.filter(b => (!st.sec || (b.section || 'No section') === st.sec) && (!st.item || b.id === st.item));
  const upto = x => !st.to || x.paid_on <= st.to;
  items = items.map(b => { const L = (byItem[b.id] || []).filter(upto); const paid = sum(L, 'amount'); let run = 0;
    const lines = L.map(x => { run += +x.amount; return { ...x, run: b.budget - run }; }).filter(x => !st.from || x.paid_on >= st.from);
    return { ...b, paid, balance: b.budget - paid, lines }; }).filter(b => !st.due || b.balance > 0);
  const budget = sum(items, 'budget'), paid = sum(items, 'paid');
  const meth = x => nm(x.method) + (x.cheque_no ? ' #' + x.cheque_no : '') + (x.method === 'mpesa' && x.ref ? ' ' + x.ref : '') + (x.bank_name ? ' (' + x.bank_name + ')' : '');
  const hd = ['Section', 'Item', 'Budget', 'Paid', 'Balance due', '% paid'], sx = items.map(b => [b.section || '', boqLabel(b), Math.round(b.budget), Math.round(b.paid), Math.round(b.balance), pct(b.paid, b.budget) + '%']);
  const sel = (id, v, o) => `<select id="${id}">${o.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  el.innerHTML = kp([['Items in statement', items.length], ['Budget', KES(budget)], ['Paid to date', KES(paid)], ['Balance due', KES(budget - paid)]]) +
    `<div class="box"><b>Payment statement</b><p class="sub">Choose what to include. The PDF lists each BOQ item with its budget, every payment made (with the method, code or cheque number), the balance left after each payment, and the balance due.</p>
 <div class="row"><div><label>Show</label>${sel('sk', st.kind, [['', 'Main and labour BOQ'], ['main', 'Main BOQ'], ['labour', 'Labour BOQ']])}</div>
 <div><label>Section (e.g. Formwork)</label>${sel('ss', st.sec, [['', 'All sections'], ...secs.map(x => [x, x])])}</div>
 <div style="grid-column:span 2"><label>One item only</label>${sel('si', st.item, [['', 'All items'], ...scope.filter(b => !st.sec || (b.section || 'No section') === st.sec).map(b => [b.id, boqLabel(b)])])}</div>
 <div><label>Payments from</label><input type="date" id="sf" value="${st.from}"></div><div><label>Up to</label><input type="date" id="st" value="${st.to}"></div>
 <div><label><input type="checkbox" id="sd" style="width:auto" ${st.due ? 'checked' : ''}> Only items with a balance due</label></div></div>
 <button class="mini" id="spdf">Download PDF</button> <button class="mini" id="scsv">Excel (CSV)</button></div>` +
    `<div class="box scroll"><h3>Summary</h3><table><tr><th>Item</th><th>Budget</th><th>Paid</th><th>Balance due</th><th style="min-width:100px">Paid</th></tr>${items.map(b => `<tr><td>${esc(boqLabel(b))}</td><td>${Math.round(b.budget).toLocaleString()}</td><td>${Math.round(b.paid).toLocaleString()}</td><td class="${b.balance < 0 ? 'warn' : ''}"><b>${Math.round(b.balance).toLocaleString()}</b></td><td><div class="bar" style="margin:0"><i style="width:${Math.min(100, pct(b.paid, b.budget))}%"></i></div></td></tr>`).join('') || '<tr><td colspan="5">Nothing matches.</td></tr>'}</table></div>`;
  const re = () => { el._st = { kind: $('sk').value, sec: $('ss').value, item: $('si').value, from: $('sf').value, to: $('st').value, due: $('sd').checked };
    if (el._st.kind !== st.kind) el._st.sec = el._st.item = ''; else if (el._st.sec !== st.sec) el._st.item = ''; boqStatementTab(el); };
  ['sk', 'ss', 'si', 'sf', 'st', 'sd'].forEach(i => $(i).onchange = re);
  $('scsv').onclick = () => exportCSV('Payment statement', ['Section', 'Item', 'Date', 'Paid to', 'Method / ref', 'Amount', 'Balance after', 'Confirmation'],
    items.flatMap(b => b.lines.length ? b.lines.map(x => [b.section || '', boqLabel(b), x.paid_on, x.payee || '', meth(x), Number(x.amount), Math.round(x.run), (x.confirmation_text || '').replace(/\s+/g, ' ')]) : [[b.section || '', boqLabel(b), '', '', 'No payments', 0, Math.round(b.balance), '']]));
  $('spdf').onclick = () => {
    const bySec = {}; items.forEach(b => (bySec[b.section || 'No section'] = bySec[b.section || 'No section'] || []).push(b));
    const body = Object.entries(bySec).map(([s, a]) => `<h2>${esc(s)}</h2>` + a.map(b => `<h3>${esc(boqLabel(b))}</h3><div class="meta"><div>Budget<b>${Math.round(b.budget).toLocaleString()}</b></div><div>Paid to date<b>${Math.round(b.paid).toLocaleString()}</b></div><div>Balance due<b>${Math.round(b.balance).toLocaleString()}</b></div><div>Paid<b>${pct(b.paid, b.budget)}%</b></div></div>` +
      (b.lines.length ? `<table><tr><th>Date</th><th>Paid to</th><th>Method / reference</th><th class="n">Amount</th><th class="n">Balance after</th></tr>${b.lines.map(x => `<tr><td>${D(x.paid_on)}</td><td>${esc(x.payee || '')}</td><td>${esc(meth(x))}${x.note ? '<br><small>' + esc(x.note) + '</small>' : ''}</td><td class="n">${Math.round(x.amount).toLocaleString()}</td><td class="n">${Math.round(x.run).toLocaleString()}</td></tr>`).join('')}</table>` : '<p class="sub">No payments in this period.</p>')).join('')).join('');
    printHTML('Payment statement - ' + (site.name || ''), `<p class="sub">${esc(site.name || '')}${site.location ? ', ' + esc(site.location) : ''} · printed ${D(today())}${st.from || st.to ? ' · payments ' + (st.from ? 'from ' + D(st.from) : '') + (st.to ? ' up to ' + D(st.to) : '') : ''}</p>` +
      `<div class="sum"><p><b>Budget ${KES(budget)} · Paid ${KES(paid)} · Balance due ${KES(budget - paid)}</b></p></div>` + (items.length ? tableHTML(hd, sx) : '') + body, {});
  };
}
