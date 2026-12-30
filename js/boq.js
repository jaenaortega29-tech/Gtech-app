// BOQ tracker, M-Pesa paste, payment ledger.
// Paste an M-Pesa (or bank) message, choose the BOQ item (e.g. Formwork), and the system records the payment,
// tallies the balance left on that item and writes the line in the ledger with its date.

// ---------- reading M-Pesa / bank messages ----------
const MP_STOP = new Set(['the', 'and', 'for', 'with', 'from', 'work', 'works', 'payment', 'paid', 'pay', 'dear', 'you', 'have', 'mpesa', 'ref', 'account', 'bank', 'kenya', 'plc', 'through', 'deposited', 'confirmed', 'sent', 'ksh', 'kes', 'balance', 'transaction', 'cost']);
const mpWords = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !/^\d+$/.test(w) && !MP_STOP.has(w));

// One pasted block can hold many messages. A new message starts after a blank line, at "Dear ...", or at "CODE Confirmed".
function splitMpesa(text) {
  const t = String(text || '').replace(/\r/g, '').trim(); if (!t) return [];
  const out = [];
  t.split(/\n\s*\n+/).forEach(p => p.split(/\n(?=\s*(?:Dear\s|[A-Z0-9]{10}\s+confirmed))/i).forEach(x => { if (x.trim()) out.push(x.trim()); }));
  return out;
}

