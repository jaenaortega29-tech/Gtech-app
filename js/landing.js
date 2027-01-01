// First page: introduction, guide, public photos and reviews.
(() => {
  const home = document.getElementById('vHome'), h = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  home.querySelector('h1').textContent = 'Welcome to GETECH Structures';
  home.querySelector('.sub').textContent = 'We build, and we keep the record straight. This is where our site team, quantity surveyor and clients follow each project: what was done today, what materials it took and what comes next.';
  home.querySelector('.how').insertAdjacentHTML('afterend', `<details><summary><b>📖 Read the guide</b></summary><ol><li><b>Sign in</b> with the email and password your contractor gave you, then pick your site.</li><li><b>Foreman:</b> fill in the daily report with work done, materials and photos. You can edit it until the day ends.</li><li><b>Contractor:</b> plan the next phase and its materials, then release the weekly report.</li><li><b>QS:</b> check the BOQ, completed stages and payments.</li><li><b>Client:</b> open your weekly report, quotation and invoices.</li><li><b>No account?</b> You can still see the site photos and reviews below.</li></ol></details>`);
  const more = document.createElement('div'); home.appendChild(more);
  more.innerHTML = `<h3>📷 Site photos</h3><div id="pubPics" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"></div><h3>⭐ What users say</h3><div id="revs"></div><details><summary><b>Write a review</b></summary><label>Your name</label><input id="rv_n" type="text" maxlength="60"><label>Rating</label><select id="rv_r">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${'★'.repeat(n)}</option>`).join('')}</select><label>Your review or idea</label><input id="rv_t" type="text" maxlength="500"><button class="btn" id="rv_go">Send review</button><div class="msg" id="rv_m"></div></details>`;
  const $ = id => document.getElementById(id);
  db.storage.from('showcase').list('', { limit: 8, sortBy: { column: 'created_at', order: 'desc' } }).then(({ data }) => {
    const f = (data || []).filter(x => x.id);
    $('pubPics').innerHTML = f.map(x => `<img loading="lazy" alt="Site photo" src="${db.storage.from('showcase').getPublicUrl(x.name).data.publicUrl}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px">`).join('') || '<p class="sub">No photos shared yet.</p>';
  });
  db.from('app_reviews').select('name,rating,comment').eq('approved', true).order('created_at', { ascending: false }).limit(6).then(({ data }) => {
    $('revs').innerHTML = (data || []).map(r => `<div class="who">${'★'.repeat(r.rating)}<br>${h(r.comment)}<br><b>${h(r.name)}</b></div>`).join('') || '<p class="sub">No reviews yet. Be the first.</p>';
  });
  $('rv_go').onclick = async () => {
    const row = { name: $('rv_n').value.trim(), rating: +$('rv_r').value, comment: $('rv_t').value.trim() };
    if (!row.name || !row.comment) return $('rv_m').textContent = 'Enter your name and review.';
    $('rv_go').disabled = true; const { error } = await db.from('app_reviews').insert(row);
    $('rv_m').textContent = error ? error.message : 'Thank you. It will show once the contractor approves it.'; $('rv_go').disabled = !error;
  };
})();
