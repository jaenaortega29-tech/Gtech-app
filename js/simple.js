// Grouped lists, material ledger filled from the cost ledger, and direct site photo upload.
const slGroups = rows => Object.entries(rows.reduce((o, r) => ((o[r.supplier] = o[r.supplier] || []).push(r), o), {}))
  .map(([n, a]) => [n, a, a.reduce((t, r) => t + +r.amount, 0)]).sort((a, b) => b[2] - a[2]);
const slFold = (n, a, t, inner) => `<details style="margin:8px 0"><summary><b>${esc(n)}</b><br><small>${a.length} entries, ${KES(t)}</small></summary>${inner}</details>`;
const MAT_RE = /cement|sand|ballast|stone|steel|\bbars?\b|[dy]\d{1,2}\b|timber|nail|paint|pipe|wire|block|hard ?core|marram|brick|tile|sheet|conduit|cable|mesh|oil/i;

async function fromCostTab(el, all) {
  const [c, m, r] = await Promise.all([db.from('cost_entries').select('*').eq('site_id', SITE).order('entry_date', { ascending: false }).limit(5000),
    db.from('materials').select('name,unit').order('name'), LG.all(() => db.from('material_receipts').select('notes').eq('site_id', SITE).like('notes', 'cost:%').order('id'))]);
  if (c.error) { el.textContent = c.error.message; return; }
  const done = new Set(r.map(x => x.notes.slice(5)));
  const rows = (c.data || []).filter(x => !done.has(String(x.id)) && (all || MAT_RE.test(x.description + ' ' + x.supplier)));
  const guess = d => (m.data || []).find(x => d.toLowerCase().includes(x.name.toLowerCase().split(/[ (]/)[0]))?.name || '';
  el.innerHTML = `<div class="box"><b>From cost ledger</b><p class="sub">Open a supplier, tick the materials, type each quantity, then save.</p>
    <label><input type="checkbox" id="fca" style="width:auto" ${all ? 'checked' : ''}> Show all cost entries</label>
    <datalist id="fcm">${(m.data || []).map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
    ${slGroups(rows).map(([n, a, t]) => slFold(n, a, t, a.map(x => `<div data-c="${x.id}" style="border-top:1px solid #ddd;padding:6px 0"><label><input type="checkbox" style="width:auto"> ${esc(x.entry_date || '')} ${esc(x.description)}: ${KES(x.amount)}</label>
      <div class="row"><div><input class="n" list="fcm" placeholder="Material" value="${esc(guess(x.description))}"></div><div><input class="q" type="number" step="any" placeholder="Quantity"></div></div></div>`).join(''))).join('') || '<p>Nothing left to add.</p>'}
    <div class="err" id="fce"></div><button id="fcs">Save ticked</button></div>`;
  $('fca').onchange = e => fromCostTab(el, e.target.checked);
  $('fcs').onclick = async e => {
    const list = [...el.querySelectorAll('[data-c]')].filter(d => d.querySelector('[type=checkbox]').checked).map(d => {
      const x = rows.find(y => String(y.id) === d.dataset.c), qty = +d.querySelector('.q').value;
      return { date: x.entry_date, item: d.querySelector('.n').value.trim(), qty, price: qty ? +x.amount / qty : null, supplier: x.supplier, note: 'cost:' + x.id };
    });
    if (!list.length || list.some(x => !x.item || !(x.qty > 0))) return $('fce').textContent = 'Each ticked line needs a material and a quantity.';
    e.target.disabled = true;
    const res = await db.rpc('save_ledger_batch', { p_site: SITE, p_mode: 'in', p_rows: list, p_batch: crypto.randomUUID(), p_note: 'From cost ledger' });
    if (res.error) { e.target.disabled = false; return $('fce').textContent = res.error.message; }
    fromCostTab(el, all);
  };
}

async function addSitePhotos(files, date, say) {
  let { data: rep, error } = await db.from('daily_reports').select('id').eq('site_id', SITE).eq('report_date', date).maybeSingle();
  if (!rep && !error) ({ data: rep, error } = await db.from('daily_reports').insert({ site_id: SITE, foreman_id: P.id, report_date: date, stage: 'other', work_done: 'Site photos' }).select('id').single());
  if (error) throw error;
  for (const [i, f] of files.entries()) {
    say(`Saving ${i + 1} of ${files.length}...`);
    const small = await shrink(f), path = `${SITE}/${rep.id}/${Date.now()}_${i}.${(f.name.split('.').pop() || 'jpg')}`;
    const up = await db.storage.from('site-photos').upload(path, small, { contentType: small.type || 'image/jpeg' }); if (up.error) throw up.error;
    const ph = await db.from('daily_report_photos').insert({ report_id: rep.id, storage_path: path }); if (ph.error) throw ph.error;
  }
}
