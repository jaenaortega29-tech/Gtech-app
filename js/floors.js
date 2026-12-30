// Floor works: each floor's stages in building order, with their BOQ lines and the delivered materials used there.
const FW_GROUND = [['Excavation',''],['Steel fixing of bases','Steel bars'],['Casting of bases','Cement, rock sand, ballast, steel'],['Steel fixing of column bases',''],
  ['Foundation walling','9x9 stones'],['Backfilling','Sand / fill'],['Hardcore and compaction','Hardcore'],['Column steel fixing','Steel bars'],['Column formwork',''],['Column casting','Cement, rock sand, ballast']];
const FW_UPPER = [['Slab formwork',''],['Slab steel fixing','Steel bars'],['Electrical and plumbing pipes','Conduits, pipes'],['Slab casting','Cement, rock sand, ballast'],
  ['Column steel fixing','Steel bars'],['Column formwork',''],['Column casting','Cement, rock sand, ballast'],['Formwork removal (slab and columns)',''],['Walling and partitioning','Stones, cement, sand']];
const fwName = n => n === 0 ? 'Ground floor' : 'Floor ' + n;
let fwFloor = 0, fwOpen = '';

async function floorTab(el) {
  const tag = fwName(fwFloor) + ' - ';
  const [rc, us, bq] = await Promise.all([
    db.from('v_receipts_full').select('id,material_id,material_name,unit,qty,received_date,supplier_name').eq('site_id', SITE).order('received_date', { ascending: false }),
    db.from('daily_material_usage').select('id,receipt_id,floor_stage,qty_used,used_on').eq('site_id', SITE).not('receipt_id', 'is', null),
    db.from('boq_items').select('id,section,description,unit,qty,rate').eq('site_id', SITE).eq('kind', 'main').order('created_at')]);
  if (us.error) { el.innerHTML = `<div class="box err">Run sql/30_floor_works.sql in Supabase first. (${esc(us.error.message)})</div>`; return; }
  const R = rc.data || [], U = us.data || [], B = bq.data || [], edit = FIN.includes(P.role), use = OPS(P.role);
  const left = r => +r.qty - U.filter(u => u.receipt_id === r.id).reduce((a, u) => a + +u.qty_used, 0);
  const stages = fwFloor === 0 ? FW_GROUND : FW_UPPER;

  const body = name => {
    const key = tag + name, lines = B.filter(b => b.section === key), used = U.filter(u => u.floor_stage === key), free = R.filter(r => left(r) > 0);
    return `<h3>Bill of quantities</h3>${lines.map(b => `<div class="row" data-b="${b.id}"><div style="grid-column:1/-1">${esc(b.description)} (${esc(b.unit || '-')})</div>
      <div><label>Qty</label><input type="number" step="any" data-f="qty" value="${+b.qty}" ${edit ? '' : 'disabled'}></div><div><label>Rate</label><input type="number" step="any" data-f="rate" value="${+b.rate}" ${edit ? '' : 'disabled'}></div></div>`).join('') || '<p class="sub">No lines yet.</p>'}
      <p><b>Total: ${KES(lines.reduce((a, b) => a + b.qty * b.rate, 0))}</b></p>
      ${edit ? `<div class="row"><div><label>Item</label><input class="nd"></div><div><label>Unit</label><input class="nu"></div><div><label>Qty</label><input class="nq" type="number" step="any"></div><div><label>Rate</label><input class="nr" type="number" step="any"></div></div><button class="mini" data-add="${esc(key)}">Add BOQ line</button>` : ''}
      <h3>Materials used here</h3>${used.map(u => { const r = R.find(x => x.id === u.receipt_id) || {}; return `<p>${+u.qty_used} ${esc(r.unit || '')} ${esc(r.material_name || '')}, delivered ${esc(r.received_date || '')}, used ${esc(u.used_on)} ${use ? `<button class="mini" data-rm="${u.id}">Remove</button>` : ''}</p>`; }).join('') || '<p class="sub">Nothing ticked yet.</p>'}
      ${use ? `<h3>Tick delivered materials</h3>${free.map(r => `<div data-r="${r.id}" style="margin:8px 0"><label><input type="checkbox" style="width:auto"> ${esc(r.material_name)}: ${left(r)} ${esc(r.unit)} left, delivered ${esc(r.received_date)} by ${esc(r.supplier_name)}</label>
        <input type="number" step="any" max="${left(r)}" value="${left(r)}" aria-label="Quantity used"></div>`).join('') || '<p class="sub">No deliveries with stock left.</p>'}
      <label>Date used</label><input type="date" class="ud" value="${today()}"><button data-save="${esc(key)}">Save ticked materials</button>` : ''}<div class="err fe"></div>`;
  };

  el.innerHTML = `<div class="box"><label>Floor</label><select id="fwf">${Array.from({ length: 21 }, (_, i) => `<option value="${i}" ${i === fwFloor ? 'selected' : ''}>${fwName(i)}</option>`).join('')}</select></div>` +
    stages.map(([n, needs], i) => `<details class="box" data-s="${esc(n)}" ${fwOpen === n ? 'open' : ''}><summary><b>${i + 1}. ${esc(n)}</b>${needs ? `<br><small class="sub">Order: ${esc(needs)}</small>` : ''}</summary>${body(n)}</details>`).join('');

  $('fwf').onchange = e => { fwFloor = +e.target.value; fwOpen = ''; floorTab(el); };
  el.onchange = async e => {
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
    if (t.dataset.add) {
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
