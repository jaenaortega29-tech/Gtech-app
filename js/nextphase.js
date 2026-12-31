// Next phase alert: what comes next, the materials it needs and the supplier quotation.
(async () => {
  const sel = document.getElementById('site'); if (!sel || (window !== top && !document.getElementById('content'))) return;
  const me = await getProfile(); if (!me) return;
  const can = ['contractor', 'site_manager', 'foreman'].includes(me.role), h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const box = document.createElement('div'); box.className = 'box';
  const host = document.getElementById('content') || document.querySelector('main'); host.insertBefore(box, host.firstChild);
  let list = [], edit = null;
  async function load() {
    if (!sel.value) return;
    const { data, error } = await db.from('site_activities').select('id,title,description,planned_date,status').eq('site_id', sel.value).in('status', ['upcoming', 'in_progress', 'reassigned']).order('planned_date').limit(6);
    list = data || []; edit = null;
    box.innerHTML = `<h3 style="margin:0 0 8px">⚠️ Next phases and materials needed</h3>` + (error ? h(error.message) : list.map((a, i) => `<p><b>${h(a.title)}</b> · starts ${a.planned_date}<br><span style="white-space:pre-wrap">${h(a.description)}</span>${can ? `<br><button class="mini" data-e="${i}">Edit</button> <button class="mini" data-done="${a.id}">Done</button>` : ''}</p>`).join('') || '<p>Nothing scheduled yet.</p>')
      + (can ? `<details><summary><b>Add or edit a phase</b></summary><label>Phase</label><input id="npT" placeholder="e.g. Column steel fixing"><label>Start date</label><input id="npD" type="date"><label>Materials needed, supplier and quotation</label><textarea id="npM" rows="6" placeholder="Supplier:&#10;Material, quantity, price"></textarea><div id="npE" class="err"></div><button class="mini" id="npS">Save phase</button></details>` : '');
  }
  box.onclick = async e => {
    const d = e.target.dataset, $n = id => box.querySelector('#' + id);
    if (d.e != null) { const a = list[+d.e]; edit = a.id; box.querySelector('details').open = true; $n('npT').value = a.title; $n('npD').value = a.planned_date; $n('npM').value = a.description || ''; return; }
    let q;
    if (d.done) { if (!confirm('Mark this phase as done?')) return; q = db.from('site_activities').update({ status: 'completed', completed_by: me.id, completed_at: new Date().toISOString() }).eq('id', d.done); }
    else if (e.target.id === 'npS') {
      const row = { title: $n('npT').value.trim(), planned_date: $n('npD').value, description: $n('npM').value.trim() };
      if (!row.title || !row.planned_date) return $n('npE').textContent = 'Enter the phase and start date.';
      q = edit ? db.from('site_activities').update(row).eq('id', edit) : db.from('site_activities').insert({ ...row, site_id: sel.value, created_by: me.id });
    } else return;
    const { data, error } = await q.select('id');
    if (error || !data.length) return alert(error ? error.message : 'You do not have permission to change this phase.');
    load();
  };
  sel.addEventListener('change', load);
  for (let i = 0; i < 20 && !sel.value; i++) await new Promise(r => setTimeout(r, 300));
  load();
})();
