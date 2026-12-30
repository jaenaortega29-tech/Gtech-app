// Contractor's team chart: foremen, engineers, architects, quantity surveyors and anyone else,
// shown as a chart, listed as a directory, and assigned to projects.
const TEAM_TYPES = [['project_manager', 'Project managers'], ['site_manager', 'Site managers'], ['engineer', 'Engineers'], ['architect', 'Architects'], ['quantity_surveyor', 'Quantity surveyors'],
  ['foreman', 'Foremen'], ['surveyor', 'Land surveyors'], ['safety_officer', 'Safety officers'], ['accountant', 'Accountants'], ['operator', 'Operators and drivers'], ['other', 'Other staff']];
const TEAM_OPT = TEAM_TYPES.map(t => t[0]);
const PROJECT_TYPES = ['building', 'road_tarmac', 'civil_works', 'drainage_water', 'electrical', 'plumbing', 'landscaping', 'renovation', 'other'];
const SYNC_ROLES = ['site_manager', 'qs', 'foreman'];   // logins with these roles get site access when assigned
const teamName = t => (TEAM_TYPES.find(x => x[0] === t) || [0, nm(t)])[1];
const SINGULAR = { project_manager: 'Project manager', site_manager: 'Site manager', engineer: 'Engineer', architect: 'Architect', quantity_surveyor: 'Quantity surveyor', foreman: 'Foreman', surveyor: 'Land surveyor', safety_officer: 'Safety officer', accountant: 'Accountant', operator: 'Operator / driver', other: 'Staff' };
const singular = t => SINGULAR[t] || nm(t);

async function teamData() {
  const [m, a, s, pf] = await Promise.all([db.from('team_members').select('*').order('full_name'), db.from('project_assignments').select('*'), db.from('sites').select('id,name,status').order('name'), db.from('profiles').select('id,full_name,role')]);
  if (m.error) throw new Error(m.error.message + ' (run sql/10_boq_ledger_projects_team.sql first)');
  return { M: m.data || [], A: a.data || [], S: (s.data || []).filter(x => x.status !== 'archived'), PF: pf.data || [] };
}

