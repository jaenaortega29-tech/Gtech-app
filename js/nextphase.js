// Next phase alert: what comes next, the materials it needs and the supplier quotation.
(async () => {
  const sel = document.getElementById('site'); if (!sel || (window !== top && !document.getElementById('content'))) return;
  const me = await getProfile(); if (!me) return;
  const can = ['contractor', 'site_manager', 'foreman'].includes(me.role), h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const box = document.createElement('div'); box.className = 'box ovx';
  const host = document.getElementById('content') || document.querySelector('main'); host.insertBefore(box, host.firstChild);
  let list = [], edit = null;
  const num = v => Number(v) || 0, fmt = n => (Math.round(n * 100) / 100).toLocaleString();
  const COLS = { store: ['Material', 'Previous', 'Used', 'Remaining'], use: ['Material', 'Set amount', 'Used', 'Plus / minus'], price: ['Material', 'Quantity', 'Unit price', 'Total'] };
  const table = (k, body, foot = '') => `<div style="overflow-x:auto"><table data-k="${k}"><thead><tr>${COLS[k].map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody>${foot}</table></div>`;
  const diff = (set, used) => { const d = num(used) - num(set); return d > 0 ? `+${fmt(d)} over` : d < 0 ? `-${fmt(-d)} under` : 'Exact'; };
  const total = rows => rows.reduce((t, r) => t + num(r[1]) * num(r[2]), 0);
  const view = m => { const u = (m && m.use) || [], c = (m && m.price) || [];
    const st = (m && m.store) || [];
    return (st.length ? `<b>Store balance</b>` + table('store', st.map(r => `<tr><td>${h(r[0])}</td><td>${fmt(num(r[1]))}</td><td>${fmt(num(r[2]))}</td><td${num(r[2]) > num(r[1]) ? ' class="err"' : ''}>${fmt(num(r[1]) - num(r[2]))}</td></tr>`).join('')) : '') + (u.length ? `<b>Materials used</b>` + table('use', u.map(r => `<tr><td>${h(r[0])}</td><td>${fmt(num(r[1]))}</td><td>${fmt(num(r[2]))}</td><td${num(r[2]) > num(r[1]) ? ' class="err"' : ''}>${diff(r[1], r[2])}</td></tr>`).join('')) : '')
      + (c.length ? `<b>Quantity and prices (KES)</b>` + table('price', c.map(r => `<tr><td>${h(r[0])}</td><td>${fmt(num(r[1]))}</td><td>${fmt(num(r[2]))}</td><td>${fmt(num(r[1]) * num(r[2]))}</td></tr>`).join(''), `<tfoot><tr><th colspan="3">Total</th><th>${fmt(total(c))}</th></tr></tfoot>`) : ''); };
  const line = (k, r = []) => { const tr = document.createElement('tr');
    tr.innerHTML = [0, 1, 2].map(i => `<td><input value="${h(r[i])}" ${i ? 'type="number" step="any" inputmode="decimal"' : ''} style="min-width:${i ? 80 : 140}px;margin:0"></td>`).join('') + '<td class="calc"></td>';
    box.querySelector(`details table[data-k="${k}"] tbody`).appendChild(tr); calc(tr, k); };
  const calc = (tr, k) => { const v = [...tr.querySelectorAll('input')].map(i => i.value); tr.lastChild.textContent = v[1] === '' && v[2] === '' ? '' : k === 'store' ? fmt(num(v[1]) - num(v[2])) : k === 'use' ? (v[2] === '' ? '' : diff(v[1], v[2])) : fmt(num(v[1]) * num(v[2])); };
  const fill = m => Object.keys(COLS).forEach(k => { box.querySelector(`details table[data-k="${k}"] tbody`).innerHTML = ''; const r = (m && m[k]) || []; r.forEach(x => line(k, x)); if (!r.length) line(k); });
  const read = k => [...box.querySelectorAll(`details table[data-k="${k}"] tbody tr`)].map(tr => [...tr.querySelectorAll('input')].map(i => i.value.trim())).filter(r => r[0]);
  const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const pick = id => id === 'all' ? list.filter(a => a.status !== 'completed') : list.filter(a => a.id === id);
  const asText = a => [`${a.title.toUpperCase()} (starts ${nice(a.planned_date)})`, a.description || '',
    ...((a.materials && a.materials.store) || []).map(r => `- ${r[0]}: previous ${num(r[1])}, used ${num(r[2])}, remaining ${fmt(num(r[1]) - num(r[2]))}`),
    ...((a.materials && a.materials.use) || []).map(r => `- ${r[0]}: expected ${num(r[1])}, used ${num(r[2])}, ${diff(r[1], r[2])}`),
    ...((a.materials && a.materials.price) || []).map(r => `- ${r[0]}: ${num(r[1])} x ${fmt(num(r[2]))} = KES ${fmt(num(r[1]) * num(r[2]))}`)].filter(Boolean).join('\n');
  const STAMP = `<svg width="150" height="150" viewBox="0 0 150 150" style="display:block;margin:24px 0 0 auto;transform:rotate(-8deg)"><g fill="none" stroke="#1d4e89" stroke-width="3"><circle cx="75" cy="75" r="70"/><circle cx="75" cy="75" r="54"/></g><g fill="#1d4e89" font-family="Arial" font-weight="bold" text-anchor="middle"><text x="75" y="66" font-size="20">GETECH</text><text x="75" y="86" font-size="13">STRUCTURES</text><text x="75" y="104" font-size="10">${new Date().toLocaleDateString('en-GB')}</text></g></svg>`;
  box.oninput = e => { const t = e.target.closest('details table'); if (t) calc(e.target.closest('tr'), t.dataset.k); };
  async function load() {
    if (!sel.value) return;
    const { data, error } = await db.from('site_activities').select('id,title,description,planned_date,status,materials').eq('site_id', sel.value).neq('status', 'cancelled').order('planned_date');
    list = data || []; edit = null;
    const card = a => `<div style="border:1px solid #d1d5db;border-left:5px solid #d97706;border-radius:10px;padding:12px;margin-bottom:12px"><b style="font-size:17px">${h(a.title)}</b><br><small>${a.status === 'completed' ? 'Finished · ' : ''}Starts ${nice(a.planned_date)}</small><div style="white-space:pre-wrap;margin:8px 0">${h(a.description)}</div>${view(a.materials)}<button class="mini" data-copy="${a.id}">📋 Copy</button> <button class="mini" data-pdf="${a.id}">📄 Report (PDF)</button>${can ? ` <button class="mini" data-e="${list.indexOf(a)}">Edit</button>${a.status === 'completed' ? '' : ` <button class="mini" data-done="${a.id}">Done</button>`}` : ''}</div>`;
    const next = list.filter(a => a.status !== 'completed'), done = list.filter(a => a.status === 'completed').reverse();
    box.innerHTML = `<h3 style="margin:0 0 8px">⚠️ Next phases and materials needed</h3><p><button class="mini" data-copy="all">📋 Copy all</button> <button class="mini" data-pdf="all">📄 Full report (PDF)</button></p>` + (error ? h(error.message) : next.map(card).join('') || '<p>Nothing scheduled yet.</p>')
      + (done.length ? `<p><button class="mini" id="npF">Finished phases (${done.length})</button></p><div id="npDone" hidden>${done.map(card).join('')}</div>` : '')
      + (can ? `<details><summary><b>Add or edit a phase</b></summary><label>Phase</label><input id="npT" placeholder="e.g. Column steel fixing"><label>Start date</label><input id="npD" type="date"><label>Supplier and notes</label><textarea id="npM" rows="3"></textarea>`
        + Object.keys(COLS).map(k => `<b>${k === 'store' ? 'Store balance' : k === 'use' ? 'Set amount and used' : 'Quantity and prices (quotation)'}</b>${table(k, '')}<p><button class="mini" data-add="${k}">+ Row</button></p>`).join('')
        + `<div id="npE" class="err"></div><button class="mini" id="npS">Save phase</button></details>` : '');
    if (can) { const last = [...list].reverse().find(a => a.materials && a.materials.store && a.materials.store.length);
      fill(last ? { store: last.materials.store.map(r => [r[0], String(num(r[1]) - num(r[2])), '']) } : null); }
  }
  box.onclick = async e => {
    const d = e.target.dataset, $n = id => box.querySelector('#' + id);
    if (d.add) return line(d.add);
    if (d.copy) { try { await navigator.clipboard.writeText('GETECH STRUCTURES\n\n' + pick(d.copy).map(asText).join('\n\n')); e.target.textContent = '✓ Copied'; } catch (x) { alert('Copying was blocked by the browser.'); } return; }
    if (d.pdf) return printHTML('GETECH Structures: materials and phase report', pick(d.pdf).map(a => `<h3>${h(a.title)} · ${nice(a.planned_date)}</h3><p style="white-space:pre-wrap">${h(a.description)}</p>${view(a.materials)}`).join('') + STAMP);
    if (e.target.id === 'npF') { $n('npDone').hidden = !$n('npDone').hidden; return; }
    if (d.e != null) { const a = list[+d.e]; edit = a.id; box.querySelector('details').open = true; $n('npT').value = a.title; $n('npD').value = a.planned_date; $n('npM').value = a.description || ''; fill(a.materials); $n('npT').scrollIntoView(); return; }
    let q;
    if (d.done) { if (!confirm('Mark this phase as done?')) return; q = db.from('site_activities').update({ status: 'completed', completed_by: me.id, completed_at: new Date().toISOString() }).eq('id', d.done); }
    else if (e.target.id === 'npS') {
      const row = { title: $n('npT').value.trim(), planned_date: $n('npD').value, description: $n('npM').value.trim(), materials: { store: read('store'), use: read('use'), price: read('price') } };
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
