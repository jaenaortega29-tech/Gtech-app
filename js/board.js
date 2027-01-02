// Live board: builds itself from whatever is on file for the selected project.
// A widget only appears when there is data for it, so a road project and a building project each get the board that fits.
let BCH = [], BTIMER = null;
const bSafe = async p => { try { const r = await p; return r.data || []; } catch (e) { return []; } };

async function boardTab(el) {
  const here = () => typeof CUR === 'undefined' ? '' : CUR + '|' + TI, start = here();
  await loadChart(); BCH.forEach(c => c.destroy()); BCH = []; if (BTIMER) { clearInterval(BTIMER); BTIMER = null; }
  const Q = t => db.from(t), td = today(), wk = monday(), d14 = iso(new Date(Date.now() - 13 * 864e5)), d7 = iso(new Date(Date.now() - 6 * 864e5));
  const [s, rp, dl, wr, at, rc, sk, bq, bp, inv, cp, bl, cr, is, sf, eq, ma, lp, sp] = await Promise.all([
    Q('sites').select('*').eq('id', SITE).single(),
    bSafe(Q('daily_reports').select('report_date,stage,progress_pct,work_done,created_at').eq('site_id', SITE).order('report_date')),
    bSafe(Q('daily_labour').select('worked_on,amount_paid,role').eq('site_id', SITE).gte('worked_on', d14)),
    bSafe(Q('workers').select('id,role').eq('site_id', SITE).eq('active', true)),
    bSafe(Q('attendance').select('id').eq('site_id', SITE).eq('work_date', td).not('time_in', 'is', null)),
    bSafe(Q('v_receipt_costs').select('total_cost,received_date,material_name,qty').eq('site_id', SITE)),
    bSafe(Q('v_site_stock').select('material_name,in_stock,received').eq('site_id', SITE)),
    bSafe(Q('v_boq_status').select('*').eq('site_id', SITE).order('created_at')),
    bSafe(Q('boq_payments').select('amount,paid_on,payee,boq_item_id,category,created_at').eq('site_id', SITE).order('paid_on')),
    bSafe(Q('invoices').select('amount,status,due_date,invoice_no').eq('site_id', SITE)),
    bSafe(Q('client_payments').select('amount,received_on').eq('site_id', SITE)),
    bSafe(Q('site_bills').select('bill_type,amount,amount_paid,paid_by,status,due_date').eq('site_id', SITE)),
    bSafe(Q('cash_requests').select('amount,status,purpose,created_at').eq('site_id', SITE)),
    bSafe(Q('issues').select('title,status,owner,created_at').eq('site_id', SITE)),
    bSafe(Q('safety_records').select('record_date,type,description').eq('site_id', SITE)),
    bSafe(Q('equipment').select('name,kind,status,daily_cost').eq('site_id', SITE)),
    bSafe(Q('project_assignments').select('member_id,team_members(full_name,member_type,phone,active)').eq('site_id', SITE)),
    bSafe(Q('labour_payments').select('amount').eq('site_id', SITE)), bSafe(Q('subcontract_payments').select('amount').eq('site_id', SITE))]);
  if (here() !== start) return;
  const S = s.data || {}, last = rp[rp.length - 1], prog = last && last.progress_pct != null ? +last.progress_pct : null;
  const tot = S.start_date && S.planned_end ? ddays(S.start_date, S.planned_end) : null, used = S.start_date && tot > 0 ? Math.max(0, Math.min(100, Math.round(ddays(S.start_date, td) / tot * 100))) : null;
  const left = S.planned_end ? ddays(td, S.planned_end) : null, openI = is.filter(i => i.status !== 'closed'), pend = cr.filter(c => c.status === 'pending'), appr = cr.filter(c => c.status === 'approved');
  const odB = bl.filter(b => b.status !== 'paid' && b.due_date && b.due_date < td), onSite = at.length, eqOn = eq.filter(e => e.status === 'on_site'), team = ma.filter(m => m.team_members && m.team_members.active !== false);
  const bud = sum(bq, 'budget'), bpaid = sum(bq, 'paid'), cv = +S.contract_value || 0, recd = sum(cp, 'amount'), invd = sum(inv, 'amount');
  const mt = sum(rc, 'total_cost');

  // ----- insights written from the data -----
  const ins = [];
  if (S.status === 'active' && S.start_date && S.start_date <= td && (!last || last.report_date < td) && new Date().getHours() >= 15) ins.push({ s: 2, t: 'No daily report has been filed yet today.' });
  if (prog != null && used != null && used - prog > 15) ins.push({ s: 3, t: `Work is ${prog}% done but ${used}% of the time has gone. The project is behind schedule.` });
  else if (prog != null && used != null && prog - used >= 10) ins.push({ s: 0, t: `Work (${prog}%) is ahead of the time used (${used}%).` });
  if (left != null && left < 0 && prog != null && prog < 100) ins.push({ s: 3, t: `Planned end date passed ${-left} days ago and work is ${prog}% done.` });
  else if (left != null && left >= 0 && left <= 14) ins.push({ s: 1, t: `${left} day${left === 1 ? '' : 's'} left to the planned end date.` });
  bq.filter(b => b.budget > 0 && +b.paid > +b.budget).forEach(b => ins.push({ s: 3, t: `${b.description} is over budget by ${KES(b.paid - b.budget)}.` }));
  bq.filter(b => b.budget > 0 && +b.paid <= +b.budget && pct(+b.paid, +b.budget) >= 90).forEach(b => ins.push({ s: 2, t: `${b.description} has used ${pct(+b.paid, +b.budget)}% of its budget. Balance ${KES(b.balance)}.` }));
  if (pend.length) ins.push({ s: 2, t: `${pend.length} cash request${pend.length > 1 ? 's' : ''} waiting for approval (${KES(sum(pend, 'amount'))}).` });
  if (appr.length) ins.push({ s: 1, t: `${KES(sum(appr, 'amount'))} approved but not yet sent to site.` });
  if (odB.length) ins.push({ s: 3, t: `${odB.length} overdue site bill${odB.length > 1 ? 's' : ''} (${KES(sum(odB, 'amount') - sum(odB, 'amount_paid'))}).` });
  const out = sk.filter(x => +x.in_stock <= 0); if (out.length) ins.push({ s: 2, t: 'Out of stock: ' + out.slice(0, 4).map(x => x.material_name).join(', ') + (out.length > 4 ? ` and ${out.length - 4} more` : '') + '.' });
  if (openI.length) ins.push({ s: 1, t: `${openI.length} open issue${openI.length > 1 ? 's' : ''}.` });
  const inc = sf.filter(x => x.type === 'incident' && x.record_date >= d14); if (inc.length) ins.push({ s: 3, t: `${inc.length} safety incident${inc.length > 1 ? 's' : ''} in the last 14 days.` });
  const w7 = sum(bp.filter(x => x.paid_on >= d7), 'amount'); if (w7) ins.push({ s: 0, t: `${KES(w7)} paid out on BOQ lines in the last 7 days.` });
  if (invd - recd > 0) ins.push({ s: 1, t: `The client owes ${KES(invd - recd)} on invoices raised.` });
  ins.sort((a, b) => b.s - a.s);

  // ----- activity feed -----
  const ev = [];
  rp.slice(-6).forEach(r => ev.push({ d: r.report_date, t: `Daily report (${nm(r.stage)}): ${String(r.work_done || '').slice(0, 90)}`, ic: '📝' }));
  bp.slice(-8).forEach(x => { const b = bq.find(y => y.id === x.boq_item_id); ev.push({ d: x.paid_on, t: `Paid ${KES(x.amount)}${x.payee ? ' to ' + x.payee : ''} for ${b ? b.description : (x.category || 'general')}`, ic: '💸' }); });
  rc.slice(-6).forEach(x => ev.push({ d: x.received_date, t: `Delivered: ${x.qty} ${x.material_name}`, ic: '🚚' }));
  cp.slice(-4).forEach(x => ev.push({ d: x.received_on, t: `Client paid ${KES(x.amount)}`, ic: '💰' }));
  is.slice(-4).forEach(x => ev.push({ d: String(x.created_at).slice(0, 10), t: `Issue: ${x.title} (${nm(x.status)})`, ic: '⚠️' }));
  ev.sort((a, b) => a.d < b.d ? 1 : -1);

  const card = (id, h) => `<div class="box"><h3>${h}</h3><div class="chartbox"><canvas id="${id}"></canvas></div></div>`, cls = ['lo', '', '', 'hi'];
  const stageDays = {}; rp.forEach(r => { const k = nm(r.stage); stageDays[k] = (stageDays[k] || 0) + 1; });
  const wByDay = {}; dl.forEach(x => wByDay[x.worked_on] = (wByDay[x.worked_on] || 0) + 1);
  const spendCats = [['Materials', mt], ['Labour (daily)', sum(dl, 'amount_paid')], ['Labour (other)', sum(lp, 'amount')], ['Subcontractors', sum(sp, 'amount')], ['Site bills', sum(bl.filter(b => b.paid_by === 'contractor'), 'amount_paid')]].filter(x => x[1] > 0);
  const secs = {}; bq.filter(b => b.kind === 'main').forEach(b => { const k = b.section || 'No section', o = secs[k] = secs[k] || { b: 0, p: 0 }; o.b += +b.budget; o.p += +b.paid; });
  const charts = [];
  if (rp.some(r => r.progress_pct != null)) charts.push(card('b1', 'Progress against plan'));
  if (Object.keys(secs).length) charts.push(card('b2', 'BOQ budget and paid, by section'));
  if (bp.length) charts.push(card('b3', 'BOQ payments over time (running total)'));
  if (spendCats.length) charts.push(card('b4', 'Where the money went'));
  if (Object.keys(wByDay).length) charts.push(card('b5', 'Workers on site, last 14 days'));
  if (Object.keys(stageDays).length) charts.push(card('b6', 'Days of work by stage'));
  if (cv || invd || recd) charts.push(card('b7', 'Contract, invoiced and received'));

  const list = (h, a, f) => a.length ? `<div class="box"><h3>${h}</h3>${a.slice(0, 8).map(f).join('')}</div>` : '';
  el.innerHTML = `<div id="bdroot"><div class="box" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div><b>${esc(S.name || 'Project')}</b> <span class="sub">${S.project_type ? nm(S.project_type) + ' · ' : ''}${esc(S.location || '')} · updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div><button class="mini" id="brf">Refresh</button></div>` +
    kp([['Work complete', prog != null ? prog + '%' : '-'], ['Time used', used != null ? used + '%' : '-'], ['Days left', left != null ? left : '-'], ['On site today', onSite || (wByDay[td] || 0)], ['Contract amount', cv ? KES(cv) : '-'], ['Paid on BOQ', bq.length ? pct(bpaid, bud) + '% of ' + KES(bud) : '-'], ['Open issues', openI.length], ['Cash waiting', pend.length]]) +
    (ins.length ? `<div class="box"><h3>What needs attention</h3>${ins.slice(0, 10).map(i => `<div class="al ${cls[i.s]}" style="padding:6px 10px;margin:6px 0"><span style="color:#1c1c1e">${esc(i.t)}</span></div>`).join('')}</div>` : '<div class="box">Nothing needs attention right now, or there is not enough data yet.</div>') +
    (charts.length ? `<div class="bgrid">${charts.join('')}</div>` : '<div class="box">Charts appear here as soon as daily reports, BOQ payments and invoices are recorded.</div>') +
    `<div class="bgrid">${list('Project team', team, m => `<p><b>${esc(m.team_members.full_name)}</b> <small class="sub">${nm(m.team_members.member_type)}${m.team_members.phone ? ' · <a href="tel:' + esc(m.team_members.phone) + '">' + esc(m.team_members.phone) + '</a>' : ''}</small></p>`)}` +
    list('Open issues', openI, i => `<p>${esc(i.title)} <small class="sub">${esc(i.owner || '')} · ${nm(i.status)}</small></p>`) +
    list('Equipment on site', eqOn, e => `<p>${esc(e.name)} <small class="sub">${nm(e.kind)}${+e.daily_cost ? ' · ' + KES(e.daily_cost) + '/day' : ''}</small></p>`) +
    list('Cash requests waiting', pend, c => `<p>${KES(c.amount)} <small class="sub">${esc(c.purpose || '')}</small></p>`) +
    list('Recent activity', ev, x => `<p>${x.ic} <small class="sub">${D(x.d)}</small> ${esc(x.t)}</p>`) + '</div></div>';

  $('brf').onclick = () => boardTab(el);
  const mk = (id, cfg) => { const c = $(id); if (c) BCH.push(new Chart(c, { ...cfg, options: { maintainAspectRatio: false, ...(cfg.options || {}) } })); };
  const plan = d => S.start_date && tot > 0 ? Math.max(0, Math.min(100, ddays(S.start_date, d) / tot * 100)) : null, pr = rp.filter(r => r.progress_pct != null);
  const ds1 = [{ label: 'Actual %', data: pr.map(r => +r.progress_pct), borderColor: (window.THEME?THEME.hex():'#d97706'), backgroundColor: (window.THEME?THEME.hex():'#d97706'), tension: .2 }]; if (tot > 0) ds1.push({ label: 'Planned %', data: pr.map(r => plan(r.report_date)), borderColor: '#9ca3af', borderDash: [6, 4], pointRadius: 0 });
  mk('b1', { type: 'line', data: { labels: pr.map(r => D(r.report_date)), datasets: ds1 }, options: { scales: { y: { min: 0, max: 100 } } } });
  mk('b2', { type: 'bar', data: { labels: Object.keys(secs), datasets: [{ label: 'Budget', data: Object.values(secs).map(o => o.b), backgroundColor: '#9ca3af' }, { label: 'Paid', data: Object.values(secs).map(o => o.p), backgroundColor: (window.THEME?THEME.hex():'#d97706') }] }, options: { indexAxis: 'y' } });
  let run = 0; const byDate = {}; bp.forEach(x => byDate[x.paid_on] = (byDate[x.paid_on] || 0) + +x.amount);
  mk('b3', { type: 'line', data: { labels: Object.keys(byDate).sort().map(D), datasets: [{ label: 'Paid to date', data: Object.keys(byDate).sort().map(k => run += byDate[k]), borderColor: '#16a34a', backgroundColor: '#16a34a22', fill: true, tension: .2 }] }, options: { plugins: { legend: { display: false } } } });
  mk('b4', { type: 'doughnut', data: { labels: spendCats.map(x => x[0]), datasets: [{ data: spendCats.map(x => x[1]), backgroundColor: palette }] } });
  const dk = Object.keys(wByDay).sort(); mk('b5', { type: 'bar', data: { labels: dk.map(D), datasets: [{ label: 'Workers', data: dk.map(k => wByDay[k]), backgroundColor: '#374151' }] }, options: { plugins: { legend: { display: false } } } });
  mk('b6', { type: 'bar', data: { labels: Object.keys(stageDays), datasets: [{ label: 'Days', data: Object.values(stageDays), backgroundColor: palette }] }, options: { plugins: { legend: { display: false } } } });
  mk('b7', { type: 'bar', data: { labels: ['Contract', 'Invoiced', 'Received'], datasets: [{ data: [cv, invd, recd], backgroundColor: ['#374151', '#0ea5e9', '#16a34a'] }] }, options: { plugins: { legend: { display: false } } } });
  BTIMER = setInterval(() => { if (!document.getElementById('bdroot') || document.hidden) { if (!document.getElementById('bdroot')) { clearInterval(BTIMER); BTIMER = null; } return; } boardTab(el); }, 120000);
}
// Building view: each site describes its own building; colours come from daily report wording.
const BV_PARTS = [['slab', /slab|decking/], ['columns', /column/], ['walls', /wall|masonry/], ['plaster', /plaster/], ['finishes', /tile|tiling|paint|finishes|door|window/]];
const BV_WORDS = ['ground', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
function bvRead(state, text) {
  String(text || '').toLowerCase().split(/[.;\n]+/).forEach(line => {
    const floors = [...line.matchAll(/\b(\d{1,2})(st|nd|rd|th)\b/g)].map(m => +m[1]);
    BV_WORDS.forEach((w, i) => { if (new RegExp(`\\b${w}\\b`).test(line)) floors.push(i); });
    const done = /complet|done|finished|casted|was cast/.test(line) && !/\bnot\b|ongoing|in progress|partly|started/.test(line);
    BV_PARTS.forEach(([part, re]) => { if (re.test(line)) floors.forEach(f => { const k = f + part; if (state[k] !== 'done') state[k] = done ? 'done' : 'going'; }); });
  });
  return state;
}
// "6 floors, 4 houses per floor, 2 bedroom, ground floor parking"
function bvGuess(t) {
  const n = re => (t.toLowerCase().match(re) || [])[1];
  return { floors: n(/(\d+)[ -]*(?:floors?|storeys?|stories)/), units: n(/(\d+)\s*(?:houses?|units?|apartments?)/), bedrooms: n(/(\d+)[ -]*bed/), parking: /parking/i.test(t) };
}
async function buildingTab(el) {
  const here = () => CUR + '|' + TI, start = here();
  const [s, r, b] = await Promise.all([db.from('sites').select('name').eq('id', SITE).single(),
    db.from('daily_reports').select('work_done').eq('site_id', SITE).order('report_date'),
    db.from('building_setup').select('*').eq('site_id', SITE).maybeSingle()]);
  if (here() !== start) return;
  if (r.error || b.error) return el.innerHTML = `<div class="box err">Run building_setup.sql in Supabase first. (${esc((r.error || b.error).message)})</div>`;
  const B = b.data, canEdit = ['contractor', 'qs', 'site_manager'].includes(P.role);
  const name = esc(s.data?.name || 'Building');
  const form = () => {
    el.innerHTML = `<div class="box"><h3>Describe ${name}</h3>${canEdit ? `
      <label>Description<textarea id="bvd" rows="3" placeholder="e.g. 4 floors, 6 houses per floor, 1 bedroom, ground floor parking">${esc(B?.description || '')}</textarea></label>
      <label>Floors above ground<input id="bvf" type="number" min="1" max="30" value="${B?.floors || ''}"></label>
      <label>Houses per floor (one number, or one per floor: 4,4,6)<input id="bvu" value="${esc(B?.units || '')}"></label>
      <label>Bedrooms per house<input id="bvb" type="number" value="${B?.bedrooms || ''}"></label>
      <label><input id="bvp" type="checkbox" style="width:auto" ${B?.parking ? 'checked' : ''}> Ground floor is parking</label>
      <label>Slabs and columns already finished up to floor<input id="bvc" type="number" min="0" placeholder="leave blank if none" value="${B?.cast_to ?? ''}"></label>
      <div class="err" id="bve"></div><button type="button" id="bvs">Build view</button>` : '<p>This building has not been described yet.</p>'}</div>`;
    if (!canEdit) return;
    $('bvd').oninput = () => { const g = bvGuess($('bvd').value); if (g.floors) $('bvf').value = g.floors; if (g.units) $('bvu').value = g.units; if (g.bedrooms) $('bvb').value = g.bedrooms; if (g.parking) $('bvp').checked = true; };
    $('bvs').onclick = async () => {
      const floors = +$('bvf').value, units = $('bvu').value.trim();
      if (!(floors >= 1 && floors <= 30) || !/^\d+(\s*,\s*\d+)*$/.test(units)) return $('bve').textContent = 'Enter the floors (1 to 30) and houses per floor.';
      const res = await db.from('building_setup').upsert({ site_id: SITE, description: $('bvd').value.trim(), floors, units, bedrooms: +$('bvb').value || null, parking: $('bvp').checked, cast_to: $('bvc').value === '' ? null : +$('bvc').value });
      if (res.error) return $('bve').textContent = res.error.message;
      buildingTab(el);
    };
  };
  if (!B) return form();
  const st = {};
  if (B.cast_to !== null) for (let f = 0; f <= B.cast_to; f++) st[f + 'slab'] = st[f + 'columns'] = 'done';
  r.data.forEach(x => bvRead(st, x.work_done));
  const per = B.units.split(',').map(n => Math.min(+n || 1, 12)), unitsOn = f => per[Math.min(f - 1, per.length - 1)] || per[0];
  const col = k => ({ done: '#16a34a', going: '#f59e0b' }[st[k]] || '#e5e7eb');
  const box = (x, y, w, h, k) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${col(k)}" stroke="#374151"><title>${k}: ${st[k] || 'not reported'}</title></rect>`;
  let svg = '';
  for (let f = B.floors; f >= 0; f--) {
    const y = (B.floors - f) * 56 + 4, park = f === 0 && B.parking, n = f ? unitsOn(f) : unitsOn(1), w = 320 / n;
    svg += `<text x="0" y="${y + 30}" font-size="13" fill="currentColor">${f ? 'F' + f : 'G'}</text>`;
    for (let u = 0; u < n; u++) {
      const x = 28 + u * w;
      if (park) svg += `<text x="${x + w / 2}" y="${y + 28}" font-size="14" text-anchor="middle">🚗</text>`;
      else svg += box(x + w * .1, y, w * .8, 44, f + 'walls') + box(x + w * .18, y + 8, w * .27, 28, f + 'plaster') + box(x + w * .55, y + 8, w * .27, 18, f + 'finishes');
      svg += box(x, y, Math.min(8, w * .1), 44, f + 'columns');
    }
    svg += box(340, y, 8, 44, f + 'columns') + box(28, y + 44, 320, 10, f + 'slab');
  }
  el.innerHTML = `<div class="box"><h3>${name}</h3><p>${esc(B.description || '')}</p>
    <p class="sub">${B.floors} floors above ground · ${esc(B.units)} houses per floor${B.bedrooms ? ` · ${B.bedrooms} bedrooms each` : ''}${B.parking ? ' · ground parking' : ''}</p>
    <svg viewBox="0 0 350 ${(B.floors + 1) * 56 + 8}" style="width:100%;max-width:520px">${svg}</svg>
    <p>🟩 done · 🟧 ongoing · ⬜ not reported</p>${canEdit ? '<button type="button" id="bvedit">Edit building</button>' : ''}</div>`;
  if (canEdit) $('bvedit').onclick = form;
}
