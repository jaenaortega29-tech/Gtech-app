// Free assistant: rule-based reading of plain sentences. No AI service, no key, no bill.
const AS_UNITS = 'bags?|trips?|pieces?|pcs|kgs?|lengths?|rolls?|tonnes?|tons?|metres?|m3|m2|litres?|days?';
const asNum = s => +String(s || '').replace(/,/g, '') || 0;
const asWords = s => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).map(w => w.length > 3 ? w.replace(/(ing|s)$/, '') : w);
function asBest(list, text, label) {
  const t = asWords(text); let best = null, score = 0;
  list.forEach(x => { const w = asWords(label(x)), hit = w.filter(a => t.includes(a)).length, s = hit ? hit + hit / w.length : 0; if (s > score) { score = s; best = x; } });
  return best;
}
function asRead(line) {
  let t = ' ' + line.trim() + ' '; const r = { line: line.trim(), floor: null, date: '', price: 0, party: '', unit: '', qty: 0, amount: 0, item: '' };
  const take = (re, fn) => { const m = t.match(re); if (m) { fn(m); t = t.replace(m[0], ' '); } };
  take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/, m => r.date = `${m[3] || today().slice(0, 4)}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  take(/\bground floor\b/i, () => r.floor = 0);
  take(/\b(?:floor (\d+)|(\d+)(?:st|nd|rd|th) floor)\b/i, m => r.floor = +(m[1] || m[2]));
  take(/\b(first|second|third|fourth|fifth) floor\b/i, m => r.floor = ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(m[1].toLowerCase()) + 1);
  const m0 = t.match(/^\s*(received|delivered|bought|used|paid|boq|total)\b:?/i); if (!m0) return { ...r, type: '' };
  const verb = m0[1].toLowerCase(); t = t.replace(m0[0], ' ');
  r.type = ['received', 'delivered', 'bought'].includes(verb) ? 'in' : verb;
  take(/(?:@|\bat)\s*(?:kes|ksh)?\s*([\d,.]+)/i, m => r.price = asNum(m[1]));
  if (r.type === 'in') take(/\bfrom\s+(.+?)(?=\s+on\s|\s*$)/i, m => r.party = m[1].trim());
  if (r.type === 'paid') {
    take(/(?:kes|ksh)?\s*(\d[\d,]*(?:\.\d+)?)/i, m => r.amount = asNum(m[1]));
    take(/\bto\s+(.+?)(?=\s+for\s|\s+on\s|\s*$)/i, m => r.party = m[1].trim());
    take(/\bfor\s+(.+?)(?=\s+on\s|\s*$)/i, m => r.item = m[1].trim());
  } else {
    take(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${AS_UNITS})?(?![a-z0-9])`, 'i'), m => { r.qty = asNum(m[1]); r.unit = m[2] || ''; });
    r.item = t.replace(/\b(of|on|for|in)\b/gi, ' ').replace(/[:,]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return r;
}

