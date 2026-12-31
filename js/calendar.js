// Site calendar: tap a date to see everything recorded that day.
let calMonth = null, calPick = '';
async function calendarTab(el) {
  calMonth = calMonth || today().slice(0, 7);
  const [y, m] = calMonth.split('-').map(Number), last = new Date(y, m, 0).getDate();
  const from = calMonth + '-01', to = calMonth + '-' + last;
  const q = (table, cols, col) => db.from(table).select(cols).eq('site_id', SITE).gte(col, from).lte(col, to).limit(3000);
  const all = await Promise.all([
    q('daily_reports', 'report_date,work_done,daily_report_photos(storage_path)', 'report_date'),
    q('v_receipts_full', 'received_date,material_name,qty,unit,supplier_name', 'received_date'),
    q('daily_material_usage', 'used_on,qty_used,work_item,materials(name,unit)', 'used_on'),
    q('cost_entries', 'entry_date,supplier,description,amount', 'entry_date')]);
  const [rep, rec, use, cost] = all.map(r => r.data || []);
  const marked = new Set([...rep.map(r => r.report_date), ...rec.map(r => r.received_date), ...use.map(r => r.used_on), ...cost.map(r => r.entry_date)]);
  const iso = d => `${calMonth}-${String(d).padStart(2, '0')}`;
  const pad = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<small>${d}</small>`).join('') + '<span></span>'.repeat(pad) +
    Array.from({ length: last }, (_, i) => { const d = iso(i + 1); return `<button data-d="${d}" style="margin:0;padding:8px 0;width:100%;${d === calPick ? 'outline:3px solid #222;' : ''}${marked.has(d) ? '' : 'opacity:.35;'}">${i + 1}</button>`; }).join('');
  const block = (title, lines) => lines.length ? `<h3>${title}</h3>${lines.map(l => `<p>${l}</p>`).join('')}` : '';
  const pick = r => r === calPick;
  let day = '<p class="sub">Tap a date. Bright dates have records.</p>';
  if (calPick.startsWith(calMonth)) {
    const R = rep.filter(r => pick(r.report_date));
    day = `<h3>${calPick.split('-').reverse().join('/')}</h3>` +
      block('Daily report', R.map(r => esc(r.work_done))) +
      block('Delivered', rec.filter(r => pick(r.received_date)).map(r => `${+r.qty} ${esc(r.unit)} ${esc(r.material_name)} (${esc(r.supplier_name || '-')})`)) +
      block('Used', use.filter(r => pick(r.used_on)).map(r => `${+r.qty_used} ${esc(r.materials?.unit || '')} ${esc(r.materials?.name || '')}${r.work_item ? ', ' + esc(r.work_item) : ''}`)) +
      block('Money spent', cost.filter(r => pick(r.entry_date)).map(r => `${esc(r.supplier)}: ${esc(r.description)}, ${KES(r.amount)}`)) +
      R.flatMap(r => r.daily_report_photos || []).map(p => { const u = db.storage.from('site-photos').getPublicUrl(p.storage_path).data.publicUrl; return `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" loading="lazy" style="width:31%;margin:1%"></a>`; }).join('') +
      (marked.has(calPick) ? '' : '<p>Nothing recorded on this day.</p>');
  }
  const failed = all.find(r => r.error);
  el.innerHTML = `<div class="box"><input type="month" id="calm" value="${calMonth}"><div id="calg" style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center">${days}</div>${failed ? `<p class="err">${esc(failed.error.message)}</p>` : ''}</div><div class="box">${day}</div>`;
  $('calm').onchange = e => { if (!e.target.value) return; calMonth = e.target.value; calPick = ''; calendarTab(el); };
  $('calg').onclick = e => { if (!e.target.dataset.d) return; calPick = e.target.dataset.d; calendarTab(el); };
}
