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
    <textarea id="slt" rows="6" style="width:100%"></textarea><button id="slp">Read pasted ledger</button><div id="slv" class="scroll"></div></div>
    <div class="box"><b>Total spent: ${KES(total(data))}</b><br><select id="slf"><option value="">Everything</option>${sups.map(s => `<option>${esc(s[0])}</option>`).join('')}${slSum(data, r => r.section).map(s => `<option value="sec:${esc(s[0])}">Section: ${esc(s[0])}</option>`).join('')}</select> <button id="slpr">Print / save PDF</button></div>
    <div class="box"><b>By month</b>${slBars(months)}</div><div class="box scroll" id="sll"></div>`;
  const chosen = () => { const f = $('slf').value; return !f ? data : data.filter(r => f.startsWith('sec:') ? r.section === f.slice(4) : r.supplier === f); };
  const list = () => { const rows = chosen(); $('sll').innerHTML = `<b>${rows.length} entries: ${KES(total(rows))}</b>` + slGroups(rows).map(([n, a, t]) => slFold(n, a, t, table(a))).join('') + (rows.length ? '' : 'Nothing saved yet.'); };
  list(); $('slf').onchange = list;
  $('slpr').onclick = () => { const rows = chosen(), w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups to print.');
    w.document.write(`<title>Ledger</title><style>body{font:12px sans-serif}table{width:100%;border-collapse:collapse}td,th{border:1px solid #999;padding:4px;text-align:left}</style><h2>${esc($('site').selectedOptions[0].text)}</h2><h3>${esc($('slf').selectedOptions[0].text)}: ${KES(total(rows))}</h3><ul>${slSum(rows, r => r.supplier).map(([n, v]) => `<li>${esc(n)}: ${KES(v)}</li>`).join('')}</ul>${table(rows)}`); w.document.close(); w.print(); };
  const preview = rows => {
    rows = rows.filter(r => r.description && Number(r.amount) > 0).map(r => ({ ...r, supplier: r.supplier || 'Unnamed', section: r.section || 'General' }));
    const key = r => [r.entry_date || r.date || '', r.supplier, r.description, Number(r.amount)].join('|').toLowerCase();
    const have = new Set(data.map(key)), dup = rows.filter(r => have.has(key(r))).length;
    $('slv').innerHTML = `<p><b>${rows.length} read: ${KES(total(rows))}</b>${dup ? `<br>⚠️ ${dup} look already saved.` : ''}</p>${table(rows.map(r => ({ ...r, entry_date: r.date })))}<button id="sls">Save these</button>`;
    $('sls').onclick = async () => { $('sls').disabled = true;
      const { error } = await db.from('cost_entries').insert(rows.map(r => ({ site_id: SITE, entry_date: r.date || null, date_note: r.note || null, supplier: r.supplier, section: r.section, description: r.description, amount: r.amount })));
      if (error) { $('sls').disabled = false; return alert(error.message); } siteLedgerTab(el); };
  };
  $('slp').onclick = () => preview(parseLedger($('slt').value));
}
