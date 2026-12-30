// Purchasing: requisition -> client approval -> WhatsApp quote requests -> compare quotes -> purchase order -> verified delivery -> supplier rating.
// Needs sql/21_purchasing.sql. Uses the same globals as the rest of the app (db, P, SITE, esc, D, KES, kp, nm, sum, UI).
const PUR = ['contractor', 'site_manager'];
const PR_ST = { draft: ['Draft', ''], pending_client: ['Waiting for the client', 'mid'], approved: ['Approved', 'ok'], rejected: ['Rejected', 'bad'], rfq_sent: ['Quotes requested', 'mid'], po_issued: ['Order issued', 'ok'], closed: ['Closed', ''] };
const PO_ST = { issued: ['Issued', 'mid'], part_delivered: ['Part delivered', 'mid'], delivered: ['Delivered', 'ok'], cancelled: ['Cancelled', 'bad'] };
const purErr = (e, el) => { const m = (e && e.message) || String(e); if (el) el.textContent = /relation .* does not exist|schema cache/i.test(m) ? 'Run sql/21_purchasing.sql in Supabase first.' : m; else alert(m); };
const siteName = () => { const s = document.getElementById('site'); return s && s.selectedOptions[0] ? s.selectedOptions[0].text : 'our site'; };

// +254 numbers for wa.me: 0712 345 678, +254712345678, 254712345678 all work
const waNum = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '254' + d.slice(1); else if (/^[17]\d{8}$/.test(d)) d = '254' + d; return d.length >= 11 ? d : ''; };
const waLink = (phone, text) => { const n = waNum(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : ''; };
const waBtn = (phone, text, label, attrs = '') => { const h = waLink(phone, text); return h ? `<a class="mini" style="background:#16a34a;color:#fff;text-decoration:none;display:inline-block" href="${h}" target="_blank" rel="noopener" ${attrs}>${label}</a>` : `<span class="sub warn">No WhatsApp number (add it in Suppliers)</span>`; };
const stars = n => n == null ? '-' : '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n)) + ` ${n}`;

// One item per line. Accepts: "Plywood 18mm, sheet, 40"  |  "Cement 100 bags"  |  "40 plywood"  |  "Cement, 100"
function purParse(txt) {
  return String(txt || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const c = l.split(/\s*[,|;]\s*/).filter(Boolean); let m;
    if (c.length >= 3 && !isNaN(+c[c.length - 1])) return { description: c.slice(0, -2).join(', '), unit: c[c.length - 2], qty: +c[c.length - 1] };
    if (c.length === 2 && !isNaN(+c[1])) return { description: c[0], unit: null, qty: +c[1] };
    if (m = l.match(/^(\d+(?:\.\d+)?)\s*(?:x|×)?\s+(.+)$/i)) return { description: m[2], unit: null, qty: +m[1] };
    if (m = l.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*([a-z]+)?$/i)) return { description: m[1], unit: m[3] || null, qty: +m[2] };
    return { description: l, unit: null, qty: 1 };
  });
}
const itemLine = (i, n) => `${n}. ${i.description} - ${Number(i.qty).toLocaleString()}${i.unit ? ' ' + i.unit : ''}`;

