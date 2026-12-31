// Next phase alert: what comes next, the materials it needs and the supplier quotation.
(async () => {
  const sel = document.getElementById('site'); if (!sel || (window !== top && !document.getElementById('content'))) return;
  const me = await getProfile(); if (!me) return;
  const can = ['contractor', 'site_manager', 'foreman'].includes(me.role), h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const box = document.createElement('div'); box.className = 'box';
  const host = document.getElementById('content') || document.querySelector('main'); host.insertBefore(box, host.firstChild);
  let list = [], edit = null;
  const num = v => Number(v) || 0, fmt = n => (Math.round(n * 100) / 100).toLocaleString();
  const COLS = { use: ['Material', 'Expected', 'Used', 'Remaining'], price: ['Material', 'Quantity', 'Unit price', 'Total'] };
  const table = (k, body, foot = '') => `<div style="overflow-x:auto"><table data-k="${k}"><thead><tr>${COLS[k].map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody>${foot}</table></div>`;
  const total = rows => rows.reduce((t, r) => t + num(r[1]) * num(r[2]), 0);
  const view = m => { const u = (m && m.use) || [], c = (m && m.price) || [];
    return (u.length ? `<b>Materials used</b>` + table('use', u.map(r => `<tr><td>${h(r[0])}</td><td>${fmt(num(r[1]))}</td><td>${fmt(num(r[2]))}</td><td${num(r[2]) > num(r[1]) ? ' class="err"' : ''}>${fmt(num(r[1]) - num(r[2]))}</td></tr>`).join('')) : '')
      + (c.length ? `<b>Quantity and prices (KES)</b>` + table('price', c.map(r => `<tr><td>${h(r[0])}</td><td>${fmt(num(r[1]))}</td><td>${fmt(num(r[2]))}</td><td>${fmt(num(r[1]) * num(r[2]))}</td></tr>`).join(''), `<tfoot><tr><th colspan="3">Total</th><th>${fmt(total(c))}</th></tr></tfoot>`) : ''); };
  const line = (k, r = []) => { const tr = document.createElement('tr');
    tr.innerHTML = [0, 1, 2].map(i => `<td><input value="${h(r[i])}" ${i ? 'type="number" step="any" inputmode="decimal"' : ''} style="min-width:${i ? 80 : 140}px;margin:0"></td>`).join('') + '<td class="calc"></td>';
    box.querySelector(`details table[data-k="${k}"] tbody`).appendChild(tr); calc(tr, k); };
  const calc = (tr, k) => { const v = [...tr.querySelectorAll('input')].map(i => i.value); tr.lastChild.textContent = v[1] === '' && v[2] === '' ? '' : fmt(k === 'use' ? num(v[1]) - num(v[2]) : num(v[1]) * num(v[2])); };
  const fill = m => Object.keys(COLS).forEach(k => { box.querySelector(`details table[data-k="${k}"] tbody`).innerHTML = ''; const r = (m && m[k]) || []; r.forEach(x => line(k, x)); if (!r.length) line(k); });
  const read = k => [...box.querySelectorAll(`details table[data-k="${k}"] tbody tr`)].map(tr => [...tr.querySelectorAll('input')].map(i => i.value.trim())).filter(r => r[0]);
  box.oninput = e => { const t = e.target.closest('details table'); if (t) calc(e.target.closest('tr'), t.dataset.k); };
  async function load() {
    if (!sel.value) return;
    const { data, error } = await db.from('site_activities').select('id,title,description,planned_date,status,materials').eq('site_id', sel.value).neq('status', 'cancelled').order('planned_date');
    list = data || []; edit = null;
    const card = a => `<div style="margin-bottom:12px"><b>${h(a.title)}</b> · ${a.planned_date}<br><span style="white-space:pre-wrap">${h(a.description)}</span>${view(a.materials)}${can ? `<button class="mini" data-e="${list.indexOf(a)}">Edit</button>${a.status === 'completed' ? '' : ` <button class="mini" data-done="${a.id}">Done</button>`}` : ''}</div>`;
    const next = list.filter(a => a.status !== 'completed'), done = list.filter(a => a.status === 'completed').reverse();
    box.innerHTML = `<h3 style="margin:0 0 8px">⚠️ Next phases and materials needed</h3>` + (error ? h(error.message) : next.map(card).join('') || '<p>Nothing scheduled yet.</p>')
      + (done.length ? `<p><button class="mini" id="npF">Finished phases (${done.length})</button></p><div id="npDone" hidden>${done.map(card).join('')}</div>` : '')
      + (can ? `<details><summary><b>Add or edit a phase</b></summary><label>Phase</label><input id="npT" placeholder="e.g. Column steel fixing"><label>Start date</label><input id="npD" type="date"><label>Supplier and notes</label><textarea id="npM" rows="3"></textarea>`
        + Object.keys(COLS).map(k => `<b>${k === 'use' ? 'Materials expected and used' : 'Quantity and prices (quotation)'}</b>${table(k, '')}<p><button class="mini" data-add="${k}">+ Row</button></p>`).join('')
        + `<div id="npE" class="err"></div><button class="mini" id="npS">Save phase</button></details>` : '');
    if (can) fill();
  }
  box.onclick = async e => {
    const d = e.target.dataset, $n = id => box.querySelector('#' + id);
    if (d.add) return line(d.add);
    if (e.target.id === 'npF') { $n('npDone').hidden = !$n('npDone').hidden; return; }
    if (d.e != null) { const a = list[+d.e]; edit = a.id; box.querySelector('details').open = true; $n('npT').value = a.title; $n('npD').value = a.planned_date; $n('npM').value = a.description || ''; fill(a.materials); $n('npT').scrollIntoView(); return; }
    let q;
    if (d.done) { if (!confirm('Mark this phase as done?')) return; q = db.from('site_activities').update({ status: 'completed', completed_by: me.id, completed_at: new Date().toISOString() }).eq('id', d.done); }
    else if (e.target.id === 'npS') {
      const row = { title: $n('npT').value.trim(), planned_date: $n('npD').value, description: $n('npM').value.trim(), materials: { use: read('use'), price: read('price') } };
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
