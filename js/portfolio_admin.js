// Portfolio manager and quote requests (contractor). Needs sql/29_portfolio.sql.
(() => {
  const miss = (el, e) => el.innerHTML = `<div class="box">${esc(e.message)}<p class="sub">Run sql/29_portfolio.sql in Supabase first.</p></div>`;
  const pub = p => db.storage.from('portfolio').getPublicUrl(p).data.publicUrl;
  const ST = { done: 'Completed', ongoing: 'In progress', reno: 'Renovation' };
  async function portfolioTab(el) {
    const [a, b] = await Promise.all([db.from('portfolio_projects').select('*').order('sort').order('name'), db.from('portfolio_photos').select('*').order('sort')]);
    if (a.error) return miss(el, a.error);
    const R = a.data, Ph = b.data || [], re = () => portfolioTab(el), go = async p => { const { error } = await p; if (error) UI.toast(error.message); else re() };
    const fld = (r, k, l, t = 'text') => `<div><label>${l}</label><input data-k="${k}" type="${t}" value="${esc(r[k] ?? '')}"></div>`;
    el.innerHTML = `<p class="sub">Shown on your public page at <b>/portfolio</b>. Photos are shrunk to about 200 KB before upload.</p>
    <div class="box"><b>Add project</b><div class="ph"><input id="pn" placeholder="Place or name"><input id="pt" placeholder="Type, e.g. 6-floor residential flats"><button id="pa">Add</button></div></div>` +
      R.map(r => `<div class="box" data-id="${r.id}"><div class="row">${fld(r, 'name', 'Name')}${fld(r, 'type', 'Type')}${fld(r, 'detail', 'Details')}${fld(r, 'note', 'Note')}</div>
      <div class="row">${fld(r, 'floors', 'Floors', 'number')}${fld(r, 'done_floors', 'Floors built', 'number')}${fld(r, 'pct', 'Percent built', 'number')}
      <div><label>Status</label><select data-k="status">${Object.keys(ST).map(k => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${ST[k]}</option>`).join('')}</select></div>
      <div><label>Shown</label><input data-k="published" type="checkbox" ${r.published ? 'checked' : ''}></div></div>
      <div class="ph">${Ph.filter(p => p.project_id === r.id).map(p => `<span><img src="${pub(p.storage_path)}" style="width:70px;height:70px;object-fit:cover;border-radius:6px"><button class="mini" data-dp="${p.id}" data-path="${p.storage_path}">x</button></span>`).join('')}</div>
      <input type="file" accept="image/*" multiple class="pf"> <button class="mini" data-up="${r.id}">Add photos</button> <button class="mini" data-sv="${r.id}">Save</button> <button class="mini" data-del="${r.id}">Delete</button></div>`).join('');
    $('pa').onclick = () => { if (!$('pn').value.trim()) return UI.toast('Enter a name'); go(db.from('portfolio_projects').insert({ name: $('pn').value.trim(), type: $('pt').value.trim() || null, sort: R.length + 1 })) };
    el.querySelectorAll('[data-sv]').forEach(b => b.onclick = () => { const o = {}; b.closest('.box').querySelectorAll('[data-k]').forEach(i => { const k = i.dataset.k; o[k] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? (i.value === '' ? null : +i.value) : (i.value.trim() || null) }); if (!o.name) return UI.toast('Name needed'); go(db.from('portfolio_projects').update(o).eq('id', b.dataset.sv)) });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirm('Delete this project and its photos?') && go(db.from('portfolio_projects').delete().eq('id', b.dataset.del)));
    el.querySelectorAll('[data-dp]').forEach(b => b.onclick = async () => { await db.storage.from('portfolio').remove([b.dataset.path]); go(db.from('portfolio_photos').delete().eq('id', b.dataset.dp)) });
    el.querySelectorAll('[data-up]').forEach(b => b.onclick = async () => {
      const files = [...b.closest('.box').querySelector('.pf').files]; if (!files.length) return UI.toast('Choose photos first'); b.disabled = true; b.textContent = 'Uploading...';
      for (let i = 0; i < files.length; i++) {
        const f = await shrink(files[i], 200 * 1024), path = `${b.dataset.up}/${Date.now()}_${i}.jpg`, up = await db.storage.from('portfolio').upload(path, f, { contentType: 'image/jpeg' });
        if (up.error) { UI.toast(up.error.message); break } await db.from('portfolio_photos').insert({ project_id: b.dataset.up, storage_path: path, sort: i });
      }
      re();
    });
  }
  async function quotesTab(el) {
    const { data, error } = await db.from('quote_requests').select('*').order('created_at', { ascending: false });
    if (error) return miss(el, error);
    el.innerHTML = `<div class="box scroll"><table><tr><th>Date</th><th>Name</th><th>Phone</th><th>Message</th><th>Status</th></tr>${data.map(r => `<tr><td>${new Date(r.created_at).toLocaleDateString()}</td><td>${esc(r.name)}</td><td>${r.phone ? `<a href="tel:${esc(r.phone)}">${esc(r.phone)}</a>` : ''}</td><td>${esc(r.message || '')}</td>
      <td><select data-q="${r.id}">${['new', 'contacted', 'won', 'lost'].map(s => `<option ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td colspan=5>No requests yet.</td></tr>'}</table></div>`;
    el.querySelectorAll('[data-q]').forEach(s => s.onchange = async () => { const { error } = await db.from('quote_requests').update({ status: s.value }).eq('id', s.dataset.q); if (error) UI.toast(error.message) });
  }
  Object.assign(window, { portfolioTab, quotesTab });
  TABS.more.push({ id: 'port', l: 'Portfolio', f: portfolioTab, noSite: 1 }, { id: 'quotes', l: 'Quote requests', f: quotesTab, noSite: 1 });
})();
