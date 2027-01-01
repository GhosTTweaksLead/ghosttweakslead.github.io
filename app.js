'use strict';

// GitHub Pages cannot set X-Frame-Options itself; avoid being embedded for clickjacking.
if (window.top !== window.self) {
  try { window.top.location.replace(window.self.location.href); } catch (_) {}
}

// Session token lives ONLY in this script's memory (never localStorage, cookies, or URL).
// No password, API secret or database credential exists anywhere in these frontend files.
let sessionToken = null;
let currentView = 'overview';

const cfg = window.SLIDE_TWEAKS_CONFIG || {};
const API = String(cfg.apiBase || '').replace(/\/+$/, '');

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 4000);
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function short(s, n = 16) {
  const t = String(s || '-');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function showLogin() {
  sessionToken = null;
  document.getElementById('login-view').classList.remove('hidden');
  document.getElementById('app-view').classList.add('hidden');
}
function showApp(username) {
  document.getElementById('who').textContent = username;
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');
}

async function api(path, opts = {}) {
  if (!API.startsWith('https://')) throw new Error('Backend must be configured with an HTTPS URL');
  const headers = Object.assign({}, opts.headers || {});
  if (sessionToken) headers['Authorization'] = 'Bearer ' + sessionToken;
  if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, Object.assign({ credentials: 'omit', headers }, opts));
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && sessionToken) { showLogin(); throw new Error('Session expired'); }
  if (!res.ok) throw new Error(data.detail || 'HTTP ' + res.status);
  return data;
}

