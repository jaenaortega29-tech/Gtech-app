// Version 3 extras. Loaded after app.js. Adds:
//  1. Search box (Ctrl+K or the magnifier) that jumps to any screen
//  2. Quick add button (+) for the jobs people do every day
//  3. "Get started" checklist on the dashboard
//  4. Progress > Project health (earned value: schedule and cost performance, forecast finish)
//  5. More > Risk register
//  6. More > Backup & export (contractor)
//  7. More > Help (guide by role, FAQ, glossary, shortcuts)
(() => {
  // ---------- styles ----------
  const st = document.createElement('style');
  st.textContent = `
  #pal{position:fixed;inset:0;background:#0007;z-index:90;display:none;align-items:flex-start;justify-content:center;padding-top:10vh}
  #pal.on{display:flex}#pal .pb{background:#fff;width:min(560px,94vw);border-radius:14px;box-shadow:0 10px 40px #0005;overflow:hidden}
  #pal input{margin:0;border:0;border-bottom:1px solid #e5e7eb;border-radius:0;padding:16px;font-size:17px}#pal input:focus{outline:none}
  #pal .pl{max-height:50vh;overflow-y:auto}#pal .pi{padding:11px 16px;cursor:pointer;display:flex;gap:10px;align-items:center;font-size:15px}
  #pal .pi.on,#pal .pi:hover{background:var(--acc-xl,#fffbeb)}#pal small{color:#6b7280;padding:8px 16px;display:block;font-size:12px}
  #fab{position:fixed;right:16px;bottom:22px;z-index:45}#fab>button{width:56px;height:56px;border-radius:50%;font-size:28px;line-height:1;padding:0;box-shadow:0 4px 14px #0004}
  #fabm{position:absolute;right:0;bottom:66px;background:#fff;border-radius:12px;box-shadow:0 6px 28px #0004;padding:6px;display:none;min-width:210px}
  #fab.on #fabm{display:block}#fabm div{padding:10px 12px;border-radius:8px;cursor:pointer;font-size:15px;white-space:nowrap}#fabm div:hover{background:var(--acc-xl,#fffbeb)}
  .gd .st{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid #f1f1f1;font-size:15px}.gd .st:last-child{border:0}.gd .st span{flex:1}.gd .st.dn span{color:#6b7280;text-decoration:line-through}
  .rag{display:inline-block;padding:6px 16px;border-radius:20px;color:#fff;font-weight:700;font-size:15px}.rag.green{background:#15803d}.rag.amber{background:#d97706}.rag.red{background:#b91c1c}.rag.grey{background:#6b7280}
  .sc{display:inline-block;min-width:34px;text-align:center;border-radius:6px;padding:2px 6px;color:#fff;font-weight:600}.sc.lo{background:#15803d}.sc.md{background:#d97706}.sc.hi{background:#b91c1c}
  details.hq{background:#fff;border-radius:10px;padding:10px 14px;margin-bottom:8px;box-shadow:0 1px 3px #0001}details.hq summary{cursor:pointer;font-weight:600}details.hq p{margin:8px 0 0;color:#374151;font-size:14px;line-height:1.5}
  @media print{#fab,#pal{display:none!important}}`;
  document.head.appendChild(st);

  const roleOf = () => (typeof P !== 'undefined' && P) ? P.role : null;
  const can = (m, id) => { try { return tabsFor(m).some(t => t.id === id); } catch (e) { return false; } };
  const goTab = (m, id) => { openMod(m); const i = tabsFor(m).findIndex(t => t.id === id); if (i > 0) showTab(i); };
  window.goTab = goTab;

  // ---------- register screens and permissions ----------
  CFG.risk = {
    title: 'Risk register', table: 'risks', edit: () => roleOf() !== 'client',
    note: 'List what could go wrong on this project. Score = likelihood x impact (each 1 to 5). 15 or more is high: act on it first.',
    fields: [T('title', 'Risk', { req: 1 }),
      T('category', 'Type', { t: 'select', o: ['weather', 'cost', 'schedule', 'safety', 'quality', 'supply', 'labour', 'client_payment', 'legal', 'other'], inline: 1 }),
      T('likelihood', 'Likelihood 1-5', { t: 'number', inline: 1 }), T('impact', 'Impact 1-5', { t: 'number', inline: 1 }),
      T('score', 'Score', { add: 0, r: x => `<span class="sc ${x.score >= 15 ? 'hi' : x.score >= 8 ? 'md' : 'lo'}">${x.score ?? '-'}</span>` }),
      T('mitigation', 'What we will do'), T('owner', 'Owner', { inline: 1 }), T('due_date', 'Act by', { t: 'date', inline: 1 }),
      T('status', 'Status', { t: 'select', o: ['open', 'mitigating', 'closed'], inline: 1 })]
  };
  TABS.progress.push({ id: 'evm', l: 'Project health', f: healthTab });
  TABS.more.push({ id: 'risk', l: 'Risk register', c: 'risk' }, { id: 'backup', l: 'Backup & export', f: backupTab }, { id: 'help', l: 'Help', f: helpTab, noSite: 1 });
  const grant = (role, mod, ids) => { const a = ACC[role]; if (!a || a === A || a[mod] === A) return; a[mod] = (a[mod] || []).concat(ids); };
  ['site_manager', 'qs'].forEach(r => { grant(r, 'progress', ['evm']); grant(r, 'more', ['risk', 'help']); });
  grant('foreman', 'more', ['risk', 'help']); grant('client', 'more', ['help']);

  // dashboard: add the get-started card above the normal dashboard
  const home0 = TABS.home[0].f;
  TABS.home[0].f = async el => { await home0(el); try { await guideCard(el); } catch (e) {} };

  // ---------- 1. search ----------
  const pal = document.createElement('div'); pal.id = 'pal';
  pal.innerHTML = '<div class="pb"><input id="pq" placeholder="Search anything: cement, invoice, report, name" autocomplete="off"><div class="pl" id="pl"></div><small>Up / Down to choose, Enter to open, Esc to close. Shortcut: Ctrl+K</small></div>';
  document.body.appendChild(pal);
  let pItems = [], pSel = 0;
  const allItems = () => {
    const o = [];
    MODS.forEach(m => { if (!tabsFor(m.id).length) return;
      if (m.id === 'home') { o.push({ l: '🏠 Dashboard', k: 'dashboard home', go: () => openMod('home') }); return; }
      tabsFor(m.id).forEach((t, i) => o.push({ l: `${m.ic} ${m.n} › ${t.l}`, k: `${m.n} ${t.l} ${m.d}`.toLowerCase(), go: () => { openMod(m.id); if (i > 0) showTab(i); } })); });
    o.push({ l: '🔑 Change password', k: 'change password', go: () => changePassword() }, { l: '🚪 Log out', k: 'log out logout sign out', go: () => logout() });
    return o;
  };
  // records that match what was typed (the database only returns what this person may see)
  let found = [], foundFor = '', findT;
  const findRecords = () => { clearTimeout(findT); const text = $('pq').value.trim(); findT = setTimeout(async () => {
    const w = text.replace(/[%_,()*\\"]/g, ' ').trim(); if (w.length < 2) { found = []; foundFor = text; return drawPal(); }
    const like = `%${w}%`, go = (m, t) => () => { openMod(m); const i = tabsFor(m).findIndex(x => x.id === t); if (i > 0) showTab(i); };
    const q = (table, cols, fields, bySite) => { let x = db.from(table).select(cols).or(fields.map(f => `${f}.ilike."${like}"`).join(',')); if (bySite && SITE) x = x.eq('site_id', SITE); return x.limit(5).then(r => r.data || [], () => []); };
    const [ph, rp, inv, boq, mat, sup, ppl] = await Promise.all([
      q('site_activities', 'title,planned_date', ['title', 'description'], true), q('daily_reports', 'report_date,work_done', ['work_done'], true),
      q('invoices', 'invoice_no,description,amount,status', ['invoice_no', 'description'], true), q('boq_items', 'section,description,amount', ['section', 'description'], true),
      q('materials', 'name,unit', ['name']), q('suppliers', 'name', ['name']), q('profiles', 'full_name,role', ['full_name'])]);
    if ($('pq').value.trim() !== text) return;
    const out = [], add = (m, t, l) => { if (tabsFor(m).some(x => x.id === t)) out.push({ l, go: go(m, t) }); };
    ph.forEach(r => add('overview', 'o', `📌 Phase: ${r.title} (${r.planned_date})`));
    rp.forEach(r => add('progress', 'feed', `📝 Report ${r.report_date}: ${String(r.work_done).slice(0, 60)}`));
    inv.forEach(r => add('money', 'inv', `🧾 Invoice ${r.invoice_no || ''}: ${KES(r.amount)} (${r.status})`));
    boq.forEach(r => add('money', 'boq', `📐 BOQ ${r.section}: ${r.description}, ${KES(r.amount)}`));
    mat.forEach(r => add('materials', 'st', `🧱 Material: ${r.name} (${r.unit || ''})`));
    sup.forEach(r => add('materials', 'su', `🏪 Supplier: ${r.name}`));
    ppl.forEach(r => add('overview', 'o', `👤 ${r.full_name} (${String(r.role).replace(/_/g, ' ')})`));
    found = out; foundFor = text; drawPal();
  }, 300); };
  const drawPal = () => {
    const q = $('pq').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    pItems = allItems().filter(i => q.every(w => i.k.includes(w))).slice(0, q.length ? 6 : 12).concat(foundFor === $('pq').value.trim() ? found : []); pSel = Math.min(pSel, Math.max(0, pItems.length - 1));
    $('pl').innerHTML = pItems.map((i, n) => `<div class="pi ${n === pSel ? 'on' : ''}" data-n="${n}">${esc(i.l)}</div>`).join('') || '<small>Nothing matches. Try another word.</small>';
  };
  const openPal = () => { if (!roleOf()) return; pal.classList.add('on'); $('pq').value = ''; found = []; foundFor = ''; pSel = 0; drawPal(); setTimeout(() => $('pq').focus(), 30); };
  window.openPal = openPal;
  const closePal = () => pal.classList.remove('on');
  const pick = n => { const i = pItems[n]; if (i) { closePal(); i.go(); } };
  pal.addEventListener('click', e => { if (e.target === pal) closePal(); const r = e.target.closest('.pi'); if (r) pick(+r.dataset.n); });
  $('pq').addEventListener('input', () => { pSel = 0; drawPal(); findRecords(); });
  $('pq').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { pSel = Math.min(pItems.length - 1, pSel + 1); drawPal(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { pSel = Math.max(0, pSel - 1); drawPal(); e.preventDefault(); }
    else if (e.key === 'Enter') pick(pSel); else if (e.key === 'Escape') closePal(); });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPal(); }
    else if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); openPal(); } });
  const nav = document.querySelector('nav > span:last-child');
  if (nav) nav.insertAdjacentHTML('afterbegin', '<button id="srchb" title="Search (Ctrl+K)" onclick="openPal()">🔍</button> ');

  // ---------- 2. quick add button ----------
  const ACTIONS = [['📝', 'Daily report', 'progress', 'dr'], ['🧱', 'Log materials', 'materials', 'qf'], ['📦', 'Materials received', 'materials', 'rc'], ['👷', 'Roll call', 'labour', 'att'],
    ['💳', 'Paste M-Pesa', 'money', 'pm'], ['🙋', 'Request cash', 'money', 'cash'], ['🛒', 'New requisition', 'purchasing', 'rq'], ['⚠️', 'Raise an issue', 'more', 'issues'],
    ['🧯', 'Add a risk', 'more', 'risk'], ['🔧', 'Rectification', 'reports', 'rect'], ['💬', 'Message', 'messages', 'chat']];
  let fabDone = false;
  const initFab = () => {
    if (fabDone || typeof P === 'undefined' || !P || !$('mods') || !$('mods').children.length) return; fabDone = true;
    const acts = ACTIONS.filter(a => can(a[2], a[3])).slice(0, 8); if (!acts.length) return;
    const f = document.createElement('div'); f.id = 'fab';
    f.innerHTML = `<div id="fabm">${acts.map((a, i) => `<div data-i="${i}">${a[0]} ${a[1]}</div>`).join('')}</div><button title="Quick add">+</button>`;
    document.body.appendChild(f);
    f.querySelector('button').onclick = e => { e.stopPropagation(); f.classList.toggle('on'); };
    f.querySelector('#fabm').onclick = e => { const d = e.target.closest('[data-i]'); if (d) { f.classList.remove('on'); goTab(acts[+d.dataset.i][2], acts[+d.dataset.i][3]); } };
    document.addEventListener('click', () => f.classList.remove('on'));
  };
  const fabT = setInterval(() => { initFab(); if (fabDone) clearInterval(fabT); }, 400); setTimeout(() => clearInterval(fabT), 40000);

  // ---------- 3. get-started checklist ----------
  const cnt = async (t, f) => { try { let q = db.from(t).select('id', { count: 'exact', head: true }).eq('site_id', SITE); if (f) q = f(q); const r = await q; return r.count || 0; } catch (e) { return 0; } };
  async function guideCard(el) {
    if (!SITE || roleOf() === 'client') return;
    const key = `csmis_guide_${P.id}_${SITE}`; if (localStorage.getItem(key)) return;
    const s = (await db.from('sites').select('contract_value,start_date,planned_end').eq('id', SITE).single()).data || {};
    const defs = {
      contractor: [['Set the contract amount and dates', async () => Number(s.contract_value) > 0 && s.start_date && s.planned_end, 'more', 'sites'],
        ['Add the Bill of Quantities', () => cnt('boq_items', q => q.eq('kind', 'main')), 'money', 'boq'], ['Put your team on the project', () => cnt('site_members'), 'more', 'team'],
        ['File the first daily report', () => cnt('daily_reports'), 'progress', 'dr'], ['Record measurements', () => cnt('boq_measurements'), 'money', 'ms'],
        ['List the main risks', () => cnt('risks'), 'more', 'risk'], ['Raise the first invoice', () => cnt('invoices'), 'money', 'inv']],
      site_manager: [['Record the roll call', () => cnt('attendance'), 'labour', 'att'], ['Log materials received', () => cnt('material_receipts'), 'materials', 'qf'],
        ['List the main risks', () => cnt('risks'), 'more', 'risk'], ['Add a site bill', () => cnt('site_bills'), 'money', 'bills']],
      qs: [['Check the BOQ', () => cnt('boq_items', q => q.eq('kind', 'main')), 'money', 'boq'], ['Record measurements', () => cnt('boq_measurements'), 'money', 'ms'], ['Raise an invoice', () => cnt('invoices'), 'money', 'inv']],
      foreman: [['File a daily report', () => cnt('daily_reports'), 'progress', 'dr'], ['Record materials received', () => cnt('material_receipts'), 'materials', 'rc'], ['Take the roll call', () => cnt('attendance'), 'labour', 'att']]
    };
    const steps = (defs[P.role] || []).filter(d => can(d[2], d[3])); if (!steps.length) return;
    const done = await Promise.all(steps.map(d => Promise.resolve(d[1]()).then(v => !!v).catch(() => false)));
    const n = done.filter(Boolean).length; if (n === steps.length) { localStorage.setItem(key, '1'); return; }
    el.insertAdjacentHTML('afterbegin', `<div class="box gd"><h3 style="margin:0">👋 Get started <small style="font-weight:400;color:#6b7280">${n} of ${steps.length} done</small></h3>
      <div class="bar"><i style="width:${Math.round(n / steps.length * 100)}%"></i></div>
      ${steps.map((d, i) => `<div class="st ${done[i] ? 'dn' : ''}"><b>${done[i] ? '✅' : '⬜'}</b><span>${esc(d[0])}</span>${done[i] ? '' : `<button class="mini" data-gs="${i}">Go</button>`}</div>`).join('')}
      <p class="sub" style="margin:8px 0 0"><a href="#" id="gdh">Hide this guide</a> · Press <b>Ctrl+K</b> or tap 🔍 to jump to any screen · Tap <b>+</b> for quick actions</p></div>`);
    const b = el.querySelector('.gd');
    b.onclick = e => { const g = e.target.closest('[data-gs]'); if (g) goTab(steps[+g.dataset.gs][2], steps[+g.dataset.gs][3]);
      if (e.target.id === 'gdh') { e.preventDefault(); localStorage.setItem(key, '1'); b.remove(); } };
  }

  // ---------- 4. project health (earned value) ----------
  let XCH = [];
  async function healthTab(el) {
    await loadChart(); XCH.forEach(c => c.destroy()); XCH = [];
    const Q = t => db.from(t).select('*').eq('site_id', SITE);
    const [cf, s, rc, dl, lp, sp, sb, pg, rp, rk] = await Promise.all([contractFigures(), db.from('sites').select('name,start_date,planned_end').eq('id', SITE).single(), Q('v_receipt_costs'), Q('daily_labour'), Q('labour_payments'),
      Q('subcontract_payments'), Q('site_bills'), Q('v_boq_progress'), db.from('daily_reports').select('report_date,progress_pct').eq('site_id', SITE).order('report_date'), db.from('risks').select('title,score,status').eq('site_id', SITE)]);
    const g = r => r.data || [], site = s.data || {};
    const AC = sum(g(rc), 'total_cost') + sum(g(dl), 'amount_paid') + sum(g(lp), 'amount') + sum(g(sp), 'amount') + sum(g(sb).filter(b => b.paid_by === 'contractor'), 'amount_paid');
    const EV = sum(g(pg).filter(x => x.kind === 'main'), 'value_done'), BAC = cf.revised, DAY = 864e5, pd = d => d ? new Date(d + 'T00:00:00Z').getTime() : null;
    const st0 = pd(site.start_date), en = pd(site.planned_end), now = pd(today());
    const dur = st0 && en && en > st0 ? (en - st0) / DAY : null, elapsed = st0 ? Math.max(0, (now - st0) / DAY) : null, plan = dur && elapsed != null ? Math.min(1, elapsed / dur) : null;
    const PV = plan != null && BAC ? BAC * plan : null, SPI = PV > 0 && EV > 0 ? EV / PV : null, CPI = AC > 0 && EV > 0 ? EV / AC : null;
    const EAC = CPI ? BAC / CPI : null, VAC = EAC != null ? BAC - EAC : null, fin = SPI && dur ? st0 + dur / SPI * DAY : null, late = fin ? Math.round((fin - en) / DAY) : null;
    const f2 = v => v == null ? '-' : v.toFixed(2), dt = t => t ? D(new Date(t).toISOString().slice(0, 10)) : '-';
    const worst = [SPI, CPI].filter(v => v != null).reduce((a, b) => Math.min(a, b), 9), rag = worst === 9 ? 'grey' : worst >= .95 ? 'green' : worst >= .85 ? 'amber' : 'red';
    const say = [];
    if (!BAC) say.push('This project has no contract amount yet. Add it in More, Projects.');
    if (!st0 || !en) say.push('Add the start date and planned end date in More, Projects so the schedule can be checked.');
    if (BAC && !EV) say.push('No work has been measured on the main BOQ yet, so the value of work done is zero. Record measurements (Money, Measurements).');
    if (SPI != null) say.push(SPI >= .95 ? `Schedule is on track: ${f2(SPI)} means ${Math.round(SPI * 100)}% of the planned work value is done.` : `Behind schedule: only ${Math.round(SPI * 100)}% of the planned work value is done (SPI ${f2(SPI)}).${late > 0 ? ` At this pace the job ends about ${late} days late, around ${dt(fin)}.` : ''}`);
    if (CPI != null) say.push(CPI >= .95 ? `Cost is under control: every KES 1 spent has produced about KES ${f2(CPI)} of work.` : `Over budget: every KES 1 spent has produced only about KES ${f2(CPI)} of work. The job could finish about ${KES(-VAC)} over the contract sum.`);
    const rows = g(rk).filter(r => r.status !== 'closed').sort((a, b) => b.score - a.score), hi = rows.filter(r => r.score >= 15).length;
    if (rows.length) say.push(`${rows.length} open risk${rows.length > 1 ? 's' : ''}${hi ? `, ${hi} high` : ''}. See More, Risk register.`);
    const kpis = [['Contract sum (BAC)', KES(BAC)], ['Planned value to date (PV)', PV != null ? KES(PV) : '-'], ['Earned value (EV)', KES(EV)], ['Actual cost (AC)', KES(AC)]],
      kpis2 = [['Schedule index (SPI)', f2(SPI)], ['Cost index (CPI)', f2(CPI)], ['Forecast cost at end (EAC)', EAC != null ? KES(EAC) : '-'], ['Forecast finish', dt(fin)]];
    el.innerHTML = `<div class="box"><span class="rag ${rag}">${{ green: '● On track', amber: '● Needs attention', red: '● In trouble', grey: '● Not enough data yet' }[rag]}</span>
      ${dur ? `<span class="sub" style="margin-left:10px">Day ${Math.round(elapsed)} of ${Math.round(dur)} · planned end ${dt(en)}</span>` : ''}
      ${say.map(t => `<p>• ${esc(t)}</p>`).join('')}</div>${kp(kpis)}${kp(kpis2)}
      <div class="box"><h3>Planned vs actual progress</h3><div class="chartbox"><canvas id="evc"></canvas></div><p class="sub">Grey is the straight-line plan from start to planned end. The coloured line is the progress % written in the daily reports.</p></div>
      ${rows.length ? `<div class="box scroll"><h3>Top open risks</h3><table><tr><th>Risk</th><th>Score</th></tr>${rows.slice(0, 5).map(r => `<tr><td>${esc(r.title)}</td><td><span class="sc ${r.score >= 15 ? 'hi' : r.score >= 8 ? 'md' : 'lo'}">${r.score}</span></td></tr>`).join('')}</table></div>` : ''}
      <div class="box"><b>How to read this</b><p class="sub">SPI = work done ÷ work planned by today. Below 1 means behind. CPI = work done ÷ money spent. Below 1 means over budget. EAC = contract sum ÷ CPI. Work done comes from measurements on the main BOQ, cost from materials, labour, subcontractors and contractor-paid bills, the same as the Profit screen.</p>
      <button class="mini" id="evp">Download PDF</button></div>`;
    if (st0 && en) {
      const end = Math.max(en, now), total = (end - st0) / DAY, step = Math.max(1, Math.ceil(total / 14)), labels = [], planned = [], actual = [], reps = g(rp).filter(r => r.progress_pct != null);
      for (let d = 0; d <= total + step - 1; d += step) { const t = Math.min(st0 + d * DAY, end), iso0 = new Date(t).toISOString().slice(0, 10); labels.push(D(iso0));
        planned.push(Math.round(Math.min(100, (t - st0) / (en - st0) * 100)));
        const last = reps.filter(r => r.report_date <= iso0).pop(); actual.push(t > now || !last ? null : Number(last.progress_pct)); if (t >= end) break; }
      XCH.push(new Chart($('evc'), { type: 'line', data: { labels, datasets: [{ label: 'Planned %', data: planned, borderColor: '#9ca3af', borderDash: [6, 4], pointRadius: 0, tension: 0 },
        { label: 'Actual %', data: actual, borderColor: getComputedStyle(document.documentElement).getPropertyValue('--acc').trim() || '#d97706', borderWidth: 3, tension: .25, spanGaps: false }] },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0, max: 100, ticks: { callback: v => v + '%' } } } } }));
    }
    $('evp').onclick = () => printHTML('Project health - ' + (site.name || ''), `<p><b>Status:</b> ${{ green: 'On track', amber: 'Needs attention', red: 'In trouble', grey: 'Not enough data yet' }[rag]}</p>` + say.map(t => `<p>• ${esc(t)}</p>`).join('') +
      tableHTML(['Measure', 'Value'], kpis.concat(kpis2)), {});
  }

  // ---------- 5. backup & export ----------
  const BK = ['daily_reports', 'daily_labour', 'material_receipts', 'daily_material_usage', 'workers', 'attendance', 'boq_items', 'boq_measurements', 'boq_payments', 'invoices', 'client_payments', 'labour_payments',
    'subcontract_payments', 'site_bills', 'cash_requests', 'mpesa_transactions', 'change_orders', 'payment_certificates', 'purchase_requisitions', 'purchase_orders', 'rectification_notices', 'weekly_client_reports',
    'issues', 'safety_records', 'equipment', 'documents', 'risks'];
  const saveFile = (name, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  async function backupTab(el) {
    if (roleOf() !== 'contractor') { el.innerHTML = '<div class="box">Only the contractor can back up the project data.</div>'; return; }
    el.innerHTML = `<div class="box"><h3>Back up this project</h3><p class="sub">Downloads everything recorded for the selected project (reports, BOQ, money, materials, labour, issues, risks) as one file you can keep on your computer or Google Drive. Photos and documents stay in storage; only their names are saved. Do this at least once a month.</p>
      <button class="mini" id="bkall">Download full backup (JSON)</button><p id="bkst" class="sub"></p></div>
      <div class="box"><h3>Export one table to Excel</h3><div class="row"><select id="bkt">${BK.map(t => `<option value="${t}">${nm(t)}</option>`).join('')}</select><button class="mini" id="bkcsv">Excel (CSV)</button></div></div>`;
    $('bkall').onclick = async () => {
      const out = { app: 'Contractors CMIS', exported_at: new Date().toISOString(), site_id: SITE, tables: {} }, skipped = [], stt = $('bkst');
      out.site = (await db.from('sites').select('*').eq('id', SITE).single()).data;
      for (let i = 0; i < BK.length; i++) { stt.textContent = `Collecting ${nm(BK[i])} (${i + 1} of ${BK.length})...`;
        try { const r = await db.from(BK[i]).select('*').eq('site_id', SITE); if (r.error) skipped.push(BK[i]); else out.tables[BK[i]] = r.data; } catch (e) { skipped.push(BK[i]); } }
      const n = Object.values(out.tables).reduce((a, r) => a + r.length, 0), nmx = ((out.site && out.site.name) || 'project').replace(/[^\w]+/g, '_');
      saveFile(`cmis-backup-${nmx}-${today()}.json`, new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
      stt.textContent = `Done. ${n} records saved.${skipped.length ? ' Not available here: ' + skipped.map(nm).join(', ') + '.' : ''}`; };
    $('bkcsv').onclick = async () => { const t = $('bkt').value, r = await db.from(t).select('*').eq('site_id', SITE);
      if (r.error) return alert(r.error.message); const d = r.data || []; if (!d.length) return alert('Nothing recorded in this table yet.');
      const k = Object.keys(d[0]).filter(x => x !== 'site_id'); exportCSV(nm(t), k, d.map(x => k.map(c => { const v = x[c]; return v && typeof v === 'object' ? JSON.stringify(v) : v ?? ''; }))); };
  }

  // ---------- 6. help ----------
  const GUIDE = {
    contractor: ['More > Projects: create the project with contract amount, start date and planned end.', 'Money > BOQ: add the bill of quantities.', 'More > Users & roles: set each person\'s role. More > Site team: put them on the project.',
      'Foremen file daily reports. You review them under Reports > Daily review.', 'Check Progress > Project health every week. Release the client report under Reports > Client weekly report.'],
    site_manager: ['Take the roll call under Labour.', 'Log deliveries with Materials > Quick fill.', 'Approve requests and cash under Approvals.', 'Record risks under More > Risk register.'],
    qs: ['Check the BOQ, then record measurements (Money > Measurements or Smart measure).', 'Raise invoices and payment certificates.', 'Use Payment statements to show what was paid per BOQ item.'],
    foreman: ['File the daily report every day: stage, work done, workers, photos.', 'Record materials that arrive (Materials > Quick fill).', 'Ask for cash under Money > Cash requests.'],
    client: ['Progress shows how far the job is.', 'Reports > Weekly report is released by the contractor.', 'Invoices and payment certificates are under Money.', 'Raise a defect under Reports > Rectifications.']
  };
  const FAQ = [['I cannot see a screen my colleague can.', 'Screens depend on your role. Ask the contractor to check your role in More > Users & roles and your project in More > Site team.'],
    ['How do I jump to a screen quickly?', 'Press Ctrl+K (or / ) on a computer, or tap the 🔍 button at the top. Type a word such as "invoice".'],
    ['What is the + button?', 'Quick actions for daily jobs such as a daily report, materials, M-Pesa or an issue. It only shows what your role can do.'],
    ['Why is "Value of work done" zero?', 'Work done is counted from measurements on the main BOQ. Record measurements first (Money > Measurements).'],
    ['What do SPI and CPI mean?', 'SPI compares work done with work planned by today; CPI compares work done with money spent. Below 1 is bad for both. See Progress > Project health.'],
    ['I have no signal on site.', 'Ask the contractor to switch on Offline mode in More > Features. Entries are saved on the phone and sent when the network returns.'],
    ['My photo will not upload.', 'Photos are shrunk to under 50 KB automatically. PDFs are not, so keep PDFs small.'],
    ['I forgot my password.', 'On the sign-in page choose "Forgot password". Or use the Password button at the top when signed in.'],
    ['Can I keep a copy of the data?', 'Yes. The contractor can use More > Backup & export to download everything for a project.'],
    ['Can a client see what workers are paid?', 'No. Clients only see progress, released reports, invoices, certificates, and bills they are asked to pay.']];
  const GLOSS = [['BOQ', 'Bill of Quantities: the priced list of all work in the contract.'], ['Variation / change order', 'Extra or omitted work that changes the contract sum.'], ['Retention', 'A percentage held back from each certificate until the defects period ends.'],
    ['Payment certificate', 'The QS statement of work done to date and the amount now due.'], ['Valuation', 'Measuring the work done so it can be paid for.'], ['Snag / rectification', 'A defect that must be fixed.'],
    ['Earned value (EV)', 'The contract value of the work actually completed.'], ['Planned value (PV)', 'The contract value of the work that should be done by today.'], ['Actual cost (AC)', 'What has really been spent so far.']];
  async function helpTab(el) {
    const mine = GUIDE[roleOf()] || [];
    el.innerHTML = `<div class="box"><h3>Help</h3><input id="hq" placeholder="Search help, e.g. password, offline, retention"></div>
      <div class="box"><b>Your first steps (${nm(roleOf())})</b><ol>${mine.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>
      <h3>Questions</h3>${FAQ.map(q => `<details class="hq"><summary>${esc(q[0])}</summary><p>${esc(q[1])}</p></details>`).join('')}
      <h3>Words used in the app</h3>${GLOSS.map(q => `<details class="hq"><summary>${esc(q[0])}</summary><p>${esc(q[1])}</p></details>`).join('')}
      <div class="box"><b>Shortcuts</b><p class="sub">Ctrl+K or / : search every screen · Esc: close search · + button: quick actions · ☰ (phone): menu</p></div>`;
    $('hq').oninput = e => { const w = e.target.value.toLowerCase().trim(); el.querySelectorAll('details.hq').forEach(d => { d.style.display = !w || d.textContent.toLowerCase().includes(w) ? '' : 'none'; if (w && d.style.display === '') d.open = true; }); };
  }
})();