// ---------------- 1. Requisitions ----------------
async function purReqTab(el) {
  const role = P.role, isCl = role === 'client', canNew = PUR.includes(role);
  const [r, it, site, wr] = await Promise.all([
    db.from('purchase_requisitions').select('*').eq('site_id', SITE).order('created_at', { ascending: false }),
    db.from('requisition_items').select('*').eq('site_id', SITE).order('created_at'),
    db.from('sites').select('name,location,client_id').eq('id', SITE).single(),
    canNew ? db.from('work_requirements').select('id,upcoming_work,needed_by,requirements').eq('site_id', SITE).eq('status', 'approved').order('created_at', { ascending: false }) : { data: [] }]);
  if (r.error) throw r.error;
  const R = r.data || [], I = it.data || [], S = site.data || {}, hasClient = !!S.client_id, W = wr.data || [];
  const items = id => I.filter(x => x.requisition_id === id), cnt = s => R.filter(x => s.includes(x.status)).length;
  el.innerHTML = kp([['Waiting for the client', cnt(['pending_client'])], ['Approved, no quotes yet', cnt(['approved'])], ['Quotes requested', cnt(['rfq_sent'])], ['Orders issued', cnt(['po_issued'])]]) +
    (canNew ? `<div class="box"><b>New purchase requisition</b><p class="sub">List what the next work needs. After the client approves, the system helps you ask suppliers for quotes on WhatsApp.</p>
${W.length ? `<label>Fill from approved upcoming needs</label><select id="pq_w"><option value="">-</option>${W.map(w => `<option value="${w.id}">${esc(w.upcoming_work)}</option>`).join('')}</select>` : ''}
<label>Work this is for</label><input id="pq_t" placeholder="e.g. Formwork for first floor slab, Block A">
<div class="row"><div><label>Needed on site by</label><input type="date" id="pq_d"></div><div><label>Deliver to</label><input id="pq_l" value="${esc(S.location || S.name || '')}"></div></div>
<label>Items (one per line: item, unit, quantity)</label><textarea id="pq_i" rows="6" style="width:100%" placeholder="Plywood 18mm, sheet, 40&#10;Timber 2x4, piece, 200&#10;Nails 4 inch, kg, 25"></textarea>
<label>Notes for suppliers (optional)</label><input id="pq_n"><div class="err" id="pq_e"></div>
<button class="mini" id="pq_save">Save as draft</button> <button class="mini fon" id="pq_send">${hasClient ? 'Send to client for approval' : 'Save and approve (no client on this project)'}</button></div>` : '') +
    (R.map(x => { const L = items(x.id), st = PR_ST[x.status] || [x.status, '']; return `<div class="box" data-card="${x.id}"><b>${esc(x.req_no)} · ${esc(x.work_title)}</b> ${UI.chip(st[0], st[1])}
<br><span class="sub">${x.needed_by ? 'Needed by ' + D(x.needed_by) + ' · ' : ''}${x.deliver_to ? 'Deliver to ' + esc(x.deliver_to) : ''}</span>
<div class="box scroll" style="margin:6px 0"><table><tr><th>#</th><th>Item</th><th>Unit</th><th class="n">Qty</th></tr>${L.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.description)}</td><td>${esc(i.unit || '')}</td><td>${Number(i.qty).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="4">No items</td></tr>'}</table></div>
${x.notes ? `<p class="sub">${esc(x.notes)}</p>` : ''}${x.decision_note ? `<p class="sub"><b>Client's reply:</b> ${esc(x.decision_note)}</p>` : ''}
${canNew && x.status === 'draft' ? `<button class="mini fon" data-act="submit">${hasClient ? 'Send to client' : 'Approve'}</button> <button class="mini" data-act="del">Delete</button>` : ''}
${canNew && x.status === 'rejected' ? `<button class="mini" data-act="redraft">Back to draft to edit</button> <button class="mini" data-act="del">Delete</button>` : ''}
${isCl && x.status === 'pending_client' ? `<label>Reply (needed if you reject)</label><input class="pq_r"><button class="mini fon" data-act="approve">Approve</button> <button class="mini" style="background:#b91c1c!important" data-act="reject">Reject</button>` : ''}
${canNew && x.status === 'pending_client' && !hasClient ? `<button class="mini fon" data-act="approve">Approve</button>` : ''}
${canNew && x.status === 'approved' ? `<button class="mini fon" data-act="quotes">Ask suppliers for quotes</button>` : ''}</div>`; }).join('') || '<div class="box sub">No requisitions yet.</div>');

  if (W.length && $('pq_w')) $('pq_w').onchange = () => { const w = W.find(x => x.id === $('pq_w').value); if (!w) return; $('pq_t').value = w.upcoming_work; if (w.needed_by) $('pq_d').value = w.needed_by; $('pq_i').value = w.requirements; };
  const create = async submit => {
    const t = $('pq_t').value.trim(), L = purParse($('pq_i').value).filter(i => i.description && i.qty > 0); $('pq_e').textContent = '';
    if (!t) return purErr({ message: 'Say what work this is for' }, $('pq_e')); if (!L.length) return purErr({ message: 'List at least one item' }, $('pq_e'));
    const { data, error } = await db.from('purchase_requisitions').insert({ site_id: SITE, work_title: t, needed_by: $('pq_d').value || null, deliver_to: $('pq_l').value.trim() || null, notes: $('pq_n').value.trim() || null, status: 'draft' }).select().single();
    if (error) return purErr(error, $('pq_e'));
    const ri = await db.from('requisition_items').insert(L.map(i => ({ ...i, site_id: SITE, requisition_id: data.id }))); if (ri.error) return purErr(ri.error, $('pq_e'));
    if (submit) { const u = await db.from('purchase_requisitions').update({ status: 'pending_client' }).eq('id', data.id); if (u.error) return purErr(u.error, $('pq_e')); if (!hasClient) { const a = await db.rpc('decide_requisition', { p_id: data.id, p_status: 'approved', p_note: null }); if (a.error) return purErr(a.error, $('pq_e')); } }
    UI.toast('Saved'); purReqTab(el);
  };
  if ($('pq_save')) { $('pq_save').onclick = () => create(false); $('pq_send').onclick = () => create(true); }
  el.onclick = async e => {
    const act = e.target.dataset.act, card = e.target.closest('[data-card]'); if (!act || !card) return; const id = card.dataset.card; let res;
    if (act === 'quotes') { sessionStorage.setItem('pur_req', id); return openMod('purchasing'), showTab(tabsFor('purchasing').findIndex(t => t.id === 'qt')); }
    if (act === 'del') { if (!confirm('Delete this requisition?')) return; res = await db.from('purchase_requisitions').delete().eq('id', id); }
    else if (act === 'redraft') res = await db.from('purchase_requisitions').update({ status: 'draft', decision_note: null }).eq('id', id);
    else if (act === 'submit') { res = await db.from('purchase_requisitions').update({ status: 'pending_client' }).eq('id', id); if (!res.error && !hasClient) res = await db.rpc('decide_requisition', { p_id: id, p_status: 'approved', p_note: null }); }
    else if (act === 'approve' || act === 'reject') { const n = (card.querySelector('.pq_r') || {}).value || ''; if (act === 'reject' && !n.trim()) return alert('Give a reason for rejecting'); res = await db.rpc('decide_requisition', { p_id: id, p_status: act === 'approve' ? 'approved' : 'rejected', p_note: n || null }); }
    if (res && res.error) return alert(res.error.message); purReqTab(el);
  };
}

// ---------------- 2. Quotes: ask on WhatsApp, enter replies, compare ----------------
async function purQuoteTab(el) {
  if (P.role === 'client') return el.innerHTML = '<div class="box sub">Supplier quotes are handled by the contractor.</div>';
  const canAct = P.role === 'contractor', canEdit = PUR.includes(P.role);
  const { data: reqs, error } = await db.from('purchase_requisitions').select('id,req_no,work_title,status,needed_by,deliver_to,recommended_quote,recommendation_note').eq('site_id', SITE).in('status', ['approved', 'rfq_sent', 'po_issued']).order('created_at', { ascending: false });
  if (error) throw error; const RQ = reqs || [];
  if (!RQ.length) return el.innerHTML = '<div class="box sub">No approved requisitions yet. Create one in the Requisitions tab and get the client to approve it.</div>';
  let rid = sessionStorage.getItem('pur_req'); if (!RQ.find(x => x.id === rid)) rid = RQ[0].id; sessionStorage.setItem('pur_req', rid);
  const rq = RQ.find(x => x.id === rid);
  const [it, qs, sup, sc] = await Promise.all([db.from('requisition_items').select('*').eq('requisition_id', rid).order('created_at'), db.from('supplier_quotes').select('*').eq('requisition_id', rid).order('created_at'),
    db.from('suppliers').select('*').order('name'), db.from('v_supplier_scores').select('*')]);
  const I = it.data || [], Q = qs.data || [], SU = sup.data || [], SC = Object.fromEntries((sc.data || []).map(s => [s.supplier_id, s]));
  const ql = Q.length ? (await db.from('supplier_quote_lines').select('*').in('quote_id', Q.map(q => q.id))).data || [] : [];
  const price = (q, i) => { const l = ql.find(x => x.quote_id === q.id && x.item_id === i.id); return l && l.available !== false && l.unit_price != null ? +l.unit_price : null; };
  const total = q => I.reduce((a, i) => a + (price(q, i) || 0) * i.qty, 0), priced = q => I.filter(i => price(q, i) != null).length, full = q => priced(q) === I.length && I.length > 0;
  const sn = id => (SU.find(s => s.id === id) || {}).name || '-', supOf = id => SU.find(s => s.id === id) || {};
  const best = {}; I.forEach(i => { const p = Q.map(q => price(q, i)).filter(v => v != null); best[i.id] = p.length > 1 ? Math.min(...p) : null; });
  const fullTotals = Q.filter(full).map(total), cheapest = fullTotals.length ? Math.min(...fullTotals) : null;
  const splitTotal = I.reduce((a, i) => { const p = Q.map(q => price(q, i)).filter(v => v != null); return a + (p.length ? Math.min(...p) * i.qty : 0); }, 0);
  const asked = new Set(Q.map(q => q.supplier_id)), site = siteName();
  const rfqText = s => `Hello ${s.contact_person || s.name},\nThis is ${P.full_name || 'the contractor'} for ${site}.\n\n*Request for quotation ${rq.req_no}* - ${rq.work_title}\n${I.map((i, n) => itemLine(i, n + 1)).join('\n')}\n\nNeeded on site by: ${rq.needed_by ? D(rq.needed_by) : 'to be agreed'}\nDeliver to: ${rq.deliver_to || site}\n\nPlease reply with:\n1. Unit price for each item and what you have in stock\n2. Delivery time and any transport charge\n3. Payment methods you accept (M-Pesa, bank, cheque, credit terms)\n4. Our current account balance with you and the date it is due\n\nPlease reply by ${D(new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10))}. Thank you.`;
  const rec = Q.find(q => q.id === rq.recommended_quote);

  el.innerHTML = `<div class="box"><label>Requisition</label><select id="qr">${RQ.map(x => `<option value="${x.id}" ${x.id === rid ? 'selected' : ''}>${esc(x.req_no)} · ${esc(x.work_title)}</option>`).join('')}</select>
<p class="sub">${I.length} item${I.length === 1 ? '' : 's'} · ${PR_ST[rq.status][0]}${rq.needed_by ? ' · needed by ' + D(rq.needed_by) : ''}</p></div>` +
    (canEdit ? `<div class="box"><b>1. Ask suppliers for quotes</b><p class="sub">Tap WhatsApp to open a ready message with the items, quantities, date, and the questions on payment and account balance. Send it from your phone.</p>
<div class="scroll"><table><tr><th>Supplier</th><th>Score</th><th></th></tr>${SU.filter(s => s.active !== false).map(s => `<tr><td>${esc(s.name)}<br><small class="sub">${esc(s.payment_methods || '')}</small></td><td><small>${SC[s.id] ? stars(SC[s.id].overall) + ` (${SC[s.id].ratings})` : 'not rated'}</small></td>
<td>${asked.has(s.id) ? UI.chip('Requested', 'ok') + ' ' : ''}${waBtn(s.whatsapp, rfqText(s), asked.has(s.id) ? 'Send again' : 'WhatsApp', `data-rfq="${s.id}"`)}</td></tr>`).join('') || '<tr><td colspan="3">No suppliers yet. Add one below.</td></tr>'}</table></div>
<details><summary class="sub">Add a supplier</summary><div class="row"><div><label>Name</label><input id="ns_n"></div><div><label>WhatsApp number</label><input id="ns_w" placeholder="0712 345 678"></div><div><label>Payment methods</label><input id="ns_p" placeholder="M-Pesa till, bank, cheque"></div></div><div class="err" id="ns_e"></div><button class="mini" id="ns_go">Add supplier</button></details></div>` : '') +
    `<div class="box scroll"><b>2. Compare quotes</b><p class="sub">Green is the lowest price for that item. ${cheapest != null ? 'Lowest complete basket: <b>' + KES(cheapest) + '</b>' : 'Enter each supplier\'s reply in the boxes.'}${Q.length > 1 && splitTotal && (cheapest == null || splitTotal < cheapest) ? ` · Buying each item from its cheapest supplier: <b>${KES(splitTotal)}</b>` : ''}</p>
${rec ? `<p class="ok">Site manager recommends <b>${esc(sn(rec.supplier_id))}</b>${rq.recommendation_note ? ': ' + esc(rq.recommendation_note) : ''}</p>` : ''}
<table id="qgrid"><tr><th>Item</th><th class="n">Qty</th>${Q.map(q => `<th>${esc(sn(q.supplier_id))}${q.id === rq.recommended_quote ? ' ⭐' : ''}${q.status === 'chosen' ? '<br>' + UI.chip('Ordered', 'ok') : ''}</th>`).join('')}</tr>
${I.map(i => `<tr><td>${esc(i.description)}<br><small class="sub">${esc(i.unit || '')}</small></td><td class="n">${Number(i.qty).toLocaleString()}</td>${Q.map(q => { const p = price(q, i); return `<td><input type="number" step="any" data-q="${q.id}" data-i="${i.id}" value="${p ?? ''}" ${canEdit ? '' : 'disabled'} style="min-width:80px;${p != null && p === best[i.id] ? 'background:#dcfce7;font-weight:700' : ''}"></td>`; }).join('')}</tr>`).join('')}
<tr class="tot"><th>Total</th><th></th>${Q.map(q => `<th class="${full(q) && total(q) === cheapest ? 'ok' : ''}">${KES(total(q))}${full(q) ? '' : `<br><small class="warn">${priced(q)} of ${I.length} priced</small>`}</th>`).join('')}</tr></table>
${Q.length ? '' : '<p class="sub">No supplier has been asked yet. Send the WhatsApp request first; the supplier columns appear here.</p>'}</div>` +
    (canEdit ? Q.map(q => { const s = supOf(q.supplier_id); return `<div class="box" data-qc="${q.id}"><b>${esc(s.name || '')}</b> ${q.status === 'chosen' ? UI.chip('Ordered', 'ok') : UI.chip(q.status === 'quoted' ? 'Quote received' : 'Waiting for reply', q.status === 'quoted' ? 'ok' : 'mid')}
<div class="row"><div><label>Delivery (days)</label><input type="number" class="qd" value="${q.delivery_days ?? ''}"></div><div><label>Payment methods they accept</label><input class="qp" value="${esc(q.payment_methods || s.payment_methods || '')}"></div>
<div><label>Quote valid until</label><input type="date" class="qv" value="${q.valid_until || ''}"></div><div><label>Our account balance with them (KES)</label><input type="number" class="qb" value="${q.account_balance ?? ''}"></div><div><label>Balance due date</label><input type="date" class="qbd" value="${q.balance_due_date || ''}"></div></div>
<label>Note</label><input class="qn" value="${esc(q.note || '')}">${q.account_balance > 0 && q.balance_due_date && q.balance_due_date < today() ? '<p class="warn">Their account is overdue. Clear it before ordering more on credit.</p>' : ''}
<div class="err qe"></div><button class="mini" data-act="saveq">Save quote</button>
${P.role === 'site_manager' ? ` <button class="mini" data-act="recommend">${q.id === rq.recommended_quote ? 'Recommended' : 'Recommend this supplier'}</button>` : ''}
${canAct && q.status !== 'chosen' ? ` <button class="mini fon" data-act="po" ${priced(q) ? '' : 'disabled'}>Order from ${esc(s.name || 'supplier')} (${KES(total(q))})</button>` : ''}
 <button class="mini" data-act="delq">Remove</button></div>`; }).join('') : '') +
    (canAct && Q.length > 1 && splitTotal ? `<div class="box"><button class="mini fon" data-act="split">Order each item from its cheapest supplier (${KES(splitTotal)})</button><p class="sub">Makes one order per supplier. Check delivery times and account balances first. A lower price is not always the better deal.</p></div>` : '');

  $('qr').onchange = () => { sessionStorage.setItem('pur_req', $('qr').value); purQuoteTab(el); };
  const gi = (c, s) => c.querySelector(s).value;
  if ($('ns_go')) $('ns_go').onclick = async () => { const n = $('ns_n').value.trim(); if (!n) return purErr({ message: 'Enter the name' }, $('ns_e')); const { error } = await db.from('suppliers').insert({ name: n, whatsapp: $('ns_w').value.trim() || null, phone: $('ns_w').value.trim() || null, payment_methods: $('ns_p').value.trim() || null }); if (error) return purErr(error, $('ns_e')); purQuoteTab(el); };
  const saveQ = async c => {
    const id = c.dataset.qc, rows = [...document.querySelectorAll(`#qgrid input[data-q="${id}"]`)], upserts = [], dels = []; let any = false;
    rows.forEach(r => { if (r.value === '') dels.push(r.dataset.i); else { any = true; upserts.push({ site_id: SITE, quote_id: id, item_id: r.dataset.i, unit_price: +r.value, available: true }); } });
    if (upserts.length) { const u = await db.from('supplier_quote_lines').upsert(upserts, { onConflict: 'quote_id,item_id' }); if (u.error) return u.error; }
    if (dels.length) await db.from('supplier_quote_lines').delete().eq('quote_id', id).in('item_id', dels);
    const n = v => v === '' ? null : +v, d = v => v || null;
    const { error } = await db.from('supplier_quotes').update({ status: any ? 'quoted' : 'requested', delivery_days: n(gi(c, '.qd')), payment_methods: d(gi(c, '.qp')), valid_until: d(gi(c, '.qv')), account_balance: n(gi(c, '.qb')), balance_due_date: d(gi(c, '.qbd')), note: d(gi(c, '.qn')) }).eq('id', id);
    return error;
  };
  const makePO = async (supplierId, quoteIds, lines, terms) => {
    const t = lines.reduce((a, l) => a + l.qty * l.unit_price, 0);
    const { data: po, error } = await db.from('purchase_orders').insert({ site_id: SITE, requisition_id: rid, quote_id: quoteIds[0] || null, supplier_id: supplierId, payment_terms: terms || null, deliver_by: rq.needed_by, total: t }).select().single(); if (error) return error;
    const r = await db.from('purchase_order_items').insert(lines.map(l => ({ site_id: SITE, po_id: po.id, description: l.description, unit: l.unit, qty: l.qty, unit_price: l.unit_price }))); if (r.error) return r.error;
    await db.from('supplier_quotes').update({ status: 'chosen' }).in('id', quoteIds); await db.from('purchase_requisitions').update({ status: 'po_issued' }).eq('id', rid); return null;
  };
  el.onclick = async e => {
    const rf = e.target.closest('[data-rfq]');   // opening WhatsApp also records that the request went out
    if (rf) { const sid = rf.dataset.rfq; if (!asked.has(sid)) { const { error } = await db.from('supplier_quotes').insert({ site_id: SITE, requisition_id: rid, supplier_id: sid, rfq_sent_at: new Date().toISOString(), entered_by: P.id });
      if (!error) { if (rq.status === 'approved') await db.from('purchase_requisitions').update({ status: 'rfq_sent' }).eq('id', rid); setTimeout(() => purQuoteTab(el), 1200); } } return; }
    const act = e.target.dataset.act; if (!act) return; const c = e.target.closest('[data-qc]'), id = c && c.dataset.qc;
    if (act === 'saveq') { const err = await saveQ(c); if (err) return purErr(err, c.querySelector('.qe')); UI.toast('Quote saved'); return purQuoteTab(el); }
    if (act === 'delq') { if (!confirm('Remove this supplier from the comparison?')) return; const { error } = await db.from('supplier_quotes').delete().eq('id', id); if (error) return alert(error.message); return purQuoteTab(el); }
    if (act === 'recommend') { const n = prompt('Why this supplier? (price, delivery, trust)') ; if (n === null) return; const { error } = await db.from('purchase_requisitions').update({ recommended_quote: id, recommendation_note: n || null }).eq('id', rid); if (error) return alert(error.message); return purQuoteTab(el); }
    if (act === 'po') { const q = Q.find(x => x.id === id), lines = I.filter(i => price(q, i) != null).map(i => ({ description: i.description, unit: i.unit, qty: i.qty, unit_price: price(q, i) }));
      if (!confirm(`Order ${lines.length} of ${I.length} items from ${sn(q.supplier_id)} for ${KES(total(q))}?`)) return; const err = await makePO(q.supplier_id, [q.id], lines, q.payment_methods); if (err) return alert(err.message); UI.toast('Order issued'); return showTab(tabsFor('purchasing').findIndex(t => t.id === 'po')); }
    if (act === 'split') { const by = {}; I.forEach(i => { let b = null; Q.forEach(q => { const p = price(q, i); if (p != null && (!b || p < b.p)) b = { q, p }; }); if (b) (by[b.q.id] = by[b.q.id] || { q: b.q, L: [] }).L.push({ description: i.description, unit: i.unit, qty: i.qty, unit_price: b.p }); });
      const parts = Object.values(by); if (!confirm('Make ' + parts.length + ' order(s)?\n' + parts.map(p => `${sn(p.q.supplier_id)}: ${p.L.length} items, ${KES(p.L.reduce((a, l) => a + l.qty * l.unit_price, 0))}`).join('\n'))) return;
      for (const p of parts) { const err = await makePO(p.q.supplier_id, [p.q.id], p.L, p.q.payment_methods); if (err) return alert(err.message); } UI.toast('Orders issued'); return showTab(tabsFor('purchasing').findIndex(t => t.id === 'po')); }
  };
}

// ---------------- 3. Purchase orders, verified delivery, rating ----------------
async function purOrderTab(el) {
  if (P.role === 'client') return el.innerHTML = '<div class="box sub">Purchase orders are handled by the contractor.</div>';
  const mg = PUR.includes(P.role), fm = P.role === 'foreman';
  const [o, it, sup, rt, cd] = await Promise.all([db.from('purchase_orders').select('*').eq('site_id', SITE).order('created_at', { ascending: false }), db.from('purchase_order_items').select('*').eq('site_id', SITE),
    db.from('suppliers').select('*'), db.from('supplier_ratings').select('po_id').eq('rated_by', P.id), mg ? db.from('po_codes').select('*').eq('site_id', SITE) : { data: [] }]);
  if (o.error) throw o.error; const O = o.data || [], I = it.data || [], SU = Object.fromEntries((sup.data || []).map(s => [s.id, s])), rated = new Set((rt.data || []).map(r => r.po_id)), CODE = Object.fromEntries((cd.data || []).map(c => [c.po_id, c.code]));
  const site = siteName(), items = id => I.filter(x => x.po_id === id), open = x => ['issued', 'part_delivered'].includes(x.status);
  const poText = x => `Hello ${(SU[x.supplier_id] || {}).contact_person || (SU[x.supplier_id] || {}).name || ''},\n*Purchase order ${x.po_no}* for ${site}\n\n${items(x.id).map((i, n) => `${n + 1}. ${i.description} - ${Number(i.qty).toLocaleString()}${i.unit ? ' ' + i.unit : ''} @ KES ${Number(i.unit_price).toLocaleString()}`).join('\n')}\n\nTotal: KES ${Math.round(x.total).toLocaleString()}\n${x.deliver_by ? 'Deliver by: ' + D(x.deliver_by) + '\n' : ''}${x.payment_terms ? 'Payment: ' + x.payment_terms + '\n' : ''}\n*Delivery code: ${CODE[x.id] || ''}*\nPlease give this code to our foreman when you deliver. We cannot receive goods without it, and please attach a delivery note.`;
  const rateForm = x => `<div class="box" style="background:#f9fafb"><b>Rate ${esc((SU[x.supplier_id] || {}).name || 'supplier')}</b><div class="row">${[['price', 'Price'], ['delivery', 'On time'], ['quality', 'Quality'], ['accuracy', 'Right quantity']].map(([k, l]) => `<div><label>${l}</label><select class="rt_${k}">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n}</option>`).join('')}</select></div>`).join('')}</div><input class="rt_note" placeholder="Comment (optional)"><button class="mini" data-act="rate">Save rating</button></div>`;
  el.innerHTML = kp([['Open orders', O.filter(open).length], ['Open value', KES(sum(O.filter(open), 'total'))], ['Delivered', O.filter(x => x.status === 'delivered').length], ['Total ordered', KES(sum(O.filter(x => x.status !== 'cancelled'), 'total'))]]) +
    (O.map(x => { const L = items(x.id), st = PO_ST[x.status], s = SU[x.supplier_id] || {}; return `<div class="box" data-po="${x.id}"><b>${esc(x.po_no)} · ${esc(s.name || '')}</b> ${UI.chip(st[0], st[1])}${mg ? `<span style="float:right"><b>${KES(x.total)}</b></span>` : ''}
