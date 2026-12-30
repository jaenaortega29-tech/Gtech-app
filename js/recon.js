// Two tools for the material ledger:
//  1. QUICK FILL  - the whole catalogue is already listed, so for a 100+ item delivery you only TYPE QUANTITIES (no item names).
//                   Three modes: Delivered, Issued to a work, and Stock count (count what is left and the system works out what was used).
//  2. DELIVERY TO WORK - for every material: who delivered it, how much came in, what it was used for, what is left,
//                   and (from the BOQ measurements) how much of that work was actually done and what it cost per unit.
// Saves through the existing save_ledger_batch function, so every list can be undone as one piece.

const QF = {
  num: v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(x) ? x : 0; },
  r2: n => Math.round((+n || 0) * 100) / 100,
  uid: () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }),
  UNITS: /^(bags?|trips?|pcs?|pieces?|nos?|no\.|lengths?|rolls?|kgs?|tonnes?|tons?|litres?|ltrs?|sheets?|pairs?|sets?|buckets?|drums?|cartons?|boxes?|bundles?|m2|m3|mtrs?|metres?)$/i,
  // "600 cement @ 850" / "cement 600 850" / "Steel bar D12, 200, 1100" / "20 bags Y12 steel"  ->  {name, qty, price, unit}
  parseLine(line) {
    let t = String(line || '').trim(); if (!t) return null; let price = null, unit = '';
    const at = t.match(/\s@\s*([\d,.]+)\s*$/) || t.match(/\s(?:at|@|price)\s*([\d,.]+)\s*$/i); if (at) { price = QF.num(at[1]); t = t.slice(0, at.index).trim(); }
    const parts = /[,;\t]/.test(t) ? t.split(/[,;\t]+/).map(x => x.trim()).filter(Boolean) : t.split(/\s+/);
    const isNum = x => /^[\d,]*\.?\d+$/.test(x), nums = [], words = [];
    parts.forEach(p => { if (isNum(p)) nums.push(QF.num(p)); else if (QF.UNITS.test(p) && nums.length && !unit) unit = p.toLowerCase().replace(/s$/, ''); else words.push(p); });
    const qty = nums.length ? nums[0] : 0; if (price == null && nums.length > 1) price = nums[1];
    const name = words.join(' ').replace(/\s+/g, ' ').replace(/^(of|x)\s+/i, '').trim(); if (!name || !qty) return { line, error: !name ? 'No item name' : 'No quantity' };
    return { line, name, qty, price, unit };
  },
  best(name, mats) {
    const n = LG.norm(name); if (!n) return null; let best = null, bs = 0;
    mats.forEach(m => { const k = m._n || (m._n = LG.norm(m.name)); let s = 0; if (k === n) s = 100; else if (k.includes(n) || n.includes(k)) s = 60 + Math.min(k.length, n.length); else { const nw = n.split(' '), kw = k.split(' '); nw.forEach(w => { if (kw.includes(w)) s += 12; else if (w.length > 3 && kw.some(x => x.length > 3 && (x.startsWith(w) || w.startsWith(x)))) s += 5; }); const d = LG.lev(n, k); if (d <= 2 && k.length > 4) s = Math.max(s, 50 - d * 10); }
      if (s > bs) { bs = s; best = m; } });
    return bs >= 12 ? best : null;
  }
};

