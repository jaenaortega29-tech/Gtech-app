// Shared look-and-feel helpers. Charts here are plain SVG / HTML (no library), so they also print and load fast on a phone.
const UI = (() => {
  const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const short = n => { n = Number(n || 0); const a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M' : a >= 1e3 ? (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : String(Math.round(n * 10) / 10); };
  const COL = ['var(--acc,#d97706)', '#374151', '#0ea5e9', '#16a34a', '#a855f7', '#dc2626', '#eab308', '#14b8a6'];

  // Horizontal bars: [{l:'Label', v:123, max?:200, c:'#color', t:'text shown at the end', sub:'small text'}]
  function hbars(items, o = {}) {
    items = (items || []).filter(i => i); if (!items.length) return '<p class="sub">Nothing to show yet.</p>';
    const mx = o.max || Math.max(...items.map(i => i.max || i.v || 0), 1), fmt = o.fmt || short;
    return `<div class="hb">${items.map((i, k) => { const w = Math.max(0, Math.min(100, (i.v || 0) / (i.max || mx) * 100));
      return `<div class="hbr"><div class="hbl" title="${e(i.l)}">${e(i.l)}${i.sub ? `<small>${e(i.sub)}</small>` : ''}</div><div class="hbt"><i style="width:${w}%;background:${i.c || o.color || COL[k % COL.length]}"></i></div><div class="hbv">${e(i.t != null ? i.t : fmt(i.v))}</div></div>`; }).join('')}</div>`;
  }

  // Vertical grouped bars as SVG. labels: ['Jan',..]  series: [{name, color, values:[..]}]
  function vbars(labels, series, o = {}) {
    if (!labels.length || !series.length) return '<p class="sub">Nothing to show yet.</p>';
    const W = 640, H = o.h || 240, L = 46, B = 40, T = 12, R = 8, pw = W - L - R, ph = H - T - B, stacked = !!o.stacked;
    const mx = Math.max(1, ...(stacked ? labels.map((_, i) => series.reduce((a, s) => a + (+s.values[i] || 0), 0)) : series.flatMap(s => s.values.map(v => +v || 0)))) * 1.08;
    const gw = pw / labels.length, bw = stacked ? Math.min(46, gw * .6) : Math.min(34, gw * .8 / series.length), fmt = o.fmt || short;
    let g = '';
    for (let i = 0; i <= 4; i++) { const y = T + ph - ph * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#e5e7eb"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#6b7280">${fmt(mx * i / 4)}</text>`; }
    labels.forEach((lb, i) => {
      const cx = L + gw * i + gw / 2; let acc = 0;
      series.forEach((s, k) => { const v = +s.values[i] || 0, h = v / mx * ph, x = stacked ? cx - bw / 2 : cx - bw * series.length / 2 + bw * k, y = stacked ? T + ph - acc - h : T + ph - h; acc += h;
        if (v) g += `<rect x="${x}" y="${y}" width="${bw - 2}" height="${h}" rx="3" fill="${s.color || COL[k % COL.length]}"><title>${e(s.name)}: ${e(fmt(v))}</title></rect>`;
        if (!stacked && o.values && v) g += `<text x="${x + (bw - 2) / 2}" y="${y - 3}" text-anchor="middle" font-size="10" fill="#374151">${fmt(v)}</text>`; });
      g += `<text x="${cx}" y="${H - B + 15}" text-anchor="middle" font-size="11" fill="#374151">${e(String(lb).slice(0, 10))}</text>`;
    });
    const lg = series.length > 1 || o.legend ? `<div class="lg">${series.map((s, k) => `<span><i style="background:${s.color || COL[k % COL.length]}"></i>${e(s.name)}</span>`).join('')}</div>` : '';
    return `<div class="svgw"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>${lg}</div>`;
  }

  // Line for progress against plan: points [{x:label, a:actual, p:planned}]
  function lineChart(pts, o = {}) {
    if (pts.length < 2) return '<p class="sub">Not enough reports yet to draw a line.</p>';
    const W = 640, H = o.h || 220, L = 40, B = 32, T = 10, R = 10, pw = W - L - R, ph = H - T - B, X = i => L + pw * i / (pts.length - 1), Y = v => T + ph - ph * Math.max(0, Math.min(100, v)) / 100;
    let g = ''; for (let i = 0; i <= 4; i++) { const y = T + ph - ph * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#e5e7eb"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#6b7280">${i * 25}%</text>`; }
    const path = k => pts.map((p, i) => p[k] == null ? null : `${X(i)},${Y(p[k])}`).filter(Boolean).join(' ');
    if (pts.some(p => p.p != null)) g += `<polyline points="${path('p')}" fill="none" stroke="#9ca3af" stroke-width="2" stroke-dasharray="6 4"/>`;
    g += `<polyline points="${path('a')}" fill="none" stroke="var(--acc,#d97706)" stroke-width="3"/>` + pts.map((p, i) => p.a == null ? '' : `<circle cx="${X(i)}" cy="${Y(p.a)}" r="3.5" fill="var(--acc,#d97706)"><title>${e(p.x)}: ${p.a}%</title></circle>`).join('');
    const step = Math.ceil(pts.length / 6); pts.forEach((p, i) => { if (i % step === 0 || i === pts.length - 1) g += `<text x="${X(i)}" y="${H - 10}" text-anchor="middle" font-size="10" fill="#374151">${e(p.x)}</text>`; });
    return `<div class="svgw"><svg viewBox="0 0 ${W} ${H}" width="100%">${g}</svg><div class="lg"><span><i style="background:var(--acc,#d97706)"></i>Actual</span>${pts.some(p => p.p != null) ? '<span><i style="background:#9ca3af"></i>Planned</span>' : ''}</div></div>`;
  }

  // Big ring: one number out of 100
  function ring(pct, label, color) {
    pct = Math.max(0, Math.min(100, +pct || 0)); const r = 42, c = 2 * Math.PI * r;
    return `<div class="ring"><svg viewBox="0 0 100 100" width="96" height="96"><circle cx="50" cy="50" r="${r}" fill="none" stroke="#e5e7eb" stroke-width="11"/><circle cx="50" cy="50" r="${r}" fill="none" stroke="${color || 'var(--acc,#d97706)'}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${c * pct / 100} ${c}" transform="rotate(-90 50 50)"/><text x="50" y="56" text-anchor="middle" font-size="20" font-weight="700" fill="#111">${Math.round(pct)}%</text></svg><span>${e(label || '')}</span></div>`;
  }

  // One stacked bar split into parts, with a legend: items [{l, v, c}]
  function stack(items, o = {}) {
    items = (items || []).filter(i => i && i.v > 0); const t = items.reduce((a, i) => a + i.v, 0); if (!t) return '<p class="sub">Nothing to show yet.</p>';
    const fmt = o.fmt || short;
    return `<div class="stk">${items.map((i, k) => `<i style="width:${i.v / t * 100}%;background:${i.c || COL[k % COL.length]}" title="${e(i.l)}: ${e(fmt(i.v))}"></i>`).join('')}</div><div class="lg">${items.map((i, k) => `<span><i style="background:${i.c || COL[k % COL.length]}"></i>${e(i.l)} <b>${e(fmt(i.v))}</b> (${Math.round(i.v / t * 100)}%)</span>`).join('')}</div>`;
  }
  // Tiny line for a list of numbers (trend inside a KPI card)
  function spark(vals, color) {
    vals = (vals || []).map(Number); if (vals.length < 2) return ''; const W = 120, H = 28, mx = Math.max(...vals), mn = Math.min(...vals), r = mx - mn || 1;
    const pts = vals.map((v, i) => `${(W * i / (vals.length - 1)).toFixed(1)},${(H - 3 - (H - 6) * (v - mn) / r).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block"><polyline points="${pts}" fill="none" stroke="${color || 'var(--acc,#d97706)'}" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }
  // Steps with a bar each, showing how many items reached each step: steps [{l, v}] (first step is 100%)
  function funnel(steps) {
    steps = (steps || []).filter(Boolean); const mx = Math.max(...steps.map(s => s.v), 1);
    return `<div class="fun">${steps.map((s, k) => `<div class="fr"><span>${e(s.l)}</span><div class="ft2"><i style="width:${Math.max(3, s.v / mx * 100)}%;background:${s.c || COL[k % COL.length]}"></i></div><b>${e(s.t != null ? s.t : s.v)}</b></div>`).join('')}</div>`;
  }
  const pbar = (p, c) => `<div class="bar" style="margin:2px 0"><i style="width:${Math.max(0, Math.min(100, +p || 0))}%;${c ? 'background:' + c : ''}"></i></div>`;
  const chip = (t, k) => `<span class="chip ${k || ''}">${e(t)}</span>`;
  const empty = t => `<div class="box sub">${e(t)}</div>`;

  // ---- Documents: every Print / PDF in the system goes through here ----
  // opts: {sub, meta:[[label,value]], summary:[text,...], notes:[text,...], sign:true, period:'1 Nov to 30 Nov', draft:true, ref:'..', auto:false}
  // The document gets: a coloured header with project and reference number, a written summary (yours plus one worked out from the tables),
  // tables with repeating headings and right-aligned figures, notes, signature boxes and page numbers.
  const numOf = t => { t = String(t == null ? '' : t).replace(/\u00a0/g, ' ').trim().replace(/^(kes|ksh|ksh\.|kshs)\s*/i, '').replace(/[,\s]/g, '').replace(/%$/, ''); return /^-?\d*\.?\d+$/.test(t) ? parseFloat(t) : null; };
  const MONEY = /amount|total|value|cost|paid|budget|received|spent|due|payable|net|gross/i, NOTMONEY = /rate|price|%|after|running|balance|qty|quantity|date|no\.?$|nos|days|hours|count/i;
  const fmtN = n => (Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
  function refineHtml(html, auto) {
    const doc = new DOMParser().parseFromString('<div id="r">' + html + '</div>', 'text/html'), root = doc.getElementById('r'), facts = [];
    let tn = 0;
    root.querySelectorAll('table').forEach(t => {
      const rows = [...t.querySelectorAll('tr')]; if (!rows.length) return;
      // heading row -> thead, so it repeats on every printed page
      const first = rows[0]; if (first.querySelector('th') && !t.querySelector('thead')) { const th = doc.createElement('thead'); th.appendChild(first); t.insertBefore(th, t.firstChild); }
      const head = [...(t.querySelector('thead tr') || rows[0]).children].map(c => c.textContent.trim()), body = [...t.querySelectorAll('tr')].filter(r => !r.closest('thead') && r.querySelector('td'));
      // right-align numeric columns
      head.forEach((h, ci) => { const cells = body.map(r => r.children[ci]).filter(Boolean); if (cells.length && cells.filter(c => numOf(c.textContent) != null).length >= cells.length * .7) { cells.forEach(c => c.classList.add('n')); const hc = (t.querySelector('thead tr') || rows[0]).children[ci]; if (hc) hc.classList.add('n'); } });
      if (body.length < 2) return; tn++;
      let h = t.previousElementSibling; while (h && !/^H[1-4]$/.test(h.tagName) && h.previousElementSibling && h.tagName !== 'TABLE') h = h.previousElementSibling;
      const label = h && /^H[1-4]$/.test(h.tagName) ? h.textContent.trim().replace(/\s+/g, ' ').slice(0, 60) : 'Table ' + tn;
      head.forEach((hd, ci) => {
        if (!MONEY.test(hd) || NOTMONEY.test(hd)) return;
        const data = body.filter(r => !r.classList.contains('tot') && !/^total/i.test(r.children[0] ? r.children[0].textContent.trim() : ''));
        const vals = data.map(r => ({ v: numOf(r.children[ci] && r.children[ci].textContent), n: (r.children[0] ? r.children[0].textContent : '').trim() })).filter(x => x.v != null);
        if (vals.length < 2) return; const tot = vals.reduce((a, x) => a + x.v, 0), mx = vals.reduce((a, x) => x.v > a.v ? x : a, vals[0]);
        if (facts.length < 8) facts.push(`${label}: ${vals.length} lines, ${hd.toLowerCase()} adds up to ${fmtN(tot)}${mx.n && vals.length > 2 && tot > 0 ? `; the largest is “${mx.n.slice(0, 40)}” at ${fmtN(mx.v)} (${Math.round(mx.v / tot * 100)}%)` : ''}.`);
      });
    });
    return { html: root.innerHTML, facts: auto === false ? [] : facts };
  }
  function printDoc(title, html, o = {}) {
    const who = (typeof P !== 'undefined' && P && (P.full_name || P.email)) || '', now = new Date(), pal = (window.THEME && THEME.doc()) || { acc: '#d97706', l: '#fef3c7', xl: '#fffbeb', m: '#fcd34d', head: '#1f2937' };
    const siteEl = document.getElementById('site'), proj = o.project || (siteEl && siteEl.selectedOptions && siteEl.selectedOptions[0] ? siteEl.selectedOptions[0].textContent : '');
    const ref = o.ref || ('CMIS-' + now.toISOString().slice(2, 10).replace(/-/g, '') + '-' + String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0'));
    const R = refineHtml(html, o.auto), summary = [...(o.summary || []), ...R.facts], notes = [...(o.notes || [])];
    notes.push('Amounts are in Kenya shillings (KES) unless a column says otherwise.', 'Figures come from the records on file on ' + now.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }) + ' and may change as new records are added.');
    const meta = [...(proj ? [['Project', proj]] : []), ...(o.period ? [['Period', o.period]] : []), ...(o.meta || []), ['Reference', ref], ['Prepared by', who || '-']];
    const doc = (`<!doctype html><html><head><meta charset="utf-8"><title>${e(title)}</title><style>
:root{--acc:${pal.acc};--acc-l:${pal.l};--acc-xl:${pal.xl};--acc-m:${pal.m};--head:${pal.head}}
@page{size:A4;margin:16mm 14mm 18mm;@bottom-center{content:"${e(title).replace(/"/g, '')} · ${e(ref)} · Page " counter(page) " of " counter(pages);font:9px system-ui;color:#666}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111;font-size:12.5px;line-height:1.45;margin:0;padding:18px;position:relative}
.hd{display:flex;justify-content:space-between;align-items:flex-end;background:var(--head);color:#fff;border-bottom:4px solid var(--acc);padding:14px 16px 10px;margin:-18px -18px 14px;border-radius:0 0 10px 10px}.hd h1{margin:0;font-size:23px;line-height:1.15}.hd small{color:#e5e7eb;display:block;margin-top:2px}.brand{font-weight:700;color:var(--acc-m);font-size:11px;letter-spacing:1.5px;margin-bottom:4px}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:6px;margin-bottom:12px}.meta div{background:var(--acc-xl);border:1px solid var(--acc-l);border-radius:6px;padding:6px 9px;font-size:10.5px;color:#555;text-transform:uppercase;letter-spacing:.3px}.meta b{display:block;color:#111;font-size:12.5px;text-transform:none;letter-spacing:0}
h2,h3{margin:16px 0 6px;font-size:15px;color:#111;border-left:5px solid var(--acc);padding-left:8px;page-break-after:avoid}.sub{color:#555;margin:0 0 8px}
.sum{background:var(--acc-xl);border:1px solid var(--acc-m);border-left:6px solid var(--acc);border-radius:8px;padding:10px 14px;margin:10px 0 14px;page-break-inside:avoid}.sum h3{margin:0 0 4px;border:0;padding:0;font-size:14px}.sum ul,.notes ul{margin:4px 0 0;padding-left:18px}.sum li,.notes li{margin:3px 0}
.notes{border-top:1px dashed #bbb;margin-top:16px;padding-top:6px;font-size:11px;color:#444;page-break-inside:avoid}.notes h3{font-size:12.5px;margin:0 0 2px;border:0;padding:0}
.kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0}.kpi div{border:1px solid #d1d5db;border-top:3px solid var(--acc);border-radius:6px;padding:6px 8px;font-size:11px;color:#555}.kpi b{display:block;font-size:15px;color:#111}
table{width:100%;border-collapse:collapse;margin:4px 0 12px;font-size:11.5px;page-break-inside:auto}thead{display:table-header-group}tr{page-break-inside:avoid}th{background:var(--head);color:#fff;text-align:left;padding:5px 6px;border-bottom:3px solid var(--acc)}td{border-bottom:1px solid #e5e7eb;padding:4px 6px;vertical-align:top}tr:nth-child(even) td{background:var(--acc-xl)}
tr.tot td,tr.tot th{background:var(--acc-l)!important;color:#111;font-weight:700;border-top:2px solid var(--acc)}td.n,th.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.hb{margin:6px 0 12px}.hbr{display:grid;grid-template-columns:30% 1fr 15%;gap:8px;align-items:center;margin:3px 0}.hbl{font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hbl small{display:block;color:#777;font-size:10px}.hbt{background:#e5e7eb;border-radius:5px;height:13px;overflow:hidden}.hbt i{display:block;height:100%}.hbv{font-size:11px;text-align:right}
.svgw{margin:6px 0 12px;page-break-inside:avoid}.lg{display:flex;gap:14px;font-size:11px;color:#444;margin-top:2px}.lg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px}.rings{display:flex;gap:14px;flex-wrap:wrap;justify-content:space-around}.ring{display:flex;flex-direction:column;align-items:center;font-size:11px;color:#555}
.sign{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:38px;page-break-inside:avoid}.sign div{border-top:1px solid #111;padding-top:4px;font-size:11px;color:#555}
.chip{display:inline-block;border-radius:10px;padding:0 7px;font-size:10.5px;background:#e5e7eb}.chip.ok{background:#dcfce7;color:#166534}.chip.bad{background:#fee2e2;color:#991b1b}.chip.mid{background:#fef3c7;color:#92400e}.warn{color:#b45309}
.ft{margin-top:18px;font-size:10px;color:#777;border-top:2px solid var(--acc);padding-top:6px;display:flex;justify-content:space-between}button,select,input{display:none}
${o.draft ? '.wm{position:fixed;top:40%;left:12%;font-size:110px;font-weight:800;color:#0000000d;transform:rotate(-28deg);z-index:0;pointer-events:none}' : ''}
</style></head><body>${o.draft ? '<div class="wm">DRAFT</div>' : ''}
<div class="hd"><div><div class="brand">${e((window.CO&&CO.name)||"CONTRACTORS CMIS")}</div><h1>${e(title)}</h1>${o.sub ? `<small>${e(o.sub)}</small>` : ''}</div><div style="text-align:right;font-size:11px;color:#e5e7eb">${now.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}<br>${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div></div>
<div class="meta">${meta.map(m => `<div>${e(m[0])}<b>${e(m[1])}</b></div>`).join('')}</div>
${summary.length ? `<div class="sum"><h3>Summary</h3><ul>${summary.map(x => `<li>${e(x)}</li>`).join('')}</ul></div>` : ''}
${R.html}${o.sign ? '<div class="sign"><div>Prepared by</div><div>Checked by</div><div>Approved by</div></div>' : ''}
<div class="notes"><h3>Notes</h3><ul>${notes.map(x => `<li>${e(x)}</li>`).join('')}</ul></div>
<div class="ft"><span>Generated by Contractors CMIS</span><span>${e(ref)}</span></div></body></html>`);
    showPrint(doc);
  }

  // Preview inside the app (no new window), so there is always a way back.
  function showPrint(doc) {
    const d = new DOMParser().parseFromString(doc, 'text/html');
    document.getElementById('pv')?.remove(); document.getElementById('pv-css')?.remove();
    const st = document.createElement('style'); st.id = 'pv-css';
    st.textContent = d.querySelector('style').textContent + `
#pv{position:fixed;inset:0;z-index:10000;overflow:auto;background:#fff;color:#111}
#pv .pvbar{position:sticky;top:0;z-index:2;display:flex;gap:10px;background:#111;padding:calc(8px + env(safe-area-inset-top)) 12px 8px}
#pv .pvbar button{display:block!important;flex:1;width:auto;margin:0;padding:12px;font-size:15px;touch-action:manipulation;border:0;border-radius:8px;background:#fff;color:#111}
#pv .doc{padding:18px}
@media print{body>*:not(#pv){display:none!important}#pv{position:static;overflow:visible}#pv .pvbar{display:none!important}}`;
    const v = document.createElement('div'); v.id = 'pv';
    v.innerHTML = `<div class="pvbar"><button type="button" data-x>&larr; Back</button><button type="button" data-p disabled>Preparing PDF...</button></div><div class="doc">${d.body.innerHTML}</div>`;
    v.onclick = ev => {
      if (ev.target.closest('[data-p]') && file) sharePDF(file);   // straight from the tap, which iPhone requires
      if (ev.target.closest('[data-x]')) { v.remove(); st.remove(); }
    };
    document.head.appendChild(st); document.body.appendChild(v);
    let file = null; const btn = v.querySelector('[data-p]');
    loadPdfLibs().then(() => {
      file = new File([makePDF(v.querySelector('.doc')).output('blob')], (d.title || 'report').replace(/[^\w -]+/g, ' ').trim() + '.pdf', { type: 'application/pdf' });
      btn.textContent = 'Share / Save PDF'; btn.disabled = false;
    }).catch(err => { console.error(err); btn.textContent = 'PDF failed. Go back and retry'; });
  }

  // Builds a real PDF file, because iPhone Home Screen apps ignore window.print().
  function addScript(src) {
    return new Promise((ok, no) => { const x = document.createElement('script'); x.src = src; x.onload = ok; x.onerror = () => { x.remove(); no(new Error('Could not load ' + src)); }; document.head.appendChild(x); });
  }
  // Fetch the PDF tools once, shortly after the app opens, so the button is quick.
  let pdfLibs;
  const loadPdfLibs = () => pdfLibs || (pdfLibs = fetchPdfLibs().catch(e => { pdfLibs = null; throw e; }));
  setTimeout(() => loadPdfLibs().catch(() => {}), 2000);
  async function fetchPdfLibs() {
    const c = 'https://cdnjs.cloudflare.com/ajax/libs/';
    if (!window.jspdf) await addScript(c + 'jspdf/2.5.1/jspdf.umd.min.js');
    if (!window.jspdf.jsPDF.API.autoTable) await addScript(c + 'jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
  }
  const plain = t => String(t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2192/g, '->').replace(/[^\x09\x0a\x20-\x7e\xa0-\xff]/g, '').trim();
  function makePDF(root) {
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }), W = 182; let y = 16;
    const text = (t, size, bold) => {
      t = plain(t); if (!t) return;
      pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size);
      pdf.splitTextToSize(t, W).forEach(line => { if (y > 282) { pdf.addPage(); y = 16; } pdf.text(line, 14, y); y += size * 0.45; });
      y += 1.5;
    };
    const walk = el => {
      if (el.tagName === 'TABLE') {
        pdf.autoTable({ html: el, startY: y, margin: { left: 14, right: 14 }, styles: { fontSize: 8, cellPadding: 1.5, overflow: 'linebreak' }, headStyles: { fillColor: [31, 41, 55] },
          didParseCell: c => { c.cell.text = c.cell.text.map(plain); } });
        y = pdf.lastAutoTable.finalY + 6; return;
      }
      if (['STYLE', 'SCRIPT', 'BUTTON', 'INPUT', 'SELECT', 'svg'].includes(el.tagName)) return;
      if (el.querySelector('table,div,p,h1,h2,h3,h4,ul,li')) {
        [...el.childNodes].forEach(n => { if (n.nodeType === 1) walk(n); else if (n.nodeType === 3) text(n.textContent, 10); });
        return;
      }
      const head = /^H[1-4]$/.test(el.tagName);
      text((el.tagName === 'LI' ? '- ' : '') + (el.innerText || el.textContent).replace(/\s*\n\s*/g, ': '), el.tagName === 'H1' ? 16 : head ? 12 : 10, head);
    };
    walk(root);
    const n = pdf.getNumberOfPages();
    for (let i = 1; i <= n; i++) { pdf.setPage(i); pdf.setFontSize(8); pdf.text('Page ' + i + ' of ' + n, 196, 292, { align: 'right' }); }
    return pdf;
  }
  function sharePDF(file) {
    if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') alert('Could not share: ' + e.message); });
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  }

  const css = `.stk{display:flex;height:18px;border-radius:9px;overflow:hidden;background:#e5e7eb;margin:6px 0 4px}.stk i{display:block;height:100%}
.fun .fr{display:grid;grid-template-columns:minmax(70px,26%) 1fr auto;gap:8px;align-items:center;margin:6px 0;font-size:13px}.fun .ft2{background:#e5e7eb;border-radius:6px;height:16px;overflow:hidden}.fun .ft2 i{display:block;height:100%;border-radius:6px}
.dkpi .sp{margin-top:4px}.qa{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eee}.qa:last-child{border:0}.qa .t{flex:1;min-width:0}.qa .t b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stickybar{position:sticky;bottom:0;z-index:20;background:#fff;border-top:3px solid var(--acc,#d97706);padding:8px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 -3px 10px #0002;border-radius:10px 10px 0 0}
.mtab{width:100%;border-collapse:collapse;font-size:13px}.mtab th{background:var(--navbg,#1f2937);color:#fff;padding:6px;text-align:left;position:sticky;top:0}.mtab td{padding:6px;border-bottom:1px solid #eee;vertical-align:top}.mtab td.n,.mtab th.n{text-align:right;white-space:nowrap}.mtab tr.sub2 td{background:#f9fafb;font-size:12px}
.bad{color:#b91c1c}.good{color:#15803d}.qty{width:84px!important;text-align:right}.gridq td input{margin:0}
.hb{margin:4px 0}.hbr{display:grid;grid-template-columns:minmax(80px,32%) 1fr auto;gap:8px;align-items:center;margin:6px 0;font-size:13px}.hbl{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hbl small{display:block;color:#888;font-size:11px}
.hbt{background:#e5e7eb;border-radius:6px;height:14px;overflow:hidden}.hbt i{display:block;height:100%;border-radius:6px}.hbv{font-size:12px;color:#374151;text-align:right;min-width:48px}
.svgw{width:100%}.svgw svg{display:block;max-width:100%;height:auto}.lg{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:#444;margin-top:2px}.lg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px}
.ring{display:flex;flex-direction:column;align-items:center;font-size:12px;color:#555;text-align:center}.rings{display:flex;gap:14px;flex-wrap:wrap;justify-content:space-around}
.chip{display:inline-block;border-radius:10px;padding:1px 8px;font-size:11px;background:#e5e7eb;color:#374151}.chip.ok{background:#dcfce7;color:#166534}.chip.bad{background:#fee2e2;color:#991b1b}.chip.mid{background:var(--acc-l,#fef3c7);color:#92400e}
.sheet{width:100%;border-collapse:separate;border-spacing:0;font-size:13px}.sheet th{position:sticky;top:0;background:#1f2937;color:#fff;z-index:2;padding:6px;font-weight:600;white-space:nowrap}.sheet td{padding:0;border-bottom:1px solid #eee;border-right:1px solid #f1f1f1}
.sheet td input,.sheet td select{margin:0;border:0;border-radius:0;padding:7px 6px;font-size:13px;background:transparent;min-width:0;width:100%}.sheet td input:focus,.sheet td select:focus{outline:2px solid var(--acc,#d97706);outline-offset:-2px;background:var(--acc-xl,#fffbeb)}
.sheet td.rn{width:34px;text-align:center;color:#888;font-size:11px;background:#f9fafb}.sheet tr.bad td{background:#fef2f2}.sheet tr.warn2 td{background:var(--acc-xl,#fffbeb)}.sheet td.calc{padding:7px 6px;text-align:right;font-weight:600;white-space:nowrap}
.swrap{max-height:62vh;overflow:auto;border:1px solid #e5e7eb;border-radius:10px;background:#fff}.sticky{position:sticky;bottom:0;background:#fff;border-top:2px solid var(--acc,#d97706);padding:8px 10px;z-index:5;display:flex;gap:14px;flex-wrap:wrap;align-items:center;box-shadow:0 -2px 8px #0001;border-radius:0 0 10px 10px}
.sticky b{font-size:15px}.pill{display:inline-block;background:#f3f4f6;border-radius:8px;padding:3px 9px;font-size:12px;margin:2px}.seg{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}.seg button{width:auto;padding:7px 12px;background:#e5e7eb;color:#111;font-size:13px}.seg button.on{background:#1f2937;color:#fff}
.dkpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:14px}.dkpi>div{background:#fff;border-radius:14px;padding:14px;box-shadow:0 1px 4px #0001;border-top:4px solid var(--acc,#d97706)}.dkpi small{color:#666;font-size:12px}.dkpi b{display:block;font-size:22px;margin:2px 0}.dkpi span{font-size:12px;color:#666}
.pcard{background:#fff;border-radius:14px;padding:14px;box-shadow:0 1px 4px #0001;border-left:6px solid #9ca3af}.pcard.g{border-left-color:#16a34a}.pcard.a{border-left-color:#eab308}.pcard.r{border-left-color:#dc2626}.pcard h4{margin:0 0 2px;font-size:16px}
.pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}.mt{margin-top:6px}.row2{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:700px){.row2{grid-template-columns:1fr}}
.apc{border-left:5px solid #9ca3af}.apc.urgent{border-left-color:#dc2626}.apc.old{border-left-color:var(--acc,#d97706)}.apc.approved{border-left-color:#16a34a;opacity:.85}.apc.rejected{border-left-color:#6b7280;opacity:.8}
.toast{position:fixed;left:50%;bottom:70px;transform:translateX(-50%);background:#111;color:#fff;border-radius:20px;padding:8px 16px;font-size:13px;z-index:200;box-shadow:0 2px 10px #0004}`;
  if (!document.getElementById('ui-css')) { const s = document.createElement('style'); s.id = 'ui-css'; s.textContent = css; document.head.appendChild(s); }
  const toast = t => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); };
  return { e, short, COL, hbars, vbars, lineChart, ring, pbar, chip, empty, printDoc, toast, numOf, stack, spark, funnel };
})();

// every Print / PDF button in the system now uses the professional layout
function printHTML(title, html, opts) { UI.printDoc(title, html, opts || {}); }
