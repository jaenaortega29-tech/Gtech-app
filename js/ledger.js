// Ledger sheet: fill a list of 100+ items like a spreadsheet. Paste from Excel, import a file, type, or all three.
// The list saves itself as a draft while you work (also on another phone), shows a live tally, and saves as one batch.
// Material tally: what came in, who delivered it, what it was used for, and what is left, worked out automatically.

const LG = {
  norm: s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(),
  num: v => { if (v == null || v === '') return null; const n = parseFloat(String(v).replace(/[, ]|^kes|^ksh/gi, '')); return isNaN(n) ? null : n; },
  date: v => { v = String(v || '').trim(); let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/); if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; } return ''; },
  lev(a, b) { const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let p = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; },
  rows: n => Array.from({ length: n }, () => LG.blank()),
  blank: () => ({ item: '', q: '', u: '', p: '', t: '', sup: '', by: '', dn: '', d: '', work: '', boq: '', note: '', pSet: false }),
  isBlank: r => !r.item && !r.q && !r.p && !r.t,
  // all rows of a query, past the 1000-row limit
  async all(build) { let out = [], from = 0; for (;;) { const { data, error } = await build().range(from, from + 999); if (error) throw error; out = out.concat(data || []); if (!data || data.length < 1000) break; from += 1000; } return out; }
};

const LCOL = {
  in: [['item', 'Item', 190], ['q', 'Qty', 70], ['u', 'Unit', 52], ['cat', 'Category', 190], ['p', 'Unit price', 90], ['t', 'Total', 100], ['sup', 'Supplier', 120], ['by', 'Delivered by', 110], ['dn', 'Delivery note', 90], ['d', 'Date', 128]],
  out: [['item', 'Item', 190], ['q', 'Qty', 70], ['u', 'Unit', 52], ['work', 'Used for (work)', 170], ['boq', 'BOQ item', 150], ['by', 'Used by', 100], ['v', 'Value', 100], ['d', 'Date', 128]]
};
const LEDIT = { in: ['item', 'q', 'p', 't', 'sup', 'by', 'dn', 'd'], out: ['item', 'q', 'work', 'boq', 'by', 'd'] };
const LHEAD = { item: /item|material|description|product|name/, q: /^q|qty|quantity|no\.?$|nos|number/, p: /price|rate|cost per|unit cost/, t: /total|amount|value|sum/, sup: /supplier|vendor|from|source/, by: /deliver|driver|brought|carried|used by|by$/, dn: /note|dn|delivery no|ticket|ref/, d: /date|day/, u: /unit|uom/, work: /work|used for|purpose|location|activity/ };

