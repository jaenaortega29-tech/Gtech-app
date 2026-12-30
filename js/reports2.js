// Report upgrade: every report gets a written summary, tables with total rows, bar graphs, system notes, your own notes, and a proper printed layout.
// It wraps the report builders in reports.js, so the data and the report list stay the same.
const rpN = v => { const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; };
const rpK = (rep, l) => { const k = rep.kpis.find(x => x[0] === l); return k ? k[1] : '-'; };
const rpSec = (rep, t) => rep.sections.find(s => s.title.startsWith(t));
const rpTop = (s, lc, vc, n, cut) => s ? s.rows.filter(r => r[lc] !== 'Total').map(r => ({ l: String(r[lc]), v: rpN(r[vc]) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, n || 10) : [];

// which columns get a total row
const RP_TOT = { financial: { 'BOQ payments in period': [1], 'Payments received from the client': [1], 'Invoices raised in period': [3] }, boq: { 'BOQ lines': [6, 7, 8, 9], 'Payment lines in period': [4] },
  materials: { 'Received': [5], 'Cost by supplier': [1], 'Cost by category': [1] }, labour: { 'By worker': [2, 3], 'By role': [1, 2], 'Other labour payments (piecework, advances)': [3], 'Labour BOQ': [1, 2, 3] },
  client: { 'Invoices': [4], 'Payments received': [1] }, portfolio: { 'Projects': [3, 5, 6, 7, 8, 9] }, progress: { 'Work log': [4] } };

// the written summary: plain sentences built from the figures
const RP_SUM = {
  progress: r => [`Overall progress is ${rpK(r, 'Overall progress')} with ${rpK(r, 'Time used')} of the planned time used. ${rpK(r, 'Daily reports in period')} daily report(s) were filed in this period, with about ${rpK(r, 'Average workers a day')} workers a day on site (most: ${rpK(r, 'Most workers in a day')}).`, `${rpK(r, 'Open issues')} issue(s) are open and ${rpK(r, 'Photos taken')} photo(s) were taken.`],
  financial: r => [`In this period ${rpK(r, 'Received in period')} was received and ${rpK(r, 'Spent in period')} was spent, a net position of ${rpK(r, 'Net in period')}.`, `To date ${rpK(r, 'Received to date')} has been received against a contract of ${rpK(r, 'Contract amount')}, leaving ${rpK(r, 'Contract still to receive')} still to come in.`],
  boq: r => [`The BOQ budget is ${rpK(r, 'BOQ budget')}. ${rpK(r, 'Paid to date')} has been paid (${rpK(r, 'Budget used')}), leaving ${rpK(r, 'Balance left')}.`, `${rpK(r, 'Lines over budget')} line(s) are over budget. ${rpK(r, 'Paid in period')} was paid in this period.`],
  materials: r => [`${rpK(r, 'Spent on materials')} was spent on materials across ${rpK(r, 'Delivery lines')} delivery line(s) from ${rpK(r, 'Suppliers used')} supplier(s).`, `${rpK(r, 'Materials used (kinds)')} kind(s) of material were used on site and ${rpK(r, 'Out of stock')} item(s) are out of stock.`],
  labour: r => [`${rpK(r, 'Daily wages paid')} was paid in daily wages (${rpK(r, 'Worker-days')} worker-days by ${rpK(r, 'Different workers')} different workers), plus ${rpK(r, 'Other labour payments')} in other labour payments.`, `Labour BOQ: ${rpK(r, 'Labour BOQ paid')} paid of ${rpK(r, 'Labour BOQ budget')}, balance ${rpK(r, 'Labour BOQ balance')}.`],
  client: r => [`The contract amount is ${rpK(r, 'Contract amount')}. ${rpK(r, 'Invoiced to date')} has been invoiced and ${rpK(r, 'Paid to date')} paid, so ${rpK(r, 'Invoiced, not paid')} is owed on invoices raised.`, `${rpK(r, 'Contract not yet invoiced')} of the contract is not yet invoiced.`],
  portfolio: r => [`${rpK(r, 'Projects')} project(s) with a total contract amount of ${rpK(r, 'Total contract amount')}. ${rpK(r, 'Received from clients')} has been received and ${rpK(r, 'Spent on all projects')} spent.`]
};
// what to recommend, based on the notes the report already found
const rpActions = (id, r) => { const a = [], I = (r.insights || []).join(' '); if (/behind/i.test(I)) a.push('Meet the foreman to agree how to recover the lost time.'); if (/over budget|more than the contract/i.test(I)) a.push('Review the over-budget lines before releasing more payments.');
  if (/owes|overdue/i.test(I)) a.push('Follow up the unpaid invoices or bills.'); if (/missing|out of stock/i.test(I)) a.push('Check the delivery notes and re-order the materials that have run out.'); if (/incident/i.test(I)) a.push('Review the safety incidents and hold a toolbox talk.'); if (/not charged to a BOQ/i.test(I)) a.push('Assign the plain payment lines to BOQ items so the balances are right.'); return a; };

// bar graphs for each report
const RP_CH = {
  financial: r => [['Where the money went', UI.hbars(rpTop(rpSec(r, 'Where the money went'), 0, 1, 6))], ['BOQ payments in the period', UI.hbars(rpTop(rpSec(r, 'BOQ payments'), 0, 1, 8))],
    ['Received, spent and net', UI.vbars(['Received', 'Spent', 'Net'], [{ name: 'KES', color: 'var(--acc,#d97706)', values: [rpN(rpK(r, 'Received in period')), rpN(rpK(r, 'Spent in period')), Math.max(0, rpN(rpK(r, 'Net in period')))] }], { values: 1 })]],
  boq: r => { const s = rpSec(r, 'BOQ lines'); return [['Budget used, per line (highest first)', s ? UI.hbars(s.rows.map(x => ({ l: x[2], v: rpN(x[10]), max: 100, t: x[10], c: rpN(x[10]) > 100 ? '#dc2626' : rpN(x[10]) >= 90 ? '#eab308' : '#16a34a' })).sort((a, b) => b.v - a.v).slice(0, 12)) : '']]; },
  materials: r => [['Cost by supplier', UI.hbars(rpTop(rpSec(r, 'Cost by supplier'), 0, 1, 8))], ['Cost by category', UI.hbars(rpTop(rpSec(r, 'Cost by category'), 0, 1, 8))]],
  labour: r => [['Wages by role', UI.hbars(rpTop(rpSec(r, 'By role'), 0, 2, 8))], ['Highest paid workers', UI.hbars(rpTop(rpSec(r, 'By worker'), 0, 3, 8))]],
  progress: r => { const s = rpSec(r, 'Work log'), pts = s ? s.rows.filter(x => x[2] !== '-').map(x => ({ x: String(x[0]).replace(/ \d{4}$/, ''), a: rpN(x[2]) })) : []; const sg = rpSec(r, 'Stages worked');
    return [['Progress over the period', UI.lineChart(pts)], ['Days spent on each stage', UI.hbars(rpTop(sg, 0, 1, 10), { fmt: n => n + ' d' })]]; },
  client: r => [['Contract, invoiced and paid', UI.hbars([{ l: 'Contract', v: rpN(rpK(r, 'Contract amount')), c: '#374151' }, { l: 'Invoiced', v: rpN(rpK(r, 'Invoiced to date')), c: '#0ea5e9' }, { l: 'Paid', v: rpN(rpK(r, 'Paid to date')), c: '#16a34a' }], { max: Math.max(rpN(rpK(r, 'Contract amount')), 1) })]],
  portfolio: r => { const s = rpSec(r, 'Projects'); return s ? [['Contract, received and spent', UI.vbars(s.rows.map(x => String(x[0]).slice(0, 10)), [{ name: 'Contract', color: '#374151', values: s.rows.map(x => rpN(x[3])) }, { name: 'Received', color: '#16a34a', values: s.rows.map(x => rpN(x[8])) }, { name: 'Spent', color: '#dc2626', values: s.rows.map(x => rpN(x[5])) }])]] : []; }
};
Object.keys(RPB).forEach(id => { const orig = RPB[id]; RPB[id] = async (a, b) => { const r = await orig(a, b);
  try { r.summary = (RP_SUM[id] ? RP_SUM[id](r) : []); r.actions = rpActions(id, r); r.charts = (RP_CH[id] ? RP_CH[id](r) : []).filter(c => c[1] && !/Nothing to show|Not enough/.test(c[1]));
    Object.entries(RP_TOT[id] || {}).forEach(([t, cols]) => { const s = rpSec(r, t); if (s && s.rows.length > 1) { const row = s.head.map(() => ''); row[0] = 'Total'; cols.forEach(c => row[c] = Math.round(s.rows.reduce((x, y) => x + rpN(y[c]), 0)).toLocaleString()); s.total = row; s.numCols = cols; } }); } catch (e) {} return r; }; });

const rpTbl = (s, print) => { const nc = new Set(s.numCols || []), cell = (c, i, th) => `<${th ? 'th' : 'td'}${nc.has(i) ? ' class="n"' : ''}>${UI.e(c)}</${th ? 'th' : 'td'}>`;
  return `<table><tr>${s.head.map((h, i) => cell(h, i, 1)).join('')}</tr>${s.rows.map(r => `<tr>${r.map((c, i) => cell(c, i)).join('')}</tr>`).join('')}${s.total ? `<tr class="tot">${s.total.map((c, i) => cell(c, i, 1)).join('')}</tr>` : ''}</table>`; };

async function reportsTab(el) {
  const types = RP_TYPES.filter(r => r.roles.includes(P.role)), st = el._st || { type: types[0].id, per: 'month', from: rpPeriod('month')[0], to: today() }; el._st = st; const T0 = types.find(r => r.id === st.type) || types[0];
  el.innerHTML = `<div class="box"><div class="row"><div style="grid-column:span 2"><label>Report</label><select id="rt">${types.map(r => `<option value="${r.id}" ${r.id === T0.id ? 'selected' : ''}>${r.l}</option>`).join('')}</select></div>
<div><label>Period</label><select id="rp">${[['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['30', 'Last 30 days'], ['all', 'Project to date'], ['custom', 'Custom dates']].map(([v, l]) => `<option value="${v}" ${st.per === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
<div><label>From</label><input type="date" id="rf" value="${st.from}"></div><div><label>To</label><input type="date" id="rtt" value="${st.to}"></div><div><label>&nbsp;</label><button class="mini" id="rg">Make report</button></div></div><p class="sub">${esc(T0.d)}</p></div><div id="rout"></div>`;
  $('rp').onchange = () => { const p = $('rp').value; if (p !== 'custom') { const [a, b] = rpPeriod(p); $('rf').value = a; $('rtt').value = b; } }; ['rf', 'rtt'].forEach(i => $(i).onchange = () => $('rp').value = 'custom');
  $('rg').onclick = async () => {
    st.type = $('rt').value; st.per = $('rp').value; st.from = $('rf').value; st.to = $('rtt').value; const t = types.find(r => r.id === st.type), out = $('rout'); out.innerHTML = '<div class="box">Making the report...</div>';
    try {
      if (!SITE && !t.noSite) { out.innerHTML = '<div class="box">Select a project first.</div>'; return; }
      const rep = await RPB[st.type](st.from, st.to), per = st.from || st.to ? `${st.from ? D(st.from) : 'start'} to ${st.to ? D(st.to) : 'today'}` : 'to date', ins = rep.insights || [], sum = rep.summary || [], act = rep.actions || [];
      const summaryBox = sum.length || ins.length ? `<div class="box" style="background:var(--acc-xl,#fffbeb);border:1px solid var(--acc-m,#fcd34d)"><h3>Summary</h3>${sum.map(s => `<p>${esc(s)}</p>`).join('')}${ins.length ? `<b>Points to note</b><ul>${ins.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}${act.length ? `<b>Suggested actions</b><ul>${act.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}</div>` : '';
      out.innerHTML = `<div id="rbody"><h2 style="margin:0 0 4px">${esc(rep.title)}</h2><p class="sub">${esc(rep.sub)}${rep.sub ? ' · ' : ''}${per}</p>${kp(rep.kpis)}${summaryBox}` + (rep.charts || []).map(c => `<div class="box"><h3>${esc(c[0])}</h3>${c[1]}</div>`).join('') +
        rep.sections.map(s => `<div class="box scroll"><h3>${esc(s.title)}</h3>${s.note ? `<p class="sub">${esc(s.note)}</p>` : ''}${s.rows.length ? rpTbl(s) : '<p class="sub">Nothing in this period.</p>'}</div>`).join('') + `</div>` +
        `<div class="box"><label>Your own notes (shown on the printed report)</label><textarea id="rnote" rows="3" style="width:100%" placeholder="e.g. Client asked for the road marking to start next week."></textarea></div><div class="box"><button class="mini" id="rpr">PDF / Print</button> <button class="mini" id="rcs">Excel (CSV)</button></div>`;
      $('rpr').onclick = () => { const nt = $('rnote').value.trim(), body = (sum.length || ins.length ? `<div class="sum"><h3>Summary</h3>${sum.map(s => `<p>${UI.e(s)}</p>`).join('')}${ins.length ? `<b>Points to note</b><ul class="notes">${ins.map(i => `<li>${UI.e(i)}</li>`).join('')}</ul>` : ''}${act.length ? `<b>Suggested actions</b><ul class="notes">${act.map(i => `<li>${UI.e(i)}</li>`).join('')}</ul>` : ''}</div>` : '') +
        kp(rep.kpis) + (rep.charts || []).map(c => `<h3>${UI.e(c[0])}</h3>${c[1]}`).join('') + rep.sections.map(s => `<h3>${UI.e(s.title)}</h3>${s.note ? `<p class="sub">${UI.e(s.note)}</p>` : ''}${s.rows.length ? rpTbl(s, 1) : '<p class="sub">Nothing in this period.</p>'}`).join('') + (nt ? `<div class="sum"><h3>Notes</h3><p>${UI.e(nt).replace(/\n/g, '<br>')}</p></div>` : '');
        UI.printDoc(rep.title, body, { sub: rep.sub, meta: [['Period', per], ['Project', rep.sub || 'All projects']], sign: true }); };
      $('rcs').onclick = () => { const rows = [['Report', rep.title], ['Period', per], ...rep.kpis.map(k => [k[0], String(k[1]).replace(/<[^>]+>/g, '')]), [], ...sum.map(s => [s]), []]; rep.sections.forEach(s => { rows.push([s.title]); rows.push(s.head); s.rows.forEach(r => rows.push(r)); if (s.total) rows.push(s.total); rows.push([]); }); exportCSV(rep.title, ['Contractors CMIS', new Date().toLocaleString()], rows); };
    } catch (e) { out.innerHTML = '<div class="box err">' + esc(e.message) + '</div>'; }
  };
  $('rg').click();
}

// ---------- Progress overview with graphs ----------
async function progOv2(el) {
  const [s, r, bp] = await Promise.all([db.from('sites').select('*').eq('id', SITE).single(), db.from('daily_reports').select('report_date,stage,progress_pct,work_done,daily_report_photos(storage_path)').eq('site_id', SITE).order('report_date'), RP_SAFE(db.from('v_boq_progress').select('section,description,qty,done_qty,pct_done,budget,value_done,kind').eq('site_id', SITE))]);
  const S = s.data || {}, R = r.data || [], L = R[R.length - 1], dd = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const el0 = S.start_date ? Math.max(0, dd(S.start_date, today())) : null, tot = S.start_date && S.planned_end ? dd(S.start_date, S.planned_end) : null, tp = el0 != null && tot > 0 ? Math.min(100, Math.round(el0 / tot * 100)) : null;
  const wp = L && L.progress_pct != null ? Number(L.progress_pct) : null, st = {}; R.forEach(x => { const k = x.stage || 'other', o = st[k] = st[k] || { a: x.report_date, b: x.report_date, n: 0 }; o.b = x.report_date; o.n++; });
  const plan = d => S.start_date && tot > 0 ? Math.round(Math.max(0, Math.min(100, dd(S.start_date, d) / tot * 100))) : null, pts = R.filter(x => x.progress_pct != null).map(x => ({ x: D(x.report_date).replace(/ \d{4}$/, ''), a: +x.progress_pct, p: plan(x.report_date) }));
  // progress gained each week
  const wk = {}; let prev = 0; R.filter(x => x.progress_pct != null).forEach(x => { const d = new Date(x.report_date + 'T00:00:00'), m = iso(new Date(d.getTime() - ((d.getDay() + 6) % 7) * 864e5)); wk[m] = Math.max(wk[m] || 0, +x.progress_pct); });
  const wks = Object.keys(wk).sort().slice(-10), gain = wks.map(k => { const g = Math.max(0, wk[k] - prev); prev = Math.max(prev, wk[k]); return g; });
  const secs = {}; bp.filter(b => b.kind === 'main' && +b.budget > 0).forEach(b => { const k = b.section || 'No section', o = secs[k] = secs[k] || { b: 0, v: 0 }; o.b += +b.budget; o.v += +b.value_done; }); const bpv = Object.entries(secs).filter(([, o]) => o.v > 0);
  const bTot = sum(bp.filter(b => b.kind === 'main'), 'budget'), mPct = bTot > 0 ? Math.round(sum(bp.filter(b => b.kind === 'main'), 'value_done') / bTot * 100) : null;
  const ph = R.slice(-6).flatMap(x => x.daily_report_photos.map(p => p.storage_path)).slice(-4), lag = tp != null && wp != null ? tp - wp : null;
  el.innerHTML = kp([['Start date', D(S.start_date)], ['Planned end', D(S.planned_end)], ['Days on site', el0 != null ? el0 + (tot ? ' of ' + tot : '') : '-'], ['Work complete (foreman)', wp != null ? wp + '%' : '-'], ['Work measured (BOQ value)', mPct != null ? mPct + '%' : '-'], ['Current stage', L ? nm(L.stage) : '-'], ['Reports filed', R.length]]) +
    `<div class="box"><h3>Where the project stands</h3><div class="rings">${UI.ring(wp, 'Work done', lag > 15 ? '#dc2626' : 'var(--acc,#d97706)')}${UI.ring(tp, 'Time used', '#9ca3af')}${mPct != null ? UI.ring(mPct, 'Measured (BOQ)', '#16a34a') : ''}</div>
${lag == null ? '<p class="sub">Set the start and end dates (More, Projects) to compare work with time.</p>' : lag > 15 ? `<p class="warn">Work is ${lag} points behind the time used. Check with the foreman.</p>` : lag < -10 ? '<p class="ok">Work is ahead of the time used.</p>' : '<p class="ok">Work is keeping pace with time.</p>'}</div>` +
    `<div class="box"><h3>Progress against plan</h3>${UI.lineChart(pts)}</div>` + (wks.length > 1 ? `<div class="box"><h3>Progress gained each week</h3>${UI.vbars(wks.map(k => D(k).replace(/ \d{4}$/, '')), [{ name: 'Points gained', color: 'var(--acc,#d97706)', values: gain }], { values: 1, fmt: n => n + '' })}</div>` : '') +
    (bpv.length ? `<div class="box"><h3>Measured progress by BOQ section</h3>${UI.hbars(bpv.map(([l, o]) => ({ l, v: Math.round(o.v / o.b * 100), max: 100, t: Math.round(o.v / o.b * 100) + '%', c: '#16a34a' })))}</div>` : '') +
    (Object.keys(st).length ? `<div class="box"><h3>Days spent on each stage</h3>${UI.hbars(Object.entries(st).map(([k, o]) => ({ l: nm(k), v: o.n })), { fmt: n => n + ' d' })}</div>` : '') +
    `<div class="box scroll"><h3>Stage timeline</h3><table><tr><th>Stage</th><th>First report</th><th>Last report</th><th>Days</th></tr>${Object.entries(st).map(([k, o]) => `<tr><td>${nm(k)}</td><td>${D(o.a)}</td><td>${D(o.b)}</td><td>${o.n}</td></tr>`).join('') || '<tr><td colspan=4>No reports yet</td></tr>'}</table></div>` +
    (L ? `<div class="box"><h3>Latest work (${D(L.report_date)})</h3>${esc(L.work_done)}</div>` : '') + (ph.length ? `<div class="box"><h3>Latest photos</h3><div class="ph">${ph.map(p => `<img src="${db.storage.from('site-photos').getPublicUrl(p).data.publicUrl}">`).join('')}</div></div>` : '');
}
