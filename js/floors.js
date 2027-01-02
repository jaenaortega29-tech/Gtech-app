// Floor works: each floor's stages in building order, with their BOQ lines and the delivered materials used there.
const FW_GROUND = [['Excavation',''],['Steel fixing of bases','Steel bars'],['Casting of bases','Cement, rock sand, ballast, steel'],['Steel fixing of column bases',''],
  ['Foundation walling','9x9 stones'],['Backfilling','Sand / fill'],['Hardcore and compaction','Hardcore'],['Column steel fixing','Steel bars'],['Column formwork',''],['Column casting','Cement, rock sand, ballast']];
const FW_UPPER = [['Slab formwork',''],['Slab steel fixing','Steel bars'],['Electrical and plumbing pipes','Conduits, pipes'],['Slab casting','Cement, rock sand, ballast'],
  ['Column steel fixing','Steel bars'],['Column formwork',''],['Column casting','Cement, rock sand, ballast'],['Column formwork removal',''],['Formwork removal (slab and columns)',''],['Walling and partitioning','Stones, cement, sand']];
const fwName = n => n === 0 ? 'Ground floor' : 'Floor ' + n;
let fwFloor = 0, fwOpen = '', fwView = 'all';

// Labour = labour BOQ lines of the floor. Materials = the share of each delivery ticked into the floor.
function floorSummary(B, R, U, costs, inv) {
  const L = fwView !== 'material', M = fwView !== 'labour', add = (a, f) => a.reduce((t, x) => t + f(x), 0);
  const where = s => String(s || '').split(' - ')[0];
  const price = u => { const c = costs.find(x => x.id === u.receipt_id); return c && c.total_cost != null ? c.total_cost * u.qty_used / c.qty : 0; };
  const rows = [...new Set([...B.filter(b => b.kind === 'labour').map(b => where(b.section)), ...U.map(u => where(u.floor_stage))])]
    .filter(n => /^(Ground floor|Floor \d+)$/.test(n)).sort((a, b) => (+a.replace(/\D/g, '')) - (+b.replace(/\D/g, '')))
    .map(n => [n, add(B.filter(b => b.kind === 'labour' && where(b.section) === n), b => b.qty * b.rate), add(U.filter(u => where(u.floor_stage) === n), price)]);
  const cells = (n, l, m) => `<tr><td>${n}</td>${L ? `<td>${KES(l)}</td>` : ''}${M ? `<td>${KES(m)}</td>` : ''}</tr>`;
  return `<div class="box scroll"><b>Totals per floor</b><select id="fwv">${[['all', 'Labour and materials'], ['labour', 'Labour'], ['material', 'Materials']].map(([v, t]) => `<option value="${v}" ${v === fwView ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <table><tr><th>Floor</th>${L ? '<th>Labour (BOQ)</th>' : ''}${M ? '<th>Materials used</th>' : ''}</tr>${rows.map(r => cells(...r)).join('')}${cells('<b>Total</b>', add(rows, r => r[1]), add(rows, r => r[2]))}</table></div>
    <details class="box"><summary><b>Usual quantities (estimates)</b></summary><p>Slab steel: D20 100, D16 135, D12 80, D10 565, D8 220 (bars ±20), binding wire 10 rolls, cutting discs 15.</p><p>Columns (2nd floor): D20 120, D8 110, binding wire 2 rolls, cutting discs 5.</p><p>Slab casting: cement 590–630 bags, rock sand 5 trips, ballast 6 trips.</p></details>
    <details class="box scroll"><summary><b>Contractor invoices</b></summary><p class="sub">A record only, not the final tally of money paid. Brought-forward balances are separate.</p><table><tr><th>Date</th><th>Work</th><th>Labour</th><th>Materials</th><th>Brought fwd</th></tr>${inv.map(i => `<tr><td>${esc(i.inv_date)}</td><td>${esc(i.description)}${i.note ? `<br><small>${esc(i.note)}</small>` : ''}</td><td>${KES(i.labour)}</td><td>${KES(i.material)}</td><td>${KES(i.brought_forward)}</td></tr>`).join('')}</table><p><b>New work invoiced: ${KES(add(inv, i => (L ? +i.labour : 0) + (M ? +i.material : 0)))}</b></p></details>`;
}

async function floorTab(el) {
  const tag = fwName(fwFloor) + ' - ';
  const [rc, us, bq, co, ci] = await Promise.all([
    db.from('v_receipts_full').select('id,material_id,material_name,unit,qty,received_date,supplier_name').eq('site_id', SITE).order('received_date', { ascending: false }),
    db.from('daily_material_usage').select('id,receipt_id,floor_stage,qty_used,used_on').eq('site_id', SITE).not('receipt_id', 'is', null),
    db.from('boq_items').select('id,kind,section,description,unit,qty,rate').eq('site_id', SITE).order('created_at'),
    db.from('v_receipt_costs').select('id,qty,total_cost').eq('site_id', SITE),
    db.from('contractor_invoices').select('*').eq('site_id', SITE).order('inv_date')]);
  if (us.error) { el.innerHTML = `<div class="box err">Run sql/30_floor_works.sql in Supabase first. (${esc(us.error.message)})</div>`; return; }
  const fd = await db.from('floor_stage_done').select('section,amount,assumed_paid').eq('site_id', SITE), DN = fd.data || [];
  const R = rc.data || [], U = us.data || [], edit = FIN.includes(P.role), use = OPS(P.role), B = (bq.data || []).filter(b => edit || b.kind === 'main');
  const left = r => +r.qty - U.filter(u => u.receipt_id === r.id).reduce((a, u) => a + +u.qty_used, 0);
  const stages = fwFloor === 0 ? FW_GROUND : FW_UPPER;

  const body = name => {
    const key = tag + name, lines = B.filter(b => b.section === key), used = U.filter(u => u.floor_stage === key), free = R.filter(r => left(r) > 0);
    const done = DN.find(d => d.section === key);
    return `${done ? `<p class="ok"><b>Completed: ${KES(done.amount)}</b> (${done.assumed_paid ? 'assumed paid' : 'invoiced'})</p>` : edit && lines.length && !fd.error ? `<button class="mini" data-done="${esc(key)}">Mark complete and invoice</button>` : ''}<h3>Bill of quantities</h3>${lines.map(b => `<div class="row" data-b="${b.id}"><div style="grid-column:1/-1">${esc(b.description)} (${esc(b.unit || '-')})</div>
      <div><label>Qty</label><input type="number" step="any" data-f="qty" value="${+b.qty}" ${edit ? '' : 'disabled'}></div><div><label>Rate</label><input type="number" step="any" data-f="rate" value="${+b.rate}" ${edit ? '' : 'disabled'}></div></div>`).join('') || '<p class="sub">No lines yet.</p>'}
      <p><b>Total: ${KES(lines.reduce((a, b) => a + b.qty * b.rate, 0))}</b></p>
      ${edit ? `<div class="row"><div><label>Item</label><input class="nd"></div><div><label>Unit</label><input class="nu"></div><div><label>Qty</label><input class="nq" type="number" step="any"></div><div><label>Rate</label><input class="nr" type="number" step="any"></div></div><button class="mini" data-add="${esc(key)}">Add BOQ line</button>` : ''}
      <h3>Materials used here</h3>${used.map(u => { const r = R.find(x => x.id === u.receipt_id) || {}; return `<p>${+u.qty_used} ${esc(r.unit || '')} ${esc(r.material_name || '')}, delivered ${esc(r.received_date || '')}, used ${esc(u.used_on)} ${use ? `<button class="mini" data-rm="${u.id}">Remove</button>` : ''}</p>`; }).join('') || '<p class="sub">Nothing ticked yet.</p>'}
      ${use ? `<details><summary><b>Tick delivered materials (${free.length})</b></summary><input class="mf" placeholder="Search, e.g. cement or Chema"><div>${(() => {
        const fee = /hire|trapper|offload|transport|token|fine|impound|labour|electrician|planning|approval|excavation|repairs|cleaning|welding|steel work|release|oil|store|extra days|gate/i, G = {};
        free.forEach(r => (G[r.material_name] = G[r.material_name] || []).push(r));
        const grp = ([n, rs]) => `<details class="mg"><summary><b>${esc(n)}</b> · ${Math.round(rs.reduce((t, r) => t + Number(left(r)), 0) * 100) / 100} ${esc(rs[0].unit)} · ${rs.length} deliver${rs.length > 1 ? 'ies' : 'y'}</summary>${rs.map(r => `<div data-r="${r.id}" style="margin:8px 0"><label><input type="checkbox" style="width:auto"> ${esc(r.material_name)}: ${left(r)} ${esc(r.unit)} left, delivered ${esc(r.received_date)} by ${esc(r.supplier_name)}</label>
        <input type="number" step="any" max="${left(r)}" value="${left(r)}" aria-label="Quantity used"></div>`).join('')}</details>`;
        const all = Object.entries(G).sort((x, y) => x[0].localeCompare(y[0])), sec = (t, l) => l.length ? `<h4>${t} (${l.length})</h4>${l.map(grp).join('')}` : '';
        return sec('Materials', all.filter(x => !fee.test(x[0]))) + sec('Fees, labour and hire', all.filter(x => fee.test(x[0]))) || '<p class="sub">No deliveries with stock left.</p>';
      })()}</div>
      <label>Date used</label><input type="date" class="ud" value="${today()}"><button data-save="${esc(key)}">Save ticked materials</button></details>` : ''}<div class="err fe"></div>`;
  };

  el.addEventListener('input', e => { if (!e.target.classList.contains('mf')) return; const q = e.target.value.toLowerCase(); e.target.nextElementSibling.querySelectorAll('.mg').forEach(g => { let n = 0; g.querySelectorAll('[data-r]').forEach(d => { d.hidden = !d.textContent.toLowerCase().includes(q); if (!d.hidden) n++; }); g.hidden = !n; g.open = !!q && n > 0; }); });
  const summary = edit ? floorSummary(B, R, U, co.data || [], ci.data || []) : '';
  el.innerHTML = summary + (DN.length ? `<div class="box"><b>Completed work (BOQ): ${KES(DN.reduce((a, d) => a + +d.amount, 0))}</b><br>Assumed paid: ${KES(DN.filter(d => d.assumed_paid).reduce((a, d) => a + +d.amount, 0))}<br>Invoiced: ${KES(DN.filter(d => !d.assumed_paid).reduce((a, d) => a + +d.amount, 0))}</div>` : '') + `<div class="box"><label>Floor</label><select id="fwf">${Array.from({ length: 21 }, (_, i) => `<option value="${i}" ${i === fwFloor ? 'selected' : ''}>${fwName(i)}</option>`).join('')}</select></div>` +
    stages.map(([n, needs], i) => `<details class="box" data-s="${esc(n)}" ${fwOpen === n ? 'open' : ''}><summary><b>${i + 1}. ${esc(n)}</b>${needs ? `<br><small class="sub">Order: ${esc(needs)}</small>` : ''}</summary>${body(n)}</details>`).join('');

  $('fwf').onchange = e => { fwFloor = +e.target.value; fwOpen = ''; floorTab(el); };
  el.onchange = async e => {
    if (e.target.id === 'fwv') { fwView = e.target.value; return floorTab(el); }
    const row = e.target.closest('[data-b]'); if (!row) return;
    fwOpen = e.target.closest('[data-s]').dataset.s;
    const { error } = await db.from('boq_items').update({ [e.target.dataset.f]: +e.target.value || 0 }).eq('id', row.dataset.b);
    if (error) return alert(error.message);
    floorTab(el);
  };
  el.onclick = async e => {
    const t = e.target, box = t.closest('[data-s]'); if (!box || t.tagName !== 'BUTTON') return;
    const q = s => box.querySelector(s), fail = m => q('.fe').textContent = m;
    let res;
    if (t.dataset.done) {
      if (!confirm(`Mark ${t.dataset.done} complete and invoice the client?`)) return;
      t.disabled = true;
      res = await db.from('floor_stage_done').insert({ site_id: SITE, section: t.dataset.done });
    } else if (t.dataset.add) {
      if (!q('.nd').value.trim()) return fail('Type the item name.');
      t.disabled = true;
      res = await db.from('boq_items').insert({ site_id: SITE, kind: 'main', section: t.dataset.add, description: q('.nd').value.trim(), unit: q('.nu').value.trim(), qty: +q('.nq').value || 0, rate: +q('.nr').value || 0 });
    } else if (t.dataset.rm) {
      if (!confirm('Return this material to stock?')) return;
      res = await db.from('daily_material_usage').delete().eq('id', t.dataset.rm);
    } else if (t.dataset.save) {
      const rows = [...box.querySelectorAll('[data-r]')].filter(d => d.querySelector('[type=checkbox]').checked).map(d => {
        const r = R.find(x => x.id === d.dataset.r);
        return { site_id: SITE, material_id: r.material_id, receipt_id: r.id, floor_stage: t.dataset.save, work_item: t.dataset.save, used_on: q('.ud').value || today(), qty_used: +d.querySelector('[type=number]').value };
      });
      if (!rows.length || rows.some(r => !(r.qty_used > 0))) return fail('Tick a material and enter its quantity.');
      t.disabled = true;
      res = await db.from('daily_material_usage').insert(rows);
    } else return;
    if (res.error) { t.disabled = false; return fail(res.error.message); }
    fwOpen = box.dataset.s; floorTab(el);
  };
}

// Dashboard: materials cost, labour per floor (from the floor BOQ lines) and the building diagram.
async function dashExtra(el) {
  if (!SITE || !['contractor', 'qs'].includes(P.role)) return;
  const q = (t, c) => db.from(t).select(c).eq('site_id', SITE);
  const [us, co, bq, dn, ce, sm] = await Promise.all([
    q('daily_material_usage', 'receipt_id,qty_used').not('receipt_id', 'is', null),
    q('v_receipt_costs', 'id,qty,total_cost'),
    q('boq_items', 'kind,section,description,qty,rate').eq('kind', 'labour'),
    q('floor_stage_done', 'section'),
    q('cost_entries', 'amount,supplier,section,description').limit(5000),
    q('stage_materials', 'stage,item,qty,amount,supplier,bought_on').order('bought_on')]);
  const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
  // Materials = the whole cost ledger, less any line that mentions labour.
  const ledger = sum(ce.data || [], x => +x.amount);
  const used = sum((ce.data || []).filter(x => !/\blabou?r\b/i.test(`${x.supplier} ${x.section} ${x.description}`)), x => +x.amount);
  const S = sm.data || [], placed = sum(S, x => +x.amount);
  const order = ['Foundation', 'Ground floor', 'Floor 1', 'Floor 2', 'Floor 3', 'Floor 4', 'Floor 5', 'Floor 6'];
  const stages = [...new Set([...order, ...S.map(x => x.stage)])].filter(n => S.some(x => x.stage === n));
  const byStage = stages.map(n => { const r = S.filter(x => x.stage === n); return `<details style="margin:10px 0"><summary>${esc(n)}: <b>${KES(sum(r, x => +x.amount))}</b></summary>${r.map(x => `<p>${esc(x.item)}${x.qty ? ' · ' + esc(x.qty) : ''} <b>${KES(+x.amount)}</b><br><small>${esc([x.supplier, x.bought_on].filter(Boolean).join(' · '))}</small></p>`).join('')}</details>`; }).join('');
  const done = new Set((dn.data || []).map(d => d.section)), floors = {};
  (bq.data || []).forEach(b => {
    const [floor, ...stage] = String(b.section || '').split(' - ');
    if (!/^(Ground floor|Floor \d+)$/.test(floor)) return;
    (floors[floor] = floors[floor] || []).push({ stage: stage.join(' - '), text: b.description, amount: b.qty * b.rate, done: done.has(b.section) });
  });
  const names = Object.keys(floors).sort((a, b) => (+a.replace(/\D/g, '')) - (+b.replace(/\D/g, '')));
  const total = n => sum(floors[n], x => x.amount);
  el.innerHTML = `<button class="mini" onclick="siteIntro(true)">About this site</button><div class="box"><b>Materials used on floors: ${ce.error ? 'could not load' : KES(used)}</b>
      <p class="sub">Taken from the cost ledger, excluding labour.</p>${ce.error ? '' : `<p>All spending in the cost ledger: <b>${KES(ledger)}</b></p>`}
      ${sm.error || ce.error ? '' : `<p>Assigned to a stage: <b>${KES(placed)}</b><br>Not yet assigned: <b>${KES(used - placed)}</b></p>${byStage}`}</div>
    <div class="box"><b>Labour by floor: ${KES(sum(names, total))}</b>
      ${names.map(n => `<details style="margin:10px 0"><summary>${n}: <b>${KES(total(n))}</b></summary>${floors[n].map(x => `<p>${x.done ? '✅ ' : ''}${esc(x.stage)}: ${esc(x.text || '')} <b>${KES(x.amount)}</b></p>`).join('')}</details>`).join('') || '<p class="sub">No labour lines yet. Add them in Materials, Floor works.</p>'}</div>
    <div></div>`;
  await buildingTab(el.lastElementChild);
  if (P.role === 'contractor') { const t = document.createElement('div'); el.insertBefore(t, el.lastElementChild); await transportBox(t); }
}

// Contractor's own deliveries, lorry KCT 561W only. Ballast and rock sand: transport money only.
// Stones: the full price. This box never adds to the cost or material ledgers.
async function transportBox(el) {
  const { data, error } = await db.from('contractor_transport').select('*').eq('site_id', SITE).order('delivered_on');
  if (error) { el.innerHTML = `<div class="box"><b>Transport deliveries</b><p class="sub">Run the transport SQL in Supabase. (${esc(error.message)})</p></div>`; return; }
  const pay = x => x.trips * x.rate, isStone = x => /stones/i.test(x.material), sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
  const stones = data.filter(isStone), haul = data.filter(x => !isStone(x)), known = data.filter(x => +x.cost > 0), margin = x => pay(x) - x.trips * x.cost;
  el.innerHTML = `<div class="box"><b>My deliveries, KCT 561W (private)</b>
    <p>Stones, full amount: <b>${KES(sum(stones, pay))}</b><br>Ballast and rock sand, transport only: <b>${KES(sum(haul, pay))}</b><br>Total: <b>${KES(sum(data, pay))}</b><br>Margin on deliveries with costs entered: <b>${KES(sum(known, margin))}</b></p>
    <details><summary>${data.length} delivery notes</summary>${data.map(x => `<p>${esc(x.delivered_on)} · DN ${esc(x.note_no || '-')} · ${esc(x.material)} x ${+x.trips}<br>Charged <b>${KES(pay(x))}</b>${+x.cost > 0 ? `, margin <b>${KES(margin(x))}</b>` : ''} <button class="mini" data-rm="${x.id}">Delete</button></p>`).join('')}</details>
    <details><summary>Add a delivery</summary>
      <label>Date</label><input type="date" class="d" value="${today()}"><label>Delivery note no.</label><input class="n">
      <label>Material</label><select class="m"><option>Ballast</option><option>Rock sand</option><option>9x9 stones</option><option>6x9 stones</option></select>
      <label class="lt">Trips</label><input type="number" class="t" value="1"><label class="lr">Transport charged per trip</label><input type="number" class="r" value="14000">
      <label class="lc">Driver and lorry cost per trip (estimate)</label><input type="number" class="c" value="7500"><button class="mini add">Save</button></details></div>`;
  const q = c => el.querySelector(c);
  q('.m').onchange = () => {
    const m = q('.m').value, st = /stones/.test(m);
    q('.lt').textContent = st ? 'Number of stones' : 'Trips'; q('.lr').textContent = st ? 'Price per stone' : 'Transport charged per trip'; q('.lc').textContent = st ? 'My cost per stone, if known' : 'Driver and lorry cost per trip (estimate)';
    q('.t').value = st ? '' : 1; q('.r').value = m === '9x9 stones' ? 53 : st ? '' : 14000; q('.c').value = st ? '' : 7500;
  };
  el.onclick = async e => {
    let r;
    if (e.target.classList.contains('add')) {
      const row = { site_id: SITE, delivered_on: q('.d').value || today(), note_no: q('.n').value.trim(), material: q('.m').value, trips: +q('.t').value, rate: +q('.r').value, cost: +q('.c').value };
      if (!(row.trips > 0) || !(row.rate > 0)) return alert('Enter the quantity and the price.');
      e.target.disabled = true; r = await db.from('contractor_transport').insert(row);
    } else if (e.target.dataset.rm) { if (!confirm('Delete this delivery?')) return; r = await db.from('contractor_transport').delete().eq('id', e.target.dataset.rm); }
    else return;
    if (r.error) { e.target.disabled = false; return alert(r.error.message); }
    transportBox(el);
  };
}

// House fittings: electrical and plumbing are ticked separately for each house on each floor.
async function fittingsTab(el) {
  const { data, error } = await db.from('house_fittings').select('floor,house,kind,done_on').eq('site_id', SITE);
  if (error) { el.innerHTML = `<div class="box err">Run the house fittings SQL in Supabase first. (${esc(error.message)})</div>`; return; }
  const edit = OPS(P.role), kinds = [['electrical', 'Electrical'], ['plumbing', 'Plumbing']], houses = ['A', 'B', 'C', 'D'];
  const find = (f, h, k) => data.find(x => x.floor === f && x.house === h && x.kind === k);
  const count = k => data.filter(x => x.kind === k).length;
  el.innerHTML = `<div class="box"><b>House fittings</b><p>Electrical: <b>${count('electrical')}</b> of 24 houses · Plumbing: <b>${count('plumbing')}</b> of 24</p>
    <p class="sub">Staircase 1 serves houses A and B; staircase 2 serves C and D.</p></div>` + [1, 2, 3, 4, 5, 6].map(f => `<div class="box"><b>Floor ${f}</b>${houses.map(h => `<div style="display:flex;gap:14px;margin:10px 0;flex-wrap:wrap"><b>House ${h}</b>${kinds.map(([k, n]) => { const x = find(f, h, k); return `<label><input type="checkbox" style="width:auto" data-f="${f}" data-h="${h}" data-k="${k}" ${x ? 'checked' : ''} ${edit ? '' : 'disabled'}> ${n}${x && x.done_on ? ` <small>${x.done_on}</small>` : ''}</label>`; }).join('')}</div>`).join('')}</div>`).join('');
  el.onchange = async e => {
    const t = e.target, d = t.dataset; if (!d.k) return; t.disabled = true;
    const row = { site_id: SITE, floor: +d.f, house: d.h, kind: d.k };
    const r = t.checked ? await db.from('house_fittings').upsert({ ...row, done_on: new Date().toLocaleDateString('en-CA') }) : await db.from('house_fittings').delete().match(row);
    if (r.error) alert(r.error.message);
    fittingsTab(el);
  };
}

// Site introduction shown before entering a site. The contractor can edit it.
// Format: "LABEL: value" makes a row, an ALL CAPS line makes a heading, anything else is a paragraph.
function introHTML(text) {
  return text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    if (l.length < 40 && l === l.toUpperCase() && /[A-Z]/.test(l) && !l.includes(':'))
      return `<h3 style="margin:22px 0 6px;font-size:12px;letter-spacing:2px;color:#0f766e;border-bottom:2px solid #0f766e;padding-bottom:6px">${esc(l)}</h3>`;
    const r = l.match(/^([^:]{1,30}):\s*(.+)$/);
    if (r) return `<div style="display:flex;gap:12px;padding:9px 0;border-bottom:1px solid rgba(128,128,128,.2)"><span style="flex:0 0 40%;opacity:.65;font-size:14px">${esc(r[1])}</span><span style="flex:1;font-weight:600">${esc(r[2])}</span></div>`;
    return `<p style="line-height:1.7;margin:12px 0">${esc(l)}</p>`;
  }).join('');
}

async function siteIntro(always) {
  if (!SITE) return;
  const { data: auth } = await db.auth.getSession();
  const login = auth.session?.user.last_sign_in_at || '1';   // show once per login
  if (!always && sessionStorage.getItem('intro_' + SITE) === login) return;
  const { data, error } = await db.from('sites').select('name,about').eq('id', SITE).single();
  const admin = P.role === 'contractor';
  if (error || (!data.about && !admin)) return;
  await new Promise(ok => {
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:auto;padding:calc(24px + env(safe-area-inset-top)) 14px 32px;background:var(--bg,#f4f5f7)';
    o.innerHTML = `<div class="box" style="max-width:640px;margin:0 auto;padding:0;overflow:hidden">
      <div style="background:linear-gradient(135deg,#134e4a,#0f766e);color:#fff;padding:28px 20px;text-align:center">
        <div style="font-size:11px;letter-spacing:3px;opacity:.8">PROJECT INTRODUCTION</div>
        <h2 style="margin:10px 0 0;color:#fff;font-size:24px">${esc(data.name)}</h2>
      </div>
      <div style="padding:8px 20px 20px">
        <div class="si"></div>
        <div class="ef" hidden>
          <p style="font-size:13px;opacity:.7">Rows: Label: value. Headings: ALL CAPS. Other lines become paragraphs.</p>
          <textarea rows="18" style="width:100%;box-sizing:border-box"></textarea>
        </div>
        <button class="go" style="margin-top:18px">Continue</button>
        ${admin ? '<button class="mini ed" style="margin-top:10px">Edit details</button> <button class="mini no" style="margin-top:10px" hidden>Cancel</button>' : ''}
        <div style="text-align:center;font-size:12px;opacity:.6;margin-top:22px">&copy; ${new Date().getFullYear()} Built by Josphat Mbugua Kagiri. All rights reserved.</div>
      </div></div>`;
    const q = c => o.querySelector(c), t = q('textarea');
    const show = () => { q('.si').innerHTML = introHTML(data.about || 'No description yet.'); };
    const editing = on => { q('.ef').hidden = !on; q('.si').hidden = on; q('.go').hidden = on; q('.no').hidden = !on; q('.ed').textContent = on ? 'Save details' : 'Edit details'; };
    show();
    o.onclick = async e => {
      const c = e.target.classList;
      if (c.contains('go')) { sessionStorage.setItem('intro_' + SITE, login); o.remove(); ok(); }
      if (c.contains('no')) editing(false);
      if (c.contains('ed')) {
        if (q('.ef').hidden) { t.value = data.about || ''; editing(true); return; }
        const r = await db.from('sites').update({ about: t.value.trim() }).eq('id', SITE).select('id');
        if (r.error || !r.data.length) return alert(r.error ? r.error.message : 'Not saved.');
        data.about = t.value.trim(); show(); editing(false);
      }
    };
    document.body.appendChild(o);
  });
}
