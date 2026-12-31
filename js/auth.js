if(new URLSearchParams(location.search).get('embed'))document.documentElement.classList.add('embed');
const db = supabase.createClient(CSMIS.SUPABASE_URL, CSMIS.SUPABASE_ANON_KEY);

// Works offline too: falls back to the saved session and the profile saved on this phone.
async function getProfile() {
  let user = null;
  try { const r = await db.auth.getUser(); user = r.data.user; } catch (e) {}
  if (!user) { const s = await db.auth.getSession(); user = s.data.session ? s.data.session.user : null; }
  if (!user) return null;
  try {
    const { data } = await db.from('profiles').select('*').eq('id', user.id).single();
    if (data) { localStorage.setItem('csmis_profile', JSON.stringify(data)); return { ...data, email: user.email }; }
  } catch (e) {}
  try {
    const c = JSON.parse(localStorage.getItem('csmis_profile') || 'null');
    if (c && c.id === user.id) return { ...c, email: user.email };
  } catch (e) {}
  return null;
}

// Call at top of every protected page: requireRole(['foreman'])
async function requireRole(allowed) {
  const p = await getProfile();
  if (!p) { location.href = 'index.html'; return null; }
  if (allowed && !allowed.includes(p.role)) {
    location.href = 'app.html'; return null;
  }
  const who = document.getElementById('who');
  if (who) who.textContent = `${p.full_name || p.email} (${p.role.replace('_',' ')})`;
  return p;
}

async function logout() { localStorage.removeItem('csmis_profile'); localStorage.removeItem('csmis_lock'); sessionStorage.removeItem('csmis_site'); await db.auth.signOut(); location.href = 'index.html'; }

// Shrinks photos before upload so each one is under 50 KB (Supabase free storage is small).
// It tries smaller sizes and lower quality until the file fits. Non-images (PDF etc.) pass through unchanged.
const PHOTO_MAX_BYTES = 50 * 1024;
async function shrink(file, limit = PHOTO_MAX_BYTES) {
  try {
    if (!file || !/^image\/(jpeg|png|webp)/.test(file.type)) return file;
    if (file.size <= limit) return file;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    let dim = Math.min(1100, Math.max(bmp.width, bmp.height)), best = null;
    for (let round = 0; round < 8; round++) {
      const k = Math.min(1, dim / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [0.62, 0.5, 0.4, 0.32]) {
        const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
        if (blob && (!best || blob.size < best.size)) best = blob;
        if (blob && blob.size <= limit) return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
      }
      dim = Math.round(dim * 0.78); if (dim < 320) break;
    }
    return best ? new File([best], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}