// Text typed after the message tells us what it is for: "=> formwork", "#formwork", or any lines after the first one.
function mpesaHint(chunk) {
  let m = chunk.match(/(?:=>|->|→|#)\s*([^\n]+)\s*$/); if (m) return { body: chunk.slice(0, m.index), hint: m[1].trim() };
  const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length > 1) return { body: lines[0], hint: lines.slice(1).join(' ') };
  return { body: chunk, hint: '' };
}

function parseMpesaOne(chunk) {
  const { body, hint } = mpesaHint(chunk), t = body.replace(/\s+/g, ' ').trim();
  const r = { raw: chunk.trim(), hint, code: '', amount: 0, date: '', phone: '', payee: '', direction: 'out', note: '' };
  let m = t.match(/\bref(?:erence)?\.?:?\s*([A-Z0-9]{10})\b/i) || t.match(/^\s*([A-Z0-9]{10})\s+confirmed/i)
    || t.match(/\b((?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{10})\b/);
  if (m) r.code = m[1].toUpperCase();
  m = t.match(/(?:KES|KSH|KSHS)\.?\s*([\d,]+(?:\.\d+)?)/i); if (m) r.amount = parseFloat(m[1].replace(/,/g, '')) || 0;
  m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; r.date = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = t.match(/(?:\+?254|\b0)[17]\d{8}\b/); if (m) r.phone = m[0];
  if (/you have received|has sent you|received\s+(?:KES|KSH)/i.test(t)) r.direction = 'in';
  const end = '(?=\\s+(?:through|via|on|at)\\s|\\.\\s|\\.$|$)';
  m = t.match(new RegExp('account\\s+\\S+\\s+for\\s+(.+?)' + end, 'i'))
    || t.match(new RegExp('(?:sent|paid)\\s+to\\s+(.+?)(?:\\s+(?:\\+?254|0)\\d{8,9})?(?=\\s+on\\s+\\d|\\.\\s|\\.$|$)', 'i'))
    || t.match(new RegExp('from\\s+(.+?)(?:\\s+(?:\\+?254|0)\\d{8,9})?(?=\\s+on\\s+\\d|\\.\\s|\\.$|$)', 'i'));
  if (m) r.payee = m[1].replace(/\s+/g, ' ').trim();
  m = t.match(/account\s+(\S+)/i); const bank = t.match(/through\s+(.+?)(?:\.\s|\.$|$)/i);
  r.note = [m ? 'Account ' + m[1].replace(/\.$/, '') : '', bank ? bank[1] : ''].filter(Boolean).join(', ');
  return r;
}
const parseMpesa = text => splitMpesa(text).map(parseMpesaOne).filter(r => r.amount > 0 || r.code);

// Pick the BOQ item whose words best match what the person typed (e.g. "formwork")
function matchBoq(items, hint) {
  const hw = mpWords(hint); if (!hw.length) return null; let best = null, bs = 0;
  items.forEach(it => {
    const iw = [...new Set(mpWords((it.description || '') + ' ' + (it.section || '')))]; let s = 0;
    hw.forEach(w => { if (iw.includes(w)) s += 3; else if (w.length > 3 && iw.some(x => x.length > 3 && (x.startsWith(w) || w.startsWith(x)))) s += 1; });
    if (s > bs) { bs = s; best = it; }
  });
  return bs > 0 ? best : null;
}

// ---------- shared helpers ----------
const boqLabel = b => [b.item_no, b.description].filter(Boolean).join(' ') + (b.section ? ` (${b.section})` : '');
const boqOptions = (items, sel) => {
  const g = {};
  items.forEach(b => { const k = (b.kind === 'labour' ? 'Labour BOQ' : 'BOQ') + (b.section ? ' / ' + b.section : ''); (g[k] = g[k] || []).push(b); });
  return Object.entries(g).map(([k, a]) => `<optgroup label="${esc(k)}">${a.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc([b.item_no, b.description].filter(Boolean).join(' '))} - left ${Math.round(b.balance).toLocaleString()}</option>`).join('')}</optgroup>`).join('');
};
const pct = (a, b) => b > 0 ? Math.round(a / b * 100) : (a > 0 ? 100 : 0);
const recordPayment = o => db.rpc('record_mpesa_entry', {
  p_site: SITE, p_code: o.code || null, p_amount: o.amount, p_date: o.date || today(), p_phone: o.phone || null, p_payee: o.payee || null,
  p_direction: o.direction || 'out', p_dest: o.dest || 'boq', p_boq: o.boq || null, p_category: o.category || null, p_note: o.note || null,
  p_raw: o.raw || null, p_method: o.method || 'mpesa', p_source: o.source || 'manual'
});
async function boqStatus(kind) {
  let q = db.from('v_boq_status').select('*').eq('site_id', SITE).order('created_at', { ascending: true });
  if (kind) q = q.eq('kind', kind);
  const { data, error } = await q; if (error) throw error;
  return (data || []).map(b => ({ ...b, budget: +b.budget, paid: +b.paid, balance: +b.balance, qty: +b.qty, rate: +b.rate }));
}

// ---------- Paste M-Pesa ----------
async function mpesaPasteTab(el) {
  const items = await boqStatus(); const rows = [];
  const canClient = FIN.includes(P.role);
  el.innerHTML = `<div class="box"><b>Paste M-Pesa or bank messages</b>
 <p class="sub">Paste one or many messages. To say what a payment is for, add <b>=> formwork</b> after the message (or on the next line), or pick it below. The system reads the code, amount, date and name, charges the BOQ item, works out the balance left and writes it in the ledger.</p>
 <textarea id="pmt" rows="5" style="width:100%" placeholder="Dear Josphat Mbugua Kagiri, You have deposited KES2500.0 MPESA ref: TBP0ELKDRU to account XX6225 for CAROLYNE MUGURE WANYOIKE through Absa Bank Kenya PLC => formwork"></textarea>
 <div class="row" style="margin-top:6px"><div><label>Charge all unassigned to (type a word, e.g. formwork)</label><input id="pall" placeholder="formwork"></div><div><label>&nbsp;</label><button class="mini" id="pread">Read messages</button></div></div>
 <div class="err" id="perr"></div></div><div id="plist"></div>`;
  const err = m => $('perr').innerHTML = m;

  const draw = () => {
    if (!rows.length) { $('plist').innerHTML = ''; return; }
    // running balance per BOQ item inside this batch
    const add = {};
    $('plist').innerHTML = `<div class="box"><b>Check and save</b> <span class="sub">(${rows.length} message${rows.length > 1 ? 's' : ''})</span></div>` + rows.map((r, i) => {
      const it = items.find(x => x.id === r.boq), inc = r.inc && r.dest === 'boq' && it ? (add[it.id] = (add[it.id] || 0) + (+r.amount || 0)) : 0;
      const after = it ? it.paid + (add[it.id] || 0) : 0, left = it ? it.budget - after : 0;
      const prev = r.dest !== 'boq' ? `<small class="sub">${r.dest === 'client' ? 'Saved as a client payment received.' : 'Only the M-Pesa record is kept.'}</small>`
        : it ? `<small class="${left < 0 ? 'warn' : 'ok'}"><b>${esc(it.description)}</b>: budget ${Math.round(it.budget).toLocaleString()} · paid before ${Math.round(it.paid).toLocaleString()} · after this ${Math.round(after).toLocaleString()} · <b>balance ${Math.round(left).toLocaleString()}</b>${left < 0 ? ' (over budget)' : ''}</small>`
          : '<small class="sub">No BOQ item chosen: this is saved as a plain payment line under the label below.</small>';
      return `<div class="box" data-i="${i}" style="${r.inc ? '' : 'opacity:.55'}">
 <div class="row"><div><label><input type="checkbox" class="inc" style="width:auto" ${r.inc ? 'checked' : ''}> Save this one</label></div>
 <div><label>M-Pesa code</label><input class="code" maxlength="10" value="${esc(r.code)}" style="text-transform:uppercase"></div>
 <div><label>Amount</label><input class="amt" type="number" step="any" value="${r.amount || ''}"></div>
 <div><label>Date</label><input class="dt" type="date" value="${r.date || today()}"></div>
 <div><label>Paid to / from</label><input class="pay" value="${esc(r.payee)}"></div></div>
 <div class="row"><div><label>Record as</label><select class="dest"><option value="boq" ${r.dest === 'boq' ? 'selected' : ''}>Payment out (BOQ / ledger)</option>${canClient ? `<option value="client" ${r.dest === 'client' ? 'selected' : ''}>Client payment received</option>` : ''}<option value="log" ${r.dest === 'log' ? 'selected' : ''}>M-Pesa record only</option></select></div>
 ${r.dest === 'boq' ? `<div><label>Type a word to find the item</label><input class="hint" value="${esc(r.hint)}" placeholder="formwork"></div>
 <div style="grid-column:span 2"><label>Charge to BOQ item</label><select class="boq"><option value="">None: plain payment line</option>${boqOptions(items, r.boq)}</select></div>
 ${r.boq ? '' : `<div><label>Label for the plain line</label><input class="cat" value="${esc(r.category || '')}" placeholder="e.g. Fuel"></div>`}` : ''}</div>
 <div class="row"><div style="grid-column:1/-1"><label>Note</label><input class="note" value="${esc(r.note)}"></div></div>
 ${prev}${r.err ? `<div class="err">${esc(r.err)}</div>` : ''}${r.done ? '<div class="ok"><b>Saved</b></div>' : ''}</div>`;
    }).join('') + `<div class="err" id="perr2"></div><button id="psave">Save selected payments</button>`;
  };

  const setHint = (r, hint) => { r.hint = hint; const m = matchBoq(items, hint); if (m) r.boq = m.id; else if (!hint) r.boq = ''; if (m && !r.category) r.category = ''; };

  $('pread').onclick = () => {
    err(''); const parsed = parseMpesa($('pmt').value);
    if (!parsed.length) return err('No M-Pesa message could be read. Paste the full message text.');
    const all = $('pall').value.trim(); rows.length = 0;
    parsed.forEach(p => { const r = { ...p, inc: true, dest: p.direction === 'in' && canClient ? 'client' : 'boq', boq: '', category: '' }; setHint(r, p.hint || all); rows.push(r); });
    const bad = rows.filter(r => !r.amount).length; if (bad) err(`${bad} message${bad > 1 ? 's' : ''} had no amount we could read. Type it in.`);
    draw();
  };

  const rowOf = e => rows[+e.target.closest('[data-i]').dataset.i];
  el.onchange = e => {
    const c = e.target.className; if (!e.target.closest('[data-i]')) return; const r = rowOf(e);
    if (c === 'inc') r.inc = e.target.checked; else if (c === 'code') r.code = e.target.value.trim().toUpperCase(); else if (c === 'amt') r.amount = +e.target.value || 0;
    else if (c === 'dt') r.date = e.target.value; else if (c === 'pay') r.payee = e.target.value; else if (c === 'note') r.note = e.target.value;
    else if (c === 'dest') r.dest = e.target.value; else if (c === 'boq') { r.boq = e.target.value; } else if (c === 'cat') r.category = e.target.value;
    else if (c === 'hint') setHint(r, e.target.value);
    draw();
  };

  el.onclick = async e => {
    if (e.target.id !== 'psave') return; const er = m => $('perr2').innerHTML = m; er('');
    const todo = rows.filter(r => r.inc && !r.done);
    if (!todo.length) return er('Nothing selected to save.');
    const over = [...new Set(todo.filter(r => r.dest === 'boq' && r.boq).map(r => r.boq))].filter(id => {
      const it = items.find(x => x.id === id), sp = todo.filter(r => r.boq === id && r.dest === 'boq').reduce((a, r) => a + (+r.amount || 0), 0); return it && it.paid + sp > it.budget; });
    if (over.length && !confirm('This goes over the budget of: ' + over.map(id => items.find(x => x.id === id).description).join(', ') + '. Save anyway?')) return;
    e.target.disabled = true; let ok = 0, tot = 0;
    for (const r of todo) {
      r.err = '';
      if (!(r.amount > 0)) { r.err = 'Enter the amount'; continue; }
      const { data: nid, error } = await recordPayment({ code: r.code, amount: r.amount, date: r.date, phone: r.phone, payee: r.payee, direction: r.direction, dest: r.dest,
        boq: r.boq, category: r.category, note: r.note, raw: r.raw, source: 'mpesa_paste' });
      if (error) { r.err = error.message; continue; }
      if (nid && r.raw && r.dest !== 'log') await db.from(r.dest === 'client' ? 'client_payments' : 'boq_payments').update({ confirmation_text: r.raw }).eq('id', nid);
      r.done = true; r.inc = false; ok++; tot += +r.amount;
    }
    if (ok === todo.length) { await mpesaPasteTab(el); $('perr').innerHTML = `<span class="ok"><b>Saved ${ok} payment${ok > 1 ? 's' : ''}, KES ${Math.round(tot).toLocaleString()}.</b> The BOQ balances and ledger are updated.</span>`; return; }
    // some failed: refresh balances so the preview is right, keep the failed rows to fix
    const fresh = await boqStatus(); items.splice(0, items.length, ...fresh);
    draw(); $('perr2').innerHTML = `<span class="warn">${ok} saved, ${todo.length - ok} need fixing (see the red messages).</span>`;
  };
}

// ---------- BOQ tracker: budget, paid, balance per line ----------
async function boqTrackerTab(el, kindSel) {
  const kind = kindSel || el.dataset.kind || '', items = await boqStatus(kind || null); el.dataset.kind = kind;
  const can = MGMT.includes(P.role), budget = sum(items, 'budget'), paid = sum(items, 'paid'), over = items.filter(b => b.paid > b.budget && b.budget > 0);
  const secs = {}; items.forEach(b => (secs[b.section || 'No section'] = secs[b.section || 'No section'] || []).push(b));
  const hd = ['Section', 'Item', 'Description', 'Unit', 'Qty', 'Rate', 'Budget', 'Paid', 'Balance', '% used'], xr = items.map(b => [b.section || '', b.item_no || '', b.description, b.unit || '', b.qty, b.rate, Math.round(b.budget), Math.round(b.paid), Math.round(b.balance), pct(b.paid, b.budget) + '%']);
  el.innerHTML = kp([['Budget (BOQ)', KES(budget)], ['Paid so far', KES(paid)], ['Balance left', KES(budget - paid)], ['Budget used', pct(paid, budget) + '%'], ['Lines over budget', over.length]]) +
    `<div class="box"><div class="row"><div><label>Show</label><select id="tk"><option value="" ${!kind ? 'selected' : ''}>Main and labour BOQ</option><option value="main" ${kind === 'main' ? 'selected' : ''}>Main BOQ</option><option value="labour" ${kind === 'labour' ? 'selected' : ''}>Labour BOQ</option></select></div></div></div>` +
    (items.length ? Object.entries(secs).map(([s, a]) => `<div class="box scroll"><h3>${esc(s)} <small class="sub">budget ${Math.round(sum(a, 'budget')).toLocaleString()} · paid ${Math.round(sum(a, 'paid')).toLocaleString()} · left ${Math.round(sum(a, 'balance')).toLocaleString()}</small></h3>
 <table><tr><th>Item</th><th>Description</th><th>Budget</th><th>Paid</th><th>Balance</th><th style="min-width:110px">Used</th><th>Last paid</th><th></th></tr>${a.map(b => { const p = pct(b.paid, b.budget), o = b.paid > b.budget && b.budget > 0;
        return `<tr><td>${esc(b.item_no || '')}</td><td>${esc(b.description)}${b.kind === 'labour' ? ' <small class="sub">(labour)</small>' : ''}</td><td>${Math.round(b.budget).toLocaleString()}</td><td>${Math.round(b.paid).toLocaleString()}</td><td class="${o ? 'warn' : ''}"><b>${Math.round(b.balance).toLocaleString()}</b></td>
 <td><div class="bar" style="margin:0"><i style="width:${Math.min(100, p)}%;${o ? 'background:#b91c1c' : p >= 90 ? 'background:#eab308' : ''}"></i></div><small>${p}%</small></td><td>${D(b.last_paid)}</td>
 <td style="white-space:nowrap"><button class="mini" data-hist="${b.id}">History${b.payments ? ' (' + b.payments + ')' : ''}</button>${can ? ` <button class="mini" data-pay="${b.id}">+ Pay</button>` : ''}</td></tr><tr class="hide" id="h_${b.id}"><td colspan="8"></td></tr>`; }).join('')}</table></div>`).join('')
      : '<div class="box">No BOQ items yet. Add them in Money, then BOQ.</div>') +
    (feat('exports') && items.length ? '<div class="box"><button class="mini" id="xc">Excel (CSV)</button> <button class="mini" id="xp">PDF / Print</button></div>' : '');
  $('tk').onchange = () => boqTrackerTab(el, $('tk').value);
  const xc = el.querySelector('#xc'); if (xc) { xc.onclick = () => exportCSV('BOQ tracker', hd, xr); el.querySelector('#xp').onclick = () => printHTML('BOQ tracker', kp([['Budget', KES(budget)], ['Paid', KES(paid)], ['Balance', KES(budget - paid)]]) + tableHTML(hd, xr)); }
  el.onclick = async e => {
    const h = e.target.dataset.hist, p = e.target.dataset.pay;
    if (h) { const row = $('h_' + h); if (!row.classList.contains('hide')) { row.classList.add('hide'); return; }
      const { data } = await db.from('boq_payments').select('*').eq('boq_item_id', h).order('paid_on', { ascending: true }); const it = items.find(x => x.id === h); let run = 0;
      row.firstChild.innerHTML = (data || []).length ? `<table>${(data).map(x => { run += +x.amount; return `<tr><td>${D(x.paid_on)}</td><td>${esc(x.payee || '')}</td><td>${esc(x.ref || nm(x.method))}</td><td>${Number(x.amount).toLocaleString()}</td><td class="sub">balance ${Math.round(it.budget - run).toLocaleString()}</td></tr>`; }).join('')}</table>` : '<span class="sub">No payments yet.</span>';
      row.classList.remove('hide'); }
    if (p) { const it = items.find(x => x.id === p), a = prompt(`Amount paid for "${it.description}" (balance ${Math.round(it.balance).toLocaleString()})`); if (!a) return; const amt = parseFloat(String(a).replace(/,/g, ''));
      if (!(amt > 0)) return alert('Enter a valid amount');
      const ref = prompt('M-Pesa code or reference (optional)') || '', payee = prompt('Paid to (optional)') || '', code = /^[A-Za-z0-9]{10}$/.test(ref.trim()) && /\d/.test(ref) ? ref.trim() : '';
      const { error } = await recordPayment({ code, amount: amt, payee, boq: p, dest: 'boq', method: code ? 'mpesa' : 'cash', note: code ? '' : ref, source: 'manual' }); if (error) return alert(error.message); boqTrackerTab(el, kind); }
  };
}

const hasPf = x => !!(x.confirmation_text || x.cheque_no || x.receipt_no || x.proof_path || x.bank_name);
const pfHtml = (x, can) => `<div class="pf"><b>${esc(nm(x.method))}</b>${x.ref && x.method === 'mpesa' ? ' · Code ' + esc(x.ref) : ''}${x.cheque_no ? ' · Cheque ' + esc(x.cheque_no) : ''}${x.bank_name ? ' · ' + esc(x.bank_name) : ''}${x.receipt_no ? ' · Receipt ' + esc(x.receipt_no) : ''}${x.cheque_status ? ' · ' + (can ? `<select data-cs="${x.id}" style="width:auto;margin:0;padding:2px 6px">${['issued', 'cleared', 'bounced'].map(o => `<option value="${o}" ${o === x.cheque_status ? 'selected' : ''}>${nm(o)}</option>`).join('')}</select>` : nm(x.cheque_status)) : ''}${x.confirmation_text ? '\n' + esc(x.confirmation_text) : ''}</div>${x.proof_path ? `<a href="#" data-open="${esc(x.proof_path)}">View attached proof</a>` : ''}`;
// ---------- Payment ledger: every line, with the balance left on its BOQ item after it ----------
async function ledgerTab(el, f) {
  f = f || el._f || { from: '', to: '', item: '', q: '' }; el._f = f;
  const [items, pr] = await Promise.all([boqStatus(), db.from('boq_payments').select('*').eq('site_id', SITE).order('paid_on', { ascending: true }).order('created_at', { ascending: true })]);
  if (pr.error) throw pr.error;
  const all = pr.data || [], B = Object.fromEntries(items.map(b => [b.id, b])), cum = {}, can = MGMT.includes(P.role);
  all.forEach(x => { if (x.boq_item_id) { cum[x.boq_item_id] = (cum[x.boq_item_id] || 0) + +x.amount; x._left = B[x.boq_item_id] ? B[x.boq_item_id].budget - cum[x.boq_item_id] : null; } });
  const q = f.q.toLowerCase(), list = all.filter(x => (!f.from || x.paid_on >= f.from) && (!f.to || x.paid_on <= f.to) && (!f.item || (f.item === 'none' ? !x.boq_item_id : x.boq_item_id === f.item)) &&
    (!q || [x.payee, x.ref, x.note, x.category, B[x.boq_item_id] && B[x.boq_item_id].description].join(' ').toLowerCase().includes(q))).reverse();
  const lab = x => x.boq_item_id && B[x.boq_item_id] ? boqLabel(B[x.boq_item_id]) : (x.category || 'General payment');
  const hd = ['Date', 'BOQ item / label', 'Paid to', 'Method', 'Reference', 'Amount', 'Balance left on item', 'Note', 'Confirmation'], xr = list.map(x => [x.paid_on, lab(x), x.payee || '', x.method || '', x.ref || '', Number(x.amount), x._left != null ? Math.round(x._left) : '', x.note || '', [x.cheque_no ? 'Cheque ' + x.cheque_no : '', x.bank_name || '', x.receipt_no ? 'Receipt ' + x.receipt_no : '', (x.confirmation_text || '').replace(/\s+/g, ' ')].filter(Boolean).join(' | ')]);
  el.innerHTML = kp([['Payments in view', list.length], ['Total paid in view', KES(sum(list, 'amount'))], ['All payments to date', KES(sum(all, 'amount'))], ['Paid this week', KES(sum(all.filter(x => x.paid_on >= monday()), 'amount'))]]) +
    (can ? `<div class="box"><b>Add a payment line</b><p class="sub">Use this for cash, bank or any payment without an M-Pesa message. Pick a BOQ item to tally its balance, or leave it as a plain line.</p>
 <div class="row"><div><label>Date</label><input type="date" id="ld" value="${today()}"></div><div><label>Amount</label><input type="number" step="any" id="la"></div>
 <div style="grid-column:span 2"><label>BOQ item</label><select id="lb"><option value="">None: plain payment line</option>${boqOptions(items)}</select></div>
 <div><label>Label (plain line)</label><input id="lc" placeholder="e.g. Fuel"></div><div><label>Paid to</label><input id="lp"></div>
 <div><label>Method</label><select id="lm">${PAY.map(o => `<option value="${o}">${nm(o)}</option>`).join('')}</select></div>
 <div class="pm pm-mpesa pm-bank"><label>M-Pesa code / bank ref</label><input id="lr" style="text-transform:uppercase"></div>
 <div class="pm pm-bank pm-cheque"><label>Bank</label><input id="lbk" placeholder="e.g. Absa, KCB"></div>
 <div class="pm pm-cheque"><label>Cheque no.</label><input id="lcq"></div>
 <div class="pm pm-cheque"><label>Cheque status</label><select id="lcs"><option value="issued">Issued</option><option value="cleared">Cleared</option><option value="bounced">Bounced</option></select></div>
 <div class="pm pm-cash"><label>Receipt no.</label><input id="lrc"></div>
 <div style="grid-column:1/-1"><label>Confirmation: paste the M-Pesa or bank message, or write the cheque / cash details (who received it, when)</label><textarea id="lmsg" rows="3" style="width:100%" placeholder="e.g. TBP0ELKDRU Confirmed. KES2,500.00 paid to ..."></textarea><small class="sub">Pasting an M-Pesa message fills the code, amount, date and name for you.</small></div>
 <div style="grid-column:span 2"><label>Attach proof (photo of cheque, receipt or screenshot)</label><input type="file" id="lpf" accept="image/*,application/pdf"></div></div>
 <div class="err" id="lerr"></div><button class="mini" id="lgo">Save line</button></div>` : '') +
    `<div class="box"><div class="row"><div><label>From</label><input type="date" id="ff" value="${f.from}"></div><div><label>To</label><input type="date" id="ft" value="${f.to}"></div>
 <div><label>BOQ item</label><select id="fi"><option value="">All</option><option value="none" ${f.item === 'none' ? 'selected' : ''}>Plain lines only</option>${items.map(b => `<option value="${b.id}" ${f.item === b.id ? 'selected' : ''}>${esc(b.description)}</option>`).join('')}</select></div>
 <div><label>Search</label><input id="fq" value="${esc(f.q)}" placeholder="name, code, note"></div></div></div>` +
    `<div class="box scroll"><h3>Ledger ${feat('exports') ? '<button class="mini" id="xc">Excel (CSV)</button> <button class="mini" id="xp">PDF / Print</button>' : ''}</h3><table><tr><th>Date</th><th>For</th><th>Paid to</th><th>Ref</th><th>Amount</th><th>Left on item</th>${can ? '<th></th>' : ''}</tr>` +
    (list.map(x => `<tr><td>${D(x.paid_on)}</td><td>${esc(lab(x))}${x.source === 'mpesa_paste' ? ' <small class="sub">M-Pesa</small>' : ''}${x.note ? `<br><small class="sub">${esc(x.note)}</small>` : ''}${hasPf(x) ? ` <button class="mini" data-pf="${x.id}">Proof</button>` : ''}</td><td>${esc(x.payee || '')}</td><td>${esc(x.ref || nm(x.method))}</td><td><b>${Number(x.amount).toLocaleString()}</b></td>
 <td class="${x._left != null && x._left < 0 ? 'warn' : ''}">${x._left != null ? Math.round(x._left).toLocaleString() : '-'}</td>${can ? `<td><button class="mini" data-del="${x.id}">Delete</button></td>` : ''}</tr>${hasPf(x) ? `<tr class="hide" id="pf_${x.id}"><td colspan="${can ? 7 : 6}">${pfHtml(x, can)}</td></tr>` : ''}`).join('') || `<tr><td colspan="${can ? 7 : 6}">No payments recorded yet.</td></tr>`) +
    `<tr><th colspan="4" style="text-align:right">Total</th><th>${Math.round(sum(list, 'amount')).toLocaleString()}</th><th></th>${can ? '<th></th>' : ''}</tr></table></div>`;
  const re = () => ledgerTab(el, { from: $('ff').value, to: $('ft').value, item: $('fi').value, q: $('fq').value });
  ['ff', 'ft', 'fi'].forEach(i => $(i).onchange = re); $('fq').onchange = re;
  if ($('lm')) {
    const pmShow = () => { const m = $('lm').value; el.querySelectorAll('.pm').forEach(d => d.style.display = d.classList.contains('pm-' + m) ? '' : 'none'); };
    $('lm').addEventListener('change', pmShow); pmShow();
    $('lmsg').addEventListener('change', () => { const p = parseMpesa($('lmsg').value)[0]; if (!p) return;
      if (p.code && !$('lr').value) $('lr').value = p.code; if (p.amount && !$('la').value) $('la').value = p.amount; if (p.date) $('ld').value = p.date; if (p.payee && !$('lp').value) $('lp').value = p.payee;
      if (p.code) { $('lm').value = 'mpesa'; pmShow(); } });
  }
  const xc = el.querySelector('#xc'); if (xc) { xc.onclick = () => exportCSV('Payment ledger', hd, xr); el.querySelector('#xp').onclick = () => printHTML('Payment ledger', kp([['Payments', list.length], ['Total', KES(sum(list, 'amount'))]]) + tableHTML(hd, xr)); }
  el.onchange = async e => { const id = e.target.dataset.cs; if (!id) return; const { error } = await db.from('boq_payments').update({ cheque_status: e.target.value }).eq('id', id); if (error) alert(error.message); };
  el.onclick = async e => {
    if (e.target.dataset.pf) { const r = $('pf_' + e.target.dataset.pf); if (r) r.classList.toggle('hide'); return; }
    if (e.target.dataset.open) { e.preventDefault(); const s = await db.storage.from('site-docs').createSignedUrl(e.target.dataset.open, 3600); if (s.error) alert(s.error.message); else window.open(s.data.signedUrl, '_blank'); return; }
    const id = e.target.dataset.del;
    if (id && confirm('Delete this payment line? The BOQ balance goes back up.')) { const x = all.find(y => y.id === id);
      const { error } = await db.from('boq_payments').delete().eq('id', id); if (error) return alert(error.message);
      if (x && x.mpesa_id) await db.from('mpesa_transactions').delete().eq('id', x.mpesa_id); return ledgerTab(el, el._f); }
    if (e.target.id === 'lgo') { const er = m => $('lerr').innerHTML = m, a = +$('la').value; er(''); if (!(a > 0)) return er('Enter the amount');
      const m = $('lm').value, code = $('lr').value.trim().toUpperCase(), isCode = /^[A-Z0-9]{10}$/.test(code) && /\d/.test(code), chq = $('lcq').value.trim(), msg = $('lmsg').value.trim();
      if (m === 'mpesa' && !isCode) return er('Enter the 10-character M-Pesa code, or paste the M-Pesa message in the confirmation box.');
      if (m === 'cheque' && !chq) return er('Enter the cheque number.');
      if (m === 'bank' && !code && !msg) return er('Enter the bank reference or paste the bank message.');
      e.target.disabled = true;
      let proof = null; const file = $('lpf').files[0];
      if (file) { const path = `${SITE}/payments/${Date.now()}_${file.name.replace(/[^\w.\-]/g, '_')}`, up = await db.storage.from('site-docs').upload(path, await shrink(file)); if (up.error) { e.target.disabled = false; return er(up.error.message); } proof = path; }
      const { data: pid, error } = await recordPayment({ code: m === 'mpesa' ? code : '', amount: a, date: $('ld').value, payee: $('lp').value, dest: 'boq', boq: $('lb').value, category: $('lc').value,
        method: m, note: '', source: 'manual' });
      if (error) { e.target.disabled = false; return er(error.message); }
      const x = { confirmation_text: msg || null, proof_path: proof };
      if (m === 'cheque') Object.assign(x, { cheque_no: chq, bank_name: $('lbk').value.trim() || null, cheque_status: $('lcs').value, ref: chq });
      if (m === 'bank') Object.assign(x, { bank_name: $('lbk').value.trim() || null, ref: code || null });
      if (m === 'cash') Object.assign(x, { receipt_no: $('lrc').value.trim() || null, ref: $('lrc').value.trim() || null });
      if (pid && (x.confirmation_text || x.proof_path || m !== 'mpesa')) { const u = await db.from('boq_payments').update(x).eq('id', pid);
        if (u.error) { ledgerTab(el, el._f); return alert('Payment saved, but the confirmation details were not kept: ' + u.error.message + '\nRun sql/16_payment_proof.sql in Supabase first.'); } }
      ledgerTab(el, el._f); }
  };
}
