// GTech Structures add-on (needs sql/28_gtech.sql). Loaded after app.js and extras.js. Adds:
//  1. Sites front page for the contractor: company name, add / edit / complete / archive sites, floors
//  2. Foremen: profile photos, daily stations (who is at which site), headcount, printable daily report
//  3. Client payment receipts with a QR code
(() => {
  const CO = window.CO = { name: 'GTech Structures', location: 'Kiambu town' };
  const q = async p => { try { const r = await p; return r.data || []; } catch (e) { return []; } };
  const ldate = (d = new Date()) => d.toLocaleDateString('en-CA');
  const money = n => Math.round(Number(n || 0)).toLocaleString();
  const ksh = n => 'KES ' + money(n);
  const pub = (bucket, path) => db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  const tm = t => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

  // ---------- company name ----------
  function showName() {
    const b = document.querySelector('nav b'); if (b) b.textContent = CO.name;
    document.title = CO.name;
  }
  db.from('company_settings').select('*').eq('id', 1).maybeSingle().then(r => { if (r.data) Object.assign(CO, r.data); showName(); });

  // ---------- small helpers ----------
  const style = document.createElement('style');
  style.textContent = `.gc{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:10px}.gc .box{margin:0}
  .gch{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11px;font-weight:700;background:#e5e7eb}.gch.active{background:#dcfce7;color:#166534}.gch.completed{background:#dbeafe;color:#1e40af}
  .gbars{display:flex;align-items:flex-end;gap:3px;height:70px}.gbars i{flex:1;background:var(--acc,#d97706);border-radius:3px 3px 0 0;min-height:2px}
  .gav{width:54px;height:54px;border-radius:50%;object-fit:cover;background:#e5e7eb;display:flex;align-items:center;justify-content:center;font-weight:700;color:#6b7280;flex:none}
  .grow{display:flex;gap:10px;align-items:center}.gph img{width:31%;margin:1%;border-radius:4px}`;
  document.head.appendChild(style);

  function ask(title, fields, vals = {}) {
    return new Promise(res => {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;inset:0;background:#0007;z-index:120;display:flex;align-items:center;justify-content:center;padding:12px';
      d.innerHTML = `<div class="box" style="max-width:420px;width:100%;max-height:90vh;overflow:auto"><h3>${esc(title)}</h3>${fields.map(f => `<label>${esc(f.l)}</label>${f.o ? `<select data-k="${f.k}">${f.o.map(o => `<option ${vals[f.k] == o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : `<input data-k="${f.k}" type="${f.t || 'text'}" value="${esc(vals[f.k] ?? '')}">`}`).join('')}<div style="margin-top:10px"><button id="gk">Save</button> <button class="mini" style="background:#6b7280" id="gc">Cancel</button></div></div>`;
      d.querySelector('#gc').onclick = () => { d.remove(); res(null); };
      d.querySelector('#gk').onclick = () => { const o = {}; d.querySelectorAll('[data-k]').forEach(i => o[i.dataset.k] = i.value.trim()); d.remove(); res(o); };
      document.body.appendChild(d);
    });
  }
  function shrinkImg(file, max = 800) {
    return new Promise((ok, no) => {
      const img = new Image(), u = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(b => { URL.revokeObjectURL(u); b ? ok(b) : no(new Error('Could not read that photo')); }, 'image/jpeg', 0.8);
      };
      img.onerror = () => no(new Error('Could not read that photo'));
      img.src = u;
    });
  }
  const avatar = p => p && p.avatar_path
    ? `<img class="gav" src="${pub('avatars', p.avatar_path)}" alt="">`
    : `<div class="gav">${esc(((p && p.full_name) || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase())}</div>`;
  async function uploadAvatar(userId, file) {
    const path = `${userId}_${Date.now()}.jpg`;
    const up = await db.storage.from('avatars').upload(path, await shrinkImg(file, 400), { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    const r = await db.rpc('set_avatar', { p_user: userId, p_path: path });
    if (r.error) throw r.error;
  }
  async function refreshSites() {
    const { data } = await db.from('sites').select('id,name,status').order('name');
    const S = (data || []).filter(x => x.status !== 'archived' && (P.role === 'contractor' || x.id === SITE));
    $('site').innerHTML = S.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('') || '<option value="">No site yet</option>';
    if (!S.find(x => x.id == SITE)) { SITE = S[0] ? S[0].id : null; if (SITE) sessionStorage.setItem('csmis_site', SITE); }
    if (SITE) $('site').value = SITE;
  }

  // ---------- 1. Sites front page ----------
  const SITE_FIELDS = [
    { k: 'name', l: 'Site name' }, { k: 'location', l: 'Location' }, { k: 'client_name', l: 'Client name' },
    { k: 'project_type', l: 'Type', o: ['building', 'road', 'civil', 'drainage', 'electrical', 'plumbing', 'landscaping', 'renovation', 'other'] },
    { k: 'floors', l: 'Number of floors (leave empty if none)', t: 'number' },
    { k: 'units_per_floor', l: 'Units on each floor', t: 'number' },
    { k: 'bedrooms_per_unit', l: 'Bedrooms in each unit', t: 'number' }];
  const nz = v => v === '' || v == null ? null : Number(v);
  const sitePayload = o => ({ name: o.name, location: o.location || null, client_name: o.client_name || null, project_type: o.project_type || 'building', floors: nz(o.floors), units_per_floor: nz(o.units_per_floor), bedrooms_per_unit: nz(o.bedrooms_per_unit) });

  async function sitesHub(el) {
    const view = el._v || 'active'; el._v = view;
    const since = ldate(new Date(Date.now() - 13 * 864e5)), td = ldate();
    const [S, R, V] = await Promise.all([q(db.from('sites').select('*').order('name')),
      q(db.from('daily_reports').select('site_id,progress_pct,report_date').order('report_date')),
      q(db.from('foreman_visits').select('site_id,headcount,visit_date').gte('visit_date', since))]);
    const prog = {}; R.forEach(r => { if (r.progress_pct != null) prog[r.site_id] = Number(r.progress_pct); });
    S.splice(0, S.length, ...S.filter(s => !s.deleted_at && (P.role === 'contractor' || s.id === SITE)));
    if (P.role !== 'contractor') V.splice(0, V.length, ...V.filter(v => v.site_id === SITE));
    const act = S.filter(s => s.status !== 'completed' && s.status !== 'archived');
    const people = V.filter(v => v.visit_date === td).reduce((n, v) => n + (v.headcount || 0), 0);
    const days = Array.from({ length: 14 }, (_, i) => ldate(new Date(Date.now() - (13 - i) * 864e5)));
    const per = days.map(d => V.filter(v => v.visit_date === d).reduce((n, v) => n + (v.headcount || 0), 0)), mx = Math.max(1, ...per);
    const list = S.filter(s => view === 'all' ? true : view === 'active' ? act.includes(s) : s.status === view);
    const isC = P.role === 'contractor';
    el.innerHTML = `<div class="box"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><div><h2 style="margin:0">${esc(CO.name)}</h2><small>${esc(CO.location || '')}</small></div>${isC ? '<span><button class="mini" id="gedco">Edit company</button> <button id="gadd">+ Add site</button></span>' : ''}</div></div>`
      + kp([['Active sites', act.length], ['Contract value (active)', ksh(act.reduce((n, s) => n + Number(s.contract_value || 0), 0))], ['People on site today', people], ['Completed sites', S.filter(s => s.status === 'completed').length]])
      + `<div class="box"><h3>People on site, last 14 days</h3><div class="gbars">${per.map((n, i) => `<i title="${days[i]}: ${n}" style="height:${n / mx * 100}%"></i>`).join('')}</div></div>`
      + `<div style="margin:8px 0">${['active', 'completed', 'archived', 'all'].map(v => `<button class="mini" style="${v === view ? '' : 'background:#6b7280'}" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join(' ')}</div>`
      + `<div class="gc">${list.map(s => `<div class="box"><b>${esc(s.name)}</b> <span class="gch ${s.status || 'active'}">${s.status || 'active'}</span><br><small>${esc(s.location || '')}${s.client_name ? ' · Client: ' + esc(s.client_name) : ''}</small><br>${s.floors ? `${s.floors} floor${s.floors > 1 ? 's' : ''}${s.units_per_floor ? ` · ${s.units_per_floor} units each${s.bedrooms_per_unit ? ` (${s.bedrooms_per_unit} bedroom)` : ''} · ${s.floors * s.units_per_floor} units` : ''}` : '<small>Floors not set</small>'}<div class="bar"><i style="width:${prog[s.id] || 0}%"></i></div><small>Work complete ${prog[s.id] != null ? prog[s.id] + '%' : '-'}</small><div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap"><button class="mini" data-o="${s.id}">Open</button>${isC ? `<button class="mini" data-e="${s.id}">Edit</button><button class="mini" data-c="${s.id}">${s.status === 'completed' ? 'Reopen' : 'Mark completed'}</button><button class="mini" data-a="${s.id}">${s.status === 'archived' ? 'Restore' : 'Archive'}</button><button class="mini" data-x="${s.id}">Delete</button>${s.status === 'archived' && s.status_reason ? `<br><small>Reason: ${esc(s.status_reason)}</small>` : ''}` : ''}</div></div>`).join('') || '<div class="box">No sites here.</div>'}</div>`;
    const redo = async () => { await refreshSites(); sitesHub(el); };
    el.onclick = async e => {
      const d = e.target.dataset, id = d.o || d.e || d.c || d.a || d.x, s = S.find(x => x.id == id);
      try {
        if (d.v) { el._v = d.v; return sitesHub(el); }
        if (d.o) { SITE = id; sessionStorage.setItem('csmis_site', id); $('site').value = id; return openMod('progress'); }
        if (d.e) { const o = await ask('Edit site', SITE_FIELDS, s); if (o && o.name) { const r = await db.from('sites').update(sitePayload(o)).eq('id', id); if (r.error) throw r.error; redo(); } }
        if (d.c) { const done = s.status !== 'completed'; const r = await db.from('sites').update({ status: done ? 'completed' : 'active', completed_on: done ? ldate() : null }).eq('id', id); if (r.error) throw r.error; redo(); }
        if (d.a) { const back = s.status === 'archived'; const why = back ? null : (prompt('Reason for archiving?') || '').trim(); if (back || why) { const r = await db.from('sites').update({ status: back ? 'active' : 'archived', status_reason: why }).eq('id', id); if (r.error) throw r.error; redo(); } }
        if (d.x) { const why = (prompt('Reason for deleting this site?') || '').trim(); if (why) { const r = await db.from('sites').update({ status: 'archived', status_reason: why, deleted_at: new Date().toISOString() }).eq('id', d.x); if (r.error) throw r.error; redo(); } }
        if (e.target.id === 'gadd') { const o = await ask('Add a site', SITE_FIELDS, { project_type: 'building' }); if (o && o.name) { const r = await db.from('sites').insert({ ...sitePayload(o), status: 'active' }); if (r.error) throw r.error; redo(); } }
        if (e.target.id === 'gedco') { const o = await ask('Company', [{ k: 'name', l: 'Company name' }, { k: 'location', l: 'Location' }, { k: 'phone', l: 'Phone' }, { k: 'email', l: 'Email' }], CO); if (o && o.name) { const r = await db.from('company_settings').update(o).eq('id', 1); if (r.error) throw r.error; Object.assign(CO, o); showName(); sitesHub(el); } }
      } catch (err) { alert(err.message); }
    };
  }

  // ---------- 2. Foremen ----------
  async function myDay(el) {
    const td = ldate();
    const [pl, vs, S, me] = await Promise.all([q(db.from('foreman_plan').select('site_id').eq('day', td).eq('foreman_id', P.id)),
      q(db.from('foreman_visits').select('*').eq('visit_date', td).eq('foreman_id', P.id)),
      q(db.from('sites').select('id,name,status').order('name')), q(db.from('profiles').select('full_name,avatar_path').eq('id', P.id))]);
    const open = S.filter(s => (s.status || 'active') === 'active'), planned = new Set(pl.map(x => x.site_id));
    const ordered = [...open.filter(s => planned.has(s.id)), ...open.filter(s => !planned.has(s.id))];
    el.innerHTML = `<div class="box grow">${avatar(me[0])}<div><b>${esc((me[0] || {}).full_name || P.full_name || '')}</b><br><label class="mini" style="display:inline-block">Change my photo<input type="file" accept="image/*" id="gav" style="display:none"></label></div></div>
    <p class="sub">Today's stations. Check in at each site you visit: people on site, what you supervised and the progress made. Your team sees it in the staff feed.</p>
    ${ordered.map(s => { const v = vs.find(x => x.site_id == s.id) || {}; return `<div class="box" data-s="${s.id}"><b>${esc(s.name)}</b> ${planned.has(s.id) ? '<span class="gch active">planned today</span>' : ''} ${v.id ? `<span class="gch completed">✔ ${tm(v.arrived_at)}</span>` : ''}
      <label>People on site</label><input type="number" min="0" class="h" value="${v.headcount ?? ''}">
      <label>Supervision (what you checked)</label><input class="n1" value="${esc(v.supervision_note || '')}">
      <label>Progress of work today</label><input class="n2" value="${esc(v.progress_note || '')}">
      <button style="margin-top:8px" data-send="${s.id}">${v.id ? 'Update' : 'Check in and send update'}</button></div>`; }).join('') || '<div class="box">No active sites.</div>'}`;
    el.onchange = async e => { if (e.target.id === 'gav' && e.target.files[0]) { try { await uploadAvatar(P.id, e.target.files[0]); myDay(el); } catch (x) { alert(x.message); } } };
    el.onclick = async e => {
      const id = e.target.dataset.send; if (!id) return; const b = e.target.closest('[data-s]');
      const hc = b.querySelector('.h').value;
      if (hc === '') return alert('Enter the number of people on site.');
      const r = await db.rpc('log_visit', { p_site: id, p_headcount: Number(hc), p_supervision: b.querySelector('.n1').value, p_progress: b.querySelector('.n2').value });
      if (r.error) return alert(r.error.message); myDay(el);
    };
  }
  async function foremenToday(el) {
    const day = el._d || ldate(); el._d = day;
    const [F, S, pl, vs] = await Promise.all([q(db.from('profiles').select('id,full_name,avatar_path').eq('role', 'foreman').order('full_name')),
      q(db.from('sites').select('id,name')), q(db.from('foreman_plan').select('*').eq('day', day)), q(db.from('foreman_visits').select('*').eq('visit_date', day))]);
    const sn = id => (S.find(s => s.id == id) || {}).name || '?';
    el.innerHTML = `<div class="box"><label>Day</label><input type="date" id="gd" value="${day}"></div>` + kp([['Foremen', F.length], ['Site check-ins', vs.length], ['People supervised', vs.reduce((n, v) => n + (v.headcount || 0), 0)]])
      + (F.map(f => { const ids = [...new Set([...pl.filter(x => x.foreman_id == f.id).map(x => x.site_id), ...vs.filter(x => x.foreman_id == f.id).map(x => x.site_id)])];
        return `<div class="box"><div class="grow">${avatar(f)}<b>${esc(f.full_name || '')}</b></div>${ids.map(id => { const v = vs.find(x => x.foreman_id == f.id && x.site_id == id), p = pl.some(x => x.foreman_id == f.id && x.site_id == id);
          return `<div style="margin:6px 0;padding-left:8px;border-left:3px solid ${v ? '#16a34a' : '#d97706'}"><b>${esc(sn(id))}</b> ${p ? '' : '<small>(not planned)</small>'}<br>${v ? `<small>Arrived ${tm(v.arrived_at)} · ${v.headcount ?? '?'} people${v.progress_note ? ' · ' + esc(v.progress_note) : ''}${v.supervision_note ? '<br>Supervised: ' + esc(v.supervision_note) : ''}</small>` : '<small>Planned, not yet checked in</small>'}</div>`; }).join('') || '<small>No station for this day.</small>'}</div>`; }).join('') || '<div class="box">No foremen yet. Set a user\'s role to Foreman in More, Users &amp; roles.</div>');
    $('gd').onchange = e => { el._d = e.target.value; foremenToday(el); };
  }
  async function planTab(el) {
    const day = el._d || ldate(); el._d = day;
    const [F, S, pl] = await Promise.all([q(db.from('profiles').select('id,full_name,avatar_path').eq('role', 'foreman').order('full_name')),
      q(db.from('sites').select('id,name,status').order('name')), q(db.from('foreman_plan').select('*').eq('day', day))]);
    const open = S.filter(s => (s.status || 'active') === 'active');
    el.innerHTML = `<div class="box"><label>Day</label><input type="date" id="gd" value="${day}"><p class="sub">Tick the sites each foreman will cover on this day. One foreman can have several sites.</p></div>`
      + F.map(f => `<div class="box"><div class="grow">${avatar(f)}<b>${esc(f.full_name || '')}</b></div>${open.map(s => `<label style="display:block;margin:4px 0"><input type="checkbox" style="width:auto" data-f="${f.id}" data-s="${s.id}" ${pl.some(x => x.foreman_id == f.id && x.site_id == s.id) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</div>`).join('');
    $('gd').onchange = e => { el._d = e.target.value; planTab(el); };
    el.onchange = async e => {
      const f = e.target.dataset.f; if (!f) return;
      const r = e.target.checked ? await db.from('foreman_plan').insert({ day, foreman_id: f, site_id: e.target.dataset.s })
        : await db.from('foreman_plan').delete().eq('day', day).eq('foreman_id', f).eq('site_id', e.target.dataset.s);
      if (r.error) { alert(r.error.message); planTab(el); }
    };
  }
  async function profilesTab(el) {
    const since = ldate(new Date(Date.now() - 6 * 864e5));
    const [F, vs] = await Promise.all([q(db.from('profiles').select('id,full_name,avatar_path,role').in('role', ['foreman', 'site_manager']).order('full_name')),
      q(db.from('foreman_visits').select('foreman_id,site_id,headcount,visit_date').gte('visit_date', since))]);
    el.innerHTML = F.map(f => { const v = vs.filter(x => x.foreman_id == f.id); return `<div class="box grow">${avatar(f)}<div style="flex:1"><b>${esc(f.full_name || '')}</b> <small>${f.role.replace('_', ' ')}</small><br><small>Last 7 days: ${v.length} site visits · ${new Set(v.map(x => x.site_id)).size} sites · ${v.reduce((n, x) => n + (x.headcount || 0), 0)} people supervised</small></div><label class="mini" style="display:inline-block">Photo<input type="file" accept="image/*" data-p="${f.id}" style="display:none"></label></div>`; }).join('') || '<div class="box">No foremen yet.</div>';
    el.onchange = async e => { const id = e.target.dataset.p; if (id && e.target.files[0]) { try { await uploadAvatar(id, e.target.files[0]); profilesTab(el); } catch (x) { alert(x.message); } } };
  }
  async function dailyPrint(el) {
    const day = el._d || ldate(); el._d = day;
    el.innerHTML = `<div class="box"><label>Day</label><input type="date" id="gd" value="${day}"><button style="margin-top:8px" id="gp">Print daily report</button><p class="sub">Prints this site's report for the day: work done, progress, foremen and people on site, and photos.</p></div>`;
    $('gd').onchange = e => { el._d = e.target.value; };
    $('gp').onclick = async () => {
      const d = $('gd').value;
      const [rep, vs, site] = await Promise.all([q(db.from('daily_reports').select('*,daily_report_photos(storage_path,caption)').eq('site_id', SITE).eq('report_date', d)),
        q(db.from('foreman_visits').select('*').eq('site_id', SITE).eq('visit_date', d)), q(db.from('sites').select('name,location').eq('id', SITE))]);
      const ids = vs.map(v => v.foreman_id), pf = ids.length ? await q(db.from('profiles').select('id,full_name').in('id', ids)) : [];
      const r = rep[0] || {}, who = id => (pf.find(p => p.id == id) || {}).full_name || '-', total = vs.reduce((n, v) => n + (v.headcount || 0), 0);
      const html = `<h3>Progress</h3>${r.id ? `<p><b>${r.progress_pct != null ? r.progress_pct + '% complete' : ''}</b>${r.stage ? ' · Stage: ' + e_(String(r.stage).replace(/_/g, ' ')) : ''}</p><p>${e_(r.work_done || '')}</p>${r.next_day_plan ? `<p><b>Plan for next day:</b> ${e_(r.next_day_plan)}</p>` : ''}` : '<p>No daily report was filed for this day.</p>'}
      <h3>Foremen and people on site</h3>${vs.length ? `<table><tr><th>Foreman</th><th>Arrived</th><th class="n">People</th><th>Supervision</th><th>Progress noted</th></tr>${vs.map(v => `<tr><td>${e_(who(v.foreman_id))}</td><td>${tm(v.arrived_at)}</td><td class="n">${v.headcount ?? ''}</td><td>${e_(v.supervision_note || '')}</td><td>${e_(v.progress_note || '')}</td></tr>`).join('')}<tr class="tot"><td colspan="2">Total</td><td class="n">${total}</td><td colspan="2"></td></tr></table>` : '<p>No foreman check-ins recorded.</p>'}
      ${(r.daily_report_photos || []).length ? `<h3>Photos</h3><div class="gph">${r.daily_report_photos.map(p => `<img src="${pub('site-photos', p.storage_path)}">`).join('')}</div>` : ''}`;
      UI.printDoc('Daily site report', html, { project: (site[0] || {}).name, period: d, meta: [['Company', CO.name], ['People on site', String(total)]], sign: true });
    };
  }
  const e_ = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- 3. Client payment receipts with QR ----------
  async function receiptsTab(el) {
    const [pays, site] = await Promise.all([q(db.from('client_payments').select('*').eq('site_id', SITE).order('received_on', { ascending: false })), q(db.from('sites').select('name,client_name').eq('id', SITE))]);
    el.innerHTML = `<div class="box scroll"><h3>Receipts</h3><table><tr><th>Date</th><th>Method</th><th>Reference</th><th class="n">Amount</th><th></th></tr>${pays.map(p => `<tr><td>${D(p.received_on)}</td><td>${esc(nm(p.method))}</td><td>${esc(p.ref || '')}</td><td class="n">${money(p.amount)}</td><td><button class="mini" data-r="${p.id}">Print receipt</button></td></tr>`).join('') || '<tr><td colspan="5">No payments yet.</td></tr>'}</table></div>`;
    el.onclick = e => {
      const p = pays.find(x => x.id == e.target.dataset.r); if (!p) return;
      const no = 'RCT-' + String(p.id).slice(0, 8).toUpperCase(), s = site[0] || {};
      let qr = '';
      try { const c = qrcode(0, 'M'); c.addData([CO.name, 'Receipt ' + no, 'KES ' + money(p.amount), 'Date ' + p.received_on, p.ref ? 'Ref ' + p.ref : ''].filter(Boolean).join('\n').replace(/[^\x20-\x7E\n]/g, '-')); c.make(); qr = `<div style="text-align:center;margin-top:12px"><img style="width:30mm;height:30mm" src="${c.createDataURL(4, 6)}"><div style="font-size:11px">Scan to check this receipt</div></div>`; } catch (x) { }
      const html = `<h2 style="text-align:center">PAYMENT RECEIPT</h2><table><tr><th>Received from</th><td>${esc(s.client_name || '-')}</td></tr><tr><th>Project</th><td>${esc(s.name || '')}</td></tr><tr><th>Date received</th><td>${D(p.received_on)}</td></tr><tr><th>Method</th><td>${esc(nm(p.method))}${p.bank_name ? ' · ' + esc(p.bank_name) : ''}</td></tr><tr><th>Reference</th><td>${esc(p.ref || '-')}</td></tr><tr class="tot"><th>Amount received</th><td class="n">${ksh(p.amount)}</td></tr></table>${p.note ? `<p>${esc(p.note)}</p>` : ''}<p>Received with thanks.</p>${qr}`;
      UI.printDoc('Receipt ' + no, html, { project: s.name, ref: no, meta: [['Company', CO.name]], sign: true });
    };
  }


  // ---------- 4. Site photo gallery, and one-click load of the Ruthiruini photos ----------
  const STAGE_NAME = { steel_fixing: 'Steel fixing', formwork: 'Formwork', casting: 'Casting', curing: 'Curing', painting: 'Painting', material_hoisting: 'Material hoisting', other: 'Other works' };
  const stageName = k => STAGE_NAME[k] || String(k || 'Other works').replace(/_/g, ' ');
  const cleanCap = c => String(c || '').replace(/^\[import\]\s*/, '');
  async function galleryTab(el) {
    const [rows, site] = await Promise.all([q(db.from('daily_reports').select('id,report_date,stage,work_done,daily_report_photos(storage_path,caption)').eq('site_id', SITE).order('report_date', { ascending: true })),
      q(db.from('sites').select('name').eq('id', SITE))]);
    const withPics = rows.filter(r => (r.daily_report_photos || []).length), n = withPics.reduce((t, r) => t + r.daily_report_photos.length, 0);
    let seed = null;
    if (P.role === 'contractor' && /ruth|roth/i.test((site[0] || {}).name || '')) { try { const r = await fetch('seed/ruthiruini/manifest.json'); if (r.ok) seed = await r.json(); } catch (e) { } }
    const have = new Set(withPics.flatMap(r => r.daily_report_photos.map(p => p.storage_path.split('/').pop())));
    const todo = seed ? seed.batches.filter(b => b.photos.some(p => !have.has('seed-' + p.file))) : [];
    el.innerHTML = `<div class="box"><h3>Site photos (${n})</h3><p class="sub">Arranged in the order the work was done, with the stage of work on each group. Tap a photo to open it full size.</p><label>Date</label><input type="date" id="gpd" value="${today()}"><label>Add photos from gallery or camera</label><input type="file" id="gpf" accept="image/*" multiple><div id="gps"></div></div>`
      + (todo.length ? `<div class="box"><h3>Load the Ruthiruini photos</h3><p class="sub">${todo.reduce((t, b) => t + b.photos.length, 0)} photos are ready, grouped by stage in the order taken. The photos carry no date, so set the real date for each group (a different date for each).</p>${todo.map((b, i) => `<div style="margin:6px 0"><b>${esc(b.title)}</b> <span class="gch">${esc(stageName(b.stage))}</span> <small>${b.photos.length} photo${b.photos.length > 1 ? 's' : ''}</small><br><input type="date" data-b="${seed.batches.indexOf(b)}" value="${ldate(new Date(Date.now() - (todo.length - i) * 864e5))}"></div>`).join('')}<button id="gimp" style="margin-top:8px">Load photos</button> <span id="gmsg" class="sub"></span></div>` : '')
      + withPics.map(r => `<div class="box"><b>${D(r.report_date)}</b> <span class="gch">${esc(stageName(r.stage))}</span><br><small>${esc(r.work_done || '')}</small><div class="gph" style="margin-top:6px">${r.daily_report_photos.map(p => `<a href="${pub('site-photos', p.storage_path)}" target="_blank"><img loading="lazy" title="${esc(cleanCap(p.caption))}" src="${pub('site-photos', p.storage_path)}"></a>`).join('')}</div></div>`).join('')
      || (todo.length ? '' : '<div class="box">No photos yet. Foremen add photos in a daily report and they appear here.</div>');
    $('gpf').onchange = async e => { const say = t => $('gps').textContent = t, files = [...e.target.files]; if (!files.length) return;
      e.target.disabled = true;
      try { await addSitePhotos(files, $('gpd').value || today(), say); galleryTab(el); } catch (x) { say('Not saved: ' + x.message); e.target.disabled = false; } };
    const btn = $('gimp'); if (!btn) return;
    btn.onclick = async () => {
      const dates = {}; el.querySelectorAll('[data-b]').forEach(i => dates[i.dataset.b] = i.value);
      if (new Set(Object.values(dates)).size < Object.keys(dates).length) return alert('Give each group its own date.');
      btn.disabled = true; let done = 0;
      try {
        for (const bi of Object.keys(dates)) {
          const b = seed.batches[bi], d = dates[bi];
          let rep = (await q(db.from('daily_reports').select('id').eq('site_id', SITE).eq('report_date', d)))[0];
          if (!rep) { const ins = await db.from('daily_reports').insert({ site_id: SITE, foreman_id: P.id, report_date: d, stage: b.stage, work_done: b.title + ' (photos added from the site album)' }).select('id').single(); if (ins.error) throw ins.error; rep = ins.data; }
          for (const ph of b.photos) {
            if (have.has('seed-' + ph.file)) continue;
            const raw = await (await fetch('seed/ruthiruini/' + ph.file)).blob(), blob = await shrink(new File([raw], ph.file, { type: 'image/jpeg' }), 120 * 1024), path = `${SITE}/${d}/seed-${ph.file}`;
            const up = await db.storage.from('site-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: true }); if (up.error) throw up.error;
            const pr = await db.from('daily_report_photos').insert({ report_id: rep.id, storage_path: path, caption: '[import] ' + ph.caption }); if (pr.error) throw pr.error;
            $('gmsg').textContent = `Loaded ${++done}…`;
          }
        }
        try { const c = (await q(db.from('conversations').select('id').eq('site_id', SITE).eq('type', 'general')))[0]; if (c) await db.from('messages').insert({ conversation_id: c.id, sender_id: P.id, body: `📷 ${done} site photos were added to Site photos, arranged by stage.`, tag: 'progress' }); } catch (e) { }
        galleryTab(el);
      } catch (e) { alert(e.message); btn.disabled = false; }
    };
  }

  // ---------- wire into the menu ----------
  MODS.unshift({ id: 'gsites', n: 'Sites', ic: '🏢', d: 'Company sites: add, edit, complete, archive' });
  MODS.splice(MODS.findIndex(m => m.id === 'org'), 0, { id: 'foremen', n: 'Foremen', ic: '🦺', d: 'Photos, daily stations, headcount, daily reports' });
  TABS.gsites = [{ id: 'hub', l: 'Sites', f: sitesHub, noSite: 1 }];
  TABS.foremen = [{ id: 'my', l: 'My day', f: myDay, noSite: 1 }, { id: 'today', l: 'Today', f: foremenToday, noSite: 1 }, { id: 'plan', l: 'Allocate', f: planTab, noSite: 1 }, { id: 'prof', l: 'Profiles', f: profilesTab, noSite: 1 }, { id: 'print', l: 'Daily report', f: dailyPrint }];
  TABS.progress.splice(TABS.progress.findIndex(t => t.id === 'feed') + 1, 0, { id: 'gallery', l: 'Site photos', f: galleryTab });
  Object.keys(ACC).forEach(r => { if (r !== 'client' && Array.isArray(ACC[r].progress)) ACC[r].progress.push('gallery'); });
  const cpAt = TABS.money.findIndex(t => t.id === 'cp');
  TABS.money.splice(cpAt + 1, 0, { id: 'rcpt', l: 'Receipts', f: receiptsTab });
  ACC.site_manager.gsites = ['hub']; ACC.site_manager.foremen = '*'; ACC.site_manager.money.push('rcpt');
  ACC.foreman.foremen = ['my', 'print'];
  ACC.qs.money.push('rcpt'); ACC.client.money.push('rcpt');
  ['gsites', 'foremen'].forEach(m => Object.values(ACC).forEach(r => { if (r !== '*' && r[m] && !r.home) r.home = '*'; }));
})();
