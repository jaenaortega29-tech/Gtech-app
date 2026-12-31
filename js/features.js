// Feature switches, offline queue and export helpers. Loaded before app.js / foreman page.
const FEAT = {}; let FEATS = [];
const feat = k => !!FEAT[k];

async function loadFeatures() {
  try {
    const { data, error } = await db.from('app_features').select('*').order('sort');
    if (error) throw error;
    FEATS = data || []; localStorage.setItem('csmis_feat', JSON.stringify(FEATS));
  } catch (e) { try { FEATS = JSON.parse(localStorage.getItem('csmis_feat') || '[]'); } catch (_) { FEATS = []; } }
  FEATS.forEach(f => FEAT[f.key] = !!f.enabled);
  setupOffline();
}

// read-through cache so lists still load with no signal
async function cq(key, fn) {
  try { const r = await fn(); if (r && !r.error && r.data) { localStorage.setItem('csmis_c_' + key, JSON.stringify(r.data)); return r; } } catch (e) {}
  try { return { data: JSON.parse(localStorage.getItem('csmis_c_' + key) || '[]') }; } catch (e) { return { data: [] }; }
}

// ---------- offline queue (IndexedDB) ----------
const OQ = {
  open() { return new Promise((res, rej) => { const r = indexedDB.open('csmis_offline', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('q', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async tx(mode, fn) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction('q', mode), rq = fn(t.objectStore('q'));
    t.oncomplete = () => res(rq && rq.result); t.onerror = () => rej(t.error); }); },
  add(item) { return this.tx('readwrite', s => s.add({ ...item, at: Date.now() })); },
  all() { return this.tx('readonly', s => s.getAll()); },
  del(id) { return this.tx('readwrite', s => s.delete(id)); }
};
const isNet = e => !navigator.onLine || /fetch|network|load failed/i.test((e && e.message) || '');

async function insertOrQueue(table, row) {
  if (!feat('offline')) { const { error } = await db.from(table).insert(row); return { error }; }
  const keep = async () => { await OQ.add({ kind: 'insert', table, row }); banner(); return { queued: true }; };
  if (!navigator.onLine) return keep();
  try { const { error } = await db.from(table).insert(row); if (error && isNet(error)) return keep(); return { error }; }
  catch (e) { return keep(); }
}

// one daily report: report + photos + materials used + labour. Returns null or an error object.
async function sendReport(pl) {
  const old = (await db.from('daily_reports').select('id,work_done').eq('site_id', pl.site).eq('report_date', pl.date).maybeSingle()).data;
  const edit = !!old && pl.edit === old.id && pl.date === new Date().toLocaleDateString('en-CA'), ph0 = !!old && (old.work_done === 'Site photos' || edit), row = { site_id: pl.site, foreman_id: pl.foreman, report_date: pl.date,
    stage: pl.stage, work_done: pl.work, progress_pct: pl.prog || null, next_day_cash_needed: pl.cash || 0, next_day_plan: pl.plan };
  const { data: rep, error } = await (ph0 ? db.from('daily_reports').update(row).eq('id', old.id) : db.from('daily_reports').insert(row)).select().single();
  if (error) return error.code === '23505' ? { message: 'A report for this site and date already exists' } : error;
  const fail = async e => { try { if (!ph0) await db.from('daily_reports').delete().eq('id', rep.id); } catch (_) {} return { message: 'Failed, nothing saved: ' + e.message }; };
  const before = {}; if (edit) for (const t of ['daily_material_usage', 'daily_labour']) { const r = await db.from(t).select('id').eq('report_id', rep.id); if (r.error) return r.error; before[t] = r.data.map(x => x.id); }
  for (const [i, f] of pl.files.entries()) {
    const path = `${pl.site}/${rep.id}/${Date.now()}_${i}.${(f.name.split('.').pop() || 'jpg')}`;
    const up = await db.storage.from('site-photos').upload(path, await shrink(f)); if (up.error) return fail(up.error);
    const ph = await db.from('daily_report_photos').insert({ report_id: rep.id, storage_path: path }); if (ph.error) return fail(ph.error);
  }
  if (pl.uses.length) { const e = (await db.from('daily_material_usage').insert(pl.uses.map(u => ({ ...u, report_id: rep.id, site_id: pl.site, used_on: pl.date })))).error; if (e) return fail(e); }
  if (pl.wk.length) { const e = (await db.from('daily_labour').insert(pl.wk.map(w => ({ ...w, report_id: rep.id, site_id: pl.site, worked_on: pl.date })))).error; if (e) return fail(e); }
  for (const t in before) if (before[t].length) { const e = (await db.from(t).delete().in('id', before[t])).error; if (e) return { message: 'Saved, but the old lines were not removed: ' + e.message }; }
  return null;
}

let syncing = false;
async function syncQueue() {
  if (syncing || !feat('offline') || !navigator.onLine) return; syncing = true;
  try {
    for (const it of await OQ.all()) {
      let err = null;
      try { if (it.kind === 'insert') err = (await db.from(it.table).insert(it.row)).error; else if (it.kind === 'report') err = await sendReport(it.pl); }
      catch (e) { err = e; }
      if (err && isNet(err)) break;
      await OQ.del(it.id);
      if (err) alert('One saved item could not be uploaded: ' + err.message);
    }
  } finally { syncing = false; banner(); }
}
async function banner() {
  let b = document.getElementById('oqb'); if (!b) { b = document.createElement('div'); b.id = 'oqb'; document.body.appendChild(b); }
  if (!feat('offline')) { b.style.display = 'none'; return; }
  let n = 0; try { n = (await OQ.all()).length; } catch (e) {}
  const t = (!navigator.onLine ? 'You are offline. ' : '') + (n ? `${n} item${n > 1 ? 's' : ''} saved on this phone, waiting to upload.` : (!navigator.onLine ? 'New records are saved on this phone.' : ''));
  b.textContent = t; b.style.display = t ? 'block' : 'none';
}
function setupOffline() {
  const on = feat('offline');
  if (on && !document.querySelector('link[rel=manifest]')) { const l = document.createElement('link'); l.rel = 'manifest'; l.href = 'manifest.json'; document.head.appendChild(l); }
  if ('serviceWorker' in navigator) {
    if (on && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (!on) { navigator.serviceWorker.getRegistrations().then(r => r.forEach(x => x.unregister())); if (window.caches) caches.keys().then(k => k.forEach(x => caches.delete(x))); }
  }
  if (!on) { banner(); return; }
  window.addEventListener('online', () => { banner(); syncQueue(); }); window.addEventListener('offline', banner);
  const start = () => { banner(); syncQueue(); }; if (document.body) start(); else addEventListener('DOMContentLoaded', start);
}

// ---------- exports ----------
function exportCSV(name, head, rows) {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const t = '\ufeff' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv;charset=utf-8' }));
  a.download = name.replace(/\W+/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function printHTML(title, html) {
  const w = window.open('', '_blank'); if (!w) return alert('Allow pop-ups to print or save as PDF');
  const e = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  w.document.write(`<!doctype html><title>${e(title)}</title><style>body{font-family:system-ui,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;font-size:13px}td,th{border:1px solid #ccc;padding:6px;text-align:left}h2{margin:0 0 4px}.sub{color:#555;margin:0 0 14px}.kpi{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px}.kpi div{border:1px solid #ccc;padding:8px}.kpi b{display:block;font-size:16px}button,select,input{display:none}</style><h2>${e(title)}</h2><p class="sub">Contractors CMIS · ${new Date().toLocaleString()}</p>${html}`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 500);
}
const tableHTML = (head, rows) => '<table><tr>' + head.map(h => `<th>${String(h).replace(/</g, '&lt;')}</th>`).join('') + '</tr>' + rows.map(r => '<tr>' + r.map(c => `<td>${String(c ?? '').replace(/</g, '&lt;')}</td>`).join('') + '</tr>').join('') + '</table>';