async function loadOverview() {
  const [stats, audit] = await Promise.all([api('/api/dashboard/stats'), api('/api/dashboard/audit?limit=10')]);
  const cards = [
    ['Total keys', stats.total_keys], ['Active', stats.active_keys], ['Activated', stats.activated_keys],
    ['Lifetime', stats.lifetime_keys], ['Expired', stats.expired_keys], ['Revoked', stats.revoked_keys],
    ['Banned', stats.banned_keys], ['Activations 24h', stats.activations_last_24h],
    ['Validations 24h', stats.validations_last_24h], ['Banned devices', stats.banned_devices],
    ['Portal accounts', stats.portal_users], ['Active release', stats.active_release || 'none']
  ];
  document.getElementById('stats').innerHTML = cards.map(([k, v]) =>
    `<div class="stat"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('');
  document.getElementById('overview-events').innerHTML = (stats.recent_events || []).map(e =>
    `<tr><td>${esc(e.created_at)}</td><td>${esc(e.event_type)}</td><td><code>${esc(short(e.hwid, 20))}</code></td><td>${esc(e.ip || '-')}</td><td>${esc(e.detail)}</td></tr>`).join('');
  document.getElementById('audit-body').innerHTML = audit.map(a =>
    `<tr><td>${esc(a.created_at)}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.target)}</td><td>${esc(a.detail)}</td></tr>`).join('');
}

function renderKeys(res) {
  document.getElementById('key-total').textContent = `(${res.total})`;
  document.getElementById('keys-body').innerHTML = res.items.map(k => {
    const btns = [];
    if (k.status === 'active') {
      btns.push(`<button class="small danger" data-act="revoke" data-id="${k.id}">Revoke</button>`);
      btns.push(`<button class="small warn" data-act="ban" data-id="${k.id}">Ban</button>`);
    } else {
      btns.push(`<button class="small" data-act="${k.status === 'banned' ? 'unban' : 'unrevoke'}" data-id="${k.id}">Restore</button>`);
    }
    if (k.hwid) btns.push(`<button class="small" data-act="reset-hwid" data-id="${k.id}">Reset HWID</button>`);
    btns.push(`<button class="small ghost" data-act="history" data-id="${k.id}">History</button>`);
    btns.push(`<button class="small danger" data-act="delete" data-id="${k.id}">Delete</button>`);
    return `<tr>
      <td>${esc(k.id)}</td><td><code>****-${esc(k.key_hint)}</code></td>
      <td class="status ${esc(k.status)}">${esc(k.status)}</td>
      <td>${k.is_lifetime ? 'Lifetime' : esc(k.expires_at || '-')}</td>
      <td><code title="${esc(k.hwid || '')}">${esc(short(k.hwid, 20))}</code></td>
      <td>${esc(k.last_ip || '-')}</td>
      <td>${esc(k.last_seen_at || '-')}</td>
      <td>${esc(k.portal_email || '-')}</td>
      <td>${esc(k.activation_count)}/${esc(k.max_activations)}</td>
      <td>${esc(k.notes)}</td><td>${btns.join('')}</td></tr>`;
  }).join('');
}

async function loadKeys(q = '', status = '') {
  const res = await api(`/api/dashboard/keys?q=${encodeURIComponent(q)}&status_filter=${encodeURIComponent(status)}&limit=200`);
  renderKeys(res);
}

async function loadActivity() {
  const rows = await api('/api/dashboard/events?limit=200');
  document.getElementById('activity-body').innerHTML = rows.map(e =>
    `<tr><td>${esc(e.created_at)}</td><td>${esc(e.license_id ?? '-')}</td><td>${esc(e.event_type)}</td><td><code title="${esc(e.hwid || '')}">${esc(short(e.hwid, 20))}</code></td><td>${esc(e.ip || '-')}</td><td>${esc(e.detail)}</td></tr>`).join('');
}

async function loadBans() {
  const [bans, users] = await Promise.all([api('/api/dashboard/bans'), api('/api/dashboard/users')]);
  document.getElementById('bans-body').innerHTML = bans.map(b =>
    `<tr><td>${esc(b.device_type)}</td><td><code>${esc(b.value)}</code></td><td>${esc(b.reason)}</td><td>${esc(b.created_at)}</td><td><button class="small" data-unban="${b.id}">Unban</button></td></tr>`).join('');
  document.getElementById('users-body').innerHTML = users.map(u =>
    `<tr><td>${esc(u.email)}</td><td>${esc(u.key_hint ? '****-' + u.key_hint : '-')}</td><td><code title="${esc(u.hwid || '')}">${esc(short(u.hwid, 16))}</code></td><td>${esc(u.last_ip || '-')}</td><td>${esc(u.hwid_reset_count)}</td>
     <td class="status ${u.is_banned ? 'banned' : 'active'}">${u.is_banned ? 'banned' : 'active'}</td>
     <td><button class="small ${u.is_banned ? '' : 'danger'}" data-user-act="${u.is_banned ? 'unban' : 'ban'}" data-id="${u.id}">${u.is_banned ? 'Unban' : 'Ban'}</button></td></tr>`).join('');
}

async function loadReleases() {
  const rows = await api('/api/dashboard/releases');
  document.getElementById('releases-body').innerHTML = rows.map(r =>
    `<tr><td>${esc(r.version)}</td><td>${(r.size_bytes / 1024 / 1024).toFixed(2)} MB</td>
     <td><code title="${esc(r.sha256)}">${esc(short(r.sha256, 16))}</code></td><td>${esc(r.notes)}</td>
     <td>${r.is_active ? '<span class="status active">active</span>' : '-'}</td>
     <td>${r.is_active ? '' : `<button class="small" data-rel-act="activate" data-id="${r.id}">Activate</button>`}
         <button class="small danger" data-rel-act="delete" data-id="${r.id}">Delete</button></td></tr>`).join('');
}

async function loadTweaks() {
  const res = await api('/api/dashboard/tweaks');
  document.getElementById('tweaks-summary').innerHTML = [
    ['Free tweaks', res.free_count], ['Paid tweaks', res.paid_count]
  ].map(([k, v]) => `<div class="stat"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('');
  document.getElementById('tweaks-body').innerHTML = res.tweaks.map(t =>
    `<tr><td>${esc(t.name)}</td><td>${esc(t.category)}</td><td><span class="tier ${esc(t.tier)}">${esc(t.tier)}</span></td>
     <td class="muted">${t.tier === 'paid' ? 'Planned: unlock via licence key (server-side)' : 'Included'}</td></tr>`).join('');
}

async function keyAction(act, id) {
  if (act === 'history') {
    const rows = await api(`/api/dashboard/keys/${id}/history`);
    document.getElementById('history-body').innerHTML = rows.map(e =>
      `<tr><td>${esc(e.created_at)}</td><td>${esc(e.event_type)}</td><td><code title="${esc(e.hwid || '')}">${esc(short(e.hwid, 20))}</code></td><td>${esc(e.ip || '-')}</td><td>${esc(e.detail)}</td></tr>`).join('');
    const dialog = document.getElementById('history-dialog');
    if (dialog.open) dialog.close();
    dialog.showModal();
    return;
  }
  if (act === 'delete') {
    if (!confirm('Delete this licence key permanently?')) return;
    await api(`/api/dashboard/keys/${id}`, { method: 'DELETE' });
    toast('delete completed');
    await loadKeys();
    return;
  }
  const body = act === 'ban' ? JSON.stringify({ reason: 'banned via dashboard' }) : undefined;
  await api(`/api/dashboard/keys/${id}/${act}`, { method: 'POST', body });
  toast(act + ' completed');
  await loadKeys();
}

