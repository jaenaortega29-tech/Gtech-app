// Report centre: pick a report and a period, read it on screen, print / save as PDF, or download for Excel.
const RP_SAFE = async p => { try { const r = await p; return r.data || []; } catch (e) { return []; } };
const RP_TYPES = [
  { id: 'progress', l: 'Progress report', d: 'Work done, stages, workers on site, photos, safety and issues', roles: ['contractor', 'site_manager', 'qs', 'client'] },
  { id: 'financial', l: 'Financial report', d: 'Money in, money out, BOQ payments and the cash position', roles: ['contractor', 'site_manager', 'qs'] },
  { id: 'boq', l: 'BOQ statement', d: 'Budget, paid and balance for every BOQ line, with payment lines', roles: ['contractor', 'site_manager', 'qs'] },
  { id: 'materials', l: 'Materials report', d: 'Received, used, cost by supplier and category, stock left', roles: ['contractor', 'site_manager', 'qs', 'client'] },
  { id: 'labour', l: 'Labour report', d: 'Worker-days, wages by worker and role, labour BOQ', roles: ['contractor', 'site_manager', 'qs'] },
  { id: 'client', l: 'Contract and client statement', d: 'Contract amount, invoices, payments received, balance', roles: ['contractor', 'site_manager', 'qs', 'client'] },
  { id: 'portfolio', l: 'All projects summary', d: 'Every project: type, contract amount, progress, spent, received', roles: ['contractor'], noSite: 1 }
];
const rpPeriod = k => {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth(), fmt = d => iso(new Date(d.getTime() - d.getTimezoneOffset() * 6e4));
  if (k === 'week') return [monday(), today()];
  if (k === 'lastweek') { const a = new Date(monday() + 'T00:00:00'); const s = new Date(a); s.setDate(a.getDate() - 7); const e = new Date(a); e.setDate(a.getDate() - 1); return [fmt(s), fmt(e)]; }
  if (k === 'month') return [fmt(new Date(y, m, 1)), today()];
  if (k === 'lastmonth') return [fmt(new Date(y, m - 1, 1)), fmt(new Date(y, m, 0))];
  if (k === '30') { const s = new Date(); s.setDate(s.getDate() - 29); return [fmt(s), today()]; }
  return ['', ''];
};
const inR = (d, a, b) => d && (!a || d >= a) && (!b || d <= b);
const num0 = n => Math.round(Number(n || 0)).toLocaleString();

