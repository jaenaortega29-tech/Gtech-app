// BOQ measurements: dimension sheets (nos x length x width x height) that tally the quantity done on each BOQ line.
// Reads v_boq_progress, writes boq_measurements (both created in sql/11_upgrade.sql).
// A line with no dimensions uses "nos" as the quantity itself. A deduction (opening, void) has sign -1.

const mNum = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(x) ? x : null; };
const mQty = (sign, n, l, w, h) => Math.round(sign * (n == null ? 0 : n) * (l == null ? 1 : l) * (w == null ? 1 : w) * (h == null ? 1 : h) * 1000) / 1000;
const mFmt = n => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });
const mDims = r => [r.nos, r.length, r.width, r.height].filter(v => v != null && v !== '').map(v => mFmt(v)).join(' x ');

// Read typed lines such as:  "Column C1, 4 x 0.3 x 0.3 x 3"   "Slab 6m by 4m by 150mm"   "Wall 12 m"   "Floor 45.5 sqm"   "- Door D1 2 x 0.9 x 2.1" (deduct)   "12"
// Numbers are read in the order nos, length, width, height. If EVERY number has a length unit (m, mm, cm) there is no "nos" and it counts as 1.
// An area / volume / count unit (sqm, m3, nos, kg ...) after a single number means that number is the quantity itself. mm and cm are changed to metres.
const M_UNIT = '(?:mm|cm|m2|m\u00b2|sqm|sq\\.?\\s?m|m3|m\u00b3|cum|cu\\.?\\s?m|nos?\\.?|pcs|lm|kg|m)', M_PART = '\\d+(?:\\.\\d+)?\\s*' + M_UNIT + '?', M_SEP = '(?:[x\u00d7*]|\\bby\\b)';
const M_RE = new RegExp('^(.*?)(?:[\\s:=,@]+|^)((?:' + M_PART + '\\s*' + M_SEP + '\\s*){0,3}' + M_PART + ')\\s*$', 'i');
function mDimParts(txt) {
  const parts = txt.split(new RegExp('\\s*' + M_SEP + '\\s*', 'i')).map(p => { const m = p.trim().match(/^(\d+(?:\.\d+)?)\s*(.*)$/); return m ? { v: +m[1], u: (m[2] || '').toLowerCase().replace(/[\s.]/g, '') } : null; });
  if (parts.some(p => !p)) return null;
  const isLen = u => u === 'm' || u === 'mm' || u === 'cm', conv = p => p.u === 'mm' ? p.v / 1000 : p.u === 'cm' ? p.v / 100 : p.v;
  if (parts.length === 1 && parts[0].u && !isLen(parts[0].u)) return { nos: parts[0].v, length: null, width: null, height: null };      // 45.5 sqm, 8 nos
  if (parts.every(p => isLen(p.u))) { const [l, w, h] = parts.map(conv); return { nos: 1, length: l ?? null, width: w ?? null, height: h ?? null }; }
  const [n, l, w, h] = parts.map((p, i) => i === 0 ? p.v : conv(p)); return { nos: n, length: l ?? null, width: w ?? null, height: h ?? null };
}
function parseMeasureLines(text) {
  return String(text || '').replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean).map(line => {
    let sign = 1, t = line;
    if (/^(-|less\b|deduct\b)/i.test(t)) { sign = -1; t = t.replace(/^(-|less\b|deduct\b)\s*[:\-]?\s*/i, ''); }
    const m = t.match(M_RE); if (!m) return { line, error: 'No numbers found' };
    const d = mDimParts(m[2]); if (!d) return { line, error: 'Could not read the numbers' };
    return { line, location: m[1].replace(/[\s:=,@-]+$/, '').trim(), sign, ...d, qty: mQty(sign, d.nos, d.length, d.width, d.height) };
  });
}