// ===== Electrical & Plumbing: materials together, labour by trade =====
const EP_SUPPLIER = /sakim|saceem/i, EP_WORDS = /plumb|\bppr\b|waste (pipe|bend|tee)|stop ?cock|tangit|ngige|electric|conduit|cable|switch|junction box|breaker/i, EP_STEEL = /\bd ?20\b/i;
let epTrade = 'electrical';
const epSum = (a, f) => a.reduce((s, x) => s + +f(x), 0);
const epTable = (head, rows) => `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(x => `<tr>${x.map(v => `<td>${v}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}">Nothing yet.</td></tr>`}</table></div>`;
const epMissing = (el, e) => el.innerHTML = `<div class="box err">Run trades.sql in Supabase first. (${esc(e.message)})</div>`;

async function epMaterials(el) {
  const [r, m, cost] = await Promise.all([
    db.from('trade_receipts').select('*').eq('site_id', SITE).order('receipt_date', { ascending: false }),
    db.from('v_receipts_full').select('material_name,unit,qty,received_date,supplier_name').eq('site_id', SITE).order('received_date', { ascending: false }),
    db.from('cost_entries').select('entry_date,supplier,section,description,amount').eq('site_id', SITE).order('entry_date', { ascending: false })]);
  if (r.error) return epMissing(el, r.error);
  const ours = (supplier, text) => EP_SUPPLIER.test(supplier || '') || EP_WORDS.test(text);
  const R = r.data, ML = (m.data || []).filter(x => ours(x.supplier_name, x.material_name) && !EP_STEEL.test(x.material_name));
  const all = (cost.data || []).filter(x => ours(x.supplier, [x.section, x.description, x.supplier].join(' ')));
  const CL = all.filter(x => !EP_STEEL.test(x.description || '')), steel = all.filter(x => EP_STEEL.test(x.description || ''));
  const row = x => [esc(x.entry_date || ''), esc(x.supplier || ''), esc(x.description || ''), KES(x.amount)];
  const lists = `<h3>From cost ledger (${KES(epSum(CL, x => x.amount))})</h3>${epTable(['Date', 'Supplier', 'Item', 'Amount'], CL.map(row))}
    ${steel.length ? `<h3>Lines with D20 steel, not counted</h3>${epTable(['Date', 'Supplier', 'Item', 'Amount'], steel.map(row))}` : ''}
    <h3>Receipts saved here (${KES(epSum(R, x => x.amount))})</h3>${epTable(['Date', 'Supplier', 'Item', 'Qty', 'Amount', 'Photo'], R.map(x => [esc(x.receipt_date), esc(x.supplier || ''), esc(x.item), x.qty ?? '', KES(x.amount), x.photo_path ? `<button type="button" data-photo="${esc(x.photo_path)}">View</button>` : '']))}
    <h3>From material ledger</h3>${epTable(['Date', 'Material', 'Qty', 'Supplier'], ML.map(x => [esc(x.received_date), esc(x.material_name), `${x.qty} ${esc(x.unit || '')}`, esc(x.supplier_name || '')]))}
    <p class="sub">The same purchase may appear in more than one list, so the lists are not added together.</p>`;
  el.innerHTML = `<div class="box"><h3>Electrical and plumbing materials</h3><button type="button" id="epp">Print report</button></div>
    <div class="box"><h3>Add a material receipt</h3><label>For<select id="trk"><option value="plumbing">Plumbing</option><option value="electrical">Electrical</option></select></label>
      <label>Date<input id="trd" type="date" value="${today()}"></label><label>Supplier<input id="trs"></label><label>Item<input id="tri"></label>
      <label>Quantity<input id="trq" type="number" step="any"></label><label>Amount (KES)<input id="trm" type="number" step="any"></label>
      <label>Photo of receipt<input id="trf" type="file" accept="image/*"></label><div class="err" id="tre"></div><button type="button" id="trsave">Save receipt</button></div>
    <div class="box">${lists}</div>`;
  el.onclick = async e => {
    if (e.target.dataset.photo) {
      const u = await db.storage.from('site-docs').createSignedUrl(e.target.dataset.photo, 600);
      if (u.error) return alert(u.error.message);
      location.href = u.data.signedUrl;
    } else if (e.target.id === 'epp') printHTML('Electrical and plumbing materials', lists.replace(/<button[^>]*>View<\/button>/g, 'Yes'));
    else if (e.target.id === 'trsave') {
      const item = $('tri').value.trim(), amount = +$('trm').value, f = $('trf').files[0];
      if (!item || !(amount > 0)) return $('tre').textContent = 'Enter the item and amount.';
      e.target.disabled = true;
      let photo_path = null;
      if (f) {
        photo_path = `${SITE}/receipts/${Date.now()}.${f.name.split('.').pop()}`;
        const up = await db.storage.from('site-docs').upload(photo_path, f);
        if (up.error) { e.target.disabled = false; return $('tre').textContent = up.error.message; }
      }
      const res = await db.from('trade_receipts').insert({ site_id: SITE, trade: $('trk').value, receipt_date: $('trd').value || today(), supplier: $('trs').value.trim(), item, qty: +$('trq').value || null, amount, photo_path });
      if (res.error) { e.target.disabled = false; return $('tre').textContent = res.error.message; }
      epMaterials(el);
    }
  };
}

async function epLabour(el) {
  const w = await db.from('trade_work').select('*').eq('site_id', SITE).eq('trade', epTrade).order('sort');
  if (w.error) return epMissing(el, w.error);
  const W = w.data, name = epTrade === 'electrical' ? 'Electrical' : 'Plumbing';
  const earned = epSum(W.filter(x => x.done), x => x.agreed), paid = epSum(W, x => x.paid);
  const summary = `<p>Agreed: <b>${KES(epSum(W, x => x.agreed))}</b><br>Work done: <b>${KES(earned)}</b><br>Paid: <b>${KES(paid)}</b><br>Owed for done work: <b>${KES(earned - paid)}</b></p>`;
  el.innerHTML = `<div class="box"><label>Show labour for<select id="ept"><option value="electrical">Electrical</option><option value="plumbing">Plumbing</option></select></label>${summary}<button type="button" id="epp">Print report</button></div>
    <div class="box"><h3>Progress and payments</h3><p class="sub">Tick finished work and type the total paid for each line.</p>
      ${W.map(x => `<div data-w="${x.id}" style="border-top:1px solid #ddd;padding:6px 0"><label><input type="checkbox" class="dn" style="width:auto" ${x.done ? 'checked' : ''}> ${esc(x.label)} (${KES(x.agreed)})</label><label>Paid<input type="number" class="pd" value="${+x.paid}"></label></div>`).join('')}
      <div class="row"><div><label>New work line</label><input id="trl" placeholder="e.g. Floor 4, Unit A"></div><div><label>Agreed amount</label><input id="tra" type="number"></div></div><button type="button" id="tradd">Add line</button></div>`;
  $('ept').value = epTrade;
  const done = res => res.error ? alert(res.error.message) : epLabour(el);
  el.onchange = async e => {
    if (e.target.id === 'ept') { epTrade = e.target.value; return epLabour(el); }
    const row = e.target.closest('[data-w]'); if (!row) return;
    done(await db.from('trade_work').update({ done: row.querySelector('.dn').checked, paid: +row.querySelector('.pd').value || 0 }).eq('id', row.dataset.w));
  };
  el.onclick = async e => {
    if (e.target.id === 'epp') printHTML(name + ' labour', summary + epTable(['Work', 'Status', 'Agreed', 'Paid'], W.map(x => [esc(x.label), x.done ? 'Done' : 'Pending', KES(x.agreed), KES(x.paid)])));
    else if (e.target.id === 'tradd') {
      const label = $('trl').value.trim(); if (!label) return alert('Type a name for the work line.');
      done(await db.from('trade_work').insert({ site_id: SITE, trade: epTrade, label, agreed: +$('tra').value || 0, sort: 100 + W.length }));
    }
  };
}
MODS.push({ id: 'ep', n: 'Electrical & Plumbing', ic: '🔧', d: 'Materials together, labour by trade' });
TABS.ep = [{ id: 'm', l: 'Materials', f: epMaterials }, { id: 'l', l: 'Labour', f: epLabour }];
['site_manager', 'qs'].forEach(role => { if (ACC[role] && typeof ACC[role] === 'object') ACC[role].ep = ['m', 'l']; });

// ===== Past invoices: the original PDFs and photos =====
async function pastInvoicesTab(el) {
  const dir = `${SITE}/past-invoices`, store = db.storage.from('site-docs');
  const res = await store.list(dir, { limit: 500 });
  if (res.error) { el.innerHTML = `<div class="box err">${esc(res.error.message)}</div>`; return; }
  // Dates come from names like ..._10_01_2025.pdf; Jan and Feb files marked 2025 are 2026.
  const when = n => { const m = n.match(/(\d\d)[._](\d\d)[._](20\d\d)/); if (!m) return ''; const y = +m[3] === 2025 && +m[2] < 3 ? 2026 : m[3]; return `${y}-${m[2]}-${m[1]}`; };
  const files = res.data.filter(f => f.id).sort((a, b) => when(b.name).localeCompare(when(a.name)));
  el.innerHTML = `<div class="box"><h3>Add past invoices</h3><p class="sub">Choose as many PDFs or photos as you like.</p><input type="file" id="pif" multiple accept="application/pdf,image/*"><div id="pim"></div></div>
    <div class="box"><h3>Saved invoices (${files.length})</h3>${files.map(f => `<div style="border-top:1px solid #ddd;padding:6px 0"><b>${esc(when(f.name) || 'No date')}</b><br>${esc(f.name.replace(/_/g, ' '))}<br><button type="button" data-f="${esc(f.name)}" style="width:auto">Open</button></div>`).join('') || '<p>None yet.</p>'}</div>`;
  el.onchange = async e => {
    if (e.target.id !== 'pif') return;
    const failed = [];
    for (const [i, f] of [...e.target.files].entries()) {
      $('pim').textContent = `Uploading ${i + 1} of ${e.target.files.length}...`;
      const up = await store.upload(`${dir}/${f.name.replace(/[^\w.-]+/g, '_')}`, f);
      if (up.error) failed.push(`${f.name}: ${up.error.message}`);
    }
    if (failed.length) alert('Not saved (a file already saved is left as it is):\n' + failed.join('\n'));
    pastInvoicesTab(el);
  };
  el.onclick = async e => {
    const name = e.target.dataset.f; if (!name) return;
    const u = await store.createSignedUrl(`${dir}/${name}`, 600);
    if (u.error) return alert(u.error.message);
    location.href = u.data.signedUrl;
  };
}
MODS.push({ id: 'pinv', n: 'Past invoices', ic: '🗂️', d: 'Original contractor invoices' });
TABS.pinv = [{ id: 'f', l: 'Past invoices', f: pastInvoicesTab }];
['qs'].forEach(role => { if (ACC[role] && typeof ACC[role] === 'object') ACC[role].pinv = ['f']; });
