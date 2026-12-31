// Cost ledger: paste purchases, check them, save; totals by supplier, section and month; printable.
function parseLedger(text) {
  const out = []; let sup = '', sec = 'General', head = '';
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); let m;
    if (/^FINAL RECONCILIATION/i.test(l)) break;
    if (!l || /^-+$/.test(l) || /TOTAL|^Date\s/i.test(l)) continue;
    if ((m = l.match(/^\d+[AB]?\.\s+(.+)$/))) { sup = m[1]; sec = 'General'; head = ''; continue; }
    if ((m = l.match(/^(\d\d?\/\d\d?\/\d{4}|[A-Z][a-z]+ \d{4}|\d{4})\s+(.+?)\s+([\d,]+)$/))) {
      const d = m[1].split('/');
      out.push({ date: d.length === 3 ? `${d[2]}-${d[1].padStart(2, '0')}-${d[0].padStart(2, '0')}` : '', note: d.length === 3 ? '' : m[1], supplier: sup || 'Unnamed', section: sec, description: m[2], amount: +m[3].replace(/,/g, '') });
    } else if ((m = l.match(/deliveries.*=\s*KES\s*([\d,]+)/i))) {
      out.push({ date: '', note: 'No date', supplier: sup || 'Unnamed', section: head || sec, description: l, amount: +m[1].replace(/,/g, '') });
    } else if (sup && l.length < 70) { sec = head = l; }
  }
  return out;
}
// Reads the "one value per line" master ledger: heading, then Date / Description / Amount on separate lines.
function parseBlockLedger(text) {
  const out = [], isDate = s => /^(\d\d?\/\d\d?\/\d{4}|[A-Z][a-z]{2,8} \d{4}|\d{4}|[—–-])$/.test(s);
  let sup = '', sec = 'General', buf = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim(); let m;
    if (/FINAL.*(TOTAL|RECONCILIATION)/i.test(l)) break;
    if (!l) continue;
    if (/^[─—–=_-]{3,}$/.test(l) || /^(✅|Date$|Description$|Amount\b)/i.test(l) || /Total:/i.test(l)) { buf = []; continue; }
    if ((m = l.match(/^(?:(?:\d\uFE0F?\u20E3)+|🔟)\s*(.+)$/u))) { sup = m[1]; sec = 'General'; buf = []; continue; }
    if ((m = l.match(/^[🧱🪨]\uFE0F?\s*(.+)$/u))) { sec = m[1]; buf = []; continue; }
    if (buf.some(x => !isDate(x)) && /^(KES\s*)?\d[\d,]*(\.\d+)?$/i.test(l)) {
      const d = buf.length > 1 && isDate(buf[0]) ? buf.shift() : '', p = d.split('/');
      out.push({ date: p.length === 3 ? `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}` : '', note: p.length === 3 ? '' : (/^[—–-]$/.test(d) ? '' : d),
        supplier: sup || 'Unnamed', section: sec, description: buf.join(' '), amount: Number(l.replace(/[^\d.]/g, '')) });
      buf = [];
    } else buf.push(l);
  }
  return out;
}
// Supplier matching: "Sakim hardware" joins "SACEEM / SAKIM HARDWARE".
const slWords = n => n.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && !/^(hardware|enterprises|supermarket|reinforcement|materials|classic|steel|cement)$/.test(w));
const slMatch = (name, names) => { const w = slWords(name); return names.find(n => slWords(n).some(x => w.includes(x))) || name.trim(); };
const slDay = d => d ? d.split('-').reverse().join('/') : '';
const slISO = d => { const p = d.split(/[\/.]/); return p.length === 3 ? `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}` : ''; };
// One entry per line (date, item, amount); a line without an amount names the supplier. Table rows work too.
function parseQuick(text, first) {
  const out = []; let sup = first;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/\|/g, '  ').replace(/[#*\\]/g, '').trim(); let m;
    if (/SUMMARY|FINAL.*TOTAL/i.test(l)) break;
    if (!l || /^[-\s:─]+$/.test(l) || /TOTAL|^(Date|Description|Category)\b/i.test(l)) continue;
    if ((m = l.match(/^(?:(\d\d?[\/.]\d\d?[\/.]\d{4})\s+)?(.*[a-zA-Z].*?)\s+(?:KES\s*)?(\d[\d,]*)$/))) out.push({ date: m[1] ? slISO(m[1]) : '', supplier: sup, description: m[2].replace(/\s{2,}/g, ' '), amount: +m[3].replace(/,/g, '') });
    else if (l.length < 70) sup = l.replace(/^\d+\.\s*/, '');
  }
  return out;
}
const slSum = (rows, k) => Object.entries(rows.reduce((o, r) => { const g = k(r); o[g] = (o[g] || 0) + Number(r.amount); return o; }, {}));
const slBars = list => { const max = Math.max(...list.map(x => x[1]), 1); return list.map(([n, v]) => `<div style="margin:6px 0"><small>${esc(n)}: <b>${KES(v)}</b></small><div class="bar"><i style="width:${100 * v / max}%"></i></div></div>`).join(''); };

