// Colour themes for the app (7 to choose from) and colour schemes for printed documents / PDFs (5 + "match the app").
// Everything in the app uses CSS variables (--acc, --acc-l ...), so a theme changes the whole look at once.
// The choice is remembered on the device. Load this file FIRST in every page.
const THEME = (() => {
  const APP = {
    amber:    { n: 'Amber (default)', acc: '#d97706', l: '#fef3c7', xl: '#fffbeb', m: '#fcd34d', nav: '#1f2937', side: '#111827', hi: '#374151' },
    ocean:    { n: 'Ocean blue',      acc: '#0369a1', l: '#e0f2fe', xl: '#f0f9ff', m: '#7dd3fc', nav: '#0c4a6e', side: '#082f49', hi: '#0e5f8f' },
    forest:   { n: 'Forest green',    acc: '#15803d', l: '#dcfce7', xl: '#f0fdf4', m: '#86efac', nav: '#14532d', side: '#052e16', hi: '#1d6b3a' },
    royal:    { n: 'Royal purple',    acc: '#7c3aed', l: '#ede9fe', xl: '#f5f3ff', m: '#c4b5fd', nav: '#2e1065', side: '#1e1b4b', hi: '#4c2a99' },
    crimson:  { n: 'Crimson',         acc: '#be123c', l: '#ffe4e6', xl: '#fff1f2', m: '#fda4af', nav: '#4c0519', side: '#2a0a12', hi: '#74182f' },
    teal:     { n: 'Teal',            acc: '#0f766e', l: '#ccfbf1', xl: '#f0fdfa', m: '#5eead4', nav: '#134e4a', side: '#0b2f2c', hi: '#1b6560' },
    graphite: { n: 'Graphite',        acc: '#475569', l: '#e2e8f0', xl: '#f8fafc', m: '#94a3b8', nav: '#0f172a', side: '#020617', hi: '#334155' }
  };
  // printed documents: acc = accent line and headings, head = table header colour
  const DOC = {
    classic:   { n: 'Classic amber',  acc: '#d97706', l: '#fef3c7', xl: '#fffbeb', m: '#fcd34d', head: '#1f2937' },
    navy:      { n: 'Corporate navy', acc: '#1d4ed8', l: '#dbeafe', xl: '#eff6ff', m: '#93c5fd', head: '#1e3a8a' },
    green:     { n: 'Forest green',   acc: '#15803d', l: '#dcfce7', xl: '#f0fdf4', m: '#86efac', head: '#14532d' },
    burgundy:  { n: 'Burgundy',       acc: '#9f1239', l: '#ffe4e6', xl: '#fff1f2', m: '#fda4af', head: '#4c0519' },
    mono:      { n: 'Black & white (cheap to print)', acc: '#374151', l: '#f3f4f6', xl: '#f9fafb', m: '#9ca3af', head: '#111827' }
  };
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };
  const cur = () => APP[get('csmis_theme', 'amber')] || APP.amber;

  function apply(key) {
    const t = APP[key] || APP.amber, s = document.documentElement.style;
    s.setProperty('--acc', t.acc); s.setProperty('--acc-l', t.l); s.setProperty('--acc-xl', t.xl); s.setProperty('--acc-m', t.m);
    s.setProperty('--navbg', t.nav); s.setProperty('--sidebg', t.side); s.setProperty('--navhi', t.hi);
    let m = document.querySelector('meta[name=theme-color]'); if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); } m.content = t.nav;
  }
  // palette for printed documents. 'auto' follows the app theme.
  function doc() {
    const k = get('csmis_doc', 'auto');
    if (DOC[k]) return DOC[k];
    const t = cur(); return { n: 'Match the app', acc: t.acc, l: t.l, xl: t.xl, m: t.m, head: t.nav };
  }
  const hex = () => cur().acc;

  const sw = (map, sel, attr) => Object.entries(map).map(([k, t]) => `<button type="button" data-${attr}="${k}" class="tsw ${sel === k ? 'on' : ''}" title="${t.n}"><i style="background:${t.acc}"></i><span>${t.n}</span></button>`).join('');
  function open() {
    if (document.getElementById('theme-pop')) return;
    const d = document.createElement('div'); d.id = 'theme-pop';
    const draw = () => {
      const a = get('csmis_theme', 'amber'), p = get('csmis_doc', 'auto');
      d.innerHTML = `<div class="tbox"><h3 style="margin:0 0 4px">Colours</h3><p class="sub" style="margin:0 0 10px">Tap a colour. It changes straight away and is remembered on this device.</p>
<b>App colour</b><div class="tgrid">${sw(APP, a, 'app')}</div>
<b style="display:block;margin-top:14px">Printed documents and PDFs</b><div class="tgrid"><button type="button" data-doc="auto" class="tsw ${p === 'auto' ? 'on' : ''}"><i style="background:linear-gradient(90deg,${cur().acc},${cur().nav})"></i><span>Match the app</span></button>${sw(DOC, p, 'doc')}</div>
<div class="tprev" style="border-top:4px solid ${doc().acc}"><div style="background:${doc().head};color:#fff;padding:4px 8px;font-size:12px">Item &nbsp;&nbsp; Qty &nbsp;&nbsp; Amount</div><div style="padding:4px 8px;font-size:12px;background:${doc().xl}">Cement 50kg &nbsp;&nbsp; 600 &nbsp;&nbsp; 510,000</div><div style="padding:4px 8px;font-size:12px;background:${doc().l};font-weight:700">Total &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; 510,000</div></div>
<button type="button" id="tclose" style="margin-top:12px">Done</button></div>`;
    };
    d.onclick = e => {
      const t = e.target.closest('button'); if (e.target === d) return d.remove(); if (!t) return;
      if (t.id === 'tclose') return d.remove();
      if (t.dataset.app) { put('csmis_theme', t.dataset.app); apply(t.dataset.app); draw(); if (window.THEME_CHANGED) window.THEME_CHANGED(); }
      if (t.dataset.doc) { put('csmis_doc', t.dataset.doc); draw(); }
    };
    draw(); document.body.appendChild(d);
  }
  function addButton() {
    const nav = document.querySelector('nav'); if (!nav || document.getElementById('themeb')) return;
    const b = document.createElement('button'); b.id = 'themeb'; b.type = 'button'; b.title = 'Colours'; b.textContent = '🎨'; b.onclick = open;
    const last = nav.lastElementChild; (last && last.tagName === 'SPAN' ? last : nav).insertBefore(b, (last && last.tagName === 'SPAN' ? last.firstChild : null));
  }
  const css = `#theme-pop{position:fixed;inset:0;background:#0007;z-index:300;display:flex;align-items:center;justify-content:center;padding:12px}
#theme-pop .tbox{background:#fff;border-radius:14px;padding:18px;max-width:460px;width:100%;max-height:92vh;overflow:auto;color:#1c1c1e}
.tgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:8px;margin-top:6px}
.tsw{display:flex!important;align-items:center;gap:8px;width:auto!important;padding:8px 10px!important;background:#f3f4f6!important;color:#111!important;font-size:12px!important;text-align:left;border:2px solid transparent!important}
.tsw i{flex:none;width:22px;height:22px;border-radius:50%;display:block}.tsw.on{border-color:var(--acc)!important;background:var(--acc-xl)!important}
.tprev{margin-top:12px;border-radius:8px;overflow:hidden;border:1px solid #e5e7eb}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  apply(get('csmis_theme', 'amber'));
  document.addEventListener('DOMContentLoaded', addButton); if (document.readyState !== 'loading') addButton();
  return { APP, DOC, apply, open, doc, hex, addButton };
})();
