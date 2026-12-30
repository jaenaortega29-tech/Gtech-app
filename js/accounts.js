// Contractor-only: create accounts and reset passwords (More > Accounts). Needs sql/14_accounts.sql.
const ACC_ROLES = ['site_manager', 'qs', 'foreman', 'client', 'contractor'];
const accPw = () => { const c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', a = new Uint32Array(10); crypto.getRandomValues(a); return Array.from(a, n => c[n % c.length]).join('') + '7'; };

async function accountsTab(el) {
  const { data, error } = await db.rpc('admin_list_users');
  if (error) throw new Error(error.message + ' (run sql/14_accounts.sql in Supabase first)');
  const U = data || [];
  el.innerHTML = `<div class="box"><b>Create an account</b><p class="sub">There is no public sign up. You create each login here, then give the person their email and password. They can change it later with "Forgot password".</p>
    <div class="row"><div><label>Full name</label><input id="a_name"></div><div><label>Email</label><input id="a_email" type="email"></div>
    <div><label>Role</label><select id="a_role">${ACC_ROLES.map(r => `<option value="${r}">${nm(r)}</option>`).join('')}</select></div>
    <div><label>Password (min 8)</label><input id="a_pw" value="${accPw()}"></div></div>
    <div class="err" id="a_err"></div><button class="mini" id="a_new">Create account</button> <button class="mini" id="a_gen">New random password</button>
    <p class="sub">After creating, add them to a project under More, Site team.</p></div>
    <div class="box scroll"><h3>Accounts</h3><table><tr><th>Name</th><th>Email</th><th>Role</th><th>Last sign in</th><th></th></tr>${U.map(u => `<tr><td>${esc(u.full_name || '-')}</td><td>${esc(u.email)}</td><td>${nm(u.role)}</td><td>${u.last_sign_in_at ? D(u.last_sign_in_at.slice(0, 10)) : 'never'}</td><td><button class="mini" data-pw="${u.id}" data-em="${esc(u.email)}">Reset password</button></td></tr>`).join('')}</table></div>`;
  $('a_gen').onclick = () => $('a_pw').value = accPw();
  $('a_new').onclick = async () => {
    const er = m => $('a_err').innerHTML = m, name = $('a_name').value.trim(), email = $('a_email').value.trim(), pw = $('a_pw').value; er('');
    if (!name || !email) return er('Enter the name and email');
    const { error } = await db.rpc('admin_create_user', { p_email: email, p_password: pw, p_name: name, p_role: $('a_role').value }); if (error) return er(esc(error.message));
    alert(`Account created.\n\nEmail: ${email}\nPassword: ${pw}\n\nWrite this down and give it to ${name}.`); accountsTab(el);
  };
  el.onclick = async e => {
    const id = e.target.dataset.pw; if (!id) return;
    const pw = prompt(`New password for ${e.target.dataset.em} (min 8 characters). Leave the suggestion or type your own:`, accPw()); if (!pw) return;
    const { error } = await db.rpc('admin_set_password', { p_user: id, p_password: pw }); if (error) return alert(error.message);
    alert(`Password changed.\n\nEmail: ${e.target.dataset.em}\nNew password: ${pw}`);
  };
}

// ---------- Any signed-in user: switch site and change own password ----------
function switchSite() { sessionStorage.removeItem('csmis_site'); location.href = 'index.html'; }

function changePassword() {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;background:#0007;z-index:200;display:flex;align-items:center;justify-content:center;padding:16px';
  d.innerHTML = `<div class="box" style="max-width:400px;width:100%;margin:0"><h3>Change your password</h3>
    <label>Current password</label><input type="password" id="cp0" autocomplete="current-password">
    <label>New password (min 8 characters)</label><input type="password" id="cp1" autocomplete="new-password"><div class="sub" id="cps"></div>
    <label>Repeat new password</label><input type="password" id="cp2" autocomplete="new-password">
    <div class="err" id="cpe"></div><button id="cpg">Save new password</button> <button class="link" id="cpc">Cancel</button></div>`;
  document.body.appendChild(d);
  const g = id => d.querySelector('#' + id), strength = p => { let n = 0; if (p.length >= 8) n++; if (p.length >= 12) n++; if (/[a-z]/.test(p) && /[A-Z]/.test(p)) n++; if (/\d/.test(p)) n++; if (/[^A-Za-z0-9]/.test(p)) n++; return ['Too weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'][n]; };
  g('cp1').oninput = () => g('cps').textContent = g('cp1').value ? 'Strength: ' + strength(g('cp1').value) : '';
  g('cpc').onclick = () => d.remove();
  g('cpg').onclick = async () => {
    const er = m => g('cpe').textContent = m, cur = g('cp0').value, a = g('cp1').value; er('');
    if (!cur) return er('Type your current password');
    if (a.length < 8) return er('The new password needs at least 8 characters');
    if (a !== g('cp2').value) return er('The two new passwords are different');
    if (a === cur) return er('The new password must be different from the current one');
    const ok = await db.auth.signInWithPassword({ email: P.email, password: cur }); if (ok.error) return er('Your current password is wrong');
    const r = await db.auth.updateUser({ password: a }); if (r.error) return er(r.error.message);
    d.remove(); alert('Password changed. Use the new one next time you sign in.');
  };
}