// ---------- automatic tally helpers ----------
// Charts and a written summary for the Measurements screen, worked out from the BOQ lines
function measureInsights(items) {
  if (!items.length) return { html: '', lines: [] };
  const budget = sum(items, 'budget'), vdone = sum(items, 'value_done'), over = items.filter(b => b.qty > 0 && b.done_qty > b.qty), notStarted = items.filter(b => !b.lines && b.budget > 0);
  const secs = {}; items.forEach(b => { const k = b.section || 'No section'; const o = secs[k] = secs[k] || { b: 0, v: 0 }; o.b += b.budget; o.v += b.value_done; });
  const left = items.filter(b => b.budget > b.value_done).map(b => ({ b, r: b.budget - b.value_done })).sort((x, y) => y.r - x.r).slice(0, 5);
  const lines = [`${pct(vdone, budget)}% of the BOQ value is measured (${KES(vdone)} of ${KES(budget)}); ${items.filter(b => b.lines > 0).length} of ${items.length} items have measurements.`];
  const ks = Object.keys(secs).filter(k => secs[k].b > 0).sort((x, y) => pct(secs[y].v, secs[y].b) - pct(secs[x].v, secs[x].b));
  if (ks.length > 1) lines.push(`${ks[0]} is the most advanced section (${pct(secs[ks[0]].v, secs[ks[0]].b)}%); ${ks[ks.length - 1]} is the furthest behind (${pct(secs[ks[ks.length - 1]].v, secs[ks[ks.length - 1]].b)}%).`);
  if (over.length) lines.push(`${over.length} item${over.length > 1 ? 's are' : ' is'} measured above the planned quantity: ${over.slice(0, 3).map(boqLabel).join('; ')}. Check for double counting or raise a change order.`);
  if (notStarted.length) lines.push(`${notStarted.length} item${notStarted.length > 1 ? 's have' : ' has'} no measurements yet, worth ${KES(sum(notStarted, 'budget'))}.`);
  const html = `<div class="row2"><div class="box"><h3>Progress by section</h3>${UI.hbars(ks.map(k => ({ l: k, v: pct(secs[k].v, secs[k].b), max: 100, t: pct(secs[k].v, secs[k].b) + '%', sub: `${KES(secs[k].v)} of ${KES(secs[k].b)}`, c: pct(secs[k].v, secs[k].b) >= 100 ? '#16a34a' : undefined })))}</div>
<div class="box"><h3>Work still to measure (largest first)</h3>${UI.hbars(left.map(x => ({ l: boqLabel(x.b).slice(0, 40), v: x.r, t: KES(x.r), c: '#374151' })))}<div class="rings" style="margin-top:8px">${UI.ring(pct(vdone, budget), 'Measured by value')}</div></div></div>
<div class="box"><h3>Summary</h3>${lines.map(l => `<p style="margin:4px 0">\u2022 ${esc(l)}</p>`).join('')}</div>`;
  return { html, lines };
}