// ---------- the chart ----------
async function orgChartTab(el, proj) {
  const { M, A, S } = await teamData(); proj = proj === undefined ? (el._proj || '') : proj; el._proj = proj;
  const assigned = {}; A.forEach(x => (assigned[x.member_id] = assigned[x.member_id] || []).push(x.site_id));
  const sn = Object.fromEntries(S.map(x => [x.id, x.name])), people = M.filter(m => m.active && (!proj || (assigned[m.id] || []).includes(proj))), ids = new Set(people.map(p => p.id));
  const kids = {}; people.forEach(p => { if (p.reports_to && ids.has(p.reports_to) && p.reports_to !== p.id) (kids[p.reports_to] = kids[p.reports_to] || []).push(p); });
  const inKids = new Set(Object.values(kids).flat().map(p => p.id)), roots = people.filter(p => !inKids.has(p.id));
  const card = p => `<div class="oc ${p.member_type}"><b>${esc(p.full_name)}</b><span>${esc(p.job_title || singular(p.member_type))}</span>${p.phone ? `<a href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : ''}${(assigned[p.id] || []).length ? `<div class="chips">${(assigned[p.id] || []).filter(id => sn[id]).map(id => `<i>${esc(sn[id])}</i>`).join('')}</div>` : '<div class="chips"><i class="none">No project yet</i></div>'}</div>`;
  const node = p => `<li>${card(p)}${(kids[p.id] || []).length ? `<ul>${kids[p.id].map(node).join('')}</ul>` : ''}</li>`;
  const groups = TEAM_TYPES.map(([t, l]) => ({ t, l, a: roots.filter(p => (TEAM_OPT.includes(p.member_type) ? p.member_type : 'other') === t) })).filter(g => g.a.length);
  const count = {}; people.forEach(p => count[p.member_type] = (count[p.member_type] || 0) + 1);
  el.innerHTML = kp([['People', people.length], ...TEAM_TYPES.filter(t => count[t[0]]).slice(0, 5).map(t => [t[1], count[t[0]]]), ['Projects', S.length]]) +
    `<div class="box"><div class="row"><div><label>Show chart for</label><select id="oj"><option value="">All projects</option>${S.map(x => `<option value="${x.id}" ${x.id === proj ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div><div><label>&nbsp;</label><button class="mini" id="opr">PDF / Print</button></div></div></div>` +
    (people.length ? `<div class="box scroll" id="ochart"><div class="org"><ul><li><div class="oc root"><b>${esc(P.full_name || 'Contractor')}</b><span>Contractor${proj ? ' · ' + esc(sn[proj] || '') : ''}</span></div>
 <ul>${groups.map(g => `<li><div class="oc grp"><b>${g.l}</b><span>${g.a.length}</span></div><ul>${g.a.map(node).join('')}</ul></li>`).join('')}</ul></li></ul></div></div>`
      : `<div class="box">${M.length ? 'Nobody is assigned to this project yet. Use Assign projects.' : 'Nobody on the team yet. Add people under People.'}</div>`);
  $('oj').onchange = () => orgChartTab(el, $('oj').value);
  $('opr').onclick = () => { const c = $('ochart'); if (!c) return alert('Nothing to print'); const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups to print');
    w.document.write(`<!doctype html><title>Team chart</title><link rel="stylesheet" href="${location.origin}${location.pathname.replace(/[^/]*$/, '')}css/style.css"><body style="padding:16px"><h2>Team chart${proj ? ': ' + esc(sn[proj] || '') : ''}</h2>${c.outerHTML}`); w.document.close(); setTimeout(() => w.print(), 700); };
}

// ---------- assign people to projects ----------
async function assignTab(el) {
  const { M, A, S, PF } = await teamData(), pr = Object.fromEntries(PF.map(p => [p.id, p])), has = new Set(A.map(a => a.site_id + '|' + a.member_id)), people = M.filter(m => m.active);
  if (!S.length) { el.innerHTML = '<div class="box">Create a project first (More, Projects).</div>'; return; }
  if (!people.length) { el.innerHTML = '<div class="box">Add people first, under People.</div>'; return; }
  el.innerHTML = `<p class="sub">Tick a project to assign a person to it. If the person has a login (linked under People) as site manager, QS or foreman, ticking also gives them access to that project.</p>
 <div class="box scroll"><table><tr><th>Person</th>${S.map(s => `<th style="min-width:90px">${esc(s.name)}</th>`).join('')}</tr>` +
    TEAM_TYPES.map(([t, l]) => { const a = people.filter(p => p.member_type === t); return a.length ? `<tr><td colspan="${S.length + 1}" style="background:#f3f4f6"><b>${l}</b></td></tr>` + a.map(p => `<tr><td>${esc(p.full_name)}<br><small class="sub">${esc(p.job_title || '')}${p.profile_id && pr[p.profile_id] ? ' · login: ' + nm(pr[p.profile_id].role) : ''}</small></td>${S.map(s => `<td><input type="checkbox" style="width:auto" data-m="${p.id}" data-s="${s.id}" ${has.has(s.id + '|' + p.id) ? 'checked' : ''}></td>`).join('')}</tr>`).join('') : ''; }).join('') + '</table></div><div class="err" id="aerr"></div>';
  el.onchange = async e => {
    const m = e.target.dataset.m, s = e.target.dataset.s; if (!m) return; const on = e.target.checked, mem = M.find(x => x.id === m), prof = mem && mem.profile_id ? pr[mem.profile_id] : null, er = x => $('aerr').textContent = x; er('');
    const r = on ? await db.from('project_assignments').insert({ site_id: s, member_id: m }) : await db.from('project_assignments').delete().eq('site_id', s).eq('member_id', m);
    if (r.error) { e.target.checked = !on; return er(r.error.message); }
    if (prof && SYNC_ROLES.includes(prof.role)) { const q = on ? await db.from('site_members').upsert({ site_id: s, user_id: prof.id }, { onConflict: 'site_id,user_id', ignoreDuplicates: true }) : await db.from('site_members').delete().eq('site_id', s).eq('user_id', prof.id); if (q.error) er('Assigned, but site access was not updated: ' + q.error.message); }
  };
}