async function switchView(view) {
  currentView = view;
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + view));
  try {
    if (view === 'overview') await loadOverview();
    else if (view === 'keys') await loadKeys();
    else if (view === 'activity') await loadActivity();
    else if (view === 'bans') await loadBans();
    else if (view === 'releases') await loadReleases();
    else if (view === 'tweaks') await loadTweaks();
    else if (view === 'audit') {
      const audit = await api('/api/dashboard/audit?limit=100');
      document.getElementById('audit-body').innerHTML = audit.map(a =>
        `<tr><td>${esc(a.created_at)}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.target)}</td><td>${esc(a.detail)}</td></tr>`).join('');
    }
  } catch (err) { toast(err.message); }
}

document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target;
  const btn = form.querySelector('button[type="submit"]');
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  if (btn) btn.disabled = true; // avoid double submits burning the login rate limit
  const f = new FormData(form);
  try {
    const res = await api('/api/dashboard/login', {
      method: 'POST',
      body: JSON.stringify({ username: String(f.get('username') || ''), password: String(f.get('password') || '') })
    });
    sessionToken = res.token; // memory only
    form.reset();
    showApp(res.username);
    await switchView(currentView);
  } catch (err) { errEl.textContent = err.message; }
  finally { if (btn) btn.disabled = false; }
});

document.getElementById('logout').addEventListener('click', async () => {
  try { await api('/api/dashboard/logout', { method: 'POST' }); } catch (_) {}
  showLogin();
  document.getElementById('login-error').textContent = 'Signed out';
});

document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));

document.getElementById('gen-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const is_lifetime = f.get('is_lifetime') === 'on';
  try {
    const res = await api('/api/dashboard/keys/generate', {
      method: 'POST',
      body: JSON.stringify({
        count: Number(f.get('count')), max_activations: 1,
        notes: String(f.get('notes') || ''), is_lifetime,
        expires_in_days: is_lifetime ? null : Number(f.get('expires_in_days'))
      })
    });
    const box = document.getElementById('gen-result');
    box.classList.remove('hidden');
    box.innerHTML = '<strong>Save these keys now - shown once:</strong>' +
      res.keys.map(k => `<code>${esc(k)}</code>`).join('');
    toast(`Generated ${res.keys.length} key(s)`);
    await loadKeys();
  } catch (err) { toast(err.message); }
});

document.getElementById('search-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try { await loadKeys(String(f.get('q') || ''), String(f.get('status_filter') || '')); }
  catch (err) { toast(err.message); }
});

document.getElementById('keys-body').addEventListener('click', e => {
  const btn = e.target.closest('button[data-act]');
  if (btn) keyAction(btn.dataset.act, Number(btn.dataset.id)).catch(err => toast(err.message));
});
document.getElementById('close-history').addEventListener('click', () => document.getElementById('history-dialog').close());

document.getElementById('ban-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/dashboard/bans', {
      method: 'POST',
      body: JSON.stringify({
        device_type: String(f.get('device_type')), value: String(f.get('value') || ''),
        reason: String(f.get('reason') || '')
      })
    });
    e.target.reset();
    toast('Device banned');
    await loadBans();
  } catch (err) { toast(err.message); }
});

document.getElementById('bans-body').addEventListener('click', e => {
  const btn = e.target.closest('button[data-unban]');
  if (btn) api(`/api/dashboard/bans/${btn.dataset.unban}`, { method: 'DELETE' })
    .then(() => loadBans()).then(() => toast('Device unbanned')).catch(err => toast(err.message));
});

document.getElementById('users-body').addEventListener('click', e => {
  const btn = e.target.closest('button[data-user-act]');
  if (btn) api(`/api/dashboard/users/${btn.dataset.id}/${btn.dataset.userAct}`, { method: 'POST' })
    .then(() => loadBans()).then(() => toast('Account updated')).catch(err => toast(err.message));
});

document.getElementById('release-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const body = new FormData();
  body.append('version', String(f.get('version') || ''));
  body.append('notes', String(f.get('notes') || ''));
  body.append('activate', f.get('activate') === 'on' ? 'true' : 'false');
  body.append('file', f.get('file'));
  try {
    const res = await api('/api/dashboard/releases', { method: 'POST', body });
    e.target.reset();
    toast(`Published signed release ${res.version}`);
    await loadReleases();
  } catch (err) { toast(err.message); }
});

document.getElementById('releases-body').addEventListener('click', e => {
  const btn = e.target.closest('button[data-rel-act]');
  if (!btn) return;
  const act = btn.dataset.relAct;
  if (act === 'delete' && !confirm('Delete this release permanently?')) return;
  api(`/api/dashboard/releases/${btn.dataset.id}`, { method: act === 'activate' ? 'POST' : 'DELETE' })
    .then(() => loadReleases()).then(() => toast(act + ' completed')).catch(err => toast(err.message));
});

document.getElementById('api-status').textContent = API.startsWith('https://')
  ? 'Backend: ' + API.replace('https://', '')
  : 'Backend URL not configured in config.js (HTTPS required)';
