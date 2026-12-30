// Report flow: daily review by the contractor, the weekly summary released to the client, rectification notices,
// upcoming-work requirements, and the security log.
const sf = {
  cap: s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s,
  tm: t => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
  add: (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return iso(x); },
  mon: d => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); },
  day: d => new Date(d + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }),
  lines: t => String(t || '').split('\n').map(l => l.trim()).filter(Boolean),
  amts: t => sf.lines(t).map(l => { const m = l.match(/^(.*?)\s*[=:]\s*([\d,.]+)\s*$/); return m ? [m[1].trim(), parseFloat(m[2].replace(/,/g, ''))] : null; }).filter(Boolean),
  async up(file, folder) { if (!file) return null; const p = `${SITE}/${folder}/${Date.now()}_${file.name.replace(/[^\w.\-]/g, '_')}`; const { error } = await db.storage.from('site-photos').upload(p, await shrink(file)); if (error) throw error; return p; },
  url: p => db.storage.from('site-photos').getPublicUrl(p).data.publicUrl
};

// ---------- 1. Daily review: the contractor comments and sets the next work ----------
async function dailyReviewTab(el) {
  const st = el._dr || { from: sf.add(today(), -13), to: today(), open: false }; el._dr = st;
  const can = ['contractor', 'site_manager'].includes(P.role);
  const [r, l] = await Promise.all([db.from('daily_reports').select('*').eq('site_id', SITE).gte('report_date', st.from).lte('report_date', st.to).order('report_date', { ascending: false }),
    db.from('daily_labour').select('report_id,role,amount_paid').eq('site_id', SITE).gte('worked_on', st.from).lte('worked_on', st.to)]);
  if (r.error) throw r.error;
  const lab = {}; (l.data || []).forEach(x => { const o = lab[x.report_id] = lab[x.report_id] || { n: 0, pay: 0, roles: {} }; o.n++; o.pay += +x.amount_paid; o.roles[x.role] = (o.roles[x.role] || 0) + 1; });
  const all = r.data || [], rows = st.open ? all.filter(x => !x.reviewed_at) : all;
  el.innerHTML = kp([['Reports', all.length], ['Waiting for review', all.filter(x => !x.reviewed_at).length], ['Workers (days)', Object.values(lab).reduce((a, o) => a + o.n, 0)], ['Pay to workers', KES(Object.values(lab).reduce((a, o) => a + o.pay, 0))]]) +
    `<div class="box"><div class="row"><div><label>From</label><input type="date" id="dr_f" value="${st.from}"></div><div><label>To</label><input type="date" id="dr_t" value="${st.to}"></div><div><label><input type="checkbox" id="dr_o" style="width:auto" ${st.open ? 'checked' : ''}> Only not reviewed</label></div></div>
 <p class="sub">${can ? 'Read the foreman\'s report, add your comment, and say what work comes next. This is what the foreman acts on.' : 'The contractor\'s comment and next work show here once they have reviewed each report.'}</p></div>` +
    (rows.map(x => { const o = lab[x.id] || { n: 0, pay: 0, roles: {} };
      return `<div class="box" data-id="${x.id}"><b>${D(x.report_date)}</b> · ${esc(nm(x.stage))}${x.progress_pct != null ? ' · ' + x.progress_pct + '%' : ''} ${UI.chip(x.reviewed_at ? 'Reviewed' : 'Waiting', x.reviewed_at ? 'ok' : 'mid')}
 <p class="sub" style="margin:4px 0">${o.n} workers on site${o.n ? ' (' + Object.entries(o.roles).map(([k, v]) => esc(k) + ' ' + v).join(', ') + ')' : ''} · pay to reimburse ${KES(o.pay)} · cash asked for tomorrow ${KES(x.next_day_cash_needed || 0)}</p>
 <b>Work done</b><div class="pf">${esc(x.work_done)}</div>${x.next_day_plan ? `<b>Foreman's plan for tomorrow</b><div class="pf">${esc(x.next_day_plan)}</div>` : ''}
 ${can ? `<label>Contractor's comment or correction</label><textarea class="dr_c" rows="2" style="width:100%">${esc(x.contractor_comment || '')}</textarea><label>Next work to be done</label><textarea class="dr_n" rows="2" style="width:100%">${esc(x.next_work || '')}</textarea><button class="mini" data-save="${x.id}">Save review</button>`
        : `${x.contractor_comment ? `<b>Contractor's comment</b><div class="pf">${esc(x.contractor_comment)}</div>` : ''}${x.next_work ? `<b>Next work</b><div class="pf">${esc(x.next_work)}</div>` : ''}`}</div>`; }).join('') || '<div class="box">No reports in this period.</div>');
  const re = () => { el._dr = { from: $('dr_f').value, to: $('dr_t').value, open: $('dr_o').checked }; dailyReviewTab(el); };
  ['dr_f', 'dr_t', 'dr_o'].forEach(i => $(i).onchange = re);
  el.onclick = async e => { const id = e.target.dataset.save; if (!id) return; const c = e.target.closest('[data-id]');
    const { error } = await db.from('daily_reports').update({ contractor_comment: c.querySelector('.dr_c').value.trim() || null, next_work: c.querySelector('.dr_n').value.trim() || null, reviewed_by: P.id, reviewed_at: new Date().toISOString(), status: 'reviewed' }).eq('id', id);
    if (error) return alert(error.message + '\nRun sql/20_report_flow.sql in Supabase first.'); dailyReviewTab(el); };
}

// ---------- 2. Weekly report for the client: built from the week's reports, edited by the contractor, then released ----------
async function wkGenerate(start) {
  const end = sf.add(start, 6), q = (t, c, f, ord) => { let b = db.from(t).select(c).eq('site_id', SITE).gte(f, start).lte(f, end); return ord ? b.order(ord) : b; };
  const [dr, lb, ms, bi, at, gs] = await Promise.all([q('daily_reports', 'report_date,stage,work_done,next_work', 'report_date', 'report_date'), q('daily_labour', 'role', 'worked_on'), q('boq_measurements', 'boq_item_id,qty', 'measured_on'),
    db.from('boq_items').select('id,section,rate,kind').eq('site_id', SITE), q('attendance', 'work_date,time_in,time_out', 'work_date'), q('guard_shifts', '*', 'shift_date', 'started_at')]);
  const by = {}; (dr.data || []).forEach((x, i) => { const k = x.stage || 'other'; (by[k] = by[k] || []).push(...FW.sentences(x.work_done, i)); });
  const roles = [...new Set((lb.data || []).map(x => String(x.role || '').trim().toLowerCase()).filter(Boolean))].map(r => /s$/.test(r) ? r : r + 's');
  const items = Object.fromEntries((bi.data || []).map(b => [b.id, b])), sec = {};
  (ms.data || []).forEach(m => { const b = items[m.boq_item_id]; if (b && b.kind === 'main') { const k = b.section || 'General'; sec[k] = (sec[k] || 0) + (+m.qty) * (+b.rate || 0); } });
  const days = {}; (at.data || []).forEach(a => { const o = days[a.work_date] = days[a.work_date] || {}; if (a.time_in && (!o.i || a.time_in < o.i)) o.i = a.time_in; if (a.time_out && (!o.o || a.time_out > o.o)) o.o = a.time_out; });
  (gs.data || []).forEach(g => { (days[g.shift_date] = days[g.shift_date] || {}).g = (days[g.shift_date].g || []).concat(g); });
  const access = Object.keys(days).sort().map(d => { const o = days[d], p = [];
    if (o.i) p.push(`first person in at ${sf.tm(o.i)}`); if (o.o) p.push(`last person out at ${sf.tm(o.o)}`);
    (o.g || []).forEach(g => p.push(`security guard ${g.guard_name} on duty${g.started_at ? ' from ' + sf.tm(g.started_at) : ''}${g.ended_at ? ' to ' + sf.tm(g.ended_at) : ''}`));
    return `${sf.day(d)}: ${p.join('; ')}.`; });
  const nexts = [...new Set((dr.data || []).map(x => (x.next_work || '').trim()).filter(Boolean))].slice(-3);
  return { work_text: Object.entries(by).map(([s, a]) => `${sf.cap(nm(s))}: ${a.join(' ')}`).join('\n'), trades_text: roles.length ? `Trades on site this week: ${roles.join(', ')}.` : '',
    amounts_text: Object.entries(sec).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} = ${Math.round(v)}`).join('\n'), access_text: access.join('\n'), note: '', next_week: nexts.join('\n') };
}
function wkClientHtml(r) {
  const par = t => sf.lines(t).map(l => `<p>${esc(l)}</p>`).join(''), am = sf.amts(r.amounts_text), tot = am.reduce((a, x) => a + x[1], 0), sect = (h, b) => b ? `<h3>${h}</h3>${b}` : '';
  return sect('Work done', par(r.work_text)) + sect('Site workforce', par(r.trades_text)) +
    sect('Value of work done this week', am.length ? `<table><tr><th>Work</th><th class="n">Amount (KES)</th></tr>${am.map(x => `<tr><td>${esc(x[0])}</td><td class="n">${Math.round(x[1]).toLocaleString()}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td class="n">${Math.round(tot).toLocaleString()}</td></tr></table>` : '') +
    sect('Site access and security', par(r.access_text)) + sect('Note from the contractor', par(r.note)) + sect('Work planned for next week', par(r.next_week));
}
async function weeklyBuilderTab(el) {
  const start = el._wk || sf.mon(today()), end = sf.add(start, 6), isC = P.role === 'contractor';
  const { data: ex, error } = await db.from('weekly_client_reports').select('*').eq('site_id', SITE).eq('week_start', start).maybeSingle(); if (error) throw error;
  const r = ex || { ...(await wkGenerate(start)), status: 'draft' };
  const F = [['work_text', 'Work done (formal wording, edit as needed)', 7], ['trades_text', 'Trades on site (no head counts)', 2], ['amounts_text', 'Value of work this week, one per line: Work = amount', 4], ['access_text', 'Site access and security', 4], ['note', 'Note from the contractor', 3], ['next_week', 'Work planned for next week', 3]];
  el.innerHTML = `<div class="box"><b>Weekly report for the client</b><p class="sub">This is the summary the client sees. It leaves out worker numbers and what you paid. Check each part, correct it, then release it.</p>
 <div class="row"><div><label>Week starting (Monday)</label><input type="date" id="wk_d" value="${start}"></div><div><label>Status</label><div>${UI.chip(r.status === 'released' ? 'Released to client' : ex ? 'Draft saved' : 'Not saved yet', r.status === 'released' ? 'ok' : 'mid')}</div></div></div></div>
 <div class="box">${F.map(([k, l, n]) => `<label>${l}</label><textarea id="wk_${k}" rows="${n}" style="width:100%">${esc(r[k] || '')}</textarea>`).join('')}<div class="err" id="wk_e"></div>
 <button class="mini" id="wk_s">Save draft</button> ${isC ? `<button class="mini" id="wk_r">${r.status === 'released' ? 'Update what the client sees' : 'Release to client'}</button>${r.status === 'released' ? ' <button class="mini" id="wk_w">Withdraw</button>' : ''}` : '<span class="sub">The contractor releases it to the client.</span>'}
 <button class="mini" id="wk_g">Rewrite from this week's reports</button> <button class="mini" id="wk_p">Preview PDF</button></div>`;
  const get = () => Object.fromEntries(F.map(([k]) => [k, $('wk_' + k).value.trim()]));
  const save = async status => { const row = { site_id: SITE, week_start: start, ...get(), status, updated_at: new Date().toISOString() };
    if (status === 'released') { row.released_at = new Date().toISOString(); row.released_by = P.id; }
    const { error } = await db.from('weekly_client_reports').upsert(row, { onConflict: 'site_id,week_start' }); if (error) return $('wk_e').textContent = error.message + ' (run sql/20_report_flow.sql first)'; weeklyBuilderTab(el); };
  $('wk_d').onchange = () => { el._wk = sf.mon($('wk_d').value || today()); weeklyBuilderTab(el); };
  $('wk_s').onclick = () => save(r.status === 'released' ? 'released' : 'draft');
  if ($('wk_r')) $('wk_r').onclick = () => { if (confirm('Release this week\'s report so the client can read it?')) save('released'); };
  if ($('wk_w')) $('wk_w').onclick = () => save('draft');
  $('wk_g').onclick = async () => { if (!confirm('Replace the text above with a fresh version written from this week\'s daily reports?')) return; const g = await wkGenerate(start); F.forEach(([k]) => $('wk_' + k).value = g[k] || ''); };
  $('wk_p').onclick = () => printHTML('Weekly report ' + D(start) + ' to ' + D(end), wkClientHtml(get()), {});
}
async function clientWeeklyTab(el) {
  const { data, error } = await db.from('weekly_client_reports').select('*').eq('site_id', SITE).eq('status', 'released').order('week_start', { ascending: false }).limit(26); if (error) throw error;
  el.innerHTML = (data || []).map(r => `<div class="box"><h3>Week ${D(r.week_start)} to ${D(sf.add(r.week_start, 6))}</h3>${wkClientHtml(r)}<button class="mini" data-p="${r.id}">Download PDF</button></div>`).join('') || '<div class="box">No weekly report has been released yet.</div>';
  el.onclick = e => { const r = (data || []).find(x => x.id === e.target.dataset.p); if (r) printHTML('Weekly report ' + D(r.week_start) + ' to ' + D(sf.add(r.week_start, 6)), wkClientHtml(r), {}); };
}

// ---------- 3. Rectification notices: the client reports a defect, the contractor instructs, the foreman fixes, the client confirms ----------
async function rectTab(el) {
  const role = P.role, isCl = role === 'client', canIns = ['contractor', 'site_manager'].includes(role), isF = role === 'foreman', canNew = isCl || canIns;
  const [r, su] = await Promise.all([db.from('rectification_notices').select('*').eq('site_id', SITE).order('created_at', { ascending: false }), db.from('subcontractors').select('name')]);
  if (r.error) throw r.error; const L = r.data || [], ord = { open: 0, instructed: 1, fixed: 2, closed: 3 }; L.sort((a, b) => ord[a.status] - ord[b.status]);
  const kind = { open: 'bad', instructed: 'mid', fixed: 'mid', closed: 'ok' }, lbl = { open: 'Waiting for instruction', instructed: 'With the site team', fixed: 'Fixed, to be confirmed', closed: 'Closed' };
  el.innerHTML = kp([['Notices', L.length], ['Open', L.filter(x => x.status === 'open').length], ['Being fixed', L.filter(x => x.status === 'instructed').length], ['To confirm', L.filter(x => x.status === 'fixed').length]]) +
    (canNew ? `<div class="box"><b>Raise a rectification notice</b><p class="sub">Say where the problem is and what is wrong. Add a photo if you can.</p><label>Where (block, floor, room, gridline)</label><input id="rn_l"><label>What needs to be put right</label><textarea id="rn_d" rows="3" style="width:100%"></textarea><label>Photo (optional)</label><input type="file" id="rn_p" accept="image/*"><div class="err" id="rn_e"></div><button class="mini" id="rn_go">Send notice</button></div>` : '') +
    `<datalist id="rn_subs">${[{ name: 'Foreman' }, ...(su.data || [])].map(s => `<option value="${esc(s.name)}">`).join('')}</datalist>` +
    (L.map(x => `<div class="box" data-card="${x.id}"><b>${esc(x.notice_no || '')}</b> ${UI.chip(lbl[x.status], kind[x.status])} <small class="sub">raised ${D(String(x.created_at).slice(0, 10))}</small>
 <p style="margin:6px 0"><b>Where:</b> ${esc(x.location)}</p><div class="pf">${esc(x.description)}</div>${x.photo_path ? `<img src="${sf.url(x.photo_path)}" style="max-width:100%;max-height:180px;border-radius:8px;margin-top:6px">` : ''}
 ${x.instruction ? `<p style="margin:8px 0 0"><b>Contractor's instruction</b> (to ${esc(x.assigned_to || 'site team')}${x.due_date ? ', by ' + D(x.due_date) : ''})</p><div class="pf">${esc(x.instruction)}</div>` : ''}
 ${x.fixed_on ? `<p style="margin:8px 0 0"><b>Fixed on ${D(x.fixed_on)}</b></p>${x.fix_note ? `<div class="pf">${esc(x.fix_note)}</div>` : ''}${x.fix_photo_path ? `<img src="${sf.url(x.fix_photo_path)}" style="max-width:100%;max-height:180px;border-radius:8px;margin-top:6px">` : ''}` : ''}
 ${x.client_comment ? `<p style="margin:8px 0 0"><b>Client's comment</b></p><div class="pf">${esc(x.client_comment)}</div>` : ''}
 ${canIns && (x.status === 'open' || x.status === 'instructed') ? `<div class="row"><div><label>Give to (foreman or subcontractor)</label><input class="rn_a" list="rn_subs" value="${esc(x.assigned_to || '')}"></div><div><label>Fix by</label><input type="date" class="rn_due" value="${x.due_date || ''}"></div></div><label>Instruction</label><textarea class="rn_i" rows="2" style="width:100%">${esc(x.instruction || '')}</textarea><button class="mini" data-act="instruct">Send instruction</button>` : ''}
 ${(isF || canIns) && x.status === 'instructed' ? `<label>What was done</label><textarea class="rn_n" rows="2" style="width:100%"></textarea><label>Photo after the fix (optional)</label><input type="file" class="rn_fp" accept="image/*"><button class="mini" data-act="fixed">Mark as fixed</button>` : ''}
 ${(isCl || canIns) && x.status === 'fixed' ? `<label>Comment (optional)</label><input class="rn_cc"><button class="mini" data-act="close">${isCl ? 'Confirm it is fixed' : 'Close notice'}</button>${isCl ? ' <button class="mini" data-act="reopen">Not fixed, reopen</button>' : ''}` : ''}
 <p style="margin:8px 0 0"><button class="mini" data-act="pdf">Letter (PDF)</button></p></div>`).join('') || '<div class="box">No rectification notices yet.</div>');
  const fail = er => alert(er.message + '\nRun sql/20_report_flow.sql in Supabase first, and check your connection.');
  if ($('rn_go')) $('rn_go').onclick = async () => { const l = $('rn_l').value.trim(), d = $('rn_d').value.trim(); $('rn_e').textContent = ''; if (!l || !d) return $('rn_e').textContent = 'Enter where it is and what is wrong';
    let photo = null; try { photo = await sf.up($('rn_p').files[0], 'rectify'); } catch (er) { if (!confirm('The photo could not be uploaded (' + er.message + '). Send the notice without it?')) return; }
    const { error } = await db.from('rectification_notices').insert({ site_id: SITE, notice_no: 'RN-' + (L.length + 1), raised_by_role: role, location: l, description: d, photo_path: photo }); if (error) return fail(error); rectTab(el); };
  el.onclick = async e => { const act = e.target.dataset.act, card = e.target.closest('[data-card]'); if (!act || !card) return; const id = card.dataset.card, x = L.find(y => y.id === id), q = c => card.querySelector(c), now = new Date().toISOString();
    let upd = null;
    if (act === 'pdf') return printHTML('Rectification notice ' + (x.notice_no || ''), `<div class="meta"><div>Project<b>${esc($('site').selectedOptions[0].text)}</b></div><div>Notice no.<b>${esc(x.notice_no || '')}</b></div><div>Date<b>${D(String(x.created_at).slice(0, 10))}</b></div><div>Status<b>${lbl[x.status]}</b></div></div><h3>Location</h3><p>${esc(x.location)}</p><h3>Work to be rectified</h3><p>${esc(x.description)}</p>${x.instruction ? `<h3>Instruction</h3><p>${esc(x.instruction)}</p><p>Given to: ${esc(x.assigned_to || 'site team')}${x.due_date ? ' · to be done by ' + D(x.due_date) : ''}</p>` : ''}${x.fixed_on ? `<h3>Rectified</h3><p>Done on ${D(x.fixed_on)}. ${esc(x.fix_note || '')}</p>` : ''}<p style="margin-top:40px">Issued by: ______________________ &nbsp; Date: __________</p><p style="margin-top:28px">Received by (Contractor): ______________________ &nbsp; Date: __________</p>`, {});
    if (act === 'instruct') { const i = q('.rn_i').value.trim(); if (!i) return alert('Write the instruction first'); upd = { instruction: i, assigned_to: q('.rn_a').value.trim() || null, due_date: q('.rn_due').value || null, status: 'instructed', instructed_at: now }; }
    if (act === 'fixed') { let fp = null; try { fp = await sf.up(q('.rn_fp').files[0], 'rectify'); } catch (er) { if (!confirm('The photo could not be uploaded (' + er.message + '). Save without it?')) return; } upd = { status: 'fixed', fixed_on: today(), fix_note: q('.rn_n').value.trim() || null, fix_photo_path: fp }; }
    if (act === 'close') upd = { status: 'closed', closed_on: today(), client_comment: q('.rn_cc').value.trim() || x.client_comment || null };
    if (act === 'reopen') { const c = q('.rn_cc').value.trim(); if (!c) return alert('Say what is still wrong'); upd = { status: 'instructed', fixed_on: null, client_comment: c }; }
    if (!upd) return; const { error } = await db.from('rectification_notices').update(upd).eq('id', id); if (error) return fail(error); rectTab(el); };
}

// ---------- 4. Upcoming work: the foreman lists what is needed, the contractor approves and adds, then the client sees it ----------
async function requirementsTab(el) {
  const role = P.role, canNew = ['foreman', 'contractor', 'site_manager'].includes(role), canDec = ['contractor', 'site_manager'].includes(role), isCl = role === 'client';
  const { data, error } = await db.from('work_requirements').select('*').eq('site_id', SITE).order('created_at', { ascending: false }); if (error) throw error; const L = data || [];
  const kind = { submitted: 'mid', approved: 'ok', returned: 'bad' }, lbl = { submitted: 'Waiting for the contractor', approved: 'Approved', returned: 'Returned' };
  el.innerHTML = (isCl ? '<div class="box"><b>Upcoming work</b><p class="sub">What the contractor has approved to be done and what it needs.</p></div>' : '') +
    (canNew ? `<div class="box"><b>Upcoming work and what it needs</b><p class="sub">Write the work that is coming and list the materials, workers and equipment needed, with quantities. The contractor will approve it.</p><label>Upcoming work</label><input id="rq_w" placeholder="e.g. First floor slab, Block A"><label>Needed by</label><input type="date" id="rq_d"><label>What is needed</label><textarea id="rq_r" rows="5" style="width:100%" placeholder="One per line, e.g. Cement 100 bags"></textarea><div class="err" id="rq_e"></div><button class="mini" id="rq_go">Send for approval</button></div>` : '') +
    (L.map(x => `<div class="box" data-card="${x.id}"><b>${esc(x.upcoming_work)}</b> ${UI.chip(lbl[x.status], kind[x.status])}${x.needed_by ? ` <small class="sub">needed by ${D(x.needed_by)}</small>` : ''}
 <b style="display:block;margin-top:6px">Needed</b><div class="pf">${esc(x.requirements)}</div>${x.contractor_additions ? `<b style="display:block;margin-top:6px">${x.status === 'returned' ? 'Contractor\'s note' : 'Added by the contractor'}</b><div class="pf">${esc(x.contractor_additions)}</div>` : ''}
 ${canDec && x.status !== 'approved' ? `<label>Additions or note</label><textarea class="rq_a" rows="2" style="width:100%">${esc(x.contractor_additions || '')}</textarea><button class="mini" data-act="approve">Approve</button> <button class="mini" data-act="return">Return to foreman</button>` : ''}
 ${role === 'contractor' ? ' <button class="mini" data-act="del">Delete</button>' : ''}</div>`).join('') || '<div class="box">Nothing here yet.</div>');
  if ($('rq_go')) $('rq_go').onclick = async () => { const w = $('rq_w').value.trim(), r = $('rq_r').value.trim(); $('rq_e').textContent = ''; if (!w || !r) return $('rq_e').textContent = 'Enter the work and what is needed';
    const { error } = await db.from('work_requirements').insert({ site_id: SITE, upcoming_work: w, needed_by: $('rq_d').value || null, requirements: r }); if (error) return $('rq_e').textContent = error.message + ' (run sql/20_report_flow.sql first)'; requirementsTab(el); };
  el.onclick = async e => { const act = e.target.dataset.act, card = e.target.closest('[data-card]'); if (!act || !card) return; const id = card.dataset.card; let res;
    if (act === 'del') { if (!confirm('Delete this?')) return; res = await db.from('work_requirements').delete().eq('id', id); }
    else { const a = card.querySelector('.rq_a').value.trim(); if (act === 'return' && !a) return alert('Say why it is returned'); res = await db.from('work_requirements').update({ status: act === 'approve' ? 'approved' : 'returned', contractor_additions: a || null, decided_by: P.id, decided_at: new Date().toISOString() }).eq('id', id); }
    if (res.error) return alert(res.error.message); requirementsTab(el); };
}

// ---------- 5. Security log: guard shifts, and when people came in and left ----------
async function guardTab(el) {
  const from = sf.add(today(), -6), [g, a] = await Promise.all([db.from('guard_shifts').select('*').eq('site_id', SITE).order('started_at', { ascending: false, nullsFirst: false }).limit(40), db.from('attendance').select('work_date,time_in,time_out').eq('site_id', SITE).gte('work_date', from)]);
  if (g.error) throw g.error; const days = {}; (a.data || []).forEach(x => { const o = days[x.work_date] = days[x.work_date] || { i: '', o: '', n: 0 }; o.n++; if (x.time_in && (!o.i || x.time_in < o.i)) o.i = x.time_in; if (x.time_out && (!o.o || x.time_out > o.o)) o.o = x.time_out; });
  const loc = v => v ? new Date(v).toISOString() : null, nowL = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  el.innerHTML = `<div class="box"><b>Log a guard shift</b><div class="row"><div><label>Guard</label><input id="gd_n"></div><div><label>Shift started</label><input type="datetime-local" id="gd_s" value="${nowL}"></div><div><label>Shift ended (leave empty if on duty)</label><input type="datetime-local" id="gd_e"></div></div><label>Note (handover, visitors, anything unusual)</label><input id="gd_o" style="width:100%"><div class="err" id="gd_x"></div><button class="mini" id="gd_go">Save shift</button></div>` +
    `<div class="box scroll"><h3>Guard shifts</h3><table><tr><th>Guard</th><th>Started</th><th>Ended</th><th>Note</th><th></th></tr>${(g.data || []).map(x => `<tr><td>${esc(x.guard_name)}</td><td>${x.started_at ? D(String(x.started_at).slice(0, 10)) + ' ' + sf.tm(x.started_at) : ''}</td><td>${x.ended_at ? D(String(x.ended_at).slice(0, 10)) + ' ' + sf.tm(x.ended_at) : '<b>On duty</b>'}</td><td>${esc(x.note || '')}</td><td>${x.ended_at ? '' : `<button class="mini" data-end="${x.id}">End shift now</button>`}</td></tr>`).join('') || '<tr><td colspan="5">No shifts logged.</td></tr>'}</table></div>` +
    `<div class="box scroll"><h3>People on site, last 7 days</h3><table><tr><th>Day</th><th>First in</th><th>Last out</th><th>People</th></tr>${Object.keys(days).sort().reverse().map(d => `<tr><td>${sf.day(d)}</td><td>${sf.tm(days[d].i)}</td><td>${sf.tm(days[d].o)}</td><td>${days[d].n}</td></tr>`).join('') || '<tr><td colspan="4">No roll call recorded.</td></tr>'}</table><p class="sub">From the roll call. The client sees only the first-in and last-out times in the weekly report.</p></div>`;
  $('gd_go').onclick = async () => { const n = $('gd_n').value.trim(); $('gd_x').textContent = ''; if (!n) return $('gd_x').textContent = 'Enter the guard\'s name'; const s = $('gd_s').value;
    const { error } = await db.from('guard_shifts').insert({ site_id: SITE, guard_name: n, shift_date: (s || nowL).slice(0, 10), started_at: s ? loc(s) : null, ended_at: $('gd_e').value ? loc($('gd_e').value) : null, note: $('gd_o').value.trim() || null });
    if (error) return $('gd_x').textContent = error.message + ' (run sql/20_report_flow.sql first)'; guardTab(el); };
  el.onclick = async e => { const id = e.target.dataset.end; if (!id) return; const { error } = await db.from('guard_shifts').update({ ended_at: new Date().toISOString() }).eq('id', id); if (error) return alert(error.message); guardTab(el); };
}