<br><span class="sub">${x.deliver_by ? 'Deliver by ' + D(x.deliver_by) : ''}${x.payment_terms ? ' · Pay: ' + esc(x.payment_terms) : ''}</span>
<div class="scroll"><table><tr><th>Item</th><th class="n">Ordered</th><th class="n">Received</th>${mg ? '<th class="n">Price</th>' : ''}</tr>${L.map(i => `<tr><td>${esc(i.description)}</td><td class="n">${Number(i.qty).toLocaleString()} ${esc(i.unit || '')}</td><td class="n ${i.qty_received < i.qty && x.status === 'part_delivered' ? 'warn' : ''}">${Number(i.qty_received).toLocaleString()}</td>${mg ? `<td class="n">${Number(i.unit_price).toLocaleString()}</td>` : ''}</tr>`).join('')}</table></div>
${mg && open(x) ? `<p>Delivery code: <b style="font-size:18px;letter-spacing:2px">${esc(CODE[x.id] || '-')}</b> <small class="sub">(sent only to the supplier; the foreman cannot see it)</small></p>` : ''}
${x.receive_note ? `<p class="sub">Delivery note: ${esc(x.receive_note)}</p>` : ''}
${mg && open(x) ? `${waBtn(s.whatsapp, poText(x), 'Send order on WhatsApp')} ` : ''}${mg ? `<button class="mini" data-act="print">Print / PDF</button> ` : ''}${mg && open(x) ? `<button class="mini" data-act="cancel">Cancel order</button>` : ''}
${(mg || fm) && open(x) ? `<details style="margin-top:8px"><summary><b>Receive delivery</b></summary><p class="sub">Enter the code the driver gives you and the quantity that actually arrived this time.</p><div class="row">${L.map(i => `<div><label>${esc(i.description)} (${Number(i.qty - i.qty_received).toLocaleString()} left)</label><input type="number" step="any" min="0" class="rc_q" data-id="${i.id}"></div>`).join('')}<div><label>Delivery code from driver</label><input class="rc_c" autocapitalize="characters" maxlength="8"></div></div><input class="rc_n" placeholder="Delivery note no. or comment (damages, shortages)" style="width:100%"><div class="err rc_e"></div><button class="mini fon" data-act="receive">Confirm received</button></details>` : ''}
${(mg || fm) && x.status === 'delivered' && !rated.has(x.id) ? rateForm(x) : ''}</div>`; }).join('') || '<div class="box sub">No purchase orders yet. They are made from the Quotes tab.</div>');

  el.onclick = async e => {
    const act = e.target.dataset.act, c = e.target.closest('[data-po]'); if (!act || !c) return; const id = c.dataset.po, x = O.find(y => y.id === id);
    if (act === 'print') { const s = SU[x.supplier_id] || {}, L = items(id); return UI.printDoc('Purchase order ' + x.po_no, `<h3>Supplier</h3><p>${esc(s.name || '')}${s.phone ? ' · ' + esc(s.phone) : ''}</p><h3>Items</h3>` + tableHTML(['#', 'Item', 'Unit', 'Qty', 'Unit price', 'Amount'], L.map((i, n) => [n + 1, i.description, i.unit || '', num0(i.qty), num0(i.unit_price), num0(i.qty * i.unit_price)])) + `<div class="kpi"><div>Order total<b>${KES(x.total)}</b></div><div>Deliver by<b>${x.deliver_by ? D(x.deliver_by) : '-'}</b></div><div>Payment<b>${esc(x.payment_terms || '-')}</b></div></div><p class="sub">Delivery must be accompanied by a delivery note and the delivery code sent to the supplier.</p>`, { sub: 'Project: ' + siteName(), meta: [['Order no.', x.po_no], ['Date', D(String(x.created_at).slice(0, 10))]], sign: true }); }
    if (act === 'cancel') { if (!confirm('Cancel this order?')) return; const { error } = await db.from('purchase_orders').update({ status: 'cancelled' }).eq('id', id); if (error) return alert(error.message); return purOrderTab(el); }
    if (act === 'receive') { const lines = [...c.querySelectorAll('.rc_q')].filter(i => +i.value > 0).map(i => ({ id: i.dataset.id, qty: +i.value })), err = c.querySelector('.rc_e'); err.textContent = '';
      if (!lines.length) return err.textContent = 'Enter the quantity received'; const code = c.querySelector('.rc_c').value; if (!code.trim()) return err.textContent = 'Enter the delivery code from the driver';
      const { data, error } = await db.rpc('receive_po', { p_po: id, p_code: code, p_lines: lines, p_note: c.querySelector('.rc_n').value || null }); if (error) return err.textContent = error.message; UI.toast(data === 'delivered' ? 'Fully delivered' : 'Part delivery recorded'); return purOrderTab(el); }
    if (act === 'rate') { const g = k => +c.querySelector('.rt_' + k).value; const { error } = await db.from('supplier_ratings').insert({ site_id: SITE, supplier_id: x.supplier_id, po_id: id, price: g('price'), delivery: g('delivery'), quality: g('quality'), accuracy: g('accuracy'), note: c.querySelector('.rt_note').value || null }); if (error) return alert(error.message); UI.toast('Thanks'); return purOrderTab(el); }
  };
}

// ---------------- 4. Supplier list and scorecard ----------------
async function purSupplierTab(el) {
  if (P.role === 'client') return el.innerHTML = '<div class="box sub">Suppliers are handled by the contractor.</div>';
  const mg = PUR.includes(P.role);
  const [s, sc, po] = await Promise.all([db.from('suppliers').select('*').order('name'), db.from('v_supplier_scores').select('*'), mg ? db.from('purchase_orders').select('supplier_id,total,status') : { data: [] }]);
  if (s.error) throw s.error; const SC = Object.fromEntries((sc.data || []).map(x => [x.supplier_id, x])), spent = {}; (po.data || []).filter(x => x.status !== 'cancelled').forEach(x => spent[x.supplier_id] = (spent[x.supplier_id] || 0) + +x.total);
  const inl = (r, k, ph) => mg ? `<input data-u="${r.id}" data-k="${k}" value="${esc(r[k] || '')}" placeholder="${ph || ''}">` : esc(r[k] || '-');
  el.innerHTML = `<p class="sub">Contacts, payment methods and ratings. Ratings come from delivered orders (price, on time, quality, right quantity).</p>