// ---------- Smart measure: paste measurements for MANY items at once; the system finds the BOQ item for each line ----------
function smScore(text, it) {
  const hw = [...new Set(mpWords(text))]; if (!hw.length) return 0; const iw = [...new Set(mpWords((it.description || '') + ' ' + (it.section || '')))]; let s = 0;
  hw.forEach(w => { if (iw.includes(w)) s += 3; else if (w.length > 3 && iw.some(x => x.length > 3 && (x.startsWith(w) || w.startsWith(x)))) s += 1.5; });
  const no = String(it.item_no || '').toLowerCase().trim(); if (no && new RegExp('(^|[^a-z0-9.])' + no.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9.]|$)').test(String(text).toLowerCase())) s += 12;
  return s;
}
async function measureSmartTab(el) {
  const { data, error } = await db.from('v_boq_progress').select('*').eq('site_id', SITE).order('created_at', { ascending: true }); if (error) throw error;
  const items = (data || []).map(b => ({ ...b, qty: +b.qty, rate: +b.rate, budget: +b.budget, done_qty: +b.done_qty, value_done: +b.value_done })), can = MGMT.includes(P.role);
  if (!can) { el.innerHTML = '<div class="box">Only the site manager, QS and contractor can add measurements.</div>'; return; }
  if (!items.length) { el.innerHTML = '<div class="box">No BOQ items yet. Add them in Money, then BOQ.</div>'; return; }
  const opts = sel => { const g = {}; items.forEach(b => { const k = (b.kind === 'labour' ? 'Labour BOQ' : 'BOQ') + (b.section ? ' / ' + b.section : ''); (g[k] = g[k] || []).push(b); });
    return '<option value="">- skip this line -</option>' + Object.entries(g).map(([k, a]) => `<optgroup label="${esc(k)}">${a.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc([b.item_no, b.description].filter(Boolean).join(' '))}</option>`).join('')}</optgroup>`).join(''); };
  el.innerHTML = `<div class="box"><b>Smart measure</b><p class="sub">Paste measurements for many BOQ items in one go. The system reads each line, finds the BOQ item it belongs to, and shows the new tally before anything is saved.</p>
<p class="sub">Write them like this. A line ending with a colon sets the item for the lines under it. Or put the item number or a keyword in the line itself:</p>
<pre class="pf">Columns:\nC1, 4 x 0.3 x 0.3 x 3\nC2, 2 x 0.3 x 0.45 x 3\nSlab 6m by 4m by 150mm\nB3.1 External wall 12 m\n- Door D1 2 x 0.9 x 2.1\nPlastering to walls 45.5 sqm</pre>
<div class="row"><div><label>Date of measurement</label><input type="date" id="sm_d" value="${today()}"></div></div><textarea id="sm_t" rows="8" style="width:100%" placeholder="Paste or type here"></textarea><div class="err" id="sm_e"></div><button class="mini" id="sm_go">Read and match</button></div><div id="sm_pv"></div>`;
  let rows = [];
  const tallyHTML = () => { const add = {}; rows.forEach(r => { if (r.item && !r.error) add[r.item] = (add[r.item] || 0) + r.qty; });
    const ids = Object.keys(add); if (!ids.length) return '<p class="sub">No lines will be saved.</p>';
    return `<table class="mtab"><thead><tr><th>BOQ item</th><th class="n">Measured now</th><th class="n">Adding</th><th class="n">New total</th><th class="n">Planned</th><th class="n">% done</th></tr></thead><tbody>${ids.map(id => { const b = items.find(x => x.id === id), nt = b.done_qty + add[id], o = b.qty > 0 && nt > b.qty;
      return `<tr><td>${esc(boqLabel(b))}</td><td class="n">${mFmt(b.done_qty)}</td><td class="n"><b>${mFmt(add[id])}</b></td><td class="n ${o ? 'bad' : ''}"><b>${mFmt(nt)}</b> ${esc(b.unit || '')}</td><td class="n">${mFmt(b.qty)}</td><td class="n ${o ? 'bad' : ''}">${b.qty > 0 ? Math.round(nt / b.qty * 100) + '%' : '-'}${o ? ' over' : ''}</td></tr>`; }).join('')}</tbody></table>`; };
  const draw = () => {
    const ok = rows.filter(r => r.item && !r.error), skipped = rows.length - ok.length;
    $('sm_pv').innerHTML = `<div class="box scroll"><h3>Matched lines</h3><table class="mtab"><thead><tr><th>Your line</th><th style="min-width:230px">BOQ item</th><th>Dimensions</th><th class="n">Qty</th><th>Match</th></tr></thead><tbody>${rows.map((r, i) => r.error ? `<tr><td>${esc(r.line)}</td><td colspan="4" class="warn">${esc(r.error)}: skipped</td></tr>` :
      `<tr><td>${esc(r.line)}${r.sign < 0 ? ' <small class="warn">deduction</small>' : ''}</td><td><select data-i="${i}" style="margin:0;width:100%">${opts(r.item)}</select></td><td>${esc(mDims(r))}</td><td class="n ${r.qty < 0 ? 'bad' : ''}"><b>${mFmt(r.qty)}</b></td><td>${r.item ? UI.chip(r.conf >= 6 ? 'Sure' : r.conf >= 3 ? 'Probably' : r.ctx ? 'From heading' : 'Guess - check', r.conf >= 6 ? 'ok' : r.conf >= 3 || r.ctx ? 'mid' : 'bad') : UI.chip('No match', 'bad')}</td></tr>`).join('')}</tbody></table></div>
<div class="box scroll"><h3>Tally after saving</h3>${tallyHTML()}${ok.length ? `<button class="mini fon" id="sm_save" style="margin-top:8px">Save ${ok.length} line${ok.length > 1 ? 's' : ''}</button>` : ''} ${skipped ? `<span class="sub">${skipped} line${skipped > 1 ? 's' : ''} skipped</span>` : ''}</div>`;
  };
  el.onclick = async e => { const t = e.target;
    if (t.id === 'sm_go') { const text = $('sm_t').value; if (!text.trim()) return $('sm_e').textContent = 'Type or paste at least one line'; $('sm_e').textContent = ''; let ctx = null; rows = [];
      text.replace(/\r/g, '').split('\n').map(x => x.trim()).filter(Boolean).forEach(line => {
        if (/:\s*$/.test(line) && !/\d\s*[x\u00d7*]\s*\d/i.test(line)) { const h = line.replace(/:\s*$/, ''); let bs = 0, bi = null; items.forEach(b => { const s = smScore(h, b); if (s > bs) { bs = s; bi = b; } }); ctx = bs > 0 ? bi : null; return; }
        const r = parseMeasureLines(line)[0]; if (r.error) return rows.push(r);
        let bs = 0, bi = null; items.forEach(b => { const s = smScore(r.location || line, b); if (s > bs) { bs = s; bi = b; } });
        if (ctx && bs < 6) { r.item = ctx.id; r.conf = 0; r.ctx = true; } else if (bi) { r.item = bi.id; r.conf = bs; } else { r.item = ''; r.conf = 0; } rows.push(r); });
      return draw(); }
    if (t.id === 'sm_save') { const ok = rows.filter(r => r.item && !r.error); if (!ok.length) return; const batch = (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : null, d = $('sm_d').value || today();
      const over = ok.some(r => { const b = items.find(x => x.id === r.item); return b && b.qty > 0 && b.done_qty + ok.filter(y => y.item === r.item).reduce((a, y) => a + y.qty, 0) > b.qty; });
      if (over && !confirm('Some items will go above their planned quantity. Save anyway?')) return;
      t.disabled = true; const { error } = await db.from('boq_measurements').insert(ok.map(r => ({ site_id: SITE, boq_item_id: r.item, measured_on: d, location: r.location || null, nos: r.nos, length: r.length, width: r.width, height: r.height, sign: r.sign, source: 'text', batch_id: batch })));
      if (error) { t.disabled = false; return alert(error.message); } UI.toast(`Saved ${ok.length} lines`); return measureSmartTab(el); } };
  el.onchange = e => { const i = e.target.dataset.i; if (i == null) return; rows[+i].item = e.target.value; rows[+i].conf = 99; rows[+i].ctx = false; draw(); };
}

async function measureTab(el, sel) {
  const { data, error } = await db.from('v_boq_progress').select('*').eq('site_id', SITE).order('created_at', { ascending: true });
  if (error) throw error;
  const items = (data || []).map(b => ({ ...b, qty: +b.qty, rate: +b.rate, budget: +b.budget, done_qty: +b.done_qty, value_done: +b.value_done, pct_done: b.pct_done == null ? null : +b.pct_done }));
  const can = MGMT.includes(P.role);
  sel = sel || el._ms || (items[0] && items[0].id) || ''; el._ms = sel;
  const it = items.find(b => b.id === sel) || null;
  const mr = it ? await db.from('boq_measurements').select('*').eq('boq_item_id', it.id).order('measured_on', { ascending: true }).order('created_at', { ascending: true }) : { data: [] };
  if (mr.error) throw mr.error;
  const lines = mr.data || [];

  const budget = sum(items, 'budget'), vdone = sum(items, 'value_done'), started = items.filter(b => b.lines > 0).length, over = items.filter(b => b.qty > 0 && b.done_qty > b.qty);
  const secs = {}; items.forEach(b => (secs[b.section || 'No section'] = secs[b.section || 'No section'] || []).push(b));
  const opts = () => {
    const g = {}; items.forEach(b => { const k = (b.kind === 'labour' ? 'Labour BOQ' : 'BOQ') + (b.section ? ' / ' + b.section : ''); (g[k] = g[k] || []).push(b); });
    return Object.entries(g).map(([k, a]) => `<optgroup label="${esc(k)}">${a.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc([b.item_no, b.description].filter(Boolean).join(' '))} (${mFmt(b.done_qty)} of ${mFmt(b.qty)} ${esc(b.unit || '')})</option>`).join('')}</optgroup>`).join('');
  };
  const info = it ? `<b>${esc(boqLabel(it))}</b><br>Planned ${mFmt(it.qty)} ${esc(it.unit || '')} · measured <b>${mFmt(it.done_qty)}</b> · left <span class="${it.done_qty > it.qty ? 'warn' : ''}">${mFmt(it.qty - it.done_qty)}</span> · ${it.pct_done != null ? it.pct_done + '%' : '-'} done · value of work ${KES(it.value_done)}
    <div class="bar"><i style="width:${Math.min(100, it.pct_done || 0)}%;${it.done_qty > it.qty ? 'background:#b91c1c' : ''}"></i></div>` : '';

  const hd = ['Section', 'Item', 'Description', 'Unit', 'Planned qty', 'Measured qty', '% done', 'Rate', 'Value of work', 'Budget'];
  const xr = items.map(b => [b.section || '', b.item_no || '', b.description, b.unit || '', b.qty, b.done_qty, b.pct_done == null ? '' : b.pct_done + '%', b.rate, Math.round(b.value_done), Math.round(b.budget)]);

  const INS = measureInsights(items);
  el.innerHTML = kp([['Work measured (value)', KES(vdone)], ['BOQ total', KES(budget)], ['Measured', pct(vdone, budget) + '%'], ['Items started', started + ' of ' + items.length], ['Over planned qty', over.length]]) + INS.html +
    (!items.length ? '<div class="box">No BOQ items yet. Add them in Money, then BOQ.</div>' : `
    <div class="box"><div class="row"><div style="grid-column:span 2"><label>BOQ item</label><select id="m_item">${opts()}</select></div></div><p id="m_info" style="margin:8px 0 0">${info}</p></div>` +
    (can && it ? `<div class="box"><b>Add a measurement</b><p class="sub">Count of identical items x length x width x height. Leave a dimension empty if it does not apply. With no dimensions, "Nos" is the quantity itself.</p>
      <div class="row"><div><label>Date</label><input type="date" id="m_date" value="${today()}"></div><div style="grid-column:span 2"><label>Location</label><input id="m_loc" placeholder="e.g. Column C1, Block A"></div>
      <div><label>Nos</label><input type="number" step="any" id="m_n" value="1"></div><div><label>Length</label><input type="number" step="any" id="m_l"></div><div><label>Width</label><input type="number" step="any" id="m_w"></div><div><label>Height / depth</label><input type="number" step="any" id="m_h"></div>
      <div><label>Type</label><select id="m_s"><option value="1">Addition</option><option value="-1">Deduction (opening, void)</option></select></div><div style="grid-column:span 2"><label>Note</label><input id="m_note"></div></div>
      <p>Quantity: <b id="m_prev">${mFmt(1)}</b> ${esc(it.unit || '')}</p><div class="err" id="m_err"></div><button class="mini" id="m_add">Save measurement</button></div>
    <div class="box"><b>Paste measurement lines</b><p class="sub">One per line: <code>Column C1, 4 x 0.3 x 0.3 x 3</code> or <code>Slab 1 x 6 x 4 x 0.15</code>. Start a line with <code>-</code> for a deduction. All lines go to the item chosen above.</p>
      <textarea id="m_txt" rows="5" style="width:100%" placeholder="Column C1, 4 x 0.3 x 0.3 x 3&#10;Column C2, 2 x 0.3 x 0.45 x 3&#10;- Opening, 1 x 0.9 x 2.1"></textarea>
      <div class="err" id="m_terr"></div><button class="mini" id="m_read">Read lines</button><div id="m_pv"></div></div>` : '') +
    (it ? `<div class="box scroll"><h3>Measurement sheet <small class="sub">${esc(boqLabel(it))}</small></h3><table><tr><th>Date</th><th>Location</th><th>Dimensions</th><th>Qty</th><th>Running total</th>${can ? '<th></th>' : ''}</tr>` +
      (() => { let run = 0; return lines.map(x => { run += +x.qty; return `<tr><td>${D(x.measured_on)}</td><td>${esc(x.location || '')}${x.note ? `<br><small class="sub">${esc(x.note)}</small>` : ''}${x.sign < 0 ? ' <small class="warn">deduction</small>' : ''}</td><td>${esc(mDims(x))}</td><td class="${x.qty < 0 ? 'warn' : ''}"><b>${mFmt(x.qty)}</b></td><td>${mFmt(run)}</td>${can ? `<td><button class="mini" data-mdel="${x.id}">Delete</button></td>` : ''}</tr>`; }).join('') || `<tr><td colspan="${can ? 6 : 5}">Nothing measured on this item yet.</td></tr>`; })() +
      `<tr><th colspan="3" style="text-align:right">Total measured (${esc(it.unit || '')})</th><th>${mFmt(sum(lines, 'qty'))}</th><th></th>${can ? '<th></th>' : ''}</tr></table></div>` : '') +
    Object.entries(secs).map(([s, a]) => `<div class="box scroll"><h3>${esc(s)} <small class="sub">work done ${KES(sum(a, 'value_done'))} of ${KES(sum(a, 'budget'))} · ${pct(sum(a, 'value_done'), sum(a, 'budget'))}%</small></h3>
      <table><tr><th>Item</th><th>Description</th><th>Unit</th><th>Planned</th><th>Measured</th><th style="min-width:110px">Done</th><th>Value</th><th></th></tr>${a.map(b => { const p = b.pct_done || 0, o = b.qty > 0 && b.done_qty > b.qty;
        return `<tr><td>${esc(b.item_no || '')}</td><td>${esc(b.description)}${b.kind === 'labour' ? ' <small class="sub">(labour)</small>' : ''}</td><td>${esc(b.unit || '')}</td><td>${mFmt(b.qty)}</td><td class="${o ? 'warn' : ''}"><b>${mFmt(b.done_qty)}</b></td>
        <td><div class="bar" style="margin:0"><i style="width:${Math.min(100, p)}%;${o ? 'background:#b91c1c' : ''}"></i></div><small>${b.pct_done == null ? '-' : b.pct_done + '%'}</small></td><td>${Math.round(b.value_done).toLocaleString()}</td><td><button class="mini" data-pick="${b.id}">${b.lines ? 'Sheet (' + b.lines + ')' : 'Measure'}</button></td></tr>`; }).join('')}</table></div>`).join('') +
    (feat('exports') ? '<div class="box"><button class="mini" id="m_xc">Excel (CSV)</button> <button class="mini" id="m_xp">PDF / Print</button></div>' : ''));

  if (!items.length) return;
  const xc = el.querySelector('#m_xc'); if (xc) { xc.onclick = () => exportCSV('BOQ measurements', hd, xr); el.querySelector('#m_xp').onclick = () => printHTML('BOQ measurements', kp([['Work measured', KES(vdone)], ['BOQ total', KES(budget)], ['Measured', pct(vdone, budget) + '%']]) + '<h3>Progress by section</h3>' + UI.hbars(Object.entries(secs).map(([k, a]) => ({ l: k, v: pct(sum(a, 'value_done'), sum(a, 'budget')), max: 100, t: pct(sum(a, 'value_done'), sum(a, 'budget')) + '%' }))) + '<h3>Measurement summary by BOQ item</h3>' + tableHTML(hd, xr), { sub: 'Quantities measured against the BOQ', summary: INS.lines, sign: true }); }

  // live quantity while typing
  const cur = () => ({ n: mNum($('m_n').value), l: mNum($('m_l').value), w: mNum($('m_w').value), h: mNum($('m_h').value), s: +$('m_s').value });
  el.oninput = el.onchange = ev => { if (ev.target.id === 'm_item') return measureTab(el, ev.target.value); if (!$('m_prev')) return; const c = cur(); $('m_prev').textContent = mFmt(mQty(c.s, c.n, c.l, c.w, c.h)); };

  el.onclick = async e => {
    const t = e.target, pick = t.dataset.pick, del = t.dataset.mdel;
    if (pick) { el._ms = pick; await measureTab(el, pick); el.scrollIntoView({ behavior: 'smooth' }); return; }
    if (del && confirm('Delete this measurement line?')) { const { error } = await db.from('boq_measurements').delete().eq('id', del); if (error) return alert(error.message); return measureTab(el, sel); }
    if (t.id === 'm_add') {
      const er = m => $('m_err').textContent = m, c = cur(); er('');
      if (!(c.n > 0)) return er('Enter Nos (the number of items, or the quantity if there are no dimensions)');
      if ([c.l, c.w, c.h].some(v => v != null && v <= 0)) return er('Dimensions must be more than 0. Use Deduction for a negative.');
      const row = { site_id: SITE, boq_item_id: sel, measured_on: $('m_date').value || today(), location: $('m_loc').value.trim() || null, nos: c.n, length: c.l, width: c.w, height: c.h, sign: c.s, note: $('m_note').value.trim() || null, source: 'manual' };
      const { error } = await db.from('boq_measurements').insert(row); if (error) return er(error.message); return measureTab(el, sel);
    }
    if (t.id === 'm_read') {
      const rows = parseMeasureLines($('m_txt').value); el._mp = rows; $('m_terr').textContent = '';
      if (!rows.length) return $('m_terr').textContent = 'Type or paste at least one line';
      const ok = rows.filter(r => !r.error), tot = sum(ok, 'qty');
      $('m_pv').innerHTML = `<table><tr><th>Line</th><th>Location</th><th>Dimensions</th><th>Qty</th></tr>${rows.map(r => r.error ? `<tr><td>${esc(r.line)}</td><td colspan="3" class="warn">${esc(r.error)} - this line will be skipped</td></tr>`
        : `<tr><td>${esc(r.line)}</td><td>${esc(r.location)}${r.sign < 0 ? ' <small class="warn">deduction</small>' : ''}</td><td>${esc(mDims(r))}</td><td class="${r.qty < 0 ? 'warn' : ''}"><b>${mFmt(r.qty)}</b></td></tr>`).join('')}
        <tr><th colspan="3" style="text-align:right">Total</th><th>${mFmt(tot)} ${esc(it.unit || '')}</th></tr></table>${ok.length ? `<button class="mini" id="m_save">Save ${ok.length} line${ok.length > 1 ? 's' : ''}</button>` : ''}`;
      return;
    }
    if (t.id === 'm_save') {
      const ok = (el._mp || []).filter(r => !r.error); if (!ok.length) return;
      const batch = (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : null, d = $('m_date').value || today();
      const { error } = await db.from('boq_measurements').insert(ok.map(r => ({ site_id: SITE, boq_item_id: sel, measured_on: d, location: r.location || null, nos: r.nos, length: r.length, width: r.width, height: r.height, sign: r.sign, source: 'text', batch_id: batch })));
      if (error) return $('m_terr').textContent = error.message; el._mp = null; return measureTab(el, sel);
    }
  };
}
