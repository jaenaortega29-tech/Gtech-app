// Schedule module: Gantt chart, editable programme, 3-week lookahead. Needs sql 26_schedule.sql.
(() => {
  const st = document.createElement('style');
  st.textContent = `.gw{overflow:auto;max-height:70vh;background:#fff;border-radius:12px;box-shadow:0 1px 4px #0001}
  .gh,.gk{display:flex;position:relative}.gh{position:sticky;top:0;z-index:3;background:#f9fafb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#555}
  .gl{position:sticky;left:0;z-index:2;width:190px;flex:none;background:#fff;padding:0 8px;font-size:13px;line-height:30px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-right:1px solid #e5e7eb}
  .gh .gl{background:#f9fafb}.gk{height:30px;border-bottom:1px solid #f3f4f6}.gk>.gc{position:relative;flex:none}
  .gb{position:absolute;top:6px;height:18px;border-radius:5px;background:#93c5fd;overflow:hidden;min-width:4px}.gb i{display:block;height:100%;background:var(--acc,#d97706)}
  .gb.cr{outline:2px solid #dc2626}.gb.lt{background:#fecaca}.gbl{position:absolute;top:24px;height:3px;background:#9ca3af;border-radius:2px}
  .gm{position:absolute;top:8px;width:14px;height:14px;background:#7c3aed;transform:rotate(45deg)}
  .gt0{position:absolute;top:0;bottom:0;width:2px;background:#dc2626;z-index:1}.gwk{position:absolute;top:0;bottom:0;width:1px;background:#f3f4f6}
  .gm2{display:inline-block;width:12px;height:12px;border-radius:3px;margin:0 4px 0 12px;vertical-align:middle}`;
  document.head.appendChild(st);
  const Dy = n => 864e5 * n, add = (d, n) => iso(new Date(new Date(d).getTime() + Dy(n))), dd = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
  const T = {
    building: [['Mobilisation & site clearing','Preliminaries',7],['Excavation & foundation','Substructure',21],['Ground slab & DPC','Substructure',10],['Columns & walling','Superstructure',30],['Slab & beams','Superstructure',21],['Roofing','Roof',18],['Plumbing & electrical first fix','Services',14],['Plastering','Finishes',18],['Windows, doors & fittings','Finishes',14],['Tiling, painting & second fix','Finishes',21],['External works','External',10],['Handover','Completion',0]],
    road: [['Mobilisation & survey','Preliminaries',7],['Clearing & grubbing','Earthworks',10],['Earthworks & formation','Earthworks',21],['Drainage & culverts','Drainage',21],['Sub-base','Pavement',14],['Base course','Pavement',14],['Priming & tarmac','Pavement',14],['Kerbs & road marking','Finishes',10],['Handover','Completion',0]],
    other: [['Mobilisation','Preliminaries',5],['Main works','Works',30],['Finishing','Finishes',14],['Testing & snagging','Completion',7],['Handover','Completion',0]]
  };
  const q = s => db.from('site_tasks').select('*').eq('site_id', SITE).order('start_date').order('sort');
  const noTable = (el, e) => el.innerHTML = `<div class="box">${esc(e.message)}<p class="sub">Run sql/26_schedule.sql in Supabase first.</p></div>`;
  const canEdit = () => ['contractor', 'site_manager'].includes(P.role);

  function critical(R) { // chain ending at the last-finishing task, following depends_on
    const by = Object.fromEntries(R.map(t => [t.id, t])), s = new Set(); let c = [...R].sort((a, b) => a.end_date < b.end_date ? 1 : -1)[0];
    while (c && !s.has(c.id)) { s.add(c.id); c = by[c.depends_on]; } return s;
  }

  async function scheduleTab(el) {
    const [{ data: R, error }, { data: S }] = await Promise.all([q(), db.from('sites').select('start_date,planned_end').eq('id', SITE).single()]);
    if (error) return noTable(el, error);
    if (!R.length) { el.innerHTML = '<div class="box">No programme yet. Open <b>Programme</b> and tap "Create from template" or add tasks.</div>'; return }
    let z = +(sessionStorage.gz || 10); const t0 = today();
    const draw = () => {
      const a = [R[0].start_date, R[0].baseline_start, S?.start_date].filter(Boolean).sort()[0], b = [...R.map(r => r.end_date), S?.planned_end].filter(Boolean).sort().pop(),
        days = dd(a, b) + 3, W = days * z, X = d => dd(a, d) * z, cr = critical(R), late = R.filter(r => r.end_date < t0 && r.progress < 100);
      let hd = '', wk = '';
      for (let i = 0; i < days; i += z >= 10 ? 7 : 30) hd += `<span style="position:absolute;left:${i * z + 4}px;top:8px">${D(add(a, i))}</span>`;
      for (let i = 0; i < days; i += 7) wk += `<i class="gwk" style="left:${i * z}px"></i>`;
      const rows = R.map(r => {
        const w = Math.max(4, (dd(r.start_date, r.end_date) + 1) * z), l = X(r.start_date), isL = r.end_date < t0 && r.progress < 100;
        const bar = r.is_milestone ? `<i class="gm" style="left:${X(r.end_date)}px" title="${esc(r.name)}"></i>` :
          `<div class="gb ${cr.has(r.id) ? 'cr' : ''} ${isL ? 'lt' : ''}" style="left:${l}px;width:${w}px" title="${esc(r.name)}: ${D(r.start_date)} to ${D(r.end_date)}, ${r.progress}%"><i style="width:${r.progress}%"></i></div>` +
          (r.baseline_start ? `<div class="gbl" style="left:${X(r.baseline_start)}px;width:${Math.max(4, (dd(r.baseline_start, r.baseline_end) + 1) * z)}px"></div>` : '');
        return `<div class="gk"><div class="gl" title="${esc(r.name)}">${esc(r.name)}</div><div class="gc" style="width:${W}px">${wk}${bar}</div></div>`;
      }).join('');
      const done = Math.round(R.reduce((x, r) => x + r.progress * (dd(r.start_date, r.end_date) + 1), 0) / R.reduce((x, r) => x + dd(r.start_date, r.end_date) + 1, 0)),
        fin = R.map(r => r.end_date).sort().pop();
      el.innerHTML = kp([['Programme progress', done + '%'], ['Planned finish', D(fin)], ['Contract end', D(S?.planned_end)], ['Behind schedule', late.length + ' tasks'], ['Critical tasks', cr.size]]) +
        `<div class="box"><b>Zoom</b> <button class="mini" data-z="3">Month</button> <button class="mini" data-z="10">Week</button> <button class="mini" data-z="24">Day</button> <button class="mini" id="gpr">PDF</button>
        <span class="gm2" style="background:#93c5fd;outline:2px solid #dc2626"></span>Critical path<span class="gm2" style="background:#fecaca"></span>Late<span class="gm2" style="background:#9ca3af;height:3px"></span>Baseline<span class="gm2" style="background:#7c3aed;transform:rotate(45deg)"></span>Milestone</div>
        <div class="gw"><div class="gh"><div class="gl"></div><div style="position:relative;width:${W}px;height:28px">${hd}</div></div>
        <div style="position:relative">${rows}<i class="gt0" style="left:${190 + X(t0)}px"></i></div></div>`;
      el.querySelectorAll('[data-z]').forEach(x => x.onclick = () => { z = +x.dataset.z; sessionStorage.gz = z; draw() });
      $('gpr').onclick = () => printHTML('Programme of works', `<table><tr><th>Task</th><th>Start</th><th>End</th><th>Days</th><th>%</th></tr>${R.map(r => `<tr><td>${esc(r.name)}</td><td>${D(r.start_date)}</td><td>${D(r.end_date)}</td><td>${dd(r.start_date, r.end_date) + 1}</td><td>${r.progress}</td></tr>`).join('')}</table>`);
    };
    draw();
  }

  async function cascade(id) { // push tasks that follow a moved task so none starts before its predecessor ends
    const { data: A } = await db.from('site_tasks').select('*').eq('site_id', SITE), by = {}; (A || []).forEach(t => by[t.id] = t);
    const q = [id], seen = new Set(); let n = 0;
    while (q.length) {
      const p = by[q.shift()]; if (!p || seen.has(p.id)) continue; seen.add(p.id);
      for (const c of (A || []).filter(t => t.depends_on === p.id)) {
        const need = add(p.end_date, 1);
        if (c.start_date < need) { const len = dd(c.start_date, c.end_date); c.start_date = need; c.end_date = add(need, len); await db.from('site_tasks').update({ start_date: c.start_date, end_date: c.end_date }).eq('id', c.id); n++; }
        q.push(c.id);
      }
    }
    if (n) UI.toast(n + ' following task(s) moved');
  }

  async function programmeTab(el) {
    const [{ data: R, error }, { data: S }] = await Promise.all([q(), db.from('sites').select('start_date,project_type').eq('id', SITE).single()]);
    if (error) return noTable(el, error);
    const ed = canEdit(), nameOf = id => (R.find(r => r.id === id) || {}).name || '';
    el.innerHTML = `${ed ? `<div class="box"><b>Add task</b><div class="ph"><input id="tn" placeholder="Task name"><input id="tp" placeholder="Phase"><input id="ts" type="date"><input id="te" type="date"><select id="td"><option value="">After: none</option>${R.map(r => `<option value="${r.id}">After: ${esc(r.name)}</option>`).join('')}</select><label><input type="checkbox" id="tm"> Milestone</label><button id="ta">Add</button></div>
      ${R.length ? '' : '<button id="tt" class="mini">Create from template (' + nm(S?.project_type || 'other') + ')</button>'}</div>` : ''}
      <div class="box scroll"><table><tr><th>Task</th><th>Phase</th><th>Start</th><th>End</th><th>After</th><th>%</th>${ed ? '<th></th>' : ''}</tr>${R.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.phase || '')}</td>
      <td>${ed ? `<input type="date" data-f="start_date" data-i="${r.id}" value="${r.start_date}">` : D(r.start_date)}</td><td>${ed ? `<input type="date" data-f="end_date" data-i="${r.id}" value="${r.end_date}">` : D(r.end_date)}</td>
      <td>${esc(nameOf(r.depends_on))}</td><td><input type="number" min="0" max="100" data-f="progress" data-i="${r.id}" value="${r.progress}" style="min-width:60px"></td>${ed ? `<td><button class="mini" data-x="${r.id}">✕</button></td>` : ''}</tr>`).join('') || '<tr><td colspan=7>No tasks yet.</td></tr>'}</table>
      ${ed && R.length ? '<button class="mini" id="tb">Save current dates as baseline</button> <button class="mini" id="tsh">Shift all tasks…</button>' : ''}</div>`;
    const re = () => programmeTab(el), run = async p => { const { error } = await p; if (error) UI.toast(error.message); else re() };
    el.querySelectorAll('[data-f]').forEach(i => i.onchange = async () => {
      const f = i.dataset.f, v = f === 'progress' ? Math.max(0, Math.min(100, +i.value)) : i.value;
      const { error } = await db.from('site_tasks').update({ [f]: v, updated_at: new Date().toISOString() }).eq('id', i.dataset.i);
      if (error) return UI.toast(error.message);
      if (f !== 'progress') await cascade(i.dataset.i);
      re();
    });
    el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => confirm('Delete this task?') && run(db.from('site_tasks').delete().eq('id', b.dataset.x)));
    if (!ed) return;
    $('ta').onclick = () => { const s = $('ts').value, e = $('te').value || s; if (!$('tn').value || !s) return UI.toast('Name and start date needed'); run(db.from('site_tasks').insert({ site_id: SITE, name: $('tn').value, phase: $('tp').value || null, start_date: s, end_date: e, depends_on: $('td').value || null, is_milestone: $('tm').checked, sort: R.length })) };
    if ($('tt')) $('tt').onclick = () => { let d = S?.start_date || today(), prev = null; const tpl = T[S?.project_type] || (S?.project_type === 'road' ? T.road : T.building) || T.other; const rows = []; (T[S?.project_type] || T.other).forEach(([n, p, len], i) => { rows.push({ site_id: SITE, name: n, phase: p, start_date: d, end_date: add(d, Math.max(0, len - 1)), baseline_start: d, baseline_end: add(d, Math.max(0, len - 1)), is_milestone: len === 0, sort: i }); d = add(d, len || 1) }); run(db.from('site_tasks').insert(rows)) };
    if ($('tb')) $('tb').onclick = () => run(Promise.all(R.map(r => db.from('site_tasks').update({ baseline_start: r.start_date, baseline_end: r.end_date }).eq('id', r.id))).then(x => x.find(y => y.error) || {}));
    if ($('tsh')) $('tsh').onclick = () => { const n = parseInt(prompt('Move every unfinished task by how many days? (negative = earlier)', '7')); if (!n) return; run(Promise.all(R.filter(r => r.progress < 100).map(r => db.from('site_tasks').update({ start_date: add(r.start_date, n), end_date: add(r.end_date, n) }).eq('id', r.id))).then(x => x.find(y => y.error) || {})) };
    // chain dependents: when a task's end moves, tasks that follow it start the day after
  }

  async function lookaheadTab(el) {
    const a = monday(), b = add(a, 20);
    const [t, ac] = await Promise.all([db.from('site_tasks').select('name,phase,start_date,end_date,progress').eq('site_id', SITE).lte('start_date', b).gte('end_date', a).order('start_date'),
      db.from('site_activities').select('title,planned_date,status').eq('site_id', SITE).gte('planned_date', a).lte('planned_date', b).order('planned_date')]);
    const wks = [0, 1, 2].map(i => [add(a, i * 7), add(a, i * 7 + 6)]);
    el.innerHTML = wks.map(([s, e], i) => `<div class="box scroll"><h3>Week ${i + 1}: ${D(s)} to ${D(e)}</h3><table><tr><th>What</th><th>When</th><th>Status</th></tr>${[...(t.data || []).filter(x => x.start_date <= e && x.end_date >= s).map(x => `<tr><td><b>${esc(x.name)}</b> <small>${esc(x.phase || '')}</small></td><td>${D(x.start_date)} to ${D(x.end_date)}</td><td>${x.progress}% done</td></tr>`),
      ...(ac.data || []).filter(x => x.planned_date >= s && x.planned_date <= e).map(x => `<tr><td>${esc(x.title)} <small>activity</small></td><td>${D(x.planned_date)}</td><td>${nm(x.status)}</td></tr>`)].join('') || '<tr><td colspan=3>Nothing planned.</td></tr>'}</table></div>`).join('');
  }
  Object.assign(window, { scheduleTab, programmeTab, lookaheadTab });
})();
