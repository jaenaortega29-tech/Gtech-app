// Extension of Time claims + S-curve. Needs sql 26 and 27.
(() => {
  const Dy = n => 864e5 * n, add = (d, n) => iso(new Date(new Date(d).getTime() + Dy(n))), dd = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const dec = () => ['contractor', 'site_manager'].includes(P.role), raise = () => ['contractor', 'site_manager', 'qs'].includes(P.role);
  const miss = (el, e) => el.innerHTML = `<div class="box">${esc(e.message)}<p class="sub">Run sql/27_eot.sql (and 26) in Supabase first.</p></div>`;

  async function eotTab(el) {
    const { data: R, error } = await db.from('site_eot').select('*').eq('site_id', SITE).order('created_at', { ascending: false });
    if (error) return miss(el, error);
    const tot = R.filter(r => r.status === 'approved').reduce((s, r) => s + (r.days_granted || 0), 0);
    el.innerHTML = kp([['Claims', R.length], ['Pending', R.filter(r => r.status === 'pending').length], ['Days granted', tot]]) +
      (raise() ? `<div class="box"><b>New extension of time claim</b><div class="ph"><input id="eo_d" type="date" value="${today()}"><input id="eo_c" placeholder="Cause (e.g. heavy rain, late drawings)"><input id="eo_n" type="number" min="1" placeholder="Days claimed"><button id="eo_a">Submit claim</button></div></div>` : '') +
      `<div class="box scroll"><table><tr><th>Date</th><th>Cause</th><th>Claimed</th><th>Granted</th><th>Status</th>${dec() ? '<th></th>' : ''}</tr>${R.map(r => `<tr><td>${D(r.event_date)}</td><td>${esc(r.cause)}</td><td>${r.days_claimed}</td><td>${r.days_granted ?? ''}</td><td>${nm(r.status)}</td>${dec() ? `<td>${r.status === 'pending' ? `<button class="mini" data-ok="${r.id}">Approve</button> <button class="mini" data-no="${r.id}">Reject</button>` : ''}</td>` : ''}</tr>`).join('') || '<tr><td colspan=6>No claims yet.</td></tr>'}</table></div>`;
    const go = async p => { const { error } = await p; if (error) UI.toast(error.message); else eotTab(el) };
    if ($('eo_a')) $('eo_a').onclick = () => { const n = +$('eo_n').value; if (!$('eo_c').value || !n) return UI.toast('Cause and days needed'); go(db.from('site_eot').insert({ site_id: SITE, event_date: $('eo_d').value, cause: $('eo_c').value, days_claimed: n })) };
    el.querySelectorAll('[data-no]').forEach(b => b.onclick = () => go(db.from('site_eot').update({ status: 'rejected', decision_note: prompt('Reason (optional)') || null }).eq('id', b.dataset.no)));
    el.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => {
      const r = R.find(x => x.id === b.dataset.ok), g = parseInt(prompt('Days to grant', r.days_claimed)); if (!g || g < 1) return;
      const { error } = await db.from('site_eot').update({ status: 'approved', days_granted: g }).eq('id', r.id); if (error) return UI.toast(error.message);
      if (confirm(`Move planned finish and all unfinished tasks ${g} days later?`)) {
        const { data: T } = await db.from('site_tasks').select('id,start_date,end_date,progress').eq('site_id', SITE).lt('progress', 100);
        await Promise.all((T || []).map(t => db.from('site_tasks').update({ start_date: add(t.start_date, g), end_date: add(t.end_date, g) }).eq('id', t.id)));
        const { data: S } = await db.from('sites').select('planned_end').eq('id', SITE).single();
        if (S?.planned_end) await db.from('sites').update({ planned_end: add(S.planned_end, g) }).eq('id', SITE);
      }
      eotTab(el);
    });
  }

  async function scurveTab(el) {
    const { data: T, error } = await db.from('site_tasks').select('start_date,end_date,progress,is_milestone').eq('site_id', SITE);
    if (error) return miss(el, error);
    const R = (T || []).filter(t => !t.is_milestone); if (!R.length) { el.innerHTML = '<div class="box">Add tasks in Programme first.</div>'; return }
    const a = R.map(t => t.start_date).sort()[0], b = R.map(t => t.end_date).sort().pop(), n = dd(a, b) + 1, W = R.reduce((s, t) => s + dd(t.start_date, t.end_date) + 1, 0);
    const plan = d => R.reduce((s, t) => { const L = dd(t.start_date, t.end_date) + 1; return s + Math.max(0, Math.min(L, dd(t.start_date, d) + 1)) }, 0) / W * 100;
    const act = R.reduce((s, t) => s + (dd(t.start_date, t.end_date) + 1) * t.progress / 100, 0) / W * 100, t0 = Math.max(0, Math.min(n, dd(a, today())));
    const X = i => 40 + i / n * 540, Y = v => 220 - v * 2, pts = Array.from({ length: Math.min(n, 120) + 1 }, (_, k) => { const i = Math.round(k * n / Math.min(n, 120)); return `${X(i)},${Y(plan(add(a, i)))}` }).join(' ');
    const p = plan(add(a, t0)), spi = p ? (act / p).toFixed(2) : '-';
    el.innerHTML = kp([['Planned today', Math.round(p) + '%'], ['Actual today', Math.round(act) + '%'], ['SPI', spi]]) +
      `<div class="box"><svg viewBox="0 0 600 250" style="width:100%"><g stroke="#e5e7eb">${[0, 25, 50, 75, 100].map(v => `<line x1="40" x2="580" y1="${Y(v)}" y2="${Y(v)}"/><text x="4" y="${Y(v) + 4}" font-size="11" fill="#666" stroke="none">${v}%</text>`).join('')}</g>
      <polyline points="${pts}" fill="none" stroke="#2563eb" stroke-width="3"/><line x1="${X(0)}" y1="${Y(0)}" x2="${X(t0)}" y2="${Y(act)}" stroke="#d97706" stroke-width="3" stroke-dasharray="6 4"/>
      <circle cx="${X(t0)}" cy="${Y(act)}" r="5" fill="#d97706"/><line x1="${X(t0)}" x2="${X(t0)}" y1="20" y2="220" stroke="#dc2626"/>
      <text x="40" y="242" font-size="11" fill="#666">${D(a)}</text><text x="580" y="242" font-size="11" text-anchor="end" fill="#666">${D(b)}</text></svg>
      <p class="sub"><b style="color:#2563eb">Blue</b> planned, <b style="color:#d97706">orange</b> actual to today (straight line until daily progress history is stored), red = today. SPI below 1 means behind plan.</p></div>`;
  }
  Object.assign(window, { eotTab, scurveTab });
})();