async function reportsTab(el) {
  const types = RP_TYPES.filter(r => r.roles.includes(P.role)), st = el._st || { type: types[0].id, per: 'month', from: rpPeriod('month')[0], to: today() };
  el._st = st; const T0 = types.find(r => r.id === st.type) || types[0];
  el.innerHTML = `<div class="box"><div class="row"><div style="grid-column:span 2"><label>Report</label><select id="rt">${types.map(r => `<option value="${r.id}" ${r.id === T0.id ? 'selected' : ''}>${r.l}</option>`).join('')}</select></div>
 <div><label>Period</label><select id="rp">${[['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['30', 'Last 30 days'], ['all', 'Project to date'], ['custom', 'Custom dates']].map(([v, l]) => `<option value="${v}" ${st.per === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
 <div><label>From</label><input type="date" id="rf" value="${st.from}"></div><div><label>To</label><input type="date" id="rtt" value="${st.to}"></div>
 <div><label>&nbsp;</label><button class="mini" id="rg">Make report</button></div></div><p class="sub">${esc(T0.d)}</p></div><div id="rout"></div>`;
  $('rp').onchange = () => { const p = $('rp').value; if (p !== 'custom') { const [a, b] = rpPeriod(p); $('rf').value = a; $('rtt').value = b; } };
  ['rf', 'rtt'].forEach(i => $(i).onchange = () => $('rp').value = 'custom');
  $('rg').onclick = async () => {
    st.type = $('rt').value; st.per = $('rp').value; st.from = $('rf').value; st.to = $('rtt').value;
    const t = types.find(r => r.id === st.type), out = $('rout'); out.innerHTML = '<div class="box">Making the report...</div>';
    try {
      if (!SITE && !t.noSite) { out.innerHTML = '<div class="box">Select a project first.</div>'; return; }
      const rep = await RPB[st.type](st.from, st.to); rep.sub = rep.sub || '';
      const h = rep.sections.map(s => `<div class="box scroll"><h3>${esc(s.title)}</h3>${s.note ? `<p class="sub">${esc(s.note)}</p>` : ''}${s.rows.length ? tableHTML(s.head, s.rows) : '<p class="sub">Nothing in this period.</p>'}</div>`).join('');
      const per = st.from || st.to ? `${st.from ? D(st.from) : 'start'} to ${st.to ? D(st.to) : 'today'}` : 'to date';
      const head = `<h2 style="margin:0 0 4px">${esc(rep.title)}</h2><p class="sub">${esc(rep.sub)}${rep.sub ? ' · ' : ''}${per}</p>`;
      out.innerHTML = `<div id="rbody">${head}${kp(rep.kpis)}${h}</div>` + (rep.insights && rep.insights.length ? `<div class="box al"><b>Points to note</b>${rep.insights.map(i => `<br><span>${esc(i)}</span>`).join('')}</div>` : '') +
        `<div class="box"><button class="mini" id="rpr">PDF / Print</button> <button class="mini" id="rcs">Excel (CSV)</button></div>`;
      const kpiHtml = kp(rep.kpis), body = `<p class="sub">${esc(rep.sub)}${rep.sub ? ' · ' : ''}${per}</p>${kpiHtml}` + rep.sections.map(s => `<h3>${esc(s.title)}</h3>${s.rows.length ? tableHTML(s.head, s.rows) : '<p>Nothing in this period.</p>'}`).join('') + (rep.insights && rep.insights.length ? `<h3>Points to note</h3><ul>${rep.insights.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '');
      $('rpr').onclick = () => printHTML(rep.title, body);
      $('rcs').onclick = () => { const rows = [['Report', rep.title], ['Period', per], ...rep.kpis.map(k => [k[0], String(k[1]).replace(/<[^>]+>/g, '')]), []]; rep.sections.forEach(s => { rows.push([s.title]); rows.push(s.head); s.rows.forEach(r => rows.push(r)); rows.push([]); }); exportCSV(rep.title, ['Contractors CMIS', new Date().toLocaleString()], rows); };
    } catch (e) { out.innerHTML = '<div class="box err">' + esc(e.message) + '</div>'; }
  };
  $('rg').click();
}

