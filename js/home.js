// Main page: dashboard, my profile and team profiles.
(async () => {
  const sel = document.getElementById('site'), me = await getProfile(); if (!me || !sel) return;
  const h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pic = p => p.avatar_path ? `<img src="${db.storage.from('avatars').getPublicUrl(p.avatar_path).data.publicUrl}" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover">` : '<span style="font-size:40px">👤</span>';
  const box = document.createElement('div'), host = document.getElementById('content'); host.insertBefore(box, host.firstChild);
  async function load() {
    if (!sel.value) return;
    const day = new Date().toLocaleDateString('en-CA'), q = (t, c) => db.from(t).select(c).eq('site_id', sel.value);
    const [ph, dn, rp, lb, tm] = await Promise.all([q('site_activities', 'title,planned_date').in('status', ['upcoming', 'in_progress']).order('planned_date'), q('floor_stage_done', 'amount,assumed_paid'), q('daily_reports', 'stage').eq('report_date', day), q('daily_labour', 'id').eq('worked_on', day), db.from('profiles').select('*').order('full_name')]);
    const sum = f => (dn.data || []).filter(f).reduce((t, x) => t + +x.amount, 0).toLocaleString(), next = (ph.data || [])[0];
    const tiles = [['Today’s report', rp.data && rp.data.length ? '✅ Saved' : '❗ Not yet'], ['Workers today', (lb.data || []).length], ['Next phase', next ? `${h(next.title)}<br><small>${next.planned_date}</small>` : 'None'], ['Open phases', (ph.data || []).length]];
    if (!dn.error && ['contractor', 'qs'].includes(me.role)) tiles.push(['Completed work (KES)', sum(() => true)], ['Invoiced (KES)', sum(x => !x.assumed_paid)]);
    box.innerHTML = `<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:12px">${tiles.map(([l, v]) => `<div class="box" style="margin:0"><small>${l}</small><br><b style="font-size:17px">${v}</b></div>`).join('')}</div>
     <details class="box"><summary><b>👤 My profile</b></summary><label>Name</label><input id="pf_n" value="${h(me.full_name)}"><label>Years of experience</label><input id="pf_y" type="number" min="0" value="${h(me.experience_years)}"><label>Where you studied</label><input id="pf_s" value="${h(me.education)}"><label>About you</label><textarea id="pf_a" rows="3">${h(me.about)}</textarea><label>Photo</label><input id="pf_p" type="file" accept="image/*"><button class="mini" id="pf_go">Save profile</button></details>
     <details class="box"><summary><b>👥 Team profiles</b></summary>${(tm.data || []).filter(p => p.role !== 'client').map(p => `<div style="display:flex;gap:10px;margin:10px 0">${pic(p)}<div><b>${h(p.full_name || 'No name yet')}</b> · ${h(p.role.replace('_', ' '))}<br><small>${[p.experience_years != null ? h(p.experience_years) + ' years’ experience' : '', h(p.education), h(p.about)].filter(Boolean).join(' · ')}</small></div></div>`).join('')}</details>`;
  }
  if (me.role === 'contractor') {
    const pub = document.createElement('details'); pub.className = 'box'; box.after(pub);
    const show = async () => { const r = await db.from('app_reviews').select('*').eq('approved', false);
      pub.innerHTML = `<summary><b>🌍 First page: photos and reviews</b></summary><p>Photos added here can be seen by anyone, without signing in. Ask your client first.</p><input type="file" accept="image/*" multiple id="pub_f"><h4>Reviews waiting</h4>${(r.data || []).map(x => `<p>${x.rating}★ ${h(x.comment)} (${h(x.name)}) <button class="mini" data-ok="${x.id}">Approve</button></p>`).join('') || '<p>None</p>'}`; };
    pub.onclick = async e => { const id = e.target.dataset.ok; if (!id) return; const r = await db.from('app_reviews').update({ approved: true }).eq('id', id); if (r.error) alert(r.error.message); show(); };
    pub.onchange = async e => { for (const f of e.target.files || []) { const r = await db.storage.from('showcase').upload(`${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${f.name.split('.').pop()}`, f); if (r.error) return alert(r.error.message); } alert('Photos published'); show(); };
    show();
  }
  box.onclick = async e => {
    if (e.target.id !== 'pf_go') return; const v = id => box.querySelector('#' + id).value.trim(), f = box.querySelector('#pf_p').files[0]; e.target.disabled = true;
    try {
      const y = v('pf_y'), row = { p_name: v('pf_n'), p_years: y === '' ? null : Math.round(+y), p_edu: v('pf_s'), p_about: v('pf_a') };
      let r = await db.rpc('set_my_profile', row); if (r.error) throw r.error;
      if (f) { const img = await createImageBitmap(f), k = Math.min(1, 400 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const path = `${me.id}_${Date.now()}.jpg`, up = await db.storage.from('avatars').upload(path, await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85)), { contentType: 'image/jpeg' }); if (up.error) throw up.error;
        r = await db.rpc('set_avatar', { p_user: me.id, p_path: path }); if (r.error) throw r.error; me.avatar_path = path; }
      Object.assign(me, { full_name: row.p_name || me.full_name, experience_years: row.p_years, education: row.p_edu, about: row.p_about }); alert('Profile saved'); load();
    } catch (x) { alert(x.message); e.target.disabled = false; }
  };
  sel.addEventListener('change', load);
  for (let i = 0; i < 20 && !sel.value; i++) await new Promise(r => setTimeout(r, 300));
  load();
})();