async function assistantTab(el) {
  const fin = FIN.includes(P.role);
  const [ma, bq] = await Promise.all([db.from('materials').select('id,name,unit').order('name'), MGMT.includes(P.role) ? boqStatus() : []]);
  const M = ma.data || []; let rows = [];
  el.innerHTML = `<div class="box"><b>Assistant</b><p class="sub">One action per line. Start with received, used, paid, boq or total. You can also paste M-Pesa messages on their own.</p>
    <p class="sub">received 100 bags cement @ 850 from Chema<br>used 20 bags cement ground floor casting<br>paid 5000 to John for formwork<br>boq floor 1 slab casting cement 80 bags @ 850<br>total ground floor</p>
    <textarea id="ast" rows="6" style="width:100%"></textarea><button id="asr">Read</button></div><div id="asv"></div>`;
  const stages = f => (f === 0 ? FW_GROUND : FW_UPPER).map(s => fwName(f) + ' - ' + s[0]);
  const opts = (a, sel, first) => `<option value="">${first}</option>` + a.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');

  $('asr').onclick = () => {
    const text = $('ast').value;
    const lines = /confirmed|mpesa/i.test(text)
      ? parseMpesa(text).map(p => ({ type: 'paid', line: p.raw, amount: p.amount, date: p.date, party: p.payee, item: p.hint, code: p.code, raw: p.raw, incoming: p.direction === 'in' }))
      : text.split('\n').filter(l => l.trim()).map(asRead);
    rows = lines.map(r => {
      if (r.floor != null) { const s = stages(r.floor); r.stage = asBest(s, r.item, x => x.split(' - ')[1]) || ''; }
      if (r.type === 'in' || r.type === 'used') r.mat = asBest(M, r.item, m => m.name)?.id || '';
      if (r.type === 'paid') r.boq = matchBoq(bq, r.item || '')?.id || '';
      return r;
    });
    $('asv').innerHTML = rows.map((r, i) => {
      let body = '';
      if (!r.type || r.incoming) body = '<p class="warn">Not understood or money received. This line will not be saved.</p>';
      else if (r.type === 'total') { const k = r.floor == null ? '' : fwName(r.floor) + ' - '; body = `<p><b>${r.floor == null ? 'All BOQ' : fwName(r.floor)}: ${KES(bq.filter(b => b.kind === 'main' && (b.section || '').startsWith(k)).reduce((a, b) => a + b.budget, 0))}</b></p>`; }
      else body = (r.type === 'paid' ? `<p>Pay ${KES(r.amount)} to ${esc(r.party || '?')}</p><select data-f="boq">${opts(bq.map(b => [b.id, boqLabel(b)]), r.boq, 'No BOQ item')}</select>`
        : `<p>${{ in: 'Delivered', used: 'Used', boq: 'BOQ line' }[r.type]}: ${r.qty} ${esc(r.unit)} ${esc(r.item)}${r.price ? ' @ ' + KES(r.price) + ' = ' + KES(r.qty * r.price) : ''}</p>` +
          (r.type === 'boq' ? '' : `<select data-f="mat">${opts(M.map(m => [m.id, m.name + ' (' + m.unit + ')']), r.mat, r.type === 'in' ? 'New material: ' + r.item : 'Choose material')}</select>`)) +
        (r.floor != null && (r.type === 'used' || r.type === 'boq') ? `<select data-f="stage">${opts(stages(r.floor).map(s => [s, s]), r.stage, 'Choose stage')}</select>` : '');
      return `<div class="box" data-i="${i}"><small class="sub">${esc(r.line)}</small>${body}<div class="ok st"></div></div>`;
    }).join('') + '<button id="ass">Save all</button>';
    if ($('ass')) $('ass').onclick = save;
  };
  el.onchange = e => { const b = e.target.closest('[data-i]'); if (b) rows[b.dataset.i][e.target.dataset.f] = e.target.value; };

  async function saveOne(r) {
    const d = r.date || today(), m = M.find(x => x.id === r.mat);
    if (r.type === 'paid') {
      if (!(r.amount > 0)) throw new Error('No amount');
      return recordPayment({ amount: r.amount, date: d, payee: r.party, code: r.code, raw: r.raw, boq: r.boq, category: r.boq ? null : r.item, method: r.raw ? 'mpesa' : 'cash' });
    }
    if (!(r.qty > 0)) throw new Error('No quantity');
    if (r.type === 'boq') {
      if (!fin) throw new Error('Your role cannot edit the BOQ');
      if (r.floor != null && !r.stage) throw new Error('Choose a stage');
      return db.from('boq_items').insert({ site_id: SITE, kind: 'main', section: r.stage || 'General', description: r.item, unit: r.unit, qty: r.qty, rate: r.price });
    }
    if (r.type === 'used' && !m) throw new Error('Choose a material');
    if (r.type === 'used' && r.stage) {   // take from the oldest deliveries first
      const [a, b] = await Promise.all([db.from('material_receipts').select('id,qty').eq('site_id', SITE).eq('material_id', m.id).order('received_date'),
        db.from('daily_material_usage').select('receipt_id,qty_used').eq('site_id', SITE).eq('material_id', m.id)]);
      if (a.error || b.error) return a.error ? a : b;
      let need = r.qty; const out = [];
      for (const x of a.data) {
        const q = Math.min(need, x.qty - b.data.filter(u => u.receipt_id === x.id).reduce((s, u) => s + +u.qty_used, 0));
        if (q > 0) { out.push({ site_id: SITE, material_id: m.id, receipt_id: x.id, floor_stage: r.stage, work_item: r.stage, used_on: d, qty_used: q }); need -= q; }
      }
      if (need > 0.001) throw new Error('Not enough delivered stock');
      return db.from('daily_material_usage').insert(out);
    }
    return db.rpc('save_ledger_batch', { p_site: SITE, p_mode: r.type === 'in' ? 'in' : 'out', p_batch: crypto.randomUUID(), p_note: 'Assistant',
      p_rows: [{ date: d, item: m ? m.name : r.item, qty: r.qty, unit: r.unit, price: r.price || null, supplier: r.party, work: r.type === 'used' ? r.item : '' }] });
  }
  async function save(e) {
    e.target.disabled = true;
    for (const [i, r] of rows.entries()) {
      if (r.done || r.incoming || !r.type || r.type === 'total') continue;
      const s = el.querySelector(`[data-i="${i}"] .st`);
      try { const res = await saveOne(r); if (res?.error) throw res.error; r.done = true; s.textContent = 'Saved'; }
      catch (x) { s.textContent = 'Not saved: ' + x.message; }
    }
    e.target.disabled = false;
  }
}
