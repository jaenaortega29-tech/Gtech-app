// Invoice ledger: every invoice with its number, date, item quantities, photos and running balance.
// Needs RUN_11_INVOICE_LEDGER.sql.
async function invoiceLedgerTab(el) {
  const edit = FIN.includes(P.role), n2 = v => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const get = t => db.from(t).select('*').eq('site_id', SITE);
  const [iv, it, fl, cp] = await Promise.all([get('invoices').order('issue_date'), get('invoice_items').order('line'), get('invoice_files').order('created_at'), get('client_payments')]);
  const bad = iv.error || it.error || fl.error;
  if (bad) { el.innerHTML = `<div class="box err">${esc(bad.message)}<br>Run RUN_11_INVOICE_LEDGER.sql in Supabase first.</div>`; return; }
  const of = (r, id) => (r.data || []).filter(x => x.invoice_id === id);
  let run = 0;
  const L = (iv.data || []).map(v => { const amt = Number(v.amount || 0), linked = of(cp, v.id).reduce((a, p) => a + Number(p.amount || 0), 0),
    paid = v.status === 'paid' ? amt : linked; run += amt - paid; return { ...v, amt, paid, run, items: of(it, v.id), files: of(fl, v.id) }; });
  const tot = k => L.reduce((a, v) => a + v[k], 0);

  const card = v => `<div class="box"><b>Invoice ${esc(v.invoice_no || '-')}</b> · ${D(v.issue_date)} · ${esc(v.status)}<p class="sub">${esc(v.description || '')}</p>
   <div class="scroll"><table><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Rate</th><th>KES</th></tr>${v.items.map(x => `<tr><td>${esc(x.description)}</td><td>${x.qty == null ? '' : n2(x.qty)}</td><td>${esc(x.unit || '')}</td><td>${x.rate == null ? '' : n2(x.rate)}</td><td>${n2(x.amount)}</td></tr>`).join('') || '<tr><td colspan="5">No item lines entered.</td></tr>'}
   <tr><td colspan="4"><b>Total</b></td><td><b>${n2(v.amt)}</b></td></tr></table></div>
   <p>Paid ${n2(v.paid)} · <b>Balance after this invoice ${n2(v.run)}</b></p>
   <p>${v.files.map(f => `<button class="mini" data-file="${esc(f.path)}">📎 ${esc(f.name || 'Photo')}</button>${edit ? ` <button class="mini" data-unfile="${f.id}">✕</button>` : ''}`).join(' ') || '<span class="sub">No photo attached.</span>'}</p>
   ${edit ? `<button class="mini" data-edit="${v.id}">Edit</button> <button class="mini" data-del="${v.id}">Delete invoice</button>` : ''}</div>`;

  el.innerHTML = kp([['Invoices', L.length], ['Invoiced', KES(tot('amt'))], ['Paid', KES(tot('paid'))], ['Balance', KES(tot('amt') - tot('paid'))]]) +
    (edit ? `<div class="box" id="ilform"><h3 id="il_h">Add an invoice</h3><div class="row"><div><label>Invoice no.</label><input id="il_no"></div><div><label>Date on the invoice</label><input type="date" id="il_date"></div>
     <div><label>Status</label><select id="il_st"><option value="sent">Not yet paid</option><option value="paid">Paid</option></select></div></div>
     <label>Description</label><input id="il_desc"><div id="il_rows"></div><button class="mini" id="il_more">+ Item line</button>
     <label>Total (KES), filled from the item lines</label><input id="il_amt" inputmode="decimal">
     <label>Photos or PDF of the invoice</label><input type="file" id="il_files" multiple accept="image/*,application/pdf">
     <div class="err" id="il_err"></div><button id="il_save">Save invoice</button> <button class="mini" id="il_clear">Clear</button></div>` : '') +
    `<div class="box"><button class="mini" id="il_csv">Excel (CSV)</button> <button class="mini" id="il_pdf">PDF / Print</button></div>` +
    (L.map(card).join('') || '<div class="box">No invoices yet.</div>');

  const q = s => el.querySelector(s), again = () => invoiceLedgerTab(el);
  const num = v => { const s = String(v).replace(/[,\s]/g, ''); return s === '' ? null : Number(s); };
  let editing = null;
  const sumRows = () => { const a = [...el.querySelectorAll('.il_r')].map(r => num(r.querySelector('.a').value)).filter(x => x != null);
    if (a.length) q('#il_amt').value = Math.round(a.reduce((x, y) => x + y, 0) * 100) / 100; };
  const addRow = (x = {}) => { const r = document.createElement('div'); r.className = 'row il_r';
    r.innerHTML = [['d', 'Item', x.description], ['q', 'Qty', x.qty], ['u', 'Unit', x.unit], ['r', 'Rate', x.rate], ['a', 'Amount', x.amount]].map(([c, l, v]) => `<div><label>${l}</label><input class="${c}" value="${esc(v ?? '')}" ${'qra'.includes(c) ? 'inputmode="decimal"' : ''}></div>`).join('');
    r.oninput = e => { const Q = num(r.querySelector('.q').value), R = num(r.querySelector('.r').value);
      if ('qr'.includes(e.target.className) && Q != null && R != null) r.querySelector('.a').value = Math.round(Q * R * 100) / 100; sumRows(); };
    q('#il_rows').appendChild(r); };

  const save = async () => {
    const err = m => q('#il_err').textContent = m, no = q('#il_no').value.trim(), date = q('#il_date').value;
    if (!no || !date) return err('Enter the invoice number and the date on it.');
    if (L.some(v => v.id !== editing && String(v.invoice_no || '').trim().toLowerCase() === no.toLowerCase())) return err('Invoice ' + no + ' is already in the ledger. Tap Edit on it instead.');
    const items = [...el.querySelectorAll('.il_r')].map((r, i) => { const g = c => r.querySelector('.' + c).value.trim();
      return { line: i + 1, description: g('d'), qty: num(g('q')), unit: g('u') || null, rate: num(g('r')), amount: num(g('a')) }; })
      .filter(x => x.description || x.amount != null);
    if (items.some(x => !x.description || x.amount == null || [x.qty, x.rate, x.amount].some(Number.isNaN))) return err('Each item line needs a name and a valid amount.');
    const amount = num(q('#il_amt').value);
    if (amount == null || Number.isNaN(amount)) return err('Enter the invoice total.');
    q('#il_save').disabled = true;
    const fail = m => { err(m); q('#il_save').disabled = false; };
    const row = { invoice_no: no, issue_date: date, description: q('#il_desc').value.trim() || null, amount, status: q('#il_st').value };
    const old = L.find(v => v.id === editing);
    if (old && row.status === 'sent' && old.status !== 'paid') row.status = old.status;
    const res = editing ? await db.from('invoices').update(row).eq('id', editing).select().single() : await db.from('invoices').insert({ ...row, site_id: SITE }).select().single();
    if (res.error) return fail(res.error.message);
    const id = res.data.id, wasNew = !editing; editing = id;
    const keep = wasNew ? [] : (old ? old.items.map(x => x.id) : []);
    if (items.length) { const a = await db.from('invoice_items').insert(items.map(x => ({ ...x, invoice_id: id, site_id: SITE }))); if (a.error) return fail('Invoice saved, but not its items: ' + a.error.message); }
    if (keep.length) { const d = await db.from('invoice_items').delete().in('id', keep); if (d.error) return fail(d.error.message); }
    for (const f of q('#il_files').files) {
      const path = `${SITE}/invoices/${id}/${Date.now()}_${f.name.replace(/[^\w.\-]/g, '_')}`;
      const up = await db.storage.from('site-docs').upload(path, await shrink(f, 600 * 1024));
      const rec = up.error ? up : await db.from('invoice_files').insert({ invoice_id: id, site_id: SITE, path, name: f.name });
      if (rec.error) { alert('Invoice saved, but "' + f.name + '" did not upload: ' + rec.error.message + '\nTap Edit on the invoice to try again.'); break; }
    }
    again();
  };

  if (edit) {
    addRow();
    q('#il_more').onclick = () => addRow();
    q('#il_clear').onclick = again;
    q('#il_save').onclick = save;
  }
  el.onclick = async e => {
    const d = e.target.dataset;
    if (d.file) { const s = await db.storage.from('site-docs').createSignedUrl(d.file, 3600); if (s.error) alert(s.error.message); else location.assign(s.data.signedUrl); }
    if (d.edit) { const v = L.find(x => x.id === d.edit); editing = v.id; q('#il_h').textContent = 'Edit invoice ' + (v.invoice_no || '');
      q('#il_no').value = v.invoice_no || ''; q('#il_date').value = v.issue_date || ''; q('#il_st').value = v.status === 'paid' ? 'paid' : 'sent';
      q('#il_desc').value = v.description || ''; q('#il_amt').value = v.amt; q('#il_rows').innerHTML = ''; v.items.forEach(addRow); if (!v.items.length) addRow();
      q('#ilform').scrollIntoView({ behavior: 'smooth' }); }
    if (d.del && confirm('Delete this invoice, its item lines and photos?')) { const v = L.find(x => x.id === d.del);
      const r = await db.from('invoices').delete().eq('id', v.id); if (r.error) return alert(r.error.message);
      if (v.files.length) await db.storage.from('site-docs').remove(v.files.map(f => f.path)); again(); }
    if (d.unfile && confirm('Remove this photo?')) { const f = (fl.data || []).find(x => x.id === d.unfile);
      const r = await db.from('invoice_files').delete().eq('id', f.id); if (r.error) return alert(r.error.message);
      await db.storage.from('site-docs').remove([f.path]); again(); }
  };

  const head = ['Date', 'Invoice no.', 'Item', 'Qty', 'Unit', 'Rate', 'Amount', 'Invoice total', 'Paid', 'Running balance'];
  const rows = L.flatMap(v => (v.items.length ? v.items : [{ description: v.description || '' }]).map((x, i) => [v.issue_date, v.invoice_no || '', x.description, x.qty ?? '', x.unit || '', x.rate ?? '', x.amount ?? '', i ? '' : v.amt, i ? '' : v.paid, i ? '' : v.run]));
  q('#il_csv').onclick = () => exportCSV('Invoice ledger', head, rows);
  q('#il_pdf').onclick = () => printHTML('Invoice ledger', tableHTML(head, rows), {});
}
