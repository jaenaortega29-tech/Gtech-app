// Project profile page, notification button and formal dashboard. Load last in app.html.
(()=>{
const css=`
nav{background:#0f1f33!important;border-bottom:3px solid #b08d57}nav button{border-radius:3px!important}
#content{background:#f3f4f6;min-height:80vh}#content .box,.tile,.kpi div{border-radius:4px!important;box-shadow:none!important;border:1px solid #d9dde3}
.tile{border-top:3px solid #0f1f33!important}.tile .ic{display:none}
#gh{background:#0f1f33;color:#fff;padding:22px 18px;border-bottom:4px solid #b08d57;margin-bottom:14px}
#gh h1,#pp h1{font:600 26px Georgia,serif;margin:0 0 4px;letter-spacing:.02em}#gh p{margin:2px 0;color:#cbd5e1}
.gb{width:auto!important;display:inline-block;margin:10px 8px 0 0;padding:9px 16px;border:1px solid #b08d57;border-radius:3px;background:none;color:inherit;font:inherit;text-decoration:none;cursor:pointer}
#bell{position:fixed;right:14px;bottom:100px;z-index:90;width:auto;background:#b91c1c;color:#fff;border:2px solid #fff;border-radius:30px;padding:12px 18px;font-weight:700;box-shadow:0 3px 10px #0005}
.gn-hide{display:none!important}.gn-open{display:block!important;position:fixed!important;inset:70px 10px 90px;overflow:auto;z-index:95;background:#fff;box-shadow:0 0 0 100vmax #0009!important}
#pp{position:fixed;inset:0;z-index:100;overflow:auto;background:#f3f4f6;color:#111827}#pp header{background:#0f1f33;color:#fff;padding:30px 20px;border-bottom:4px solid #b08d57}
#pp section{max-width:760px;margin:14px auto;background:#fff;border:1px solid #d9dde3;padding:16px}#pp h2{font:600 18px Georgia,serif;margin:0 0 8px}
#pp dl{display:grid;grid-template-columns:minmax(120px,1fr) 2fr;gap:8px;margin:0}#pp dt{color:#6b7280}#pp dd{margin:0;font-weight:600}
#pp .ph2{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}#pp img{width:100%;height:120px;object-fit:cover}
#pp input,#pp textarea{width:100%;box-sizing:border-box;margin:3px 0 10px;padding:8px;font:inherit}
#pp .go{display:block;margin:20px auto 40px;background:#0f1f33;color:#fff;padding:14px 44px;border:0;border-radius:3px;font-size:17px}`;
document.head.insertAdjacentHTML('beforeend','<style>'+css+'</style>');
const F=[['started_on','Project began','date'],['contractor','Contractor'],['foreman','Foreman'],['client','Client'],['engineer','Architectural engineer']];
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const sel=()=>document.getElementById('site');
let info={},role='',loaded;

async function files(site,kind){
  const {data}=await db.storage.from('project-files').list(site+'/'+kind);
  if(!data||!data.length)return[];
  const {data:u}=await db.storage.from('project-files').createSignedUrls(data.map(f=>site+'/'+kind+'/'+f.name),3600);
  return (u||[]).map((x,i)=>({url:x.signedUrl,name:data[i].name.replace(/^\d+_/,'')}));
}
async function load(){
  const {data,error}=await db.from('project_profile').select('*').eq('site_id',sel().value).maybeSingle();
  info=data||{};return error;
}
async function profile(){
  const site=sel().value,error=await load();
  const [photos,docs]=await Promise.all([files(site,'photos'),files(site,'docs')]);
  const edit=role==='contractor';
  document.getElementById('pp')?.remove();
  document.body.insertAdjacentHTML('beforeend',`<div id="pp"><header><h1>GETECH Structures</h1><div>${esc(info.tagline||'Specialists in building construction')}</div></header>
  <section><h2>${esc(sel().selectedOptions[0]?.text)}</h2>${error?'<p>Run 35_project_profile.sql in Supabase to save the project details.</p>':''}
  <dl>${F.map(([k,l])=>`<dt>${l}</dt><dd>${esc(info[k]||'Not yet entered')}</dd>`).join('')}</dl><p>${esc(info.history)}</p></section>
  <section><h2>Site photographs</h2><div class="ph2">${photos.map(p=>`<a href="${p.url}" target="_blank"><img src="${p.url}" alt="Site photograph"></a>`).join('')||'No photographs added yet.'}</div></section>
  <section><h2>Project documents</h2>${docs.map(d=>`<p><a href="${d.url}" target="_blank">${esc(d.name)}</a></p>`).join('')||'No documents added yet.'}</section>
  ${edit?`<section><details><summary>Edit project details and add files</summary>
  ${[...F,['tagline','Company description']].map(([k,l,t])=>`<label>${l}<input id="f_${k}" type="${t||'text'}" value="${esc(info[k])}"></label>`).join('')}
  <label>Project history<textarea id="f_history" rows="4">${esc(info.history)}</textarea></label><button class="gb" id="save">Save details</button><hr>
  <label>Add photographs<input type="file" id="up_photos" accept="image/*" multiple></label><label>Add documents<input type="file" id="up_docs" multiple></label><p id="pm" role="status"></p></details></section>`:''}
  <button class="go">Proceed to dashboard</button></div>`);
  const pp=document.getElementById('pp');
  pp.querySelector('.go').onclick=()=>{sessionStorage.setItem('gt_seen',site);pp.remove();banner()};
  if(!edit)return;
  pp.querySelector('#save').onclick=async()=>{
    const row={site_id:site};[...F,['tagline'],['history']].forEach(([k])=>row[k]=pp.querySelector('#f_'+k).value||null);
    const {error}=await db.from('project_profile').upsert(row);
    if(error)pp.querySelector('#pm').textContent=error.message;else profile();
  };
  ['photos','docs'].forEach(kind=>pp.querySelector('#up_'+kind).onchange=async e=>{
    const m=pp.querySelector('#pm');
    for(const f of e.target.files){m.textContent='Uploading '+f.name;
      const {error}=await db.storage.from('project-files').upload(`${site}/${kind}/${Date.now()}_${f.name.replace(/[^\w.-]/g,'_')}`,f);
      if(error){m.textContent=error.message;return}}
    profile();
  });
}
function banner(){
  const c=document.getElementById('content');if(!c)return;
  document.getElementById('gh')?.remove();
  const d=info.started_on?Math.floor((Date.now()-new Date(info.started_on))/864e5):null;
  c.insertAdjacentHTML('afterbegin',`<div id="gh"><h1>GETECH Structures</h1><p>${esc(info.tagline||'Specialists in building construction')}</p>
  <p>${esc(sel().selectedOptions[0]?.text)}${d!==null?` &middot; Day ${d} since commencement`:''}</p>
  <a class="gb" href="progress.html">Progress and reports</a><button class="gb" id="ppb">Project profile</button></div>`);
  document.getElementById('ppb').onclick=profile;
}
// The "Next phases" card stays where the app draws it, but shows only from the red button
const card=()=>{const h=[...document.querySelectorAll('#content h2,#content h3,#content h4,#content b')].find(e=>/next phases and materials/i.test(e.textContent));return h&&(h.closest('.box')||h.parentElement)};
const bell=Object.assign(document.createElement('button'),{id:'bell',type:'button'});
let open=false;
function sync(){
  const c=card();
  if(c){c.classList.toggle('gn-hide',!open);c.classList.toggle('gn-open',open)}
  const n=c?[...c.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Done').length:null;
  const t=open?'Close':'\u{1F514} Pending work'+(n===null?'':' ('+n+')');
  if(bell.textContent!==t)bell.textContent=t;
}
bell.onclick=()=>{
  if(!card()){document.querySelector('#mods .r')?.click();setTimeout(()=>{open=!!card();sync()},1200);return}
  open=!open;sync();
};
async function start(){
  if(loaded||!sel()?.value)return;loaded=true;
  role=(await getProfile())?.role||'';
  document.body.appendChild(bell);
  new MutationObserver(sync).observe(document.getElementById('content'),{childList:true,subtree:true});
  sync();
  sel().addEventListener('change',async()=>{await load();banner()});
  if(sessionStorage.getItem('gt_seen')===sel().value){await load();banner()}else profile();
}
const wait=setInterval(()=>{start();if(loaded)clearInterval(wait)},400);
})();