${mg ? `<div class="box"><b>Add supplier</b><div class="row"><div><label>Name</label><input id="sp_n"></div><div><label>WhatsApp number</label><input id="sp_w" placeholder="0712 345 678"></div><div><label>Contact person</label><input id="sp_c"></div><div><label>Payment methods</label><input id="sp_p" placeholder="M-Pesa till, bank, cheque"></div><div><label>Usual terms</label><input id="sp_t" placeholder="Cash, 30 days credit"></div></div><div class="err" id="sp_e"></div><button class="mini" id="sp_go">Save</button></div>` : ''}
<div class="box scroll"><h3>Suppliers</h3><table><tr><th>Supplier</th><th>WhatsApp</th><th>Contact</th><th>Payment methods</th><th>Terms</th><th>Rating</th>${mg ? '<th class="n">Ordered</th>' : ''}</tr>${(s.data || []).map(r => { const c = SC[r.id]; return `<tr><td>${esc(r.name)}</td><td>${inl(r, 'whatsapp')}</td><td>${inl(r, 'contact_person')}</td><td>${inl(r, 'payment_methods')}</td><td>${inl(r, 'payment_terms')}</td>
<td>${c ? `${stars(c.overall)}<br><small class="sub">price ${c.price} · on time ${c.delivery} · quality ${c.quality} · quantity ${c.accuracy} (${c.ratings} rating${c.ratings > 1 ? 's' : ''})</small>` : '<small class="sub">not rated yet</small>'}</td>${mg ? `<td class="n">${KES(spent[r.id] || 0)}</td>` : ''}</tr>`; }).join('') || '<tr><td colspan="7">No suppliers yet.</td></tr>'}</table></div>`;
  if ($('sp_go')) $('sp_go').onclick = async () => { const n = $('sp_n').value.trim(); if (!n) return purErr({ message: 'Enter the name' }, $('sp_e')); const w = $('sp_w').value.trim() || null;
    const { error } = await db.from('suppliers').insert({ name: n, whatsapp: w, phone: w, contact_person: $('sp_c').value.trim() || null, payment_methods: $('sp_p').value.trim() || null, payment_terms: $('sp_t').value.trim() || null }); if (error) return purErr(error, $('sp_e')); purSupplierTab(el); };
  el.onchange = async e => { const t = e.target, id = t.dataset.u; if (!id) return; const v = t.value.trim() || null, u = { [t.dataset.k]: v }; if (t.dataset.k === 'whatsapp') u.phone = v; const { error } = await db.from('suppliers').update(u).eq('id', id); if (error) alert(error.message); else UI.toast('Saved'); };
}
