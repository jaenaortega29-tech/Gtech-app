// Service worker for offline mode. Only registered while the Offline feature is on.
const V='csmis-v25',CORE=['index.html','app.html','foreman.html','attendance.html','chat.html','css/style.css','js/config.js','js/auth.js','js/features.js','js/ui.js','js/reports2.js','js/floors.js','js/matclass.js','js/ledger.js','js/recon.js','js/theme.js','chat.html','js/approvals.js','js/formal.js','js/invoices.js','js/valuations.js','js/profit.js','js/siteflow.js','js/purchasing.js','js/attendance_review.js','attendance.html','js/modules.js','js/boq.js','js/measure.js','js/accounts.js','reset.html','access.html','js/reports.js','js/board.js','js/team.js','js/app.js','js/site_ledger.js','js/extras.js','js/gtech.js','js/portfolio_admin.js','js/schedule.js','js/eot.js','manifest.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(CORE.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
 if(u.hostname.endsWith('supabase.co'))return;               // data always goes to the network
 if(u.origin===location.origin||u.hostname==='cdn.jsdelivr.net'){
  e.respondWith(fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r,{ignoreSearch:true})))}});