async function quickFillTab(el) {
  const key = 'csmis_qf_' + SITE, canNew = ['contractor', 'site_manager'].includes(P.role);
  const [ma, su, st, bq, bt] = await Promise.all([db.from('materials').select('*').order('name'), db.from('suppliers').select('id,name').order('name'),
    db.from('v_material_tally').select('material_id,received,received_value,in_stock,used').eq('site_id', SITE),
    db.from('boq_items').select('id,item_no,description,section,kind').eq('site_id', SITE).order('created_at'),
    db.from('ledger_batches').select('*').eq('site_id', SITE).order('created_at', { ascending: false }).limit(6)]);
  if (ma.error) throw ma.error;
  const M = (ma.data || []).map(m => { const t = (st.data || []).find(x => x.material_id === m.id) || {}; const avg = +t.received > 0 ? +t.received_value / +t.received : +m.default_price || 0; return { ...m, stock: +t.in_stock || 0, avg: QF.r2(avg), cat: m.category || 'other', sub: m.subcategory || '' }; });
  let S; try { S = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { } S = S || {};
  S = Object.assign({ mode: 'in', hdr: { date: today() }, q: {}, p: {}, extra: [], f: '', cat: '', only: false }, S); S.hdr = S.hdr || { date: today() };
  const save = () => { try { localStorage.setItem(key, JSON.stringify(S)); } catch (e) { } };
  const cats = [...new Set(M.map(m => m.cat))].sort((a, b) => MC.label(a).localeCompare(MC.label(b)));
  const unitOf = m => m.unit || 'pc';
  const lineQty = m => QF.num(S.q[m.id]);
  // what each row would post
  const posted = m => { const v = QF.num(S.q[m.id]); if (S.q[m.id] === undefined || S.q[m.id] === '') return 0; return S.mode === 'count' ? Math.max(0, QF.r2(m.stock - v)) : v; };
  const priceOf = m => S.p[m.id] !== undefined && S.p[m.id] !== '' ? QF.num(S.p[m.id]) : m.avg;
  const rowsNow = () => {
    const r = []; M.forEach(m => { const q = posted(m); if (q > 0) r.push({ m, q, p: priceOf(m) }); });
    S.extra.forEach(x => { if (x.name && QF.num(x.q) > 0) r.push({ x, q: QF.num(x.q), p: QF.num(x.p) }); }); return r;
  };
  const tally = () => { const r = rowsNow(); return { n: r.length, qty: r.reduce((a, x) => a + x.q, 0), val: r.reduce((a, x) => a + x.q * x.p, 0), neg: S.mode === 'count' ? M.filter(m => S.q[m.id] !== undefined && S.q[m.id] !== '' && QF.num(S.q[m.id]) > m.stock).length : 0 }; };
  const sup = [...new Set((su.data || []).map(s => s.name))];
  const mode = S.mode, H = S.hdr, boqOpts = (bq.data || []).map(b => `<option value="${b.id}" ${H.boq === b.id ? 'selected' : ''}>${esc((b.kind === 'labour' ? '[Labour] ' : '') + [b.item_no, b.description].filter(Boolean).join(' '))}</option>`).join('');
  const vis = m => (!S.cat || m.cat === S.cat) && (!S.f || LG.norm(m.name).includes(LG.norm(S.f))) && (!S.only || (S.q[m.id] !== undefined && S.q[m.id] !== ''));
  const grid = () => { let h = '', last = '';
    M.filter(vis).sort((a, b) => MC.label(a.cat).localeCompare(MC.label(b.cat)) || (a.sub || '').localeCompare(b.sub || '') || a.name.localeCompare(b.name)).forEach(m => {
      if (m.cat !== last) { last = m.cat; h += `<tr class="sub2"><td colspan="6"><b>${esc(MC.label(m.cat))}</b> <span class="sub" data-cc="${m.cat}"></span></td></tr>`; }
      const f = S.q[m.id] !== undefined && S.q[m.id] !== '';
      h += `<tr data-m="${m.id}" style="${f ? 'background:var(--acc-xl)' : ''}"><td>${esc(m.name)}${m.sub ? `<br><small class="sub">${esc(m.sub)}</small>` : ''}</td><td>${esc(unitOf(m))}</td><td class="n ${m.stock <= 0 ? 'bad' : ''}">${mode === 'in' ? QF.r2(m.avg) ? Number(m.avg).toLocaleString() : '-' : QF.r2(m.stock)}</td>
<td><input class="qty" data-q="${m.id}" inputmode="decimal" value="${esc(S.q[m.id] ?? '')}" placeholder="${mode === 'count' ? 'counted' : 'qty'}"></td>
<td>${mode === 'in' ? `<input class="qty" data-p="${m.id}" inputmode="decimal" value="${esc(S.p[m.id] ?? '')}" placeholder="${m.avg || ''}">` : `<span class="u">${mode === 'count' && f ? (QF.num(S.q[m.id]) > m.stock ? '<span class="bad">more than book stock</span>' : 'used ' + posted(m)) : ''}</span>`}</td><td class="n v">${f ? Number(Math.round(posted(m) * priceOf(m))).toLocaleString() : ''}</td></tr>`; });
    return h || '<tr><td colspan="6" class="sub">No items match. Clear the search or add a new item below.</td></tr>'; };
  const T = tally();
  el.innerHTML = `<div class="box"><b>Quick fill</b><p class="sub" style="margin:2px 0 8px">Every item is already listed. Just type the quantities. Your work is kept on this phone while you fill, so you can stop and carry on later.</p>
<div class="seg" id="qf_mode"><button data-md="in" class="${mode === 'in' ? 'on' : ''}">📦 Delivered</button><button data-md="out" class="${mode === 'out' ? 'on' : ''}">🔧 Issued to work</button><button data-md="count" class="${mode === 'count' ? 'on' : ''}">🔢 Stock count</button></div>
<p class="sub" style="margin:0 0 8px">${mode === 'in' ? 'Type what came in. Fill the supplier details once at the top and they apply to every line.' : mode === 'out' ? 'Pick the work once, then type how much of each material went into it.' : 'Count what is left on site. The system works out what was used since the books say there should be more, and posts the difference against the work you pick.'}</p>
<div class="row"><div><label>Date</label><input type="date" id="h_date" value="${esc(H.date || today())}"></div>
${mode === 'in' ? `<div><label>Supplier</label><input id="h_sup" list="dl_sup" value="${esc(H.sup || '')}"><datalist id="dl_sup">${sup.map(s => `<option>${esc(s)}</option>`).join('')}</datalist></div><div><label>Delivered by</label><input id="h_by" value="${esc(H.by || '')}" placeholder="driver / person"></div><div><label>Delivery note no.</label><input id="h_dn" value="${esc(H.dn || '')}"></div><div><label>Vehicle</label><input id="h_veh" value="${esc(H.veh || '')}"></div>`
    : `<div style="grid-column:span 2"><label>Used for (BOQ item)</label><select id="h_boq"><option value="">Not a BOQ item (type below)</option>${boqOpts}</select></div><div><label>Or work in words</label><input id="h_work" value="${esc(H.work || '')}" placeholder="e.g. Column casting, Block B"></div><div><label>Used by</label><input id="h_ub" value="${esc(H.ub || '')}" placeholder="team / foreman"></div>`}</div></div>
<div class="box"><b>Paste or type a list</b> <span class="sub">(fills the quantities below for you)</span><textarea id="qf_paste" rows="3" style="width:100%" placeholder="600 cement @ 850&#10;Steel bar D12, 200, 1100&#10;4 ballast"></textarea><button class="mini" id="qf_read">Fill from this list</button> <span id="qf_pr" class="sub"></span></div>
<div class="box"><div class="row"><div style="grid-column:span 2"><label>Find an item</label><input id="qf_f" type="search" value="${esc(S.f)}" placeholder="type part of a name"></div><div><label>Category</label><select id="qf_cat"><option value="">All (${M.length} items)</option>${cats.map(c => `<option value="${c}" ${S.cat === c ? 'selected' : ''}>${esc(MC.label(c))}</option>`).join('')}</select></div><div><label>&nbsp;</label><button class="mini ${S.only ? 'fon' : ''}" id="qf_only">${S.only ? 'Showing filled only' : 'Show filled only'}</button></div></div>
${S.extra.length || canNew ? `<div id="qf_ex">${S.extra.map((x, i) => `<div class="row" style="margin-top:6px"><div style="grid-column:span 2"><input data-x="name" data-i="${i}" value="${esc(x.name)}" placeholder="New item name"></div><div><input class="qty" data-x="q" data-i="${i}" value="${esc(x.q ?? '')}" placeholder="qty" inputmode="decimal"></div><div><input data-x="u" data-i="${i}" value="${esc(x.u || '')}" placeholder="unit"></div>${mode === 'in' ? `<div><input class="qty" data-x="p" data-i="${i}" value="${esc(x.p ?? '')}" placeholder="price" inputmode="decimal"></div>` : ''}<div><button class="mini" data-xd="${i}">✕</button></div></div>`).join('')}</div><button class="mini" id="qf_add" style="margin-top:6px">+ Item not in the list</button>` : ''}</div>
<div class="box scroll" style="padding:0"><div class="swrap"><table class="mtab gridq"><thead><tr><th>Item</th><th>Unit</th><th class="n">${mode === 'in' ? 'Last price' : 'Book stock'}</th><th>${mode === 'count' ? 'Counted now' : 'Qty'}</th><th>${mode === 'in' ? 'Price (blank = last)' : mode === 'count' ? 'Result' : ''}</th><th class="n">Value</th></tr></thead><tbody id="qf_body">${grid()}</tbody></table></div></div>
<div class="stickybar"><span id="qf_t"><b>${T.n}</b> lines · qty <b>${QF.r2(T.qty).toLocaleString()}</b> · value <b>${KES(T.val)}</b>${T.neg ? ` · <span class="bad">${T.neg} counts above book stock</span>` : ''}</span><span style="flex:1"></span><button class="mini" id="qf_clear" style="background:#6b7280!important">Clear all</button><button class="mini fon" id="qf_save">Save ${mode === 'in' ? 'delivery' : mode === 'out' ? 'issue' : 'count'}</button></div>
<div class="box" style="margin-top:14px"><b>Recent lists</b>${(bt.data || []).map(b => `<div class="qa"><div class="t"><b>${b.mode === 'in' ? '📦 Delivered' : '🔧 Used'} · ${b.rows_count} lines · ${KES(b.total_value)}</b><span class="sub">${D(String(b.created_at).slice(0, 10))}${b.note ? ' · ' + esc(b.note) : ''}</span></div><button class="mini" data-undo="${b.id}">Undo</button></div>`).join('') || '<p class="sub">Nothing saved yet.</p>'}</div>`;

  const upd = () => { const t = tally(); $('qf_t').innerHTML = `<b>${t.n}</b> lines · qty <b>${QF.r2(t.qty).toLocaleString()}</b> · value <b>${KES(t.val)}</b>${t.neg ? ` · <span class="bad">${t.neg} counts above book stock</span>` : ''}`;
    const cc = {}; M.forEach(m => { if (posted(m) > 0) cc[m.cat] = (cc[m.cat] || 0) + 1; }); el.querySelectorAll('[data-cc]').forEach(s => s.textContent = cc[s.dataset.cc] ? cc[s.dataset.cc] + ' filled' : ''); };
  const rowRefresh = id => { const m = M.find(x => x.id === id), tr = el.querySelector(`tr[data-m="${id}"]`); if (!tr) return; const f = S.q[id] !== undefined && S.q[id] !== ''; tr.style.background = f ? 'var(--acc-xl)' : '';
    tr.querySelector('.v').textContent = f ? Math.round(posted(m) * priceOf(m)).toLocaleString() : ''; const u = tr.querySelector('.u'); if (u) u.innerHTML = mode === 'count' && f ? (QF.num(S.q[id]) > m.stock ? '<span class="bad">more than book stock</span>' : 'used ' + posted(m)) : ''; };
  el.oninput = e => { const t = e.target, d = t.dataset;
    if (d.q) { S.q[d.q] = t.value; rowRefresh(d.q); } else if (d.p) { S.p[d.p] = t.value; rowRefresh(d.p); } else if (d.x) { S.extra[+d.i][d.x] = t.value; }
    else if (t.id && t.id.startsWith('h_')) { const k = { h_date: 'date', h_sup: 'sup', h_by: 'by', h_dn: 'dn', h_veh: 'veh', h_boq: 'boq', h_work: 'work', h_ub: 'ub' }[t.id]; if (k) H[k] = t.value; }
    else if (t.id === 'qf_f') { S.f = t.value; save(); clearTimeout(el._ft); el._ft = setTimeout(() => { $('qf_body').innerHTML = grid(); upd(); }, 180); return; }
    save(); upd(); };
  el.onchange = e => { const t = e.target; if (t.id === 'h_boq') { H.boq = t.value; save(); } if (t.id === 'qf_cat') { S.cat = t.value; save(); $('qf_body').innerHTML = grid(); upd(); } };
  el.onkeydown = e => { if (e.key !== 'Enter' || !e.target.dataset.q) return; e.preventDefault(); const all = [...el.querySelectorAll('#qf_body input[data-q]')], i = all.indexOf(e.target); (all[i + 1] || e.target).focus(); (all[i + 1] || e.target).select(); };
  el.onclick = async e => { const t = e.target, d = t.dataset;
    if (d.md) { S.mode = d.md; S.q = {}; S.p = {}; save(); return quickFillTab(el); }
    if (t.id === 'qf_only') { S.only = !S.only; save(); return quickFillTab(el); }
    if (t.id === 'qf_add') { S.extra.push({ name: '', q: '', u: '', p: '' }); save(); return quickFillTab(el); }
    if (d.xd != null) { S.extra.splice(+d.xd, 1); save(); return quickFillTab(el); }
    if (t.id === 'qf_clear') { if (!confirm('Clear everything typed so far?')) return; S.q = {}; S.p = {}; S.extra = []; save(); return quickFillTab(el); }
    if (d.undo) { if (!confirm('Undo this whole list? All its lines are removed.')) return; const { error } = await db.rpc('undo_ledger_batch', { p_batch: d.undo }); if (error) return alert(error.message); UI.toast('List undone'); return quickFillTab(el); }
    if (t.id === 'qf_read') { const lines = $('qf_paste').value.split('\n').map(QF.parseLine).filter(Boolean); let ok = 0, nw = 0, bad = [];
      lines.forEach(l => { if (l.error) return bad.push(l.line); const m = QF.best(l.name, M);
        if (m) { S.q[m.id] = String((QF.num(S.q[m.id]) || 0) + l.qty - (mode === 'count' ? (QF.num(S.q[m.id]) || 0) : 0)); if (l.price != null && mode === 'in') S.p[m.id] = String(l.price); ok++; }
        else { S.extra.push({ name: l.name, q: String(l.qty), u: l.unit || '', p: l.price != null ? String(l.price) : '' }); nw++; } });
      save(); await quickFillTab(el); const pr = $('qf_pr'); if (pr) pr.textContent = `${ok} matched, ${nw} new item${nw === 1 ? '' : 's'} added${bad.length ? ', ' + bad.length + ' line(s) not understood: ' + bad.slice(0, 3).join(' | ') : ''}`; return; }
    if (t.id === 'qf_save') { const R = rowsNow(); if (!R.length) return alert('Type at least one quantity first.');
      if (mode === 'in' && !H.sup && !confirm('No supplier written. Save anyway?')) return;
      if (mode !== 'in' && !H.boq && !(H.work || '').trim() && !confirm('No work chosen, so the materials will show as "Work not stated". Save anyway?')) return;
      if (mode === 'count') { const hi = tally().neg; if (hi && !confirm(`${hi} item(s) were counted higher than the books say. They are skipped (nothing is used). Continue?`)) return; }
      const rows = R.map(r => { const name = r.m ? r.m.name : r.x.name.trim(), k = r.m ? { category: r.m.cat, subcategory: r.m.sub, unit: r.m.unit } : (() => { const c = MC.classify(r.x.name); return { category: c.c, subcategory: c.s, unit: r.x.u || c.u }; })();
        const base = { item: name, qty: r.q, price: r.p > 0 ? r.p : '', date: H.date || today(), ...k };
        return mode === 'in' ? { ...base, supplier: H.sup || '', delivered_by: H.by || '', dn: H.dn || '', vehicle: H.veh || '' } : { ...base, work: H.work || '', boq_id: H.boq || '', used_by: H.ub || '' }; });
      t.disabled = true; const { data, error } = await db.rpc('save_ledger_batch', { p_site: SITE, p_mode: mode === 'in' ? 'in' : 'out', p_rows: rows, p_batch: QF.uid(), p_note: mode === 'count' ? 'Stock count' : (H.sup || H.work || null) });
      t.disabled = false; if (error) return alert(error.message + (/category|subcategory/.test(error.message) ? '\nRun sql/19_material_categories.sql in Supabase first.' : ''));
      S.q = {}; S.p = {}; S.extra = []; save(); UI.toast(`Saved ${data.rows} lines · ${KES(data.total)}`); return quickFillTab(el); } };
  upd();
}

// ====================== Delivery -> Work -> Done ======================
async function recTab(el) {
  const [rc, us, bq] = await Promise.all([LG.all(() => db.from('v_receipts_full').select('*').eq('site_id', SITE).order('received_date')), LG.all(() => db.from('v_usage_full').select('*').eq('site_id', SITE).order('used_on')),
    LG.all(() => db.from('v_boq_progress').select('*').eq('site_id', SITE).order('created_at'))]);
  el._rd = { rc, us, bq }; el._rs = el._rs || { v: 'ov', from: '', to: '', open: '' }; recDraw(el);
}
function recModel(rd, a, b) {
  const R = rd.rc.filter(x => inR(x.received_date, a, b)), U = rd.us.filter(x => inR(x.used_on, a, b)), mats = {}, works = {}, who = {};
  const mk = (id, n, u, c) => mats[id] = mats[id] || { id, n, u, c, dq: 0, dv: 0, uq: 0, uv: 0, D: [], W: {} };
  R.forEach(x => { const m = mk(x.material_id, x.material_name, x.unit, x.category); m.dq += +x.qty; m.dv += +x.total_cost; m.D.push(x);
    const k = (x.supplier_name || 'Not stated') + '|' + (x.delivered_by || ''); const w = who[k] = who[k] || { sup: x.supplier_name || 'Not stated', by: x.delivered_by || '', n: 0, v: 0, items: new Set(), first: x.received_date, last: x.received_date }; w.n++; w.v += +x.total_cost; w.items.add(x.material_id); w.last = x.received_date; });
  const BQ = Object.fromEntries(rd.bq.map(b => [b.id, b]));
  U.forEach(x => { const m = mk(x.material_id, x.material_name, x.unit, x.category); m.uq += +x.qty_used; m.uv += +x.value_used; const wk = x.boq_item_id ? x.boq_item_id : 'w:' + (x.work_label || 'Work not stated'); m.W[wk] = (m.W[wk] || 0) + +x.qty_used;
    const w = works[wk] = works[wk] || { k: wk, b: x.boq_item_id ? BQ[x.boq_item_id] : null, label: x.boq_item_id && BQ[x.boq_item_id] ? boqLabel(BQ[x.boq_item_id]) : (x.work_label || 'Work not stated'), v: 0, lines: 0, M: {}, by: new Set() };
    w.v += +x.value_used; w.lines++; if (x.used_by) w.by.add(x.used_by); const mm = w.M[x.material_id] = w.M[x.material_id] || { n: x.material_name, u: x.unit, q: 0, v: 0 }; mm.q += +x.qty_used; mm.v += +x.value_used; });
  const ML = Object.values(mats).sort((x, y) => y.dv - x.dv), WL = Object.values(works).sort((x, y) => y.v - x.v);
  WL.forEach(w => { const bq = w.b; w.done = bq ? +bq.done_qty : null; w.plan = bq ? +bq.qty : null; w.unit = bq ? bq.unit : ''; w.pct = bq && bq.pct_done != null ? +bq.pct_done : null; w.rate = bq ? +bq.rate : null; w.cpu = bq && w.done > 0 ? w.v / w.done : null;
    w.flag = !bq ? ['Work not linked to a BOQ item', 'mid'] : w.done <= 0 ? ['Materials issued, no work measured yet', 'mid'] : w.rate > 0 && w.cpu > w.rate ? ['Materials alone cost more than the BOQ rate', 'bad'] : w.plan > 0 && w.done > w.plan ? ['Measured above planned quantity', 'bad'] : ['Looks reasonable', 'ok']; });
  const dv = sum(ML, 'dv'), uv = sum(ML, 'uv'), noWork = WL.filter(w => !w.b), unl = noWork.reduce((a, w) => a + w.v, 0), measuredNoMat = rd.bq.filter(b => +b.done_qty > 0 && !WL.some(w => w.b && w.b.id === b.id) && b.kind !== 'labour');
  return { R, U, ML, WL, who: Object.values(who).sort((x, y) => y.v - x.v), dv, uv, stockV: Math.max(0, dv - uv), unl, noWork, measuredNoMat, neg: ML.filter(m => m.dq - m.uq < -0.001), linked: WL.filter(w => w.b) };
}
function recSummary(M) {
  const s = [], p = pct(M.uv, M.dv);
  s.push(`Materials delivered are worth ${KES(M.dv)} across ${M.ML.filter(m => m.dq > 0).length} items; ${KES(M.uv)} (${p}%) has been used and about ${KES(M.stockV)} should still be on site.`);
  if (M.linked.length) { const dn = M.linked.filter(w => w.done > 0).length; s.push(`${M.linked.length} BOQ item${M.linked.length > 1 ? 's' : ''} have materials issued to them; ${dn} of them already have measured work${M.linked.length - dn ? `, ${M.linked.length - dn} do not yet` : ''}.`); }
  if (M.unl > 0) s.push(`${KES(M.unl)} of material use (${pct(M.unl, M.uv)}% of everything used) is not linked to a BOQ item, so the system cannot say how much work it produced. Link it when saving the next list.`);
  if (M.neg.length) s.push(`${M.neg.length} material${M.neg.length > 1 ? 's' : ''} show more used than delivered (${M.neg.slice(0, 3).map(m => m.n).join(', ')}${M.neg.length > 3 ? '...' : ''}). A delivery may not have been recorded.`);
  const bad = M.linked.filter(w => w.flag[1] === 'bad'); if (bad.length) s.push(`Check ${bad.map(w => w.label).slice(0, 3).join('; ')}: ${bad[0].flag[0].toLowerCase()}.`);
  if (M.who[0]) s.push(`Largest supplier by value: ${M.who[0].sup} (${KES(M.who[0].v)}, ${pct(M.who[0].v, M.dv)}% of deliveries).`);
  return s;
}
function recDraw(el) {
  const st = el._rs, rd = el._rd; const [a, b] = st.from || st.to ? [st.from, st.to] : ['', ''], M = recModel(rd, a, b), sm = recSummary(M), v = st.v;
  const qn = n => (Math.round(n * 100) / 100).toLocaleString(); const sec = [['ov', 'Overview'], ['mat', 'By material'], ['work', 'Work actually done'], ['who', 'Who delivered']];
  let body = '';
  if (!M.ML.length) body = '<div class="box sub">No deliveries or usage recorded yet. Use Quick fill or the Ledger sheet to add some.</div>';
  else if (v === 'ov') body = `<div class="box"><h3>Summary</h3>${sm.map(x => `<p style="margin:4px 0">• ${esc(x)}</p>`).join('')}</div>
<div class="row2"><div class="box"><h3>From delivery to work done</h3>${UI.funnel([{ l: 'Delivered', v: M.dv, t: KES(M.dv) }, { l: 'Used', v: M.uv, t: KES(M.uv) }, { l: 'Used on a BOQ item', v: M.uv - M.unl, t: KES(M.uv - M.unl) }, { l: 'On items with work measured', v: M.linked.filter(w => w.done > 0).reduce((x, w) => x + w.v, 0), t: KES(M.linked.filter(w => w.done > 0).reduce((x, w) => x + w.v, 0)), c: '#16a34a' }])}</div>
<div class="box"><h3>Delivered, used and left (by category)</h3>${(() => { const c = {}; M.ML.forEach(m => { const k = MC.label(m.c); const o = c[k] = c[k] || { u: 0, s: 0 }; o.u += m.uv; o.s += Math.max(0, m.dv - m.uv); }); const ks = Object.keys(c).sort((x, y) => (c[y].u + c[y].s) - (c[x].u + c[x].s)).slice(0, 8); return UI.vbars(ks.map(k => k.slice(0, 10)), [{ name: 'Used', color: 'var(--acc,#d97706)', values: ks.map(k => c[k].u) }, { name: 'Left', color: '#374151', values: ks.map(k => c[k].s) }], { stacked: true }); })()}</div></div>
<div class="box"><h3>Top 8 materials: share used</h3>${UI.hbars(M.ML.filter(m => m.dq > 0).slice(0, 8).map(m => ({ l: m.n, sub: `${qn(m.uq)} of ${qn(m.dq)} ${m.u || ''}`, v: Math.min(100, pct(m.uq, m.dq)), max: 100, t: pct(m.uq, m.dq) + '%', c: m.uq > m.dq ? '#dc2626' : undefined })))}</div>`;
  else if (v === 'mat') body = `<div class="box scroll" style="padding:0"><table class="mtab"><thead><tr><th>Material</th><th class="n">Delivered</th><th class="n">Used</th><th class="n">Left</th><th style="min-width:110px">Used</th><th class="n">Value used</th></tr></thead><tbody>${M.ML.map(m => { const left = m.dq - m.uq, o = st.open === m.id; return `<tr data-mo="${m.id}" style="cursor:pointer"><td><b>${esc(m.n)}</b><br><small class="sub">${esc(MC.label(m.c))}</small></td><td class="n">${qn(m.dq)} ${esc(m.u || '')}</td><td class="n">${qn(m.uq)}</td><td class="n ${left < 0 ? 'bad' : ''}">${qn(left)}</td><td>${UI.pbar(m.dq ? Math.min(100, m.uq / m.dq * 100) : 0, left < 0 ? '#dc2626' : '')}</td><td class="n">${KES(m.uv)}</td></tr>` +
    (o ? `<tr class="sub2"><td colspan="6"><b>Delivered by</b><br>${m.D.map(d => `${D(d.received_date)} · ${esc(d.supplier_name)}${d.delivered_by ? ' · by ' + esc(d.delivered_by) : ''}${d.delivery_note_no ? ' · DN ' + esc(d.delivery_note_no) : ''} · <b>${qn(+d.qty)}</b>`).join('<br>') || '-'}<br><br><b>Used for</b><br>${Object.entries(m.W).map(([k, q]) => { const w = M.WL.find(x => x.k === k); return `${esc(w ? w.label : k)} · <b>${qn(q)}</b>${w && w.done != null ? ` <span class="sub">(work measured ${qn(w.done)} ${esc(w.unit || '')} of ${qn(w.plan)})</span>` : ''}`; }).join('<br>') || '<span class="sub">Not used yet</span>'}</td></tr>` : ''); }).join('')}</tbody></table></div><p class="sub">Tap a material to see who delivered it and what it was used for.</p>`;
  else if (v === 'work') body = `<div class="box"><h3>Work actually done, from the materials issued</h3><p class="sub">For each work the system adds up the materials issued to it and compares them with the quantity measured in Money > Measurements.</p></div>
<div class="box scroll" style="padding:0"><table class="mtab"><thead><tr><th>Work (BOQ item)</th><th class="n">Materials issued</th><th class="n">Planned</th><th class="n">Measured</th><th class="n">% done</th><th class="n">Material cost per unit</th><th class="n">BOQ rate</th><th>Check</th></tr></thead><tbody>${M.WL.map(w => `<tr data-wo="${esc(w.k)}" style="cursor:pointer"><td><b>${esc(w.label)}</b>${w.by.size ? `<br><small class="sub">by ${esc([...w.by].join(', '))}</small>` : ''}</td><td class="n">${KES(w.v)}</td><td class="n">${w.plan != null ? qn(w.plan) + ' ' + esc(w.unit || '') : '-'}</td><td class="n">${w.done != null ? qn(w.done) : '-'}</td><td class="n">${w.pct != null ? w.pct + '%' : '-'}</td><td class="n">${w.cpu != null ? KES(w.cpu) : '-'}</td><td class="n">${w.rate ? KES(w.rate) : '-'}</td><td>${UI.chip(w.flag[0], w.flag[1])}</td></tr>` +
    (st.open === w.k ? `<tr class="sub2"><td colspan="8">${Object.values(w.M).map(m => `${esc(m.n)}: <b>${qn(m.q)}</b> ${esc(m.u || '')} (${KES(m.v)})${w.done > 0 ? ` · ${qn(m.q / w.done)} per ${esc(w.unit || 'unit')} of work` : ''}`).join('<br>')}</td></tr>` : '')).join('') || '<tr><td colspan="8" class="sub">No usage recorded yet.</td></tr>'}</tbody></table></div>
${M.measuredNoMat.length ? `<div class="box"><h3>Work measured but no materials recorded</h3><p class="sub">Either the materials were not logged, or they were supplied another way.</p>${M.measuredNoMat.slice(0, 15).map(b => `<div class="qa"><div class="t"><b>${esc(boqLabel(b))}</b></div><span>${qn(+b.done_qty)} ${esc(b.unit || '')} measured</span></div>`).join('')}</div>` : ''}`;
  else body = `<div class="box"><h3>Value delivered by supplier</h3>${UI.hbars(Object.values(M.who.reduce((o, w) => { (o[w.sup] = o[w.sup] || { l: w.sup, v: 0 }).v += w.v; return o; }, {})).sort((x, y) => y.v - x.v).slice(0, 10).map(x => ({ ...x, t: KES(x.v) })))}</div>
<div class="box scroll" style="padding:0"><table class="mtab"><thead><tr><th>Supplier</th><th>Delivered by</th><th class="n">Deliveries</th><th class="n">Items</th><th class="n">Value</th><th>First</th><th>Last</th></tr></thead><tbody>${M.who.map(w => `<tr><td>${esc(w.sup)}</td><td>${esc(w.by || '-')}</td><td class="n">${w.n}</td><td class="n">${w.items.size}</td><td class="n">${KES(w.v)}</td><td>${D(w.first)}</td><td>${D(w.last)}</td></tr>`).join('')}</tbody></table></div>`;
  el.innerHTML = kp([['Delivered', KES(M.dv)], ['Used', KES(M.uv) + ' (' + pct(M.uv, M.dv) + '%)'], ['Should be on site', KES(M.stockV)], ['Not linked to work', KES(M.unl)], ['Used more than delivered', M.neg.length]]) +
    `<div class="box"><div class="seg">${sec.map(([k, l]) => `<button data-v="${k}" class="${v === k ? 'on' : ''}">${l}</button>`).join('')}</div><div class="row"><div><label>From</label><input type="date" id="rc_a" value="${st.from}"></div><div><label>To</label><input type="date" id="rc_b" value="${st.to}"></div><div><label>&nbsp;</label><button class="mini" id="rc_p">Print / PDF</button> <button class="mini" id="rc_x">Excel (CSV)</button></div></div></div>` + body;
  el.onclick = e => { const t = e.target, d = t.dataset, tr = t.closest('tr');
    if (d.v) { st.v = d.v; st.open = ''; return recDraw(el); }
    if (t.id === 'rc_p') return UI.printDoc('Delivery to work report', `<h3>Materials: delivered, used and left</h3>` + tableHTML(['Material', 'Unit', 'Delivered', 'Used', 'Left', 'Value used'], M.ML.map(m => [m.n, m.u || '', qn(m.dq), qn(m.uq), qn(m.dq - m.uq), num0(m.uv)])) +
      `<h3>Work actually done</h3>` + tableHTML(['Work', 'Materials issued', 'Planned', 'Measured', '% done', 'Cost per unit', 'BOQ rate', 'Check'], M.WL.map(w => [w.label, num0(w.v), w.plan != null ? qn(w.plan) + ' ' + (w.unit || '') : '-', w.done != null ? qn(w.done) : '-', w.pct != null ? w.pct + '%' : '-', w.cpu != null ? num0(w.cpu) : '-', w.rate ? num0(w.rate) : '-', w.flag[0]])) +
      `<h3>Who delivered</h3>` + tableHTML(['Supplier', 'Delivered by', 'Deliveries', 'Items', 'Value'], M.who.map(w => [w.sup, w.by || '-', w.n, w.items.size, num0(w.v)])), { sub: 'Materials delivered, what they were used for and the work done', summary: sm, period: st.from || st.to ? (st.from ? D(st.from) : 'start') + ' to ' + (st.to ? D(st.to) : 'today') : 'Project to date', sign: true });
    if (t.id === 'rc_x') return exportCSV('Delivery to work', ['Material', 'Unit', 'Delivered', 'Used', 'Left', 'Value used'], M.ML.map(m => [m.n, m.u || '', m.dq, m.uq, m.dq - m.uq, Math.round(m.uv)]));
    if (tr && tr.dataset.mo) { st.open = st.open === tr.dataset.mo ? '' : tr.dataset.mo; return recDraw(el); }
    if (tr && tr.dataset.wo) { st.open = st.open === tr.dataset.wo ? '' : tr.dataset.wo; return recDraw(el); } };
  el.onchange = e => { if (e.target.id === 'rc_a') st.from = e.target.value; else if (e.target.id === 'rc_b') st.to = e.target.value; else return; recDraw(el); };
}