function lgParseTable(arr, cat) {
  arr = arr.filter(r => r.some(c => String(c ?? '').trim() !== '')); if (!arr.length) return [];
  let map = null, start = 0; const first = arr[0].map(c => String(c ?? '').toLowerCase().trim());
  const hits = first.map(c => Object.entries(LHEAD).find(([, re]) => c && re.test(c) && LG.num(c) == null)).map(h => h && h[0]);
  if (hits.filter(Boolean).length >= 2 && first.filter(c => LG.num(c) != null).length === 0) { map = hits; start = 1; }
  const out = [];
  arr.slice(start).forEach(cells => {
    const r = LG.blank(); cells = cells.map(c => String(c ?? '').trim());
    if (map) cells.forEach((c, i) => { const k = map[i]; if (!k || c === '') return; if (['q', 'p', 't'].includes(k)) r[k] = LG.num(c) ?? ''; else if (k === 'd') r.d = LG.date(c); else r[k] = c; });
    else { const texts = cells.filter(c => c !== '' && LG.num(c) == null && !LG.date(c)), nums = cells.filter(c => c !== '' && LG.num(c) != null && !LG.date(c)), d = cells.find(c => LG.date(c));
      if (texts.length >= 1 && nums.length === 0 && cells.length === 1) { const m = texts[0].match(/^(\d[\d.,]*)\s*(?:x|×)?\s+(.+?)(?:\s*(?:@|at)\s*(\d[\d.,]*))?$/i); if (m) { r.q = LG.num(m[1]); r.item = m[2]; r.p = LG.num(m[3]) ?? ''; } else r.item = texts[0]; }
      else { r.item = texts[0] || ''; r.q = LG.num(nums[0]) ?? ''; r.p = LG.num(nums[1]) ?? ''; if (nums[2] != null && r.p === '') r.t = LG.num(nums[2]); if (texts[1]) r.sup = texts[1]; if (d) r.d = LG.date(d); } }
    if (r.p !== '' || r.t !== '') r.pSet = true; if (r.item || r.q) out.push(r);
  });
  return out;
}
function lgParseText(text) {
  text = String(text || '').replace(/\r/g, '').trim(); if (!text) return [];
  const lines = text.split('\n').filter(l => l.trim()), tab = lines.some(l => l.includes('\t'));
  if (tab) return lgParseTable(lines.map(l => l.split('\t')));
  if (lines.filter(l => /[,;]/.test(l)).length >= lines.length * .8) return lgParseTable(lines.map(l => l.split(/[;,](?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.replace(/^"|"$/g, ''))));
  return lgParseTable(lines.map(l => [l]));
}
const lgSheetLib = () => window.XLSX ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load the Excel reader. Check your connection, or save the file as CSV.')); document.head.appendChild(s); });

async function ledgerSheetTab(el) {
  const canNew = ['contractor', 'site_manager'].includes(P.role), key = 'csmis_ledger_' + SITE;
  const [ma, su, st, bq, wk, bt] = await Promise.all([db.from('materials').select('*').order('name'), db.from('suppliers').select('id,name').order('name'),
    db.from('v_material_tally').select('material_id,received,received_value,in_stock').eq('site_id', SITE),
    MGMT.includes(P.role) ? db.from('boq_items').select('id,item_no,description,section,kind').eq('site_id', SITE).order('created_at') : Promise.resolve({ data: [] }),
    db.from('v_usage_full').select('work_label').eq('site_id', SITE).limit(600), db.from('ledger_batches').select('*').eq('site_id', SITE).order('created_at', { ascending: false }).limit(8)]);
  const M = ma.data || [], SUP = su.data || [], BOQ = bq.data || [], STOCK = Object.fromEntries((st.data || []).map(x => [x.material_id, x])), WORKS = [...new Set((wk.data || []).map(x => x.work_label).filter(x => x && x !== 'Work not stated'))];
  const S = { mode: 'in', rows: LG.rows(30), hdr: { d: today(), sup: '', by: '', vehicle: '', dn: '', work: '', boq: '' }, name: 'My list', batch: crypto.randomUUID(), saved: '', cls: {} };
  const find = q => { q = LG.norm(q); if (!q) return null; return M.find(m => LG.norm(m.name) === q) || M.find(m => LG.norm(m.name).includes(q)) || M.find(m => q.split(' ').every(w => LG.norm(m.name).includes(w))) || null; };
  const closest = q => { q = LG.norm(q); let b = null, bs = .55; M.forEach(m => { const n = LG.norm(m.name), s = 1 - LG.lev(q, n) / Math.max(q.length, n.length, 1), tk = q.split(' ').filter(w => w.length > 2 && n.includes(w)).length / Math.max(1, q.split(' ').length) * .9, sc = Math.max(s, tk); if (sc > bs) { bs = sc; b = m; } }); return b; };
  const getCls = n => { n = String(n || '').trim(); if (!S.cls[n]) { const k = MC.classify(n); S.cls[n] = { c: k.c, s: k.s, u: k.u, conf: k.conf, edited: false }; } return S.cls[n]; };
  const catCell = r => { if (!r.item) return ''; if (r.m) { const m = r.m, k = m.category === 'other' && !m.subcategory ? MC.classify(m.name) : null;
      return k && k.c !== 'other' ? `<i>${esc(MC.label(k.c))} › ${esc(k.s)}</i>` : esc(MC.label(m.category)) + (m.subcategory ? ' › ' + esc(m.subcategory) : ''); }
    const k = getCls(r.item); return `<i>${esc(MC.label(k.c))} › ${esc(k.s)}</i>` + (k.conf < 1 && !k.edited ? ' <span class="warn">check</span>' : ''); };
  const cols = () => LCOL[S.mode].filter(c => c[0] !== 'boq' || BOQ.length), avg = m => { const s = STOCK[m.id]; return s && +s.received > 0 ? +s.received_value / +s.received : +m.default_price || 0; };

  el.innerHTML = `<div class="box"><div class="seg" id="lmode"><button data-m="in" class="on">📥 Delivered / bought</button><button data-m="out">🔧 Used on site</button></div>
<div class="row" id="lhdr"></div>
<p class="sub" style="margin:6px 0 0">Fill the table like a spreadsheet: <b>Enter</b> moves down, <b>Ctrl+D</b> copies the cell above, and you can <b>paste many rows straight from Excel</b>. Your list saves itself as a draft, so you can stop and carry on later, even on another phone.</p></div>
<div class="box" id="lbar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="pill" id="lstat">Draft</span><select id="ldr" style="width:auto;margin:0"></select><button class="mini" id="lnew">New list</button><button class="mini" id="ldel">Delete draft</button>
<button class="mini" id="l25">+25 rows</button><button class="mini" id="l100">+100 rows</button><label class="mini" style="cursor:pointer;display:inline-block;background:#374151;color:#fff;border-radius:8px;padding:6px 12px;margin:0">📂 Import Excel / CSV<input type="file" id="lfile" accept=".csv,.xlsx,.xls,.txt" hidden></label></div>
<details class="box"><summary><b>Paste a list instead</b></summary><p class="sub">Paste from Excel, WhatsApp or a notebook. A header row (Item, Qty, Price, Supplier...) is understood. Plain lines work too: <i>4 ballast @ 30000</i></p><textarea id="lpaste" rows="5" style="width:100%"></textarea><button class="mini" id="lpadd">Add to the list</button></details>
<div class="swrap" id="lwrap"><table class="sheet"><thead id="lth"></thead><tbody id="ltb"></tbody></table></div>
<div class="sticky" id="lsum"></div>
<datalist id="lditems">${M.map(m => `<option value="${esc(m.name)}">`).join('')}</datalist><datalist id="ldsup">${SUP.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist><datalist id="ldwork">${[...WORKS, ...BOQ.map(b => b.description)].map(w => `<option value="${esc(w)}">`).join('')}</datalist>
<div id="lnewbox"></div><div id="ltally"></div><div class="err" id="lerr"></div><div style="margin:10px 0"><button id="lsave">Save the whole list</button></div>
<div class="box scroll"><h3>Recent lists saved</h3><table><tr><th>When</th><th>Type</th><th>Rows</th><th>Value</th><th></th></tr>${(bt.data || []).map(b => `<tr><td>${new Date(b.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td>${b.mode === 'in' ? 'Delivered' : 'Used'}</td><td>${b.rows_count}</td><td>${Math.round(b.total_value).toLocaleString()}</td><td>${MGMT.includes(P.role) || b.created_by === P.id ? `<button class="mini" data-undo="${b.id}">Undo list</button>` : ''}</td></tr>`).join('') || '<tr><td colspan=5>Nothing yet.</td></tr>'}</table></div>`;
  const err = m => $('lerr').innerHTML = m;

  // ----- header (defaults that apply to every row left empty) -----
  const hdr = () => { const h = S.hdr, inn = S.mode === 'in';
    $('lhdr').innerHTML = `<div><label>Date for rows with no date</label><input type="date" data-h="d" value="${h.d}"></div>` + (inn ? `<div><label>Supplier (all rows)</label><input data-h="sup" list="ldsup" value="${esc(h.sup)}" placeholder="optional"></div>
<div><label>Delivered by (driver / person)</label><input data-h="by" value="${esc(h.by)}" placeholder="optional"></div><div><label>Vehicle no.</label><input data-h="vehicle" value="${esc(h.vehicle)}" placeholder="KAA 123A"></div><div><label>Delivery note no.</label><input data-h="dn" value="${esc(h.dn)}"></div>`
      : `<div><label>Used for (work, all rows)</label><input data-h="work" list="ldwork" value="${esc(h.work)}" placeholder="e.g. Column casting, Block B"></div>${BOQ.length ? `<div><label>BOQ item (all rows)</label><select data-h="boq"><option value="">None</option>${BOQ.map(b => `<option value="${b.id}" ${b.id === h.boq ? 'selected' : ''}>${esc([b.item_no, b.description].filter(Boolean).join(' '))}</option>`).join('')}</select></div>` : ''}<div><label>Used by (all rows)</label><input data-h="by" value="${esc(h.by)}" placeholder="optional"></div>`); };
  const thead = () => $('lth').innerHTML = `<tr><th>#</th>${cols().map(c => `<th style="min-width:${c[2]}px">${c[1]}</th>`).join('')}<th></th></tr>`;

  // ----- rows -----
  const ctl = (r, k, i) => { const dflt = { sup: S.hdr.sup, by: S.hdr.by, dn: S.hdr.dn, work: S.hdr.work, d: S.hdr.d }[k] || '';
    if (k === 'cat') return `<td class="calc" data-c="cat">${catCell(r)}</td>`;
    if (k === 'u') return `<td class="calc" data-c="u">${r.m ? esc(r.m.unit) : r.item ? '<span class="warn">new</span>' : ''}</td>`;
    if (k === 'v') return `<td class="calc" data-c="v">${r.val ? Math.round(r.val).toLocaleString() : ''}</td>`;
    if (k === 'boq') return `<td><select data-k="boq"><option value="">${S.hdr.boq ? 'as above' : '-'}</option>${BOQ.map(b => `<option value="${b.id}" ${b.id === r.boq ? 'selected' : ''}>${esc([b.item_no, b.description].filter(Boolean).join(' '))}</option>`).join('')}</select></td>`;
    const list = { item: 'lditems', sup: 'ldsup', work: 'ldwork' }[k], num = ['q', 'p', 't'].includes(k);
    return `<td><input data-k="${k}" ${list ? `list="${list}"` : ''} ${num ? 'type="number" step="any" inputmode="decimal"' : k === 'd' ? 'type="date"' : ''} value="${esc(r[k])}" placeholder="${esc(dflt)}"></td>`; };
  const rowH = (r, i) => `<tr data-i="${i}" class="${r.cls || ''}"><td class="rn">${i + 1}</td>${cols().map(c => ctl(r, c[0], i)).join('')}<td style="white-space:nowrap;padding:0 4px"><button class="mini" data-dup="${i}" title="Copy row">⧉</button> <button class="mini" data-x="${i}" title="Remove row">✕</button></td></tr>`;
  const draw = () => { thead(); $('ltb').innerHTML = S.rows.map(rowH).join(''); };
  const price = r => { const p = LG.num(r.p); return p != null ? p : r.m ? +r.m.default_price : 0; };
  const resolve = r => { r.m = find(r.item); if (r.m && !r.pSet && S.mode === 'in') r.p = r.m.default_price; if (r.m && !r.pSet && S.mode === 'in' && r.q !== '') r.t = Math.round(r.q * r.p * 100) / 100; };
  const patch = i => { const r = S.rows[i], tr = $('ltb').children[i]; if (!tr) return; const set = (k, v) => { const inp = tr.querySelector(`[data-k="${k}"]`); if (inp && document.activeElement !== inp) inp.value = v ?? ''; };
    set('p', r.p); set('t', r.t); const u = tr.querySelector('[data-c="u"]'); if (u) u.innerHTML = r.m ? esc(r.m.unit) : r.item ? '<span class="warn">new</span>' : ''; const ct = tr.querySelector('[data-c="cat"]'); if (ct) ct.innerHTML = catCell(r); const v = tr.querySelector('[data-c="v"]'); if (v) v.textContent = r.val ? Math.round(r.val).toLocaleString() : ''; tr.className = r.cls || ''; };

  // ----- live tally -----
  let tt = null; const later = () => { clearTimeout(tt); tt = setTimeout(tally, 250); };
  function tally() {
    const inn = S.mode === 'in', fill = S.rows.filter(r => !LG.isBlank(r)), by = {}, grp = {}, seen = {}, miss = {}; let tot = 0, bad = 0, dup = 0, over = 0, mis = 0;
    S.rows.forEach(r => { r.cls = ''; r.val = 0; r.msg = ''; });
    fill.forEach(r => { const q = LG.num(r.q); r.m = r.m || find(r.item);
      if (!r.item || !(q > 0)) { r.cls = 'bad'; bad++; return; }
      r.val = q * (inn ? price(r) : (r.m ? avg(r.m) : 0)); tot += r.val;
      if (inn && LG.num(r.p) > 0 && LG.num(r.t) != null && Math.abs(q * LG.num(r.p) - LG.num(r.t)) > 1) mis++;
      const nm0 = r.m ? r.m.name : r.item.trim(), o = by[nm0] = by[nm0] || { q: 0, v: 0, n: 0, u: r.m ? r.m.unit : '' }; o.q += q; o.v += r.val; o.n++;
      const g = inn ? (r.sup || S.hdr.sup || 'Not stated') : (r.work || (r.boq && (BOQ.find(b => b.id === r.boq) || {}).description) || S.hdr.work || (S.hdr.boq && (BOQ.find(b => b.id === S.hdr.boq) || {}).description) || 'Work not stated'); grp[g] = (grp[g] || 0) + r.val;
      if (!r.m) { r.cls = 'warn2'; miss[r.item.trim()] = (miss[r.item.trim()] || 0) + 1; }
      const k = [LG.norm(r.item), q, r.d || S.hdr.d, r.sup || S.hdr.sup, r.work || S.hdr.work].join('|'); if (seen[k]) { r.cls = 'warn2'; dup++; } seen[k] = 1; });
    if (!inn) Object.entries(by).forEach(([n, o]) => { const m = M.find(x => x.name === n), s = m && STOCK[m.id]; if (s && o.q > +s.in_stock) { over++; o.over = o.q - +s.in_stock; } });
    S.rows.forEach((r, i) => patch(i));
    const issues = bad + dup + Object.keys(miss).length + over + mis;
    $('lsum').innerHTML = `<span><b>${fill.length}</b> rows</span><span>${inn ? 'Total' : 'Value used (average price paid)'}: <b>${Math.round(tot).toLocaleString()}</b> KES</span><span>${Object.keys(by).length} different items</span>${issues ? `<span class="warn">⚠ ${bad ? bad + ' incomplete · ' : ''}${Object.keys(miss).length ? Object.keys(miss).length + ' new items · ' : ''}${dup ? dup + ' possible duplicates · ' : ''}${mis ? mis + ' where price × qty differs from the total · ' : ''}${over ? over + ' used more than in stock' : ''}</span>` : fill.length ? '<span class="ok">✓ Looks good</span>' : ''}`;
    const items = Object.entries(by).sort((a, b) => b[1].v - a[1].v), gr = Object.entries(grp).sort((a, b) => b[1] - a[1]);
    $('ltally').innerHTML = fill.length ? `<div class="box"><h3>Tally of this list</h3><div class="row2"><div><b>${inn ? 'By item' : 'By item used'}</b><div class="scroll" style="max-height:320px;overflow:auto"><table><tr><th>Item</th><th>Qty</th><th>${inn ? 'Value' : 'Value'}</th><th>Lines</th>${inn ? '' : '<th>Stock</th>'}</tr>${items.map(([n, o]) => { const m = M.find(x => x.name === n), s = m && STOCK[m.id]; return `<tr><td>${esc(n)}</td><td>${Math.round(o.q * 100) / 100} ${esc(o.u)}</td><td>${Math.round(o.v).toLocaleString()}</td><td>${o.n}</td>${inn ? '' : `<td class="${o.over ? 'warn' : ''}">${s ? (Math.round((+s.in_stock - o.q) * 100) / 100) + ' left' : '-'}${o.over ? ' ⚠' : ''}</td>`}</tr>`; }).join('')}<tr class="tot"><th>Total</th><th></th><th>${Math.round(tot).toLocaleString()}</th><th>${fill.length}</th>${inn ? '' : '<th></th>'}</tr></table></div></div>
<div><b>${inn ? 'By supplier' : 'By work'}</b>${UI.hbars(gr.slice(0, 8).map(([l, v]) => ({ l, v })))}<b>Biggest items</b>${UI.hbars(items.slice(0, 6).map(([l, o]) => ({ l, v: o.v })))}</div></div></div>` : '';
    const nb = Object.entries(miss);
    const catOpt = c => MC.keys.map(k => `<option value="${k}" ${k === c ? 'selected' : ''}>${esc(MC.label(k))}</option>`).join(''), subOpt = (c, v) => [...new Set([...MC.subsOf(c), v])].map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
    $('lnewbox').innerHTML = nb.length ? `<details class="box" open><summary><b>${nb.length} new item${nb.length > 1 ? 's' : ''}: check category, subcategory and unit</b> <span class="sub">${canNew ? '(sorted by the built-in rules. Change anything that is wrong. Items marked check are guesses.)' : '(ask the site manager to add them, or fix the spelling)'}</span></summary><div class="scroll"><table>${nb.map(([n, c]) => { const s = closest(n), k = getCls(n);
      return `<tr><td>${esc(n)} <small class="sub">× ${c}</small>${k.conf < 1 && !k.edited ? ' <span class="warn">check</span>' : ''}</td>${canNew ? `<td><select data-ncat="${esc(n)}">${catOpt(k.c)}</select></td><td><select data-nsub="${esc(n)}">${subOpt(k.c, k.s)}</select></td><td><input data-nunit="${esc(n)}" value="${esc(k.u || '')}" style="width:70px" list="ldunits"></td>` : ''}<td>${s ? `<button class="mini" data-fix="${esc(n)}" data-to="${esc(s.name)}">Use "${esc(s.name)}"</button>` : '<span class="sub">no close match</span>'}</td></tr>`; }).join('')}</table></div><datalist id="ldunits">${['bag', 'trip', 'tonne', 'piece', 'length', 'roll', 'sheet', 'kg', 'litre', 'm', 'm2', 'm3', 'box', 'bundle', 'pair', 'set'].map(u => `<option>${u}</option>`).join('')}</datalist></details>` : '';
    autosave();
  }

  // ----- drafts: saved as you type -----
  let at = null; const autosave = () => { S.saved = 'Saving...'; stat(); clearTimeout(at); at = setTimeout(saveDraft, 1500); };
  const stat = () => $('lstat').textContent = S.saved || 'Draft';
  const snapshot = () => ({ site_id: SITE, user_id: P.id, name: S.name, mode: S.mode, meta: { ...S.hdr, batch: S.batch, cls: S.cls }, rows: S.rows.filter(r => !LG.isBlank(r)).map(({ m, cls, val, msg, ...r }) => r), updated_at: new Date().toISOString() });
  async function saveDraft() { const d = snapshot(); try { localStorage.setItem(key + '_' + S.name, JSON.stringify(d)); } catch (e) {}
    if (!d.rows.length) { S.saved = ''; stat(); return; }
    try { const { error } = await db.from('ledger_drafts').upsert(d, { onConflict: 'site_id,user_id,name' }); S.saved = error ? 'Saved on this phone only' : 'Draft saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { S.saved = 'Saved on this phone only'; } stat(); }
  async function drafts() { let L = []; try { const { data } = await db.from('ledger_drafts').select('*').eq('site_id', SITE).eq('user_id', P.id).order('updated_at', { ascending: false }); L = data || []; } catch (e) {}
    Object.keys(localStorage).filter(k => k.startsWith(key + '_')).forEach(k => { try { const d = JSON.parse(localStorage.getItem(k)); if (d && d.rows && d.rows.length && !L.find(x => x.name === d.name)) L.push(d); } catch (e) {} }); return L; }
  const load = d => { S.name = d.name; S.mode = d.mode || 'in'; Object.assign(S.hdr, { d: today(), sup: '', by: '', vehicle: '', dn: '', work: '', boq: '' }, d.meta || {}); S.batch = (d.meta && d.meta.batch) || crypto.randomUUID(); S.cls = (d.meta && d.meta.cls) || {};
    S.rows = (d.rows || []).map(r => ({ ...LG.blank(), ...r })); S.rows.forEach(resolve); while (S.rows.length < 20) S.rows.push(LG.blank());
    document.querySelectorAll('#lmode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.mode)); hdr(); draw(); tally(); };
  const dlist = async () => { const L = await drafts(); $('ldr').innerHTML = `<option value="">Saved lists (${L.length})</option>` + L.map(d => `<option value="${esc(d.name)}">${esc(d.name)} · ${d.rows.length} rows · ${d.mode === 'in' ? 'delivered' : 'used'}</option>`).join(''); el._drafts = L; return L; };

  // ----- events -----
  const rowsNeeded = n => { while (S.rows.length < n) S.rows.push(LG.blank()); };
  $('lmode').onclick = e => { const m = e.target.dataset.m; if (!m || m === S.mode) return; S.mode = m; document.querySelectorAll('#lmode button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); hdr(); S.rows.forEach(resolve); draw(); tally(); };
  $('lhdr').oninput = $('lhdr').onchange = e => { const k = e.target.dataset.h; if (!k) return; S.hdr[k] = e.target.value; if (k !== 'vehicle') document.querySelectorAll(`#ltb [data-k="${k}"]`).forEach(i => i.placeholder = k === 'boq' ? '' : e.target.value); later(); };
  $('ltb').oninput = $('ltb').onchange = e => { const t = e.target, k = t.dataset.k; if (!k) return; const i = +t.closest('tr').dataset.i, r = S.rows[i]; r[k] = ['q', 'p', 't'].includes(k) ? (t.value === '' ? '' : +t.value) : t.value;
    if (k === 'item') resolve(r); else if (k === 'q') { if (S.mode === 'in' && r.p !== '' && r.p != null) r.t = Math.round(r.q * r.p * 100) / 100; else resolve(r); }
    else if (k === 'p') { r.pSet = true; if (r.q !== '') r.t = Math.round(r.q * r.p * 100) / 100; } else if (k === 't') { r.pSet = true; if (r.q > 0 && r.t !== '') r.p = Math.round(r.t / r.q * 100) / 100; }
    if (i >= S.rows.length - 3) { S.rows.push(LG.blank()); $('ltb').insertAdjacentHTML('beforeend', rowH(S.rows[S.rows.length - 1], S.rows.length - 1)); } later(); };
  $('ltb').onkeydown = e => { const t = e.target, k = t.dataset.k; if (!k) return; const tr = t.closest('tr'), i = +tr.dataset.i, goto = (j, kk) => { if (j < 0) return; rowsNeeded(j + 1); if (!$('ltb').children[j]) draw(); const n = $('ltb').children[j].querySelector(`[data-k="${kk}"]`); if (n) { n.focus(); if (n.select) n.select(); } };
    if (e.key === 'Enter') { e.preventDefault(); goto(i + 1, k); } else if (e.key === 'ArrowDown' && t.tagName === 'INPUT' && t.type !== 'number') { e.preventDefault(); goto(i + 1, k); } else if (e.key === 'ArrowUp' && t.tagName === 'INPUT' && t.type !== 'number') { e.preventDefault(); goto(i - 1, k); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && i > 0) { e.preventDefault(); const above = S.rows[i - 1][k]; t.value = above ?? ''; t.dispatchEvent(new Event('input', { bubbles: true })); } };
  $('ltb').onpaste = e => { const txt = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(txt.trim())) return; const t = e.target, k = t.dataset.k; if (!k) return; e.preventDefault();
    const i0 = +t.closest('tr').dataset.i, ed = LEDIT[S.mode].filter(x => cols().some(c => c[0] === x)), c0 = ed.indexOf(k); if (c0 < 0) return;
    const lines = txt.replace(/\r/g, '').split('\n').filter((l, j, a) => l !== '' || j < a.length - 1); rowsNeeded(i0 + lines.length + 3);
    lines.forEach((ln, a) => ln.split('\t').forEach((c, b) => { const kk = ed[c0 + b]; if (!kk) return; const r = S.rows[i0 + a]; c = c.trim(); if (['q', 'p', 't'].includes(kk)) { r[kk] = LG.num(c) ?? ''; if (kk !== 'q') r.pSet = true; } else if (kk === 'd') r.d = LG.date(c); else if (kk === 'boq') { const bb = BOQ.find(x => LG.norm(x.description) === LG.norm(c)); r.boq = bb ? bb.id : ''; } else r[kk] = c; }));
    S.rows.slice(i0, i0 + lines.length).forEach(r => { resolve(r); if (r.t !== '' && r.q > 0 && !(r.p > 0)) r.p = Math.round(r.t / r.q * 100) / 100; }); draw(); tally(); UI.toast(`Pasted ${lines.length} rows`); };
  $('ltb').onclick = e => { const x = e.target.dataset.x, d = e.target.dataset.dup;
    if (x != null) { S.rows.splice(+x, 1); if (S.rows.length < 10) rowsNeeded(10); draw(); tally(); }
    if (d != null) { const c = { ...S.rows[+d] }; S.rows.splice(+d + 1, 0, c); draw(); tally(); } };
  $('lnewbox').addEventListener('change', e => { const t = e.target, d = t.dataset, n = 'ncat' in d ? d.ncat : 'nsub' in d ? d.nsub : 'nunit' in d ? d.nunit : null; if (n == null) return; const k = getCls(n);
    if ('ncat' in d) { k.c = t.value; k.s = MC.subsOf(t.value)[0]; } else if ('nsub' in d) k.s = t.value; else k.u = t.value.trim() || 'piece'; k.edited = true; tally(); });
  el.addEventListener('click', e => { const f = e.target.dataset.fix; if (f) { S.rows.forEach(r => { if (r.item.trim() === f) { r.item = e.target.dataset.to; r.pSet = r.pSet; resolve(r); } }); draw(); tally(); } });
  $('l25').onclick = () => { rowsNeeded(S.rows.length + 25); draw(); }; $('l100').onclick = () => { rowsNeeded(S.rows.length + 100); draw(); };
  const addParsed = L => { if (!L.length) return err('Nothing could be read from that. Use columns like Item, Qty, Price or lines like: 4 ballast @ 30000'); let at0 = S.rows.findIndex(r => LG.isBlank(r)); if (at0 < 0) at0 = S.rows.length; S.rows.splice(at0, 0, ...L); L.forEach(resolve); while (S.rows.length < at0 + L.length + 10) S.rows.push(LG.blank()); draw(); tally(); err(`<span class="ok">Added ${L.length} rows.</span>`); };
  $('lpadd').onclick = () => { addParsed(lgParseText($('lpaste').value)); $('lpaste').value = ''; };
  $('lfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; err('Reading the file...'); try { let L;
    if (/\.xlsx?$/i.test(f.name)) { await lgSheetLib(); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: false }), sh = wb.Sheets[wb.SheetNames[0]]; L = lgParseTable(XLSX.utils.sheet_to_json(sh, { header: 1, raw: false, defval: '' })); }
    else L = lgParseText(await f.text()); addParsed(L); } catch (x) { err(esc(x.message)); } e.target.value = ''; };
  $('lnew').onclick = async () => { if (S.rows.some(r => !LG.isBlank(r)) && !confirm('Start a new list? The current one stays saved as a draft.')) return; await saveDraft(); const n = prompt('Name for the new list', 'List ' + new Date().toLocaleDateString([], { day: 'numeric', month: 'short' })); if (n === null) return; S.name = n.trim() || 'New list'; S.rows = LG.rows(30); S.batch = crypto.randomUUID(); draw(); tally(); await dlist(); };
  $('ldr').onchange = async () => { const d = (el._drafts || []).find(x => x.name === $('ldr').value); if (!d) return; await saveDraft(); load(d); };
  $('ldel').onclick = async () => { if (!confirm(`Delete the saved draft "${S.name}"?`)) return; localStorage.removeItem(key + '_' + S.name); try { await db.from('ledger_drafts').delete().eq('site_id', SITE).eq('user_id', P.id).eq('name', S.name); } catch (e) {} S.rows = LG.rows(30); draw(); tally(); S.saved = ''; stat(); await dlist(); };

  // ----- save the whole list in one go -----
  $('lsave').onclick = async () => { err(''); const inn = S.mode === 'in', fill = S.rows.filter(r => !LG.isBlank(r));
    if (!fill.length) return err('The list is empty.'); if (fill.some(r => !r.item || !(LG.num(r.q) > 0))) return err('Some rows are incomplete (red). Every row needs an item and a quantity.');
    const miss = [...new Set(fill.filter(r => !find(r.item)).map(r => r.item.trim()))], supNew = inn ? [...new Set(fill.map(r => (r.sup || S.hdr.sup || '').trim()).filter(s => s && !SUP.find(x => LG.norm(x.name) === LG.norm(s))))] : [];
    if ((miss.length || supNew.length) && !canNew) return err('These are not in the catalogue yet: ' + esc([...miss, ...supNew].join(', ')) + '. Fix the spelling or ask the site manager to add them.');
    const tot = fill.reduce((a, r) => a + (r.val || 0), 0);
    if (!confirm(`Save ${fill.length} rows (${inn ? 'delivered' : 'used on site'}), about KES ${Math.round(tot).toLocaleString()}?` + (miss.length ? `\n\nNew items to add (category):\n${miss.slice(0, 15).map(n => n + ' → ' + MC.label(getCls(n).c) + ' › ' + getCls(n).s).join('\n')}${miss.length > 15 ? '\n...' : ''}` + (miss.filter(n => getCls(n).conf < 1 && !getCls(n).edited).length ? `\n\n${miss.filter(n => getCls(n).conf < 1 && !getCls(n).edited).length} categories are guesses (marked check).` : '') : '') + (supNew.length ? `\n\nNew suppliers: ${supNew.join(', ')}` : ''))) return;
    const rows = fill.map(r => { const p = LG.num(r.p), m = find(r.item); return { date: r.d || S.hdr.d, item: m ? m.name : r.item.trim(), qty: LG.num(r.q), price: inn && p > 0 ? p : null, unit: r.u || (m ? m.unit : (getCls(r.item).u || '')), supplier: inn ? (r.sup || S.hdr.sup) : '', delivered_by: inn ? (r.by || S.hdr.by) : '', vehicle: inn ? S.hdr.vehicle : '', dn: inn ? (r.dn || S.hdr.dn) : '',
      work: inn ? '' : (r.work || S.hdr.work), boq_id: inn ? '' : (r.boq || S.hdr.boq || ''), used_by: inn ? '' : (r.by || S.hdr.by), note: r.note || '', category: m ? '' : getCls(r.item).c, subcategory: m ? '' : getCls(r.item).s }; });
    $('lsave').disabled = true; err('Saving...');
    const { data, error } = await db.rpc('save_ledger_batch', { p_site: SITE, p_mode: S.mode, p_rows: rows, p_batch: S.batch, p_note: S.name });
    $('lsave').disabled = false; if (error) return err(esc(/fetch|network/i.test(error.message) ? 'No connection. Your list is kept as a draft. Try again when you are online.' : error.message));
    localStorage.removeItem(key + '_' + S.name); try { await db.from('ledger_drafts').delete().eq('site_id', SITE).eq('user_id', P.id).eq('name', S.name); } catch (e) {}
    await ledgerSheetTab(el); $('lerr').innerHTML = `<span class="ok"><b>Saved ${data.rows} rows, KES ${Math.round(data.total).toLocaleString()}.</b>${data.new_items ? ` ${data.new_items} new item${data.new_items > 1 ? 's' : ''} added to the catalogue.` : ''} The material tally is updated. Made a mistake? Use "Undo list" below.</span>`; };
  el.addEventListener('click', async e => { const u = e.target.dataset.undo; if (!u || !confirm('Remove every row that came from this saved list?')) return; const { data, error } = await db.rpc('undo_ledger_batch', { p_batch: u }); if (error) return alert(error.message); await ledgerSheetTab(el); $('lerr').innerHTML = `<span class="ok">Removed ${data} rows.</span>`; });

  // ----- start: resume the latest draft if there is one -----
  hdr(); thead(); const L = await dlist();
  if (L.length) { load(L[0]); $('ldr').value = L[0].name; $('lerr').innerHTML = `<span class="ok">Resumed your saved list "${esc(L[0].name)}" (${L[0].rows.length} rows).</span>`; } else { draw(); tally(); }
}

// ================= Material tally =================
async function tallyTab(el, st) {
  st = st || el._ts || { v: 'cat', per: 'all', from: '', to: '', open: null, lines: true }; el._ts = st;
  const [rc, us, mt] = await Promise.all([LG.all(() => db.from('v_receipts_full').select('*').eq('site_id', SITE).order('received_date')), LG.all(() => db.from('v_usage_full').select('*').eq('site_id', SITE).order('used_on')), db.from('materials').select('id,category,subcategory')]);
  const MAT = Object.fromEntries((mt.data || []).map(m => [m.id, m])), canFix = MGMT.includes(P.role);
  const [a, b] = st.per === 'custom' ? [st.from, st.to] : st.per === 'week' ? [monday(), today()] : st.per === 'month' ? [today().slice(0, 8) + '01', today()] : ['', ''];
  const R = rc.filter(x => inR(x.received_date, a, b)), U = us.filter(x => inR(x.used_on, a, b)), q2 = n => Math.round(Number(n || 0) * 100) / 100;
  const mats = {}; const mk = (id, n, u, c) => mats[id] = mats[id] || { id, n, u, c, rq: 0, rv: 0, uq: 0, uv: 0, aq: 0, au: 0, R: [], U: [] };
  rc.forEach(x => { mk(x.material_id, x.material_name, x.unit, x.category).aq += +x.qty; }); us.forEach(x => { mk(x.material_id, x.material_name, x.unit, x.category).au += +x.qty_used; });
  R.forEach(x => { const o = mk(x.material_id, x.material_name, x.unit, x.category); o.rq += +x.qty; o.rv += +x.total_cost; o.R.push(x); }); U.forEach(x => { const o = mk(x.material_id, x.material_name, x.unit, x.category); o.uq += +x.qty_used; o.uv += +x.value_used; o.U.push(x); });
  const M = Object.values(mats).map(m => ({ ...m, left: m.aq - m.au })).filter(m => m.rq || m.uq || st.per === 'all').sort((x, y) => (y.rv + y.uv) - (x.rv + x.uv));
  const rv = sum(R, 'total_cost'), uv = sum(U, 'value_used'), stockV = M.reduce((s, m) => s + (m.left > 0 && m.aq ? m.left * (rc.filter(x => x.material_id === m.id).reduce((p, x) => p + +x.total_cost, 0) / m.aq) : 0), 0), neg = M.filter(m => m.left < -0.001);
  const grp = (arr, f, v) => { const o = {}; arr.forEach(x => { const k = f(x) || 'Not stated'; (o[k] = o[k] || []).push(x); }); return Object.entries(o).map(([k, a]) => ({ k, a, v: sum(a, v) })).sort((x, y) => y.v - x.v); };
  const sups = grp(R, x => x.supplier_name === 'Not stated' ? '' : x.supplier_name, 'total_cost'), drv = grp(R, x => x.delivered_by, 'total_cost'), wrk = grp(U, x => x.work_label === 'Work not stated' ? '' : x.work_label, 'value_used');
  // system-written notes
  const notes = [];
  neg.slice(0, 5).forEach(m => notes.push(`${m.n}: ${q2(-m.left)} ${m.u} used more than was delivered. A delivery may be missing from the ledger.`));
  M.filter(m => m.aq > 0 && m.left >= 0 && m.left <= m.aq * .1).slice(0, 4).forEach(m => notes.push(`${m.n} is running low: ${q2(m.left)} ${m.u} left of ${q2(m.aq)} delivered.`));
  if (sups.length > 1 && rv > 0 && sups[0].k !== 'Not stated' && sups[0].v / rv > .5) notes.push(`${sups[0].k} supplied ${Math.round(sups[0].v / rv * 100)}% of the material value in this period.`);
  const nodrv = R.filter(x => !x.delivered_by).length; if (nodrv && R.length) notes.push(`${nodrv} of ${R.length} deliveries have no "delivered by" recorded.`);
  const nowk = U.filter(x => x.work_label === 'Work not stated'); if (nowk.length) notes.push(`${nowk.length} usage lines (about ${KES(sum(nowk, 'value_used'))}) have no work stated, so they cannot be matched to a job.`);
  if (wrk.length && uv > 0 && wrk[0].k !== 'Not stated') notes.push(`Most material value went into "${wrk[0].k}" (${Math.round(wrk[0].v / uv * 100)}% of usage).`);

  const V = { cat: 'By category', mat: 'By material', sup: 'By supplier', drv: 'Delivered by', wrk: 'Used for (work)', day: 'Day by day' };
  const dl = (arr, cols, fn) => `<table>${'<tr>' + cols.map(c => `<th>${c}</th>`).join('') + '</tr>'}${arr.map(fn).join('') || `<tr><td colspan="${cols.length}">None.</td></tr>`}</table>`;
  let body = '';
  const G = MC.group(R, MAT);
  if (st.v === 'cat') body = ledgerCatBody(G, st, canFix);
  else if (st.v === 'mat') body = `<div class="box scroll"><h3>Materials: delivered, used and left</h3><table><tr><th>Material</th><th>Delivered</th><th>Used</th><th>Left now</th><th>Value delivered</th><th>Value used</th><th></th></tr>${M.map(m => {
    const open = st.open === m.id, chip = m.left < -0.001 ? UI.chip('Used > delivered', 'bad') : m.aq > 0 && m.left <= m.aq * .1 ? UI.chip(m.left <= 0 ? 'Finished' : 'Low', 'mid') : UI.chip('OK', 'ok');
    return `<tr data-m="${m.id}" style="cursor:pointer"><td><b>${esc(m.n)}</b><br><small class="sub">${nm(m.c)}</small></td><td>${q2(m.rq)} ${esc(m.u)}</td><td>${q2(m.uq)} ${esc(m.u)}</td><td class="${m.left < 0 ? 'warn' : ''}"><b>${q2(m.left)}</b> ${esc(m.u)}</td><td>${num0(m.rv)}</td><td>${num0(m.uv)}</td><td>${chip}</td></tr>` +
      (open ? `<tr><td colspan="7" style="background:#fafafa"><div class="row2"><div><b>Deliveries</b>${dl(m.R, ['Date', 'Qty', 'Supplier', 'Delivered by', 'Note', 'Cost'], x => `<tr><td>${D(x.received_date)}</td><td>${q2(x.qty)}</td><td>${esc(x.supplier_name)}</td><td>${esc(x.delivered_by || '-')}${x.vehicle_no ? ' · ' + esc(x.vehicle_no) : ''}</td><td>${esc(x.delivery_note_no || '')}</td><td>${num0(x.total_cost)}</td></tr>`)}</div>
<div><b>Where it was used</b>${dl(m.U, ['Date', 'Qty', 'Used for', 'By'], x => `<tr><td>${D(x.used_on)}</td><td>${q2(x.qty_used)}</td><td>${esc(x.work_label)}</td><td>${esc(x.used_by || '-')}</td></tr>`)}</div></div></td></tr>` : '');
  }).join('') || '<tr><td colspan=7>No materials recorded yet.</td></tr>'}<tr class="tot"><th>Total</th><th></th><th></th><th></th><th>${num0(rv)}</th><th>${num0(uv)}</th><th></th></tr></table><p class="sub">Tap a material to see every delivery (who brought it) and every use (which work). "Left now" counts everything ever delivered and used, whatever period is chosen.</p></div>
<div class="row2"><div class="box"><h3>Delivered vs used (top 8 by value)</h3>${UI.vbars(M.slice(0, 8).map(m => m.n.split(' ')[0]), [{ name: 'Delivered', color: '#374151', values: M.slice(0, 8).map(m => m.rv) }, { name: 'Used', color: 'var(--acc,#d97706)', values: M.slice(0, 8).map(m => m.uv) }])}</div>
<div class="box"><h3>How much of each delivery is left</h3>${UI.hbars(M.filter(m => m.aq > 0).slice(0, 10).map(m => ({ l: m.n, v: Math.max(0, m.left), max: m.aq, t: q2(m.left) + ' / ' + q2(m.aq), c: m.left < 0 ? '#dc2626' : m.left <= m.aq * .1 ? '#eab308' : '#16a34a' })))}</div></div>`;
  else if (st.v === 'sup') body = `<div class="row2"><div class="box scroll"><h3>Suppliers</h3>${dl(sups, ['Supplier', 'Deliveries', 'Materials', 'Value'], g => `<tr><td><b>${esc(g.k)}</b></td><td>${g.a.length}</td><td>${[...new Set(g.a.map(x => x.material_name))].slice(0, 4).map(esc).join(', ')}</td><td>${num0(g.v)}</td></tr>`)}</div><div class="box"><h3>Value by supplier</h3>${UI.hbars(sups.slice(0, 10).map(g => ({ l: g.k, v: g.v })))}</div></div>
${sups.map(g => `<div class="box scroll"><h3>${esc(g.k)} <small class="sub">${num0(g.v)} KES</small></h3>${dl(Object.entries(g.a.reduce((o, x) => { const z = o[x.material_name] = o[x.material_name] || { q: 0, v: 0, u: x.unit }; z.q += +x.qty; z.v += +x.total_cost; return o; }, {})), ['Material', 'Quantity', 'Value'], ([n, z]) => `<tr><td>${esc(n)}</td><td>${q2(z.q)} ${esc(z.u)}</td><td>${num0(z.v)}</td></tr>`)}</div>`).join('')}`;
  else if (st.v === 'drv') body = `<div class="row2"><div class="box scroll"><h3>Who delivered</h3>${dl(drv, ['Delivered by', 'Deliveries', 'What they brought', 'Value'], g => `<tr><td><b>${esc(g.k)}</b></td><td>${g.a.length}</td><td>${Object.entries(g.a.reduce((o, x) => (o[x.material_name] = (o[x.material_name] || 0) + +x.qty, o), {})).slice(0, 4).map(([n, q]) => esc(n) + ' ' + q2(q)).join(', ')}</td><td>${num0(g.v)}</td></tr>`)}<p class="sub">Add "Delivered by" in the Ledger sheet to see names here.</p></div><div class="box"><h3>Value delivered, by person</h3>${UI.hbars(drv.slice(0, 10).map(g => ({ l: g.k, v: g.v })))}</div></div>`;
  else if (st.v === 'wrk') body = `<div class="row2"><div class="box"><h3>Material value by work</h3>${UI.hbars(wrk.slice(0, 12).map(g => ({ l: g.k, v: g.v })))}</div><div class="box scroll"><h3>Work and the materials it used</h3>${dl(wrk, ['Work', 'Materials used', 'Value'], g => `<tr><td><b>${esc(g.k)}</b></td><td>${Object.entries(g.a.reduce((o, x) => { const z = o[x.material_name] = o[x.material_name] || { q: 0, u: x.unit }; z.q += +x.qty_used; return o; }, {})).map(([n, z]) => `${esc(n)}: ${q2(z.q)} ${esc(z.u)}`).join('<br>')}</td><td>${num0(g.v)}</td></tr>`)}</div></div>`;
  else { const days = {}; R.forEach(x => { const o = days[x.received_date] = days[x.received_date] || { i: 0, o: 0 }; o.i += +x.total_cost; }); U.forEach(x => { const o = days[x.used_on] = days[x.used_on] || { i: 0, o: 0 }; o.o += +x.value_used; }); const ks = Object.keys(days).sort().slice(-30);
    body = `<div class="box"><h3>Value delivered and used, by day</h3>${UI.vbars(ks.map(k => D(k).replace(/ \d{4}$/, '')), [{ name: 'Delivered', color: '#374151', values: ks.map(k => days[k].i) }, { name: 'Used', color: 'var(--acc,#d97706)', values: ks.map(k => days[k].o) }])}</div>`; }

  el.innerHTML = kp([['Delivered (value)', KES(rv)], ['Used (value)', KES(uv)], ['Stock on site (value)', KES(stockV)], ['Deliveries', R.length], ['Used more than delivered', neg.length]]) +
    `<div class="box"><div class="seg">${Object.entries(V).map(([k, l]) => `<button data-v="${k}" class="${st.v === k ? 'on' : ''}">${l}</button>`).join('')}</div><div class="row"><div><label>Period</label><select id="tp">${[['all', 'All time'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Custom']].map(([v, l]) => `<option value="${v}" ${st.per === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
<div><label>From</label><input type="date" id="tf" value="${st.from}"></div><div><label>To</label><input type="date" id="tt" value="${st.to}"></div><div><label>&nbsp;</label><button class="mini" id="tx">Print / PDF</button></div><div><label>&nbsp;</label><button class="mini" id="tc">Excel (CSV)</button></div></div></div>` +
    (notes.length ? `<div class="box al"><b>What the system found</b>${notes.map(n => `<br><span>• ${esc(n)}</span>`).join('')}</div>` : '') + body;
  el.onchange = e => { if (e.target.id === 'clines') { st.lines = e.target.checked; tallyTab(el, st); } };
  el.onclick = e => { if (e.target.id === 'csave') return ledgerSaveClasses(el, st, G); const v = e.target.dataset.v; if (v) { st.v = v; tallyTab(el, st); return; } const tr = e.target.closest('tr[data-m]'); if (tr) { st.open = st.open === tr.dataset.m ? null : tr.dataset.m; tallyTab(el, st); } };
  $('tp').onchange = () => { st.per = $('tp').value; tallyTab(el, st); }; $('tf').onchange = () => { st.from = $('tf').value; st.per = 'custom'; tallyTab(el, st); }; $('tt').onchange = () => { st.to = $('tt').value; st.per = 'custom'; tallyTab(el, st); };
  const head = ['Material', 'Unit', 'Delivered', 'Used', 'Left now', 'Value delivered', 'Value used'], rows = M.map(m => [m.n, m.u, q2(m.rq), q2(m.uq), q2(m.left), Math.round(m.rv), Math.round(m.uv)]);
  $('tc').onclick = () => exportCSV('Material tally', head, rows);
  $('tx').onclick = () => UI.printDoc('Material tally', (notes.length ? `<div class="sum"><h3>Notes</h3><ul class="notes">${notes.map(n => `<li>${UI.e(n)}</li>`).join('')}</ul></div>` : '') + `<div class="kpi"><div>Delivered<b>${KES(rv)}</b></div><div>Used<b>${KES(uv)}</b></div><div>Stock value<b>${KES(stockV)}</b></div><div>Deliveries<b>${R.length}</b></div></div><h3>Materials</h3>` +
    tableHTML(head, rows) + `<h3>Delivered vs used</h3>` + UI.vbars(M.slice(0, 8).map(m => m.n.split(' ')[0]), [{ name: 'Delivered', color: '#374151', values: M.slice(0, 8).map(m => m.rv) }, { name: 'Used', color: 'var(--acc,#d97706)', values: M.slice(0, 8).map(m => m.uv) }]) +
    (sups.length ? '<h3>By supplier</h3>' + UI.hbars(sups.slice(0, 10).map(g => ({ l: g.k, v: g.v }))) : '') + (wrk.length ? '<h3>By work</h3>' + UI.hbars(wrk.slice(0, 10).map(g => ({ l: g.k, v: g.v }))) : ''), { sub: 'Delivered, used and left', meta: [['Period', a || b ? `${a ? D(a) : 'start'} to ${b ? D(b) : 'today'}` : 'All time']], sign: true });
  if (st.v === 'cat') {
    $('tc').onclick = () => exportCSV('Material ledger by category', ['Category', 'Subcategory', 'Item', 'Date', 'Qty', 'Unit', 'Unit price', 'Cost', 'Supplier', 'Delivered by', 'Delivery note'], G.flat);
    $('tx').onclick = () => UI.printDoc('Material ledger by category', ledgerCatPrint(G), { sub: 'Everything bought, by category and subcategory', meta: [['Period', a || b ? `${a ? D(a) : 'start'} to ${b ? D(b) : 'today'}` : 'All time']], sign: true });
  }
}

// ---------- Material ledger by category > subcategory > item, with every purchase and its date ----------
function ledgerCatBody(G, st, canFix) {
  const n0 = x => Math.round(x).toLocaleString(), q2 = n => Math.round(n * 100) / 100, T = G.total;
  const top = kp([['Total bought', KES(T.v)], ['Purchase lines', T.n], ['Categories', G.cats.length], ['Different items', T.items], ['First purchase', T.first ? D(T.first) : '-'], ['Last purchase', T.last ? D(T.last) : '-']]);
  const whole = `<div class="box scroll"><h3>Whole material ledger</h3><table><tr><th>Category</th><th>Purchases</th><th>Items</th><th>Value (KES)</th><th>Share</th></tr>${G.cats.map(c => `<tr><td><b>${esc(c.l)}</b></td><td>${c.n}</td><td>${c.items}</td><td>${n0(c.v)}</td><td>${T.v ? Math.round(c.v / T.v * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="5">No purchases in this period.</td></tr>'}<tr class="tot"><th>Total</th><th>${T.n}</th><th>${T.items}</th><th>${n0(T.v)}</th><th></th></tr></table>
 <label style="display:block;margin-top:8px"><input type="checkbox" id="clines" style="width:auto" ${st.lines ? 'checked' : ''}> Show every purchase with its date</label></div>`;
  const fix = G.fix.length && canFix ? `<div class="box al"><b>${G.fix.length} item${G.fix.length > 1 ? 's' : ''} have no saved category yet.</b> They are shown here using the built-in sorting. <button class="mini" id="csave">Save these categories to the catalogue</button></div>` : '';
  const secs = G.cats.map(c => `<div class="box scroll"><h3>${esc(c.l)} <small class="sub">${n0(c.v)} KES · ${c.n} purchases</small></h3><table><tr><th>Item / date</th><th>Quantity</th><th>Unit price</th><th>Supplier</th><th>Cost</th></tr>` +
    c.subs.map(s => `<tr><td colspan="5" style="background:#f3f4f6"><b>${esc(s.k)}</b> <small class="sub">${n0(s.v)} KES · ${s.n} purchases</small></td></tr>` +
      s.items.map(i => `<tr><td><b>${esc(i.n)}</b></td><td><b>${q2(i.q)} ${esc(i.u)}</b></td><td>${i.q ? n0(i.v / i.q) : ''}</td><td></td><td><b>${n0(i.v)}</b></td></tr>` +
        (st.lines ? i.L.map(l => `<tr><td style="padding-left:22px">${D(l.d)}</td><td>${q2(l.q)} ${esc(i.u)}</td><td>${l.q ? n0(l.v / l.q) : ''}</td><td>${esc(l.sup)}</td><td>${n0(l.v)}</td></tr>`).join('') : '')).join('') +
      `<tr><td colspan="4"><i>Subtotal: ${esc(s.k)}</i></td><td><b>${n0(s.v)}</b></td></tr>`).join('') + `<tr class="tot"><th colspan="4">Total: ${esc(c.l)}</th><th>${n0(c.v)}</th></tr></table></div>`).join('');
  return top + fix + whole + secs;
}
function ledgerCatPrint(G) {
  const n0 = x => Math.round(x).toLocaleString(), T = G.total;
  return `<div class="kpi"><div>Total bought<b>${KES(T.v)}</b></div><div>Purchase lines<b>${T.n}</b></div><div>Items<b>${T.items}</b></div><div>Categories<b>${G.cats.length}</b></div></div><h3>Whole material ledger</h3>` +
    tableHTML(['Category', 'Purchases', 'Items', 'Value (KES)', 'Share'], [...G.cats.map(c => [c.l, c.n, c.items, n0(c.v), (T.v ? Math.round(c.v / T.v * 100) : 0) + '%']), ['Total', T.n, T.items, n0(T.v), '']]) +
    G.cats.map(c => `<h2>${UI.e(c.l)}: ${n0(c.v)} KES</h2>` + c.subs.map(s => `<h3>${UI.e(s.k)}: ${n0(s.v)} KES</h3>` +
      tableHTML(['Date', 'Item', 'Qty', 'Unit', 'Unit price', 'Supplier', 'Cost'], [...s.items.flatMap(i => i.L.map(l => [D(l.d), i.n, Math.round(l.q * 100) / 100, i.u, l.q ? n0(l.v / l.q) : '', l.sup, n0(l.v)])), ['', 'Subtotal', '', '', '', '', n0(s.v)]])).join('')).join('');
}
async function ledgerSaveClasses(el, st, G) {
  if (!G.fix.length || !confirm(`Save the category and subcategory of ${G.fix.length} items in the catalogue? Items whose category was "Other" move to their proper category.`)) return;
  for (let i = 0; i < G.fix.length; i += 15) {
    const res = await Promise.all(G.fix.slice(i, i + 15).map(f => db.from('materials').update({ category: f.c, subcategory: f.s }).eq('id', f.id)));
    const bad = res.find(r => r.error); if (bad) return alert(bad.error.message + '\nRun sql/19_material_categories.sql in Supabase first, then try again.');
  }
  tallyTab(el, st);
}