const RPB = {
  async progress(a, b) {
    const [s, rp, lb, sf, is, wk] = await Promise.all([db.from('sites').select('name,project_type,start_date,planned_end').eq('id', SITE).single(),
      RP_SAFE(db.from('daily_reports').select('*,daily_report_photos(id)').eq('site_id', SITE).order('report_date')), RP_SAFE(db.from('daily_labour').select('worked_on,role,worker_name').eq('site_id', SITE)),
      RP_SAFE(db.from('safety_records').select('*').eq('site_id', SITE).order('record_date')), RP_SAFE(db.from('issues').select('*').eq('site_id', SITE)),
      RP_SAFE(db.from('workers').select('id').eq('site_id', SITE).eq('active', true))]);
    const S = s.data || {}, R = rp.filter(r => inR(r.report_date, a, b)), L = lb.filter(x => inR(x.worked_on, a, b)), last = rp[rp.length - 1], byDay = {}; L.forEach(x => byDay[x.worked_on] = (byDay[x.worked_on] || 0) + 1);
    const days = Object.values(byDay), peak = days.length ? Math.max(...days) : 0, avg = days.length ? Math.round(days.reduce((p, q) => p + q, 0) / days.length) : 0, photos = R.reduce((n, r) => n + (r.daily_report_photos || []).length, 0);
    const stg = {}; R.forEach(r => { const k = r.stage || 'other', o = stg[k] = stg[k] || { n: 0, a: r.report_date, b: r.report_date }; o.n++; o.b = r.report_date; });
    const lp = last && last.progress_pct != null ? +last.progress_pct : null, tot = S.start_date && S.planned_end ? ddays(S.start_date, S.planned_end) : null, used = S.start_date && tot > 0 ? Math.min(100, Math.round(ddays(S.start_date, today()) / tot * 100)) : null, ins = [];
    if (lp != null && used != null && used - lp > 15) ins.push(`Work is ${lp}% complete but ${used}% of the time is used. The project is behind.`);
    const open = is.filter(i => i.status !== 'closed'); if (open.length) ins.push(`${open.length} issue${open.length > 1 ? 's are' : ' is'} still open.`);
    const inc = sf.filter(x => inR(x.record_date, a, b) && x.type === 'incident'); if (inc.length) ins.push(`${inc.length} safety incident${inc.length > 1 ? 's' : ''} recorded in this period.`);
    if (last && last.next_day_plan) ins.push(`Latest plan from the foreman (${D(last.report_date)}): ${last.next_day_plan}`);
    return { title: 'Progress report', sub: (S.name || '') + (S.project_type ? ' (' + nm(S.project_type) + ')' : ''), insights: ins,
      kpis: [['Overall progress', lp != null ? lp + '%' : '-'], ['Time used', used != null ? used + '%' : '-'], ['Daily reports in period', R.length], ['Average workers a day', avg], ['Most workers in a day', peak], ['Photos taken', photos], ['Open issues', open.length], ['Registered workers', wk.length]],
      sections: [
        { title: 'Work log', head: ['Date', 'Stage', 'Progress', 'Work done', 'Workers'], rows: R.map((r, i) => [D(r.report_date), nm(r.stage), r.progress_pct != null ? r.progress_pct + '%' : '-', (typeof FW !== 'undefined' && FW.sentences(r.work_done, i).join(' ')) || r.work_done, byDay[r.report_date] || 0]) },
        { title: 'Stages worked', head: ['Stage', 'Days reported', 'First', 'Last'], rows: Object.entries(stg).map(([k, o]) => [nm(k), o.n, D(o.a), D(o.b)]) },
        { title: 'Safety records', head: ['Date', 'Type', 'What happened', 'Action taken'], rows: sf.filter(x => inR(x.record_date, a, b)).map(x => [D(x.record_date), nm(x.type), x.description, x.action_taken || '']) },
        { title: 'Issues and snags (all open)', head: ['Issue', 'Details', 'Owner', 'Status'], rows: open.map(i => [i.title, i.description || '', i.owner || '', nm(i.status)]) }] };
  },

  async financial(a, b) {
    const [s, cp, inv, bp, rc, dl, lp, sp, sb, st] = await Promise.all([db.from('sites').select('name,project_type,contract_value').eq('id', SITE).single(),
      RP_SAFE(db.from('client_payments').select('*').eq('site_id', SITE)), RP_SAFE(db.from('invoices').select('*').eq('site_id', SITE)), RP_SAFE(db.from('boq_payments').select('*').eq('site_id', SITE)),
      RP_SAFE(db.from('v_receipt_costs').select('received_date,total_cost,category').eq('site_id', SITE)), RP_SAFE(db.from('daily_labour').select('worked_on,amount_paid').eq('site_id', SITE)),
      RP_SAFE(db.from('labour_payments').select('paid_on,amount').eq('site_id', SITE)), RP_SAFE(db.from('subcontract_payments').select('paid_on,amount').eq('site_id', SITE)),
      RP_SAFE(db.from('site_bills').select('paid_on,amount_paid,paid_by').eq('site_id', SITE)), boqStatus().catch(() => [])]);
    const S = s.data || {}, cv = +S.contract_value || 0, p1 = cp.filter(x => inR(x.received_on, a, b)), mt = sum(rc.filter(x => inR(x.received_date, a, b)), 'total_cost'), lb = sum(dl.filter(x => inR(x.worked_on, a, b)), 'amount_paid'),
      lo = sum(lp.filter(x => inR(x.paid_on, a, b)), 'amount'), sc = sum(sp.filter(x => inR(x.paid_on, a, b)), 'amount'), bl = sum(sb.filter(x => x.paid_by === 'contractor' && inR(x.paid_on, a, b)), 'amount_paid'), spent = mt + lb + lo + sc + bl;
    const bpP = bp.filter(x => inR(x.paid_on, a, b)), byItem = {}; bpP.forEach(x => { const k = x.boq_item_id || 'none'; byItem[k] = (byItem[k] || 0) + +x.amount; });
    const I = Object.fromEntries(st.map(x => [x.id, x])), bq = sum(st.filter(x => x.kind === 'main'), 'budget'), recAll = sum(cp, 'amount'), invAll = sum(inv, 'amount'), ins = [];
    const over = st.filter(x => x.paid > x.budget && x.budget > 0); if (over.length) ins.push('Over budget on: ' + over.map(x => x.description).join(', ') + '.');
    if (invAll - recAll > 0) ins.push(`The client still owes ${KES(invAll - recAll)} on invoices raised.`);
    if (cv && recAll > cv) ins.push('Payments received are more than the contract amount. Check the records.');
    return { title: 'Financial report', sub: (S.name || '') + (S.project_type ? ' (' + nm(S.project_type) + ')' : ''), insights: ins,
      kpis: [['Contract amount', KES(cv)], ['Received in period', KES(sum(p1, 'amount'))], ['Spent in period', KES(spent)], ['Net in period', KES(sum(p1, 'amount') - spent)], ['Paid on BOQ lines in period', KES(sum(bpP, 'amount'))], ['Received to date', KES(recAll)], ['Contract still to receive', KES(cv - recAll)], ['BOQ total', KES(bq)]],
      sections: [
        { title: 'Where the money went (period)', head: ['Category', 'Amount (KES)'], rows: [['Materials bought', num0(mt)], ['Labour (daily pay)', num0(lb)], ['Labour (other payments)', num0(lo)], ['Subcontractors', num0(sc)], ['Site bills paid by contractor', num0(bl)], ['Total', num0(spent)]],
          note: 'BOQ payments are shown separately below because they may overlap with materials and labour already recorded.' },
        { title: 'BOQ payments in period', head: ['BOQ item / label', 'Paid in period', 'Budget', 'Paid to date', 'Balance'], rows: Object.entries(byItem).map(([k, v]) => { const it = I[k]; return [it ? boqLabel(it) : 'General payment lines', num0(v), it ? num0(it.budget) : '-', it ? num0(it.paid) : '-', it ? num0(it.balance) : '-']; }) },
        { title: 'Payments received from the client', head: ['Date', 'Amount', 'Method', 'Reference'], rows: p1.sort((x, y) => x.received_on < y.received_on ? -1 : 1).map(x => [D(x.received_on), num0(x.amount), nm(x.method), x.ref || '']) },
        { title: 'Invoices raised in period', head: ['Invoice', 'Issued', 'Due', 'Amount', 'Status'], rows: inv.filter(x => inR(x.issue_date, a, b)).map(x => [x.invoice_no || '', D(x.issue_date), D(x.due_date), num0(x.amount), nm(x.status)]) }] };
  },

  async boq(a, b) {
    const [s, st, bp] = await Promise.all([db.from('sites').select('name,project_type,contract_value').eq('id', SITE).single(), boqStatus(), RP_SAFE(db.from('boq_payments').select('*').eq('site_id', SITE).order('paid_on'))]);
    const S = s.data || {}, P1 = bp.filter(x => inR(x.paid_on, a, b)), per = {}; P1.forEach(x => { if (x.boq_item_id) per[x.boq_item_id] = (per[x.boq_item_id] || 0) + +x.amount; });
    const B = Object.fromEntries(st.map(x => [x.id, x])), bud = sum(st, 'budget'), paid = sum(st, 'paid'), ins = [];
    st.filter(x => x.budget > 0 && x.paid > x.budget).forEach(x => ins.push(`${x.description} is over budget by ${KES(x.paid - x.budget)}.`));
    st.filter(x => x.budget > 0 && x.paid <= x.budget && pct(x.paid, x.budget) >= 90).forEach(x => ins.push(`${x.description} has used ${pct(x.paid, x.budget)}% of its budget.`));
    const plain = P1.filter(x => !x.boq_item_id); if (plain.length) ins.push(`${plain.length} payment line${plain.length > 1 ? 's are' : ' is'} not charged to a BOQ item (${KES(sum(plain, 'amount'))}).`);
    return { title: 'BOQ statement', sub: S.name || '', insights: ins,
      kpis: [['BOQ budget', KES(bud)], ['Paid to date', KES(paid)], ['Balance left', KES(bud - paid)], ['Budget used', pct(paid, bud) + '%'], ['Paid in period', KES(sum(P1, 'amount'))], ['Lines over budget', st.filter(x => x.budget > 0 && x.paid > x.budget).length]],
      sections: [
        { title: 'BOQ lines', head: ['Section', 'Item', 'Description', 'Unit', 'Qty', 'Rate', 'Budget', 'Paid in period', 'Paid to date', 'Balance', '% used'], rows: st.map(x => [x.section || '', x.item_no || '', x.description, x.unit || '', x.qty, num0(x.rate), num0(x.budget), num0(per[x.id] || 0), num0(x.paid), num0(x.balance), pct(x.paid, x.budget) + '%']) },
        { title: 'Payment lines in period', head: ['Date', 'For', 'Paid to', 'Reference', 'Amount'], rows: P1.map(x => [D(x.paid_on), x.boq_item_id && B[x.boq_item_id] ? boqLabel(B[x.boq_item_id]) : (x.category || 'General payment'), x.payee || '', x.ref || nm(x.method), num0(x.amount)]) }] };
  },

  async materials(a, b) {
    const [rc, us, sk] = await Promise.all([RP_SAFE(db.from('v_receipt_costs').select('*').eq('site_id', SITE).order('received_date')), RP_SAFE(db.from('daily_material_usage').select('qty_used,used_on,materials(name,unit)').eq('site_id', SITE)),
      RP_SAFE(db.from('v_site_stock').select('*').eq('site_id', SITE))]);
    const R = rc.filter(x => inR(x.received_date, a, b)), U = us.filter(x => inR(x.used_on, a, b)), um = {}; U.forEach(x => { const n = x.materials ? x.materials.name : 'Material', o = um[n] = um[n] || { u: x.materials ? x.materials.unit : '', q: 0 }; o.q += +x.qty_used; });
    const bys = {}, byc = {}; R.forEach(x => { bys[x.supplier_name] = (bys[x.supplier_name] || 0) + +x.total_cost; byc[x.category] = (byc[x.category] || 0) + +x.total_cost; });
    const ins = sk.filter(x => +x.in_stock < 0).map(x => `${x.material_name}: used ${-x.in_stock} more than was received. A delivery may be missing.`); sk.filter(x => +x.in_stock === 0).forEach(x => ins.push(`${x.material_name} is out of stock.`));
    return { title: 'Materials report', sub: '', insights: ins,
      kpis: [['Spent on materials', KES(sum(R, 'total_cost'))], ['Delivery lines', R.length], ['Suppliers used', Object.keys(bys).length], ['Materials used (kinds)', Object.keys(um).length], ['Out of stock', sk.filter(x => +x.in_stock <= 0).length]],
      sections: [
        { title: 'Received', head: ['Date', 'Material', 'Supplier', 'Qty', 'Unit price', 'Total', 'Delivery note'], rows: R.map(x => [D(x.received_date), x.material_name, x.supplier_name, x.qty + ' ' + x.unit, num0(x.unit_price), num0(x.total_cost), x.delivery_note_no || '']) },
        { title: 'Used on site', head: ['Material', 'Quantity used'], rows: Object.entries(um).map(([n, o]) => [n, o.q + ' ' + o.u]) },
        { title: 'Cost by supplier', head: ['Supplier', 'Amount'], rows: Object.entries(bys).sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, num0(v)]) },
        { title: 'Cost by category', head: ['Category', 'Amount'], rows: Object.entries(byc).sort((x, y) => y[1] - x[1]).map(([k, v]) => [nm(k), num0(v)]) },
        { title: 'Stock now (all time)', head: ['Material', 'Received', 'Used', 'In stock'], rows: sk.sort((x, y) => x.in_stock - y.in_stock).map(x => [x.material_name, x.received, x.used, x.in_stock]) }] };
  },

  async labour(a, b) {
    const [dl, lp, st] = await Promise.all([RP_SAFE(db.from('daily_labour').select('*').eq('site_id', SITE).order('worked_on')), RP_SAFE(db.from('labour_payments').select('*').eq('site_id', SITE).order('paid_on')), boqStatus('labour').catch(() => [])]);
    const L = dl.filter(x => inR(x.worked_on, a, b)), O = lp.filter(x => inR(x.paid_on, a, b)), w = {}, r = {}, d = {};
    L.forEach(x => { const o = w[x.worker_name] = w[x.worker_name] || { role: x.role, n: 0, c: 0 }; o.n++; o.c += +x.amount_paid; const q = r[x.role] = r[x.role] || { n: 0, c: 0 }; q.n++; q.c += +x.amount_paid; d[x.worked_on] = (d[x.worked_on] || 0) + 1; });
    const days = Object.values(d), lb = sum(st, 'budget'), lpd = sum(st, 'paid');
    return { title: 'Labour report', sub: '', insights: [],
      kpis: [['Daily wages paid', KES(sum(L, 'amount_paid'))], ['Other labour payments', KES(sum(O, 'amount'))], ['Worker-days', L.length], ['Different workers', Object.keys(w).length], ['Average workers a day', days.length ? Math.round(L.length / days.length) : 0], ['Labour BOQ budget', KES(lb)], ['Labour BOQ paid', KES(lpd)], ['Labour BOQ balance', KES(lb - lpd)]],
      sections: [
        { title: 'By worker', head: ['Worker', 'Role', 'Days worked', 'Paid'], rows: Object.entries(w).sort((x, y) => y[1].c - x[1].c).map(([n, o]) => [n, o.role, o.n, num0(o.c)]) },
        { title: 'By role', head: ['Role', 'Worker-days', 'Paid'], rows: Object.entries(r).map(([k, o]) => [k, o.n, num0(o.c)]) },
        { title: 'Other labour payments (piecework, advances)', head: ['Date', 'Paid to', 'For', 'Amount', 'Reference'], rows: O.map(x => [D(x.paid_on), x.payee || '', x.description || '', num0(x.amount), x.ref || '']) },
        { title: 'Labour BOQ', head: ['Item', 'Budget', 'Paid', 'Balance'], rows: st.map(x => [x.description, num0(x.budget), num0(x.paid), num0(x.balance)]) }] };
  },

  async client(a, b) {
    const [s, inv, cp] = await Promise.all([db.from('sites').select('name,project_type,contract_value,contract_ref,contract_signed_on,start_date,planned_end').eq('id', SITE).single(), RP_SAFE(db.from('invoices').select('*').eq('site_id', SITE).order('issue_date')), RP_SAFE(db.from('client_payments').select('*').eq('site_id', SITE).order('received_on'))]);
    const S = s.data || {}, cv = +S.contract_value || 0, rec = sum(cp, 'amount'), iv = sum(inv, 'amount'), od = inv.filter(i => i.status !== 'paid' && i.due_date && i.due_date < today());
    return { title: 'Contract and client statement', sub: (S.name || '') + (S.contract_ref ? ' · Contract ' + S.contract_ref : ''), insights: od.length ? [`${od.length} invoice${od.length > 1 ? 's are' : ' is'} overdue (${KES(sum(od, 'amount'))}).`] : [],
      kpis: [['Contract amount', KES(cv)], ['Invoiced to date', KES(iv)], ['Paid to date', KES(rec)], ['Invoiced, not paid', KES(iv - rec)], ['Contract not yet invoiced', KES(cv - iv)], ['Contract signed', D(S.contract_signed_on)], ['Start', D(S.start_date)], ['Planned end', D(S.planned_end)]],
      sections: [{ title: 'Invoices', head: ['Invoice', 'Issued', 'Due', 'Description', 'Amount', 'Status'], rows: inv.filter(x => inR(x.issue_date, a, b)).map(x => [x.invoice_no || '', D(x.issue_date), D(x.due_date), x.description || '', num0(x.amount), nm(x.status)]) },
        { title: 'Payments received', head: ['Date', 'Amount', 'Method', 'Reference', 'Note'], rows: cp.filter(x => inR(x.received_on, a, b)).map(x => [D(x.received_on), num0(x.amount), nm(x.method), x.ref || '', x.note || '']) }] };
  },

  async portfolio() {
    const g = t => RP_SAFE(db.from(t[0]).select(t[1]));
    const [S, rp, bq, bp, iv, cp, rc, dl, lp, sc, mem] = await Promise.all([RP_SAFE(db.from('sites').select('id,name,project_type,location,contract_value,status,start_date,planned_end').order('name')),
      RP_SAFE(db.from('daily_reports').select('site_id,report_date,progress_pct').order('report_date', { ascending: false }).limit(2000)), g(['boq_items', 'site_id,amount,kind']), g(['boq_payments', 'site_id,amount']), g(['invoices', 'site_id,amount']),
      g(['client_payments', 'site_id,amount']), g(['v_receipt_costs', 'site_id,total_cost']), g(['daily_labour', 'site_id,amount_paid']), g(['labour_payments', 'site_id,amount']), g(['subcontract_payments', 'site_id,amount']), g(['project_assignments', 'site_id'])]);
    const by = (a, k, f) => a.filter(f || (() => true)).reduce((o, r) => (o[r.site_id] = (o[r.site_id] || 0) + Number(r[k] || 0), o), {}), last = {}; rp.forEach(r => { if (!last[r.site_id]) last[r.site_id] = r; });
    const m = { bq: by(bq, 'amount', x => x.kind === 'main'), bp: by(bp, 'amount'), iv: by(iv, 'amount'), cp: by(cp, 'amount'), mt: by(rc, 'total_cost'), lb: by(dl, 'amount_paid'), lo: by(lp, 'amount'), sc: by(sc, 'amount') }, tm = {}; mem.forEach(x => tm[x.site_id] = (tm[x.site_id] || 0) + 1);
    const A = S.filter(s => s.status !== 'archived'), spent = s => (m.mt[s] || 0) + (m.lb[s] || 0) + (m.lo[s] || 0) + (m.sc[s] || 0), cv = A.reduce((n, s) => n + (+s.contract_value || 0), 0);
    return { title: 'All projects summary', sub: 'Contractor overview', insights: [],
      kpis: [['Projects', A.length], ['Total contract amount', KES(cv)], ['Received from clients', KES(A.reduce((n, s) => n + (m.cp[s.id] || 0), 0))], ['Still to receive', KES(cv - A.reduce((n, s) => n + (m.cp[s.id] || 0), 0))], ['Spent on all projects', KES(A.reduce((n, s) => n + spent(s.id), 0))], ['Active', A.filter(s => s.status === 'active').length]],
      sections: [{ title: 'Projects', head: ['Project', 'Type', 'Status', 'Contract amount', 'Work done', 'Spent', 'Paid on BOQ', 'Invoiced', 'Received', 'Contract balance', 'Team'],
        rows: A.map(s => { const l = last[s.id]; return [s.name, nm(s.project_type || 'building'), nm(s.status), num0(s.contract_value), l && l.progress_pct != null ? l.progress_pct + '%' : '-', num0(spent(s.id)), num0(m.bp[s.id]), num0(m.iv[s.id]), num0(m.cp[s.id]), num0((+s.contract_value || 0) - (m.cp[s.id] || 0)), tm[s.id] || 0]; }) }] };
  }
};