async function siteLedgerTab(el) {
  const { data, error } = await db.from('cost_entries').select('*').eq('site_id', SITE).order('entry_date').limit(5000);
  if (error) { el.innerHTML = `<div class="box">${esc(error.message)}<p class="sub">Run sql/30_cost_ledger.sql in Supabase.</p></div>`; return; }
  const sups = slSum(data, r => r.supplier).sort((a, b) => b[1] - a[1]);
  const months = slSum(data, r => r.entry_date ? r.entry_date.slice(0, 7) : 'No exact date').sort();
  const table = rows => `<table><tr><th>Date</th><th>Supplier</th><th>Section</th><th>Description</th><th>KES</th></tr>${rows.map(r => `<tr><td>${r.entry_date || esc(r.date_note || r.note || '-')}</td><td>${esc(r.supplier)}</td><td>${esc(r.section)}</td><td>${esc(r.description)}</td><td>${Number(r.amount).toLocaleString()}</td></tr>`).join('')}</table>`;
  const total = rows => rows.reduce((a, r) => a + Number(r.amount), 0);
  el.innerHTML = `<div class="box"><b>Add purchases</b><p class="sub">Paste a ledger.</p>
    <p class="sub">Type the supplier on the first line, then one entry per line: 30/12/2026 Cement 7800</p><textarea id="slt" rows="6" style="width:100%"></textarea><button id="slp">Read pasted ledger</button><div id="slv" class="scroll"></div></div>
    <div class="box"><b>Total spent: ${KES(total(data))}</b>
      <div class="row"><div><label>Search</label><input id="slq" placeholder="cement, D16, 80782"></div><div><label>Supplier</label><select id="slf"><option value="">Everything</option>${sups.map(s => `<option value="${esc(s[0])}">${esc(s[0])}</option>`).join('')}</select></div>
      <div><label>From</label><input type="date" id="slfrom"></div><div><label>To</label><input type="date" id="slto"></div></div>
      <label><input type="checkbox" id="slchk" style="width:auto"> Only possible repeats</label><br><button class="mini" id="slpr">Print / PDF</button> <button class="mini" id="slcsv">Excel (CSV)</button></div>
    <div class="box"><b>By supplier</b>${slBars(sups)}</div><div class="box"><b>By month</b>${slBars(months)}</div><div class="box scroll" id="sll"></div>`;
  const chosen = () => { const f = $('slf').value, w = $('slq').value.trim().toLowerCase(), a = $('slfrom').value, z = $('slto').value;
    return data.filter(r => (!f || r.supplier === f) && (!w || `${r.description} ${r.supplier}`.toLowerCase().includes(w)) && (!a || (r.entry_date && r.entry_date >= a)) && (!z || (r.entry_date && r.entry_date <= z)) && (!$('slchk').checked || /possible repeat/i.test(r.date_note || ''))); };
  const rowsHTML = a => { let run = 0; return `<table><tr><th>Date</th><th>Description</th><th>KES</th><th>Running</th><th></th></tr>${a.map(r => { run += Number(r.amount); return `<tr><td>${slDay(r.entry_date) || esc(r.date_note || '-')}</td><td>${esc(r.description)}${r.entry_date && r.date_note ? `<br><small class="warn">${esc(r.date_note)}</small>` : ''}</td><td>${Number(r.amount).toLocaleString()}</td><td>${run.toLocaleString()}</td><td><button class="mini" data-ed="${r.id}">Edit</button> <button class="mini" data-rm="${r.id}">Delete</button></td></tr>`; }).join('')}</table>`; };
  const list = () => { const rows = chosen(), open = rows.length < data.length; $('sll').innerHTML = `<b>${rows.length} entries: ${KES(total(rows))}</b>` + slGroups(rows).map(([n, a, t]) => slFold(n, a, t, rowsHTML(a) + `<div data-new="${esc(n)}"><b>Add entry</b><input type="date" class="nd" value="${today()}"><input class="nx" placeholder="Description"><input class="na" type="number" placeholder="Amount KES"><button class="mini" data-add="1">Add</button></div>`)).join('') + (rows.length ? '' : 'Nothing to show.'); if (open) $('sll').querySelectorAll('details').forEach(d => d.open = true); };
  list(); ['slq', 'slf', 'slfrom', 'slto', 'slchk'].forEach(i => $(i).oninput = list);
  $('sll').onclick = async e => { const t = e.target, d = t.dataset; let r;
    if (d.add) { const box = t.closest('[data-new]'), desc = box.querySelector('.nx').value.trim(), amt = +box.querySelector('.na').value;
      if (!desc || !(amt > 0)) return alert('Enter a description and amount.'); t.disabled = true;
      r = await db.from('cost_entries').insert({ site_id: SITE, supplier: box.dataset.new, section: 'General', description: desc, amount: amt, entry_date: box.querySelector('.nd').value || null }); }
    else if (d.ed) { const x = data.find(v => String(v.id) === d.ed), tr = t.closest('tr');
      tr.innerHTML = `<td colspan="5"><input type="date" class="ed" value="${x.entry_date || ''}"><input class="ex" value="${esc(x.description)}"><input type="number" class="ea" value="${+x.amount}"><button class="mini" data-ok="${x.id}">Save</button></td>`; return; }
    else if (d.ok) { const tr = t.closest('tr'), desc = tr.querySelector('.ex').value.trim(), amt = +tr.querySelector('.ea').value;
      if (!desc || !(amt > 0)) return alert('Enter a description and amount.');
      r = await db.from('cost_entries').update({ description: desc, amount: amt, entry_date: tr.querySelector('.ed').value || null }).eq('id', d.ok); }
    else if (d.rm) { const x = data.find(v => String(v.id) === d.rm); if (!confirm('Delete ' + x.description + ', ' + KES(x.amount) + '?')) return; r = await db.from('cost_entries').delete().eq('id', x.id); }
    else return;
    if (r.error) { t.disabled = false; return alert(r.error.message); } siteLedgerTab(el); };
  $('slcsv').onclick = () => exportCSV('Cost ledger', ['Date', 'Note', 'Supplier', 'Description', 'KES'], chosen().map(r => [r.entry_date || '', r.date_note || '', r.supplier, r.description, Number(r.amount)]));
  $('slpr').onclick = () => { const rows = chosen(); printHTML('Cost ledger - ' + $('site').selectedOptions[0].text, `<p><b>Total: ${KES(total(rows))}</b></p>` + tableHTML(['Supplier', 'Total KES'], slSum(rows, r => r.supplier).map(([n, v]) => [n, v.toLocaleString()])) + slGroups(rows).map(([n, a, t]) => `<h3>${esc(n)}: ${KES(t)}</h3>` + tableHTML(['Date', 'Description', 'KES'], a.map(r => [slDay(r.entry_date) || r.date_note || '-', r.description, Number(r.amount).toLocaleString()]))).join(''), {}); };
  const preview = rows => {
    const names = sups.map(x => x[0]);
    rows = rows.filter(r => r.description && Number(r.amount) > 0).map(r => ({ ...r, supplier: slMatch(r.supplier || 'Unnamed', names), section: r.section || 'General' }));
    const key = r => [r.entry_date || r.date || '', slWords(r.supplier)[0] || r.supplier, Number(r.amount)].join('|').toLowerCase();
    const have = {}; data.forEach(r => have[key(r)] = (have[key(r)] || 0) + 1);
    const all = rows.length; rows = rows.filter(r => !(have[key(r)]-- > 0)); const dup = all - rows.length;
    $('slv').innerHTML = `<p><b>${rows.length} read: ${KES(total(rows))}</b>${dup ? `<br>${dup} already saved, so left out.` : ''}</p>${table(rows.map(r => ({ ...r, entry_date: r.date })))}<button id="sls">Save these</button>`;
    $('sls').onclick = async () => { $('sls').disabled = true;
      const { error } = await db.from('cost_entries').insert(rows.map(r => ({ site_id: SITE, entry_date: r.date || null, date_note: r.note || null, supplier: r.supplier, section: r.section, description: r.description, amount: r.amount })));
      if (error) { $('sls').disabled = false; return alert(error.message); } siteLedgerTab(el); };
  };
  $('slp').onclick = () => { const t = $('slt').value; preview(/^\s*Amount\b/mi.test(t) ? parseBlockLedger(t) : /^\d+[AB]?\.\s/m.test(t) && !/\|/.test(t) && !/^###/m.test(t) ? parseLedger(t) : parseQuick(t, 'Unnamed')); };
}
