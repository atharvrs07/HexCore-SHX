/* ── State ─────────────────────────────────────────────────────────────────── */
const S = {
  user: null, guilds: [], guildId: null,
  channels: [], roles: [], config: {}, isAdmin: false,
};
const userCache = {};

/* ── API helper ────────────────────────────────────────────────────────────── */
async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  const qs   = path.includes('?') ? '&' : '?';
  const url  = `/api${path}${S.guildId && !path.includes('guildId') ? `${qs}guildId=${S.guildId}` : ''}`;
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify({ ...body, guildId: S.guildId });
  }
  const res  = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function fetchUser(id) {
  if (userCache[id]) return userCache[id];
  try {
    const u = await fetch(`/api/user/${id}`).then(r => r.json());
    userCache[id] = u;
    return u;
  } catch { return { id, username: id }; }
}

/* ── Toast ─────────────────────────────────────────────────────────────────── */
function toast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icons = { success: '✅', error: '❌', info: 'ℹ️' };
  el.innerHTML = `<span>${icons[type] ?? 'ℹ️'}</span><span>${msg}</span>`;
  document.getElementById('toast-area').appendChild(el);
  setTimeout(() => {
    el.classList.add('removing');
    setTimeout(() => el.remove(), 320);
  }, 3500);
}

/* ── Channel / role helpers ────────────────────────────────────────────────── */
function chOpts(types = [], selected = '') {
  const list = S.channels
    .filter(c => !types.length || types.includes(c.type))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  return `<option value="">None</option>` + list.map(c => {
    const ic = c.type === 4 ? '📁' : c.type === 2 ? '🔊' : '#';
    return `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${ic} ${c.name}</option>`;
  }).join('');
}

function roleOpts(selected = '') {
  return `<option value="">None</option>` +
    [...S.roles].filter(r => r.name !== '@everyone')
      .sort((a, b) => b.position - a.position)
      .map(r => {
        const hex = r.color ? `#${r.color.toString(16).padStart(6,'0')}` : '#aaa';
        return `<option value="${r.id}" ${r.id === selected ? 'selected' : ''} style="color:${hex}">@${r.name}</option>`;
      }).join('');
}

function roleName(id)    { const r = S.roles.find(r => r.id === id);    return r ? `@${r.name}` : id || '—'; }
function channelName(id) { const c = S.channels.find(c => c.id === id); return c ? `#${c.name}` : id || '—'; }

/* ── XP math (mirrors leveling.js) ────────────────────────────────────────── */
function xpForLevel(lvl) { return 5 * lvl ** 2 + 50 * lvl + 100; }
function getLevelData(totalXp) {
  let level = 0, rem = totalXp;
  while (rem >= xpForLevel(level)) { rem -= xpForLevel(level); level++; }
  return { level, currentXp: rem, xpNeeded: xpForLevel(level) };
}

/* ── Navigation ────────────────────────────────────────────────────────────── */
let currentSection = 'overview';

window.nav = function(section) {
  if (!S.guildId) return;
  document.querySelectorAll('.nav-item').forEach(el =>
    el.classList.toggle('active', el.dataset.s === section));
  document.querySelectorAll('.section').forEach(el => {
    const show = el.id === `s-${section}`;
    el.classList.toggle('hidden', !show);
    if (show) {
      // Force animation replay on every nav switch
      el.style.animation = 'none';
      void el.offsetHeight; // trigger reflow
      el.style.animation  = '';
    }
  });
  currentSection = section;
  renderSection(section);
};

function renderSection(s) {
  const map = {
    overview:      renderOverview,
    moderation:    renderModeration,
    autorole:      renderAutoRole,
    welcome:       renderWelcome,
    leveling:      renderLeveling,
    tickets:       renderTickets,
    reactionroles: renderReactionRoles,
    customcommands:renderCustomCommands,
    warnings:      renderWarnings,
    invites:       renderInvites,
    history:       renderHistory,
    loyalty:       renderLoyalty,
    secretops:     renderSecretOps,
    economy:       renderEconomy,
    access:        renderAccess,
  };
  map[s]?.();
}

/* ── Guild selector ────────────────────────────────────────────────────────── */
window.selectGuild = async function(guildId) {
  if (!guildId) {
    S.guildId = null;
    document.getElementById('no-guild').style.display    = '';
    document.getElementById('guild-content').style.display = 'none';
    return;
  }
  S.guildId = guildId;
  try {
    const { channels, roles } = await api(`/guild?guildId=${guildId}`, 'GET');
    S.channels = channels;
    S.roles    = roles;
    S.config   = await api('/config');
    S.isAdmin  = S.guilds.find(g => g.id === guildId)?.isAdmin ?? false;
    document.getElementById('nav-access').style.display = S.isAdmin ? '' : 'none';
    document.getElementById('no-guild').style.display    = 'none';
    document.getElementById('guild-content').style.display = '';
    renderSection(currentSection);
  } catch (err) {
    toast('Failed to load server data: ' + err.message, 'error');
  }
};

/* ══════════════════════════════════════════════════════════════════════════════
   SECTION RENDERERS
══════════════════════════════════════════════════════════════════════════════ */

/* ── Overview ──────────────────────────────────────────────────────────────── */
async function renderOverview() {
  const el = document.getElementById('c-overview');
  el.innerHTML = loading();
  try {
    const [warnings, levels, tickets, rr, cmds] = await Promise.all([
      api('/warnings'), api('/levels'), api('/tickets'),
      api('/reactionroles'), api('/customcommands'),
    ]);
    const warnCount   = Object.values(warnings).reduce((a, u) => a + u.length, 0);
    const xpUsers     = Object.keys(levels).length;
    const openTickets = Object.values(tickets).filter(t => t.open).length;
    const cmdCount    = Object.keys(cmds).length;
    const rrCount     = Object.values(rr).reduce((a, m) => a + Object.keys(m.roles).length, 0);
    const g    = S.guilds.find(x => x.id === S.guildId) ?? {};
    const icon = g.icon
      ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`
      : `https://cdn.discordapp.com/embed/avatars/0.png`;

    el.innerHTML = `
      <div class="server-banner">
        <img src="${icon}" alt="">
        <div><h2>${g.name ?? 'Server'}</h2><p class="text-muted">ID: ${g.id}</p></div>
      </div>
      <div class="stats-grid">
        ${statCard('⚠️','#ed4245', warnCount,   'Total Warnings')}
        ${statCard('⭐','#faa81a', xpUsers,      'Users with XP')}
        ${statCard('🎫','#5865f2', openTickets,  'Open Tickets')}
        ${statCard('⚡','#3ba55c', cmdCount,     'Custom Commands')}
        ${statCard('🎭','#9b59b6', rrCount,      'Reaction Roles')}
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed to load: ${err.message}</p>`;
  }
}
function statCard(icon, color, val, label) {
  return `<div class="stat-card">
    <div class="stat-ico" style="background:${color}22">${icon}</div>
    <div><div class="stat-val">${val}</div><div class="stat-label">${label}</div></div>
  </div>`;
}

/* ── Moderation ────────────────────────────────────────────────────────────── */
async function renderModeration() {
  S.config = await api('/config');
  const c  = S.config;
  document.getElementById('c-moderation').innerHTML = `
    <div class="card">
      <div class="card-title">Logging &amp; Roles</div>
      <div class="card-desc">All changes take effect immediately — no bot restart needed.</div>
      <div class="form-grid mt8">
        <div class="field">
          <label class="field-label">Mod-Log Channel</label>
          <select id="m-modlog">${chOpts([0], c.modLogChannel)}</select>
        </div>
        <div class="field">
          <label class="field-label">Muted Role <span class="text-muted">(shadowmute / hexghost)</span></label>
          <select id="m-mutedrole">${roleOpts(c.mutedRole)}</select>
        </div>
        <div class="field">
          <label class="field-label">Jail Role <span class="text-muted">(hexjail)</span></label>
          <select id="m-jailrole">${roleOpts(c.jailRole)}</select>
        </div>
        <div class="field">
          <label class="field-label">Exile Role <span class="text-muted">(hexexile)</span></label>
          <select id="m-exilerole">${roleOpts(c.exileRole)}</select>
        </div>
        <div class="field">
          <label class="field-label">Staff Review Channel <span class="text-muted">(hexcourt / hexreport)</span></label>
          <select id="m-staffch">${chOpts([0], c.staffReviewChannel)}</select>
        </div>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveModeration()">Save Changes</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">🔒 HexJail Settings</div>
      <div class="card-desc">
        When <code>!hexjail @user</code> is used, <strong>every role is stripped</strong> from the user and only the Jail Role below is assigned.
        When <code>!hexfree @user</code> is used, all original roles are automatically restored.
      </div>
      <div class="form-grid mt8">
        <div class="field">
          <label class="field-label">Jail Role</label>
          <select id="m-jailrole2">${roleOpts(c.jailRole)}</select>
          <div class="field-hint">Create a role with no permissions and restricted channel access, then select it here.</div>
        </div>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveJailRole()">Save Jail Role</button>
      </div>
      ${c.jailRole ? `
      <div style="display:flex;align-items:center;gap:12px;margin-top:14px;padding:10px 14px;background:#1a1b1e;border-radius:8px;border:1px solid #3ba55c44">
        <div style="font-size:1.4rem">✅</div>
        <div>
          <div style="font-weight:600">Jail role is set</div>
          <div class="card-desc" style="margin:0">Currently assigned: <strong>${roleName(c.jailRole)}</strong></div>
        </div>
      </div>` : `
      <div style="display:flex;align-items:center;gap:12px;margin-top:14px;padding:10px 14px;background:#1a1b1e;border-radius:8px;border:1px solid #ed424544">
        <div style="font-size:1.4rem">⚠️</div>
        <div>
          <div style="font-weight:600">No jail role set</div>
          <div class="card-desc" style="margin:0">!hexjail will not work until a jail role is selected.</div>
        </div>
      </div>`}
    </div>

    <div class="card">
      <div class="card-title">Appeal Instructions</div>
      <div class="card-desc">Text shown when someone runs <code>!hexappeal</code>. Include a form link, email, or process.</div>
      <div class="field mt8">
        <textarea id="m-appeal" rows="4" placeholder="e.g. To appeal a punishment, fill out the form at https://…">${c.appealInfo || ''}</textarea>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveAppealInfo()">Save Appeal Info</button>
      </div>
    </div>`;
}
window.saveModeration = async function() {
  try {
    await api('/config', 'PATCH', {
      modLogChannel:     document.getElementById('m-modlog').value    || null,
      mutedRole:         document.getElementById('m-mutedrole').value || null,
      jailRole:          document.getElementById('m-jailrole').value  || null,
      exileRole:         document.getElementById('m-exilerole').value || null,
      staffReviewChannel:document.getElementById('m-staffch').value   || null,
    });
    S.config = await api('/config');
    toast('Moderation settings saved.', 'success');
  } catch (err) { toast(err.message, 'error'); }
};
window.saveJailRole = async function() {
  const role = document.getElementById('m-jailrole2').value;
  try {
    await api('/config', 'PATCH', { jailRole: role || null });
    S.config = await api('/config');
    toast(role ? `Jail role set to ${roleName(role)}.` : 'Jail role cleared.', 'success');
    renderModeration();
  } catch (err) { toast(err.message, 'error'); }
};

window.saveAppealInfo = async function() {
  const text = document.getElementById('m-appeal').value.trim();
  try {
    await api('/config', 'PATCH', { appealInfo: text || null });
    S.config = await api('/config');
    toast('Appeal instructions saved.', 'success');
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Auto Role ─────────────────────────────────────────────────────────────── */
async function renderAutoRole() {
  S.config = await api('/config');
  const c  = S.config;
  const activeRole = c.autoRole ? roleName(c.autoRole) : null;

  document.getElementById('c-autorole').innerHTML = `
    <div class="card">
      <div class="card-title">Auto Role Settings</div>
      <div class="card-desc">The selected role is added to every user the moment they join the server.</div>
      <div class="field mt8">
        <label class="field-label">Role to assign on join</label>
        <select id="ar-role">${roleOpts(c.autoRole)}</select>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveAutoRole()">Save</button>
        ${c.autoRole ? `<button class="btn btn-danger" onclick="removeAutoRole()">Disable</button>` : ''}
      </div>
    </div>
    ${activeRole ? `
    <div class="card" style="border-color:#3ba55c44">
      <div style="display:flex;align-items:center;gap:14px">
        <div class="stat-ico" style="background:#3ba55c22;width:48px;height:48px;border-radius:12px">✅</div>
        <div>
          <div class="card-title">Auto Role is Active</div>
          <div class="card-desc">New members will automatically receive <strong>${activeRole}</strong>.</div>
        </div>
      </div>
    </div>` : `
    <div class="card" style="border-color:#ed424544">
      <div style="display:flex;align-items:center;gap:14px">
        <div class="stat-ico" style="background:#ed424522;width:48px;height:48px;border-radius:12px">❌</div>
        <div>
          <div class="card-title">Auto Role is Disabled</div>
          <div class="card-desc">Select a role above and save to enable it.</div>
        </div>
      </div>
    </div>`}`;
}
window.saveAutoRole = async function() {
  const role = document.getElementById('ar-role').value;
  if (!role) return toast('Please select a role first.', 'error');
  try {
    await api('/config', 'PATCH', { autoRole: role });
    S.config = await api('/config');
    toast(`Auto-role set to ${roleName(role)}.`, 'success');
    renderAutoRole();
  } catch (err) { toast(err.message, 'error'); }
};
window.removeAutoRole = async function() {
  try {
    await api('/config', 'PATCH', { autoRole: null });
    S.config = await api('/config');
    toast('Auto-role disabled.', 'success');
    renderAutoRole();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Welcome ───────────────────────────────────────────────────────────────── */
async function renderWelcome() {
  S.config = await api('/config');
  const c  = S.config;
  const isEmbed = !!c.welcomeEmbed;

  document.getElementById('c-welcome').innerHTML = `
    <div class="card">
      <div class="card-title">Welcome Message</div>
      <div class="card-desc">Fires every time a new member joins. Leave the channel empty to disable.</div>

      <div class="form-grid mt8">
        <div class="field">
          <label class="field-label">Welcome Channel</label>
          <select id="w-channel">${chOpts([0], c.welcomeChannel)}</select>
        </div>
        <div class="field">
          <label class="field-label">Message Style</label>
          <select id="w-style" onchange="toggleWelcomeEmbed()">
            <option value="plain" ${!isEmbed ? 'selected' : ''}>Plain text</option>
            <option value="embed" ${isEmbed  ? 'selected' : ''}>Embed</option>
          </select>
        </div>
      </div>

      <div id="w-embed-fields" class="form-grid mt8" style="${isEmbed ? '' : 'display:none'}">
        <div class="field">
          <label class="field-label">Embed Title</label>
          <input type="text" id="w-title" placeholder="Welcome to {server}!" value="${c.welcomeEmbedTitle || ''}">
        </div>
        <div class="field">
          <label class="field-label">Embed Color</label>
          <input type="color" id="w-color" value="${c.welcomeEmbedColor || '#5865f2'}" style="height:40px;padding:4px 8px;cursor:pointer">
        </div>
      </div>

      <div class="field mt8">
        <label class="field-label">Message Text</label>
        <textarea id="w-message" rows="4"
          placeholder="Welcome to {server}, {user}! 🎉 You are member #{memberCount}."
          oninput="updateWelcomePreview()">${c.welcomeMessage || ''}</textarea>
      </div>

      <div class="card mt8" style="background:#1a1b1e;border:1px dashed var(--border);padding:12px 16px">
        <div style="font-size:.75rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Available variables</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <span title="Mentions the new member"><code>{user}</code> — mention</span>
          <span title="Their username"><code>{username}</code> — username</span>
          <span title="Your server name"><code>{server}</code> — server name</span>
          <span title="Current member count"><code>{memberCount}</code> — member #</span>
          <span title="Current UTC time"><code>{time}</code> — time (UTC)</span>
          <span title="Current date"><code>{date}</code> — date</span>
        </div>
      </div>

      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveWelcome()">Save</button>
        ${c.welcomeChannel ? `<button class="btn btn-danger" onclick="disableWelcome()">Disable</button>` : ''}
      </div>
    </div>

    <div class="card" id="w-preview-card">
      <div class="card-title">Preview</div>
      <div class="card-desc" style="margin-bottom:12px">How the message will look when a member named <strong>NewMember</strong> joins.</div>
      <div id="w-preview-body"></div>
    </div>`;

  updateWelcomePreview();
}

window.toggleWelcomeEmbed = function() {
  const isEmbed = document.getElementById('w-style').value === 'embed';
  document.getElementById('w-embed-fields').style.display = isEmbed ? '' : 'none';
  updateWelcomePreview();
};

window.updateWelcomePreview = function() {
  const previewEl = document.getElementById('w-preview-body');
  if (!previewEl) return;

  const serverName  = S.guilds.find(g => g.id === S.guildId)?.name ?? 'Your Server';
  const memberCount = 100;
  const raw = document.getElementById('w-message')?.value ||
    `Welcome to **{server}**, {user}! 🎉 You are member **#${memberCount}**.`;

  const now      = new Date();
  const previewTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  const previewDate = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const text = raw
    .replace(/{user}/g,        '**@NewMember**')
    .replace(/{username}/g,    'NewMember')
    .replace(/{server}/g,      serverName)
    .replace(/{memberCount}/g, memberCount)
    .replace(/{time}/g,        previewTime)
    .replace(/{date}/g,        previewDate);

  const isEmbed = document.getElementById('w-style')?.value === 'embed';

  if (isEmbed) {
    const title = (document.getElementById('w-title')?.value || `Welcome to ${serverName}!`)
      .replace(/{user}/g, '@NewMember').replace(/{username}/g, 'NewMember')
      .replace(/{server}/g, serverName).replace(/{memberCount}/g, memberCount);
    const color = document.getElementById('w-color')?.value || '#5865f2';
    previewEl.innerHTML = `
      <div style="border-left:4px solid ${color};background:#2f3136;border-radius:4px;padding:12px 16px;max-width:480px">
        <div style="font-weight:700;font-size:1rem;margin-bottom:6px">${title}</div>
        <div style="font-size:.9rem;color:#dcddde;white-space:pre-wrap">${text}</div>
        <div style="display:flex;align-items:center;gap:6px;margin-top:10px;font-size:.72rem;color:#72767d">
          <div style="width:24px;height:24px;border-radius:50%;background:#5865f2;display:inline-block"></div>
          ${serverName} • Member #${memberCount}
        </div>
      </div>`;
  } else {
    previewEl.innerHTML = `
      <div style="background:#2f3136;border-radius:4px;padding:12px 16px;max-width:480px;font-size:.9rem;color:#dcddde;white-space:pre-wrap">${text}</div>`;
  }
};

window.saveWelcome = async function() {
  const isEmbed = document.getElementById('w-style').value === 'embed';
  try {
    await api('/config', 'PATCH', {
      welcomeChannel:    document.getElementById('w-channel').value.trim() || null,
      welcomeMessage:    document.getElementById('w-message').value.trim() || null,
      welcomeEmbed:      isEmbed,
      welcomeEmbedTitle: isEmbed ? (document.getElementById('w-title').value.trim() || null) : null,
      welcomeEmbedColor: isEmbed ? (document.getElementById('w-color').value || '#5865f2')   : null,
    });
    S.config = await api('/config');
    toast('Welcome message saved.', 'success');
    renderWelcome();
  } catch (err) { toast(err.message, 'error'); }
};

window.disableWelcome = async function() {
  if (!confirm('Disable the welcome message?')) return;
  try {
    await api('/config', 'PATCH', { welcomeChannel: null });
    S.config = await api('/config');
    toast('Welcome message disabled.', 'success');
    renderWelcome();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Leveling ──────────────────────────────────────────────────────────────── */
async function renderLeveling() {
  const [cfg, levels] = await Promise.all([api('/config'), api('/levels')]);
  S.config = cfg;
  const c  = cfg;
  const lr = c.levelRoles ?? {};

  // Build leaderboard rows
  const sorted = Object.entries(levels).sort(([,a],[,b]) => b.totalXp - a.totalXp).slice(0, 20);
  const lbRows = await Promise.all(sorted.map(async ([uid, d], i) => {
    const u = await fetchUser(uid);
    const { level, currentXp, xpNeeded } = getLevelData(d.totalXp);
    const pct = xpNeeded > 0 ? Math.round((currentXp / xpNeeded) * 100) : 100;
    return `<tr>
      <td><span class="badge badge-gray">#${i+1}</span></td>
      <td><code>${u.username ?? uid}</code></td>
      <td><span class="badge badge-blue">Lv ${level}</span></td>
      <td>${d.totalXp.toLocaleString()} XP</td>
      <td>
        <div style="display:flex;align-items:center;gap:8px">
          <div class="xp-bar-track">
            <div class="xp-bar-fill" style="width:${pct}%"></div>
          </div>
          <span style="font-size:.74rem;color:var(--text-muted)">${currentXp}/${xpNeeded}</span>
        </div>
      </td>
      <td><button class="btn btn-danger btn-sm" onclick="resetXp('${uid}')">Reset</button></td>
    </tr>`;
  }));

  // Build level roles rows
  const lrRows = Object.entries(lr).sort(([a],[b]) => +a - +b).map(([lvl, rid]) =>
    `<tr>
      <td><span class="badge badge-blue">Level ${lvl}</span></td>
      <td>${roleName(rid)}</td>
      <td><button class="btn btn-danger btn-sm" onclick="delLevelRole('${lvl}')">Remove</button></td>
    </tr>`
  );

  // Build XP curve table (first 30 levels)
  let curveHtml = '', total = 0;
  for (let lvl = 0; lvl < 30; lvl++) {
    const need = xpForLevel(lvl);
    total += need;
    const hasRole = lr[String(lvl + 1)] ? `<span class="badge badge-blue">${roleName(lr[String(lvl+1)])}</span>` : '';
    curveHtml += `<tr>
      <td>${lvl} → ${lvl+1}</td>
      <td>${need.toLocaleString()}</td>
      <td>${total.toLocaleString()}</td>
      <td>${hasRole}</td>
    </tr>`;
  }

  document.getElementById('c-leveling').innerHTML = `
    <div class="card">
      <div class="card-title">XP Settings</div>
      <div class="card-desc">Changes apply to the next message sent — no restart needed.</div>
      <div class="form-grid-3 mt8">
        <div class="field">
          <label class="field-label">Level-Up Channel</label>
          <select id="l-ch">${chOpts([0], c.levelUpChannel)}</select>
        </div>
        <div class="field">
          <label class="field-label">XP Per Message</label>
          <input type="number" id="l-xp" min="1" max="1000" value="${c.xpPerMessage ?? 15}" placeholder="15">
        </div>
        <div class="field">
          <label class="field-label">Cooldown (seconds)</label>
          <input type="number" id="l-cd" min="0" max="3600" value="${c.xpCooldown ?? 60}" placeholder="60">
        </div>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveLeveling()">Save Settings</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">XP Curve — How levels work</div>
      <div class="card-desc">XP needed per level: <code>5×level² + 50×level + 100</code>. The table below shows exact thresholds with the current XP-per-message of <strong>${c.xpPerMessage ?? 15}</strong>.</div>
      <div class="table-wrap mt8" style="max-height:260px;overflow-y:auto">
        <table>
          <thead><tr><th>Level</th><th>XP needed</th><th>Total XP from 0</th><th>Role reward</th></tr></thead>
          <tbody>${curveHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="flex-between">
        <div><div class="card-title">Level Roles</div><div class="card-desc">Automatically granted when a user reaches that level.</div></div>
      </div>
      <div class="table-wrap mt8">
        <table>
          <thead><tr><th>Level</th><th>Role</th><th>Action</th></tr></thead>
          <tbody id="lr-body">
            ${lrRows.length ? lrRows.join('') : '<tr><td colspan="3" class="no-data">No level roles set.</td></tr>'}
          </tbody>
        </table>
      </div>
      <hr class="divider">
      <div class="card-title">Add Level Role</div>
      <div class="form-row mt8">
        <div class="field"><label class="field-label">Level</label><input type="number" id="lr-lvl" min="1" placeholder="e.g. 10"></div>
        <div class="field"><label class="field-label">Role</label><select id="lr-role">${roleOpts()}</select></div>
        <button class="btn btn-success" onclick="addLevelRole()">Add</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Leaderboard (Top 20)</div>
      <div class="table-wrap mt8">
        <table>
          <thead><tr><th>#</th><th>User</th><th>Level</th><th>Total XP</th><th>Progress</th><th>Action</th></tr></thead>
          <tbody>${lbRows.join('') || '<tr><td colspan="6" class="no-data">No data yet.</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
}

window.saveLeveling = async function() {
  const xpRaw = parseInt(document.getElementById('l-xp').value, 10);
  const cdRaw = parseInt(document.getElementById('l-cd').value, 10);
  const xpVal = Number.isFinite(xpRaw) && xpRaw >= 1 ? Math.min(xpRaw, 1000) : 15;
  const cdVal = Number.isFinite(cdRaw) && cdRaw >= 0 ? Math.min(cdRaw, 3600) : 60;
  try {
    await api('/config', 'PATCH', {
      levelUpChannel: document.getElementById('l-ch').value || null,
      xpPerMessage:   xpVal,
      xpCooldown:     cdVal,
    });
    S.config = await api('/config');
    toast(`Saved — ${xpVal} XP/message, ${cdVal}s cooldown.`, 'success');
    renderLeveling(); // re-render so XP curve updates
  } catch (err) { toast(err.message, 'error'); }
};
window.addLevelRole = async function() {
  const lvl  = document.getElementById('lr-lvl').value;
  const role = document.getElementById('lr-role').value;
  if (!lvl || !role) return toast('Fill in both fields.', 'error');
  try {
    S.config = await api('/config');
    const lr = { ...S.config.levelRoles ?? {}, [lvl]: role };
    await api('/levelroles', 'PATCH', { levelRoles: lr });
    toast(`Role reward added at level ${lvl}.`, 'success');
    renderLeveling();
  } catch (err) { toast(err.message, 'error'); }
};
window.delLevelRole = async function(lvl) {
  try {
    S.config = await api('/config');
    const lr = { ...S.config.levelRoles ?? {} };
    delete lr[lvl];
    await api('/levelroles', 'PATCH', { levelRoles: lr });
    toast(`Level ${lvl} role removed.`, 'success');
    renderLeveling();
  } catch (err) { toast(err.message, 'error'); }
};
window.resetXp = async function(uid) {
  if (!confirm('Reset all XP for this user?')) return;
  try {
    await api(`/levels/${uid}`, 'DELETE');
    toast('XP reset to 0.', 'success');
    renderLeveling();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Tickets ───────────────────────────────────────────────────────────────── */
async function renderTickets() {
  const [cfg, tickets] = await Promise.all([api('/config'), api('/tickets')]);
  S.config = cfg;
  const c  = cfg;

  const open = Object.entries(tickets).filter(([,t]) => t.open);
  const ticketRows = await Promise.all(open.map(async ([chId, t]) => {
    const u  = await fetchUser(t.userId);
    const ts = new Date(t.opened).toLocaleString();
    return `<tr>
      <td><code>#${t.number ?? '?'} — ${chId}</code></td>
      <td>${u.username ?? t.userTag}</td>
      <td><span class="badge badge-green">Open</span></td>
      <td class="text-muted" style="font-size:.8rem">${ts}</td>
    </tr>`;
  }));

  document.getElementById('c-tickets').innerHTML = `
    <div class="card">
      <div class="card-title">Ticket Settings</div>
      <div class="form-grid mt8">
        <div class="field">
          <label class="field-label">Ticket Category</label>
          <select id="t-cat">${chOpts([4], c.ticketCategory)}</select>
        </div>
        <div class="field">
          <label class="field-label">Staff Role</label>
          <select id="t-staff">${roleOpts(c.staffRole)}</select>
        </div>
        <div class="field">
          <label class="field-label">Notification Channel</label>
          <select id="t-notify">${chOpts([0], c.ticketNotifyChannel)}</select>
          <div class="field-hint">When a ticket is opened, a message is posted here to alert staff.</div>
        </div>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-primary" onclick="saveTickets()">Save Settings</button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">🎫 Send Ticket Panel</div>
      <div class="card-desc">Sends a button-based panel to a channel. Users click <strong>Open Ticket</strong> to start a private ticket. You can also use <code>!ticketpanel</code> in any channel.</div>
      <div class="form-grid mt8">
        <div class="field">
          <label class="field-label">Send to Channel</label>
          <select id="tp-ch">${chOpts([0], c.ticketCategory)}</select>
        </div>
        <div class="field">
          <label class="field-label">Embed Title</label>
          <input type="text" id="tp-title" placeholder="🎫 Support Tickets" value="${c.panelTitle || ''}">
        </div>
        <div class="field">
          <label class="field-label">Button Label</label>
          <input type="text" id="tp-btn" placeholder="Open Ticket" value="${c.panelButton || ''}">
        </div>
        <div class="field">
          <label class="field-label">Embed Color</label>
          <input type="color" id="tp-color" value="${c.panelColor || '#5865f2'}" style="height:40px;padding:4px 8px;cursor:pointer">
        </div>
      </div>
      <div class="field mt8">
        <label class="field-label">Embed Description</label>
        <textarea id="tp-desc" rows="3" placeholder="Need help? Click the button below to open a private support ticket.">${c.panelDesc || ''}</textarea>
      </div>
      <div class="save-row mt16">
        <button class="btn btn-success" onclick="sendTicketPanel()">Send Panel →</button>
      </div>
      <p class="text-muted mt8" style="font-size:.8rem">💡 Tip: post this in your <strong>customer-support</strong> channel so users can click to open tickets.</p>
    </div>

    <div class="card">
      <div class="card-title">Active Tickets (${open.length})</div>
      <div class="table-wrap mt8">
        <table>
          <thead><tr><th>Channel</th><th>Opened by</th><th>Status</th><th>Opened at</th></tr></thead>
          <tbody>${ticketRows.join('') || '<tr><td colspan="4" class="no-data">No open tickets.</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
}
window.saveTickets = async function() {
  try {
    await api('/config', 'PATCH', {
      ticketCategory:      document.getElementById('t-cat').value    || null,
      staffRole:           document.getElementById('t-staff').value  || null,
      ticketNotifyChannel: document.getElementById('t-notify').value || null,
    });
    S.config = await api('/config');
    toast('Ticket settings saved.', 'success');
  } catch (err) { toast(err.message, 'error'); }
};
window.sendTicketPanel = async function() {
  const chId = document.getElementById('tp-ch').value;
  if (!chId) return toast('Select a channel to send the panel to.', 'error');
  try {
    await api('/ticketpanel', 'POST', {
      channelId:   chId,
      title:       document.getElementById('tp-title').value.trim() || null,
      description: document.getElementById('tp-desc').value.trim()  || null,
      buttonLabel: document.getElementById('tp-btn').value.trim()   || null,
      color:       document.getElementById('tp-color').value        || null,
    });
    toast(`Panel sent to ${channelName(chId)}!`, 'success');
  } catch (err) { toast('Failed to send panel: ' + err.message, 'error'); }
};

/* ── Reaction Roles ────────────────────────────────────────────────────────── */
async function renderReactionRoles() {
  const rr   = await api('/reactionroles');
  const rows = Object.entries(rr).flatMap(([msgId, data]) =>
    Object.entries(data.roles).map(([emoji, roleId]) =>
      `<tr>
        <td><code style="font-size:.75rem">${msgId}</code></td>
        <td>${channelName(data.channelId)}</td>
        <td style="font-size:1.2rem">${emoji}</td>
        <td>${roleName(roleId)}</td>
        <td><button class="btn btn-danger btn-sm" onclick="delRR('${msgId}','${emoji.replace(/'/g,"\\'")}')">Remove</button></td>
      </tr>`
    )
  );

  document.getElementById('c-reactionroles').innerHTML = `
    <div class="card">
      <div class="card-title">Active Mappings</div>
      <div class="table-wrap mt8">
        <table>
          <thead><tr><th>Message ID</th><th>Channel</th><th>Emoji</th><th>Role</th><th>Action</th></tr></thead>
          <tbody>${rows.join('') || '<tr><td colspan="5" class="no-data">No reaction roles configured.</td></tr>'}</tbody>
        </table>
      </div>
    </div>
    <div class="card">
      <div class="card-title">Add Reaction Role</div>
      <div class="card-desc">Post a message in Discord, right-click → Copy Message ID, then map an emoji to a role.</div>
      <div class="form-grid mt8">
        <div class="field"><label class="field-label">Message ID</label><input type="text" id="rr-msgid" placeholder="1234567890123456789"></div>
        <div class="field"><label class="field-label">Channel</label><select id="rr-ch">${chOpts([0])}</select></div>
        <div class="field"><label class="field-label">Emoji</label><input type="text" id="rr-emoji" placeholder="🎮 or &lt;:name:id&gt;"></div>
        <div class="field"><label class="field-label">Role</label><select id="rr-role">${roleOpts()}</select></div>
      </div>
      <div class="save-row mt16"><button class="btn btn-success" onclick="addRR()">Add Mapping</button></div>
    </div>`;
}
window.addRR = async function() {
  const msgId  = document.getElementById('rr-msgid').value.trim();
  const chId   = document.getElementById('rr-ch').value;
  const emoji  = document.getElementById('rr-emoji').value.trim();
  const roleId = document.getElementById('rr-role').value;
  if (!msgId || !chId || !emoji || !roleId) return toast('All fields are required.', 'error');
  try {
    await api('/reactionroles', 'POST', { messageId: msgId, channelId: chId, emoji, roleId });
    toast('Reaction role added.', 'success');
    renderReactionRoles();
  } catch (err) { toast(err.message, 'error'); }
};
window.delRR = async function(msgId, emoji) {
  try {
    await api('/reactionroles', 'DELETE', { messageId: msgId, emoji });
    toast('Mapping removed.', 'success');
    renderReactionRoles();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Custom Commands ───────────────────────────────────────────────────────── */
async function renderCustomCommands() {
  const cmds = await api('/customcommands');
  const rows = Object.entries(cmds).map(([name, resp]) =>
    `<tr>
      <td><code>!${name}</code></td>
      <td style="max-width:380px;word-break:break-word">${resp}</td>
      <td><button class="btn btn-danger btn-sm" onclick="delCmd('${name}')">Delete</button></td>
    </tr>`
  );
  document.getElementById('c-customcommands').innerHTML = `
    <div class="card">
      <div class="card-title">Add Command</div>
      <div class="form-grid mt8">
        <div class="field"><label class="field-label">Command Name (no ! prefix)</label><input type="text" id="cmd-name" placeholder="e.g. rules"></div>
        <div class="field"><label class="field-label">Response</label><input type="text" id="cmd-resp" placeholder="The bot will send this message"></div>
      </div>
      <div class="save-row mt16"><button class="btn btn-success" onclick="addCmd()">Add Command</button></div>
    </div>
    <div class="card">
      <div class="card-title">All Commands (${Object.keys(cmds).length})</div>
      <div class="table-wrap mt8">
        <table>
          <thead><tr><th>Command</th><th>Response</th><th>Action</th></tr></thead>
          <tbody>${rows.join('') || '<tr><td colspan="3" class="no-data">No custom commands yet.</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
}
window.addCmd = async function() {
  const name = document.getElementById('cmd-name').value.trim().toLowerCase();
  const resp = document.getElementById('cmd-resp').value.trim();
  if (!name || !resp) return toast('Both fields are required.', 'error');
  try {
    await api('/customcommands', 'POST', { name, response: resp });
    toast(`!${name} created.`, 'success');
    renderCustomCommands();
  } catch (err) { toast(err.message, 'error'); }
};
window.delCmd = async function(name) {
  if (!confirm(`Delete !${name}?`)) return;
  try {
    await api(`/customcommands/${name}`, 'DELETE');
    toast(`!${name} deleted.`, 'success');
    renderCustomCommands();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Warnings ──────────────────────────────────────────────────────────────── */
async function renderWarnings() {
  const warnings = await api('/warnings');
  const entries  = Object.entries(warnings);
  if (!entries.length) {
    document.getElementById('c-warnings').innerHTML =
      `<div class="card"><p class="no-data">🎉 No warnings on record.</p></div>`;
    return;
  }
  const cards = await Promise.all(entries.map(async ([uid, list]) => {
    const u = await fetchUser(uid);
    const items = list.map((w, i) => `
      <div class="warn-entry">
        <div class="warn-text">
          <div class="warn-reason">${w.reason}</div>
          <div class="warn-meta">By ${w.moderator} · ${new Date(w.timestamp).toLocaleString()}</div>
        </div>
        <button class="btn btn-danger btn-sm" onclick="delWarn('${uid}',${i})">✕</button>
      </div>`).join('');
    return `
      <div class="card">
        <div class="flex-between">
          <div>
            <div class="card-title">${u.username ?? uid}
              <span class="badge badge-yellow">${list.length} warning${list.length>1?'s':''}</span>
            </div>
            <div class="card-desc">ID: ${uid}</div>
          </div>
          <button class="btn btn-danger btn-sm" onclick="clearWarns('${uid}')">Clear All</button>
        </div>
        <div class="warn-list mt8">${items}</div>
      </div>`;
  }));
  document.getElementById('c-warnings').innerHTML = cards.join('');
}
window.delWarn = async function(uid, idx) {
  try {
    await api(`/warnings/${uid}/${idx}`, 'DELETE');
    toast('Warning deleted.', 'success');
    renderWarnings();
  } catch (err) { toast(err.message, 'error'); }
};
window.clearWarns = async function(uid) {
  if (!confirm('Clear all warnings for this user?')) return;
  try {
    await api(`/warnings/${uid}`, 'DELETE');
    toast('Warnings cleared.', 'success');
    renderWarnings();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Invites ───────────────────────────────────────────────────────────────── */
async function renderInvites() {
  const el = document.getElementById('c-invites');
  el.innerHTML = loading();
  try {
    const [cfg, data] = await Promise.all([api('/config'), api('/invites')]);
    S.config = cfg;

    const sorted = Object.entries(data)
      .sort(([, a], [, b]) => b.count - a.count);

    const rows = await Promise.all(sorted.map(async ([uid, d], i) => {
      const u  = await fetchUser(uid);
      const av = u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/0.png`;
      return `<tr>
        <td><span class="badge badge-gray">#${i + 1}</span></td>
        <td style="display:flex;align-items:center;gap:10px">
          <img src="${av}" style="width:28px;height:28px;border-radius:50%">
          <span>${u.username ?? uid}</span>
        </td>
        <td><span class="badge badge-blue">${d.count} invite${d.count !== 1 ? 's' : ''}</span></td>
        <td class="text-muted" style="font-size:.82rem">${d.invitedUsers?.length ?? 0} tracked</td>
        <td><button class="btn btn-danger btn-sm" onclick="resetInvites('${uid}')">Reset</button></td>
      </tr>`;
    }));

    el.innerHTML = `
      <div class="card">
        <div class="card-title">Invite Log Channel</div>
        <div class="card-desc">When a new member joins, an embed is posted here showing who invited them, which invite link was used, and how many invites the inviter has.</div>
        <div class="field mt8">
          <label class="field-label">Log Channel</label>
          <select id="inv-ch">${chOpts([0], cfg.inviteLogChannel)}</select>
          <div class="field-hint">Leave as None to disable invite logging.</div>
        </div>
        <div class="save-row mt16">
          <button class="btn btn-primary" onclick="saveInviteChannel()">Save</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Invite Leaderboard</div>
        <div class="card-desc">Total successful invites per member, tracked since the bot joined.</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>#</th><th>User</th><th>Invites</th><th>Unique joins</th><th>Action</th></tr></thead>
            <tbody>${rows.join('') || '<tr><td colspan="5" class="no-data">No invite data yet — the bot will start tracking from the next join.</td></tr>'}</tbody>
          </table>
        </div>
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed to load: ${err.message}</p>`;
  }
}

window.saveInviteChannel = async function() {
  try {
    await api('/config', 'PATCH', {
      inviteLogChannel: document.getElementById('inv-ch').value || null,
    });
    S.config = await api('/config');
    toast('Invite log channel saved.', 'success');
  } catch (err) { toast(err.message, 'error'); }
};

window.resetInvites = async function(uid) {
  if (!confirm('Reset invite count for this user?')) return;
  try {
    await api(`/invites/${uid}`, 'DELETE');
    toast('Invite count reset.', 'success');
    renderInvites();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Dashboard Access ──────────────────────────────────────────────────────── */
async function renderAccess() {
  const el = document.getElementById('c-access');
  el.innerHTML = loading();
  if (!S.isAdmin) {
    el.innerHTML = `<div class="card"><p class="no-data">Only server administrators can manage dashboard access.</p></div>`;
    return;
  }
  try {
    const users = await api('/dashboardusers');
    const rows  = users.map(u => {
      const av = u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/0.png`;
      return `<tr>
        <td style="display:flex;align-items:center;gap:10px">
          <img src="${av}" style="width:28px;height:28px;border-radius:50%">
          <span>${u.username}</span>
        </td>
        <td><code>${u.id}</code></td>
        <td><button class="btn btn-danger btn-sm" onclick="removeDashboardUser('${u.id}')">Revoke</button></td>
      </tr>`;
    });

    el.innerHTML = `
      <div class="card">
        <div class="card-title">Users with access</div>
        <div class="card-desc">These people can log in to the dashboard and change bot settings for this server.</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>User</th><th>Discord ID</th><th>Action</th></tr></thead>
            <tbody>${rows.join('') || '<tr><td colspan="3" class="no-data">No extra users granted yet.</td></tr>'}</tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <div class="card-title">Grant access</div>
        <div class="card-desc">
          Paste a Discord <strong>User ID</strong> below. To find one: open Discord → Settings → Advanced → turn on <strong>Developer Mode</strong>, then right-click any user → <strong>Copy User ID</strong>.
        </div>
        <div class="form-row mt8" style="align-items:flex-end">
          <div class="field" style="flex:1">
            <label class="field-label">Discord User ID</label>
            <input type="text" id="au-id" placeholder="e.g. 123456789012345678"
              oninput="document.getElementById('au-add-btn').disabled=true;document.getElementById('au-preview').style.display='none'">
          </div>
          <button class="btn btn-primary" onclick="lookupDashUser()">Look up</button>
        </div>
        <div id="au-preview" style="display:none;align-items:center;gap:12px;margin-top:12px;padding:10px 14px;background:var(--bg-input, #1e1f22);border:1px solid var(--border);border-radius:8px">
          <img id="au-avatar" src="" style="width:40px;height:40px;border-radius:50%">
          <div>
            <div id="au-name" style="font-weight:600"></div>
            <div id="au-uid"  style="font-size:.78rem;color:var(--text-muted)"></div>
          </div>
        </div>
        <div class="save-row mt16">
          <button class="btn btn-success" id="au-add-btn" onclick="addDashboardUser()" disabled>Grant Access</button>
        </div>
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed to load: ${err.message}</p>`;
  }
}

window.lookupDashUser = async function() {
  const id = document.getElementById('au-id').value.trim();
  if (!id) return toast('Paste a User ID first.', 'error');
  try {
    const u  = await fetchUser(id);
    const av = u.avatar
      ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
      : `https://cdn.discordapp.com/embed/avatars/0.png`;
    document.getElementById('au-avatar').src    = av;
    document.getElementById('au-name').textContent = u.username ?? id;
    document.getElementById('au-uid').textContent  = u.id ?? id;
    document.getElementById('au-preview').style.display = 'flex';
    document.getElementById('au-add-btn').disabled = false;
  } catch {
    toast('User not found — double-check the ID.', 'error');
  }
};

window.addDashboardUser = async function() {
  const id = document.getElementById('au-id').value.trim();
  if (!id) return toast('No user selected.', 'error');
  try {
    await api('/dashboardusers', 'POST', { userId: id });
    toast('Access granted.', 'success');
    renderAccess();
  } catch (err) { toast(err.message, 'error'); }
};

window.removeDashboardUser = async function(id) {
  if (!confirm('Revoke this user\'s dashboard access?')) return;
  try {
    await api(`/dashboardusers/${id}`, 'DELETE');
    toast('Access revoked.', 'success');
    renderAccess();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Mod History ───────────────────────────────────────────────────────────── */
async function renderHistory() {
  const el = document.getElementById('c-history');
  el.innerHTML = `
    <div class="card">
      <div class="card-title">Look Up User History</div>
      <div class="card-desc">Enter a Discord User ID to view their full moderation history for this server.</div>
      <div class="form-row mt8" style="align-items:flex-end">
        <div class="field" style="flex:1">
          <label class="field-label">Discord User ID</label>
          <input type="text" id="hist-uid" placeholder="123456789012345678">
        </div>
        <button class="btn btn-primary" onclick="loadHistory()">View History</button>
      </div>
    </div>
    <div id="hist-result"></div>`;
}

window.loadHistory = async function() {
  const uid = document.getElementById('hist-uid').value.trim();
  if (!uid || !/^\d{17,20}$/.test(uid)) return toast('Enter a valid Discord User ID.', 'error');
  const el = document.getElementById('hist-result');
  el.innerHTML = loading();
  try {
    const [history, u] = await Promise.all([
      api(`/history/${uid}`),
      fetchUser(uid),
    ]);

    if (!history.length) {
      el.innerHTML = `<div class="card"><p class="no-data">✅ No moderation actions on record for <strong>${u.username ?? uid}</strong>.</p></div>`;
      return;
    }

    const rows = history.slice().reverse().map((e, i) => {
      const ts  = new Date(e.timestamp).toLocaleString();
      const idx = history.length - 1 - i;
      return `<tr>
        <td><span class="badge badge-gray">#${idx + 1}</span></td>
        <td><span class="badge badge-${actionBadgeColor(e.action)}">${e.action}</span></td>
        <td style="max-width:280px;word-break:break-word">${e.reason}</td>
        <td>${e.moderator}</td>
        <td class="text-muted" style="font-size:.78rem">${ts}</td>
      </tr>`;
    });

    const av = u.avatar
      ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
      : `https://cdn.discordapp.com/embed/avatars/0.png`;

    el.innerHTML = `
      <div class="card">
        <div class="flex-between">
          <div style="display:flex;align-items:center;gap:12px">
            <img src="${av}" style="width:44px;height:44px;border-radius:50%">
            <div>
              <div class="card-title" style="margin:0">${u.username ?? uid}</div>
              <div class="card-desc" style="margin:0">ID: ${uid} · ${history.length} action(s) on record</div>
            </div>
          </div>
          ${S.isAdmin ? `<button class="btn btn-danger btn-sm" onclick="clearHistory('${uid}')">Clear All</button>` : ''}
        </div>
        <div class="table-wrap mt12">
          <table>
            <thead><tr><th>#</th><th>Action</th><th>Reason</th><th>By</th><th>Date</th></tr></thead>
            <tbody>${rows.join('')}</tbody>
          </table>
        </div>
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed: ${err.message}</p>`;
  }
};

function actionBadgeColor(action) {
  if (/ban|hammer/i.test(action))  return 'red-strong';
  if (/jail|exile/i.test(action))  return 'yellow';
  if (/kick|strike/i.test(action)) return 'yellow';
  if (/free|return/i.test(action)) return 'green';
  return 'blue';
}

window.clearHistory = async function(uid) {
  if (!confirm('Permanently delete all history for this user?')) return;
  try {
    await api(`/history/${uid}`, 'DELETE');
    toast('History cleared.', 'success');
    document.getElementById('hist-result').innerHTML = '';
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Loyalty ───────────────────────────────────────────────────────────────── */
async function renderLoyalty() {
  const el = document.getElementById('c-loyalty');
  el.innerHTML = loading();
  try {
    const [loyaltyData, rejoinData] = await Promise.all([
      api('/loyalty'),
      api('/rejoinlog'),
    ]);

    const entries = Object.entries(loyaltyData);
    const profileCards = await Promise.all(entries.map(async ([uid, p]) => {
      const u  = await fetchUser(uid);
      const av = u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/0.png`;
      const rejoin  = rejoinData[uid] ?? { count: 0 };
      const trusted = p.trusted;
      return `
        <div class="card" style="border-color:${trusted ? '#3ba55c44' : 'var(--border)'}">
          <div class="flex-between">
            <div style="display:flex;align-items:center;gap:12px">
              <img src="${av}" style="width:40px;height:40px;border-radius:50%">
              <div>
                <div class="card-title" style="margin:0">${u.username ?? uid}
                  ${trusted ? `<span class="badge badge-green">✅ Trusted</span>` : ''}
                </div>
                <div class="card-desc" style="margin:0">${p.vouches?.length ?? 0} vouch(es) · ${rejoin.count} rejoin(s)</div>
              </div>
            </div>
            <div style="display:flex;gap:8px">
              ${trusted
                ? `<button class="btn btn-danger btn-sm" onclick="setTrust('${uid}',false)">Untrust</button>`
                : `<button class="btn btn-success btn-sm" onclick="setTrust('${uid}',true)">Mark Trusted</button>`
              }
            </div>
          </div>
          ${p.notes ? `<div class="card-desc mt8">📝 ${p.notes}</div>` : ''}
        </div>`;
    }));

    // Rejoin alerts — show members with 3+ rejoins
    const rejoinAlerts = Object.entries(rejoinData)
      .filter(([, r]) => r.count >= 3)
      .sort(([, a], [, b]) => b.count - a.count);

    const alertRows = await Promise.all(rejoinAlerts.map(async ([uid, r]) => {
      const u = await fetchUser(uid);
      return `<tr>
        <td>${u.username ?? uid}</td>
        <td><span class="badge badge-yellow">${r.count} rejoins</span></td>
        <td class="text-muted" style="font-size:.78rem">${r.lastLeft ? new Date(r.lastLeft).toLocaleDateString() : '—'}</td>
      </tr>`;
    }));

    el.innerHTML = `
      <div class="card">
        <div class="card-title">⚠️ Rejoin Alerts</div>
        <div class="card-desc">Members who have left and rejoined 3+ times. May indicate problematic behaviour.</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>User</th><th>Rejoins</th><th>Last Left</th></tr></thead>
            <tbody>${alertRows.join('') || '<tr><td colspan="3" class="no-data">No repeat rejoins detected.</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Loyalty Profiles (${entries.length})</div>
        <div class="card-desc">Members who have been marked trusted, vouched for, or have loyalty data.</div>
        <div id="loyalty-cards" class="mt8">
          ${profileCards.length ? profileCards.join('') : '<p class="no-data">No loyalty data yet. Use <code>!hextrust</code> or <code>!hexreinforce</code> in Discord.</p>'}
        </div>
      </div>

      <div class="card">
        <div class="card-title">Commands Reference</div>
        <div class="card-desc">Use these commands in Discord to manage member loyalty.</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>Command</th><th>Description</th></tr></thead>
            <tbody>
              <tr><td><code>!hextrust @user [note]</code></td><td>Mark a member as trusted</td></tr>
              <tr><td><code>!hexuntrust @user</code></td><td>Remove trusted status</td></tr>
              <tr><td><code>!hexloyal @user</code></td><td>View loyalty profile</td></tr>
              <tr><td><code>!hexreinforce @user [note]</code></td><td>Vouch for a member</td></tr>
              <tr><td><code>!hexloyalboard</code></td><td>Loyalty leaderboard</td></tr>
              <tr><td><code>!hexrejoinlog @user</code></td><td>View rejoin history</td></tr>
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed: ${err.message}</p>`;
  }
}

window.setTrust = async function(uid, trusted) {
  try {
    await api(`/loyalty/${uid}`, 'PATCH', { trusted });
    toast(trusted ? 'Marked as trusted.' : 'Trust removed.', 'success');
    renderLoyalty();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Secret Ops ────────────────────────────────────────────────────────────── */
async function renderSecretOps() {
  const el = document.getElementById('c-secretops');
  el.innerHTML = loading();
  try {
    const ops = await api('/secretops');

    const byStatus = { active: [], completed: [], cancelled: [] };
    for (const op of ops) { (byStatus[op.status] ?? byStatus.cancelled).push(op); }

    const renderOpCard = (op) => {
      const statusColor = { active: '#3ba55c', completed: '#7289da', cancelled: '#ed4245' }[op.status] ?? '#aaa';
      const statusEmoji = { active: '🟢', completed: '✅', cancelled: '❌' }[op.status] ?? '⬜';
      return `
        <div class="card" style="border-left:3px solid ${statusColor}">
          <div class="flex-between">
            <div>
              <div class="card-title" style="margin:0">${statusEmoji} #${op.id} — ${op.title}</div>
              <div class="card-desc" style="margin:0;margin-top:4px">${op.description || 'No description.'}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-shrink:0">
              ${op.reward ? `<span class="badge badge-blue">💎 ${op.reward} credits</span>` : ''}
              ${op.status === 'active' ? `
                <button class="btn btn-success btn-sm" onclick="completeOp(${op.id})">Complete</button>
                <button class="btn btn-danger btn-sm" onclick="cancelOp(${op.id})">Cancel</button>
              ` : ''}
              <button class="btn btn-sm" onclick="deleteOp(${op.id})" style="opacity:.6">🗑</button>
            </div>
          </div>
          ${op.assignedTo?.length ? `<div class="card-desc mt4">👥 Assigned: ${op.assignedTo.map(id => `<@${id}>`).join(', ')}</div>` : ''}
        </div>`;
    };

    el.innerHTML = `
      <div class="card">
        <div class="card-title">Create New Op</div>
        <div class="form-grid mt8">
          <div class="field">
            <label class="field-label">Mission Title</label>
            <input type="text" id="op-title" placeholder="e.g. Recon: Enemy Base">
          </div>
          <div class="field">
            <label class="field-label">Credit Reward</label>
            <input type="number" id="op-reward" min="0" placeholder="0 = no reward" value="0">
          </div>
        </div>
        <div class="field mt8">
          <label class="field-label">Mission Description / Briefing</label>
          <textarea id="op-desc" rows="3" placeholder="Describe the operation, objectives, and any special instructions…"></textarea>
        </div>
        <div class="save-row mt16">
          <button class="btn btn-success" onclick="createOp()">🕵️ Launch Op</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title">🟢 Active Ops (${byStatus.active.length})</div>
        ${byStatus.active.length
          ? byStatus.active.map(renderOpCard).join('')
          : '<p class="no-data">No active ops. Create one above.</p>'}
      </div>

      ${byStatus.completed.length ? `
      <div class="card">
        <div class="card-title">✅ Completed Ops (${byStatus.completed.length})</div>
        ${byStatus.completed.slice(-5).map(renderOpCard).join('')}
      </div>` : ''}

      ${byStatus.cancelled.length ? `
      <div class="card">
        <div class="card-title" style="opacity:.7">❌ Cancelled Ops (${byStatus.cancelled.length})</div>
        ${byStatus.cancelled.slice(-3).map(renderOpCard).join('')}
      </div>` : ''}

      <div class="card">
        <div class="card-title">Commands Reference</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>Command</th><th>Description</th></tr></thead>
            <tbody>
              <tr><td><code>!hexop &lt;title&gt; | &lt;desc&gt; reward:500</code></td><td>Create an op (staff)</td></tr>
              <tr><td><code>!hexopassign &lt;id&gt; @user</code></td><td>Assign agent (staff)</td></tr>
              <tr><td><code>!hexopcomplete &lt;id&gt;</code></td><td>Mark complete + award credits</td></tr>
              <tr><td><code>!hexopcancel &lt;id&gt; [reason]</code></td><td>Cancel an op</td></tr>
              <tr><td><code>!hexops</code></td><td>View mission board</td></tr>
              <tr><td><code>!myops</code></td><td>See your assigned ops</td></tr>
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed: ${err.message}</p>`;
  }
}

window.createOp = async function() {
  const title  = document.getElementById('op-title').value.trim();
  const desc   = document.getElementById('op-desc').value.trim();
  const reward = parseInt(document.getElementById('op-reward').value) || 0;
  if (!title) return toast('Enter a mission title.', 'error');
  try {
    await api('/secretops', 'POST', { title, description: desc, reward });
    toast(`Op "${title}" launched!`, 'success');
    renderSecretOps();
  } catch (err) { toast(err.message, 'error'); }
};

window.completeOp = async function(opId) {
  if (!confirm(`Mark Op #${opId} as completed? Credits will be awarded.`)) return;
  try {
    await api(`/secretops/${opId}`, 'PATCH', { status: 'completed' });
    toast('Op marked as completed.', 'success');
    renderSecretOps();
  } catch (err) { toast(err.message, 'error'); }
};

window.cancelOp = async function(opId) {
  if (!confirm(`Cancel Op #${opId}?`)) return;
  try {
    await api(`/secretops/${opId}`, 'PATCH', { status: 'cancelled' });
    toast('Op cancelled.', 'success');
    renderSecretOps();
  } catch (err) { toast(err.message, 'error'); }
};

window.deleteOp = async function(opId) {
  if (!confirm(`Permanently delete Op #${opId}?`)) return;
  try {
    await api(`/secretops/${opId}`, 'DELETE');
    toast('Op deleted.', 'success');
    renderSecretOps();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Economy (Hex Credits + Shop) ──────────────────────────────────────────── */
async function renderEconomy() {
  const el = document.getElementById('c-economy');
  el.innerHTML = loading();
  try {
    const [credits, shop] = await Promise.all([
      api('/hexcredits'),
      api('/hexshop'),
    ]);

    const sorted = Object.entries(credits)
      .map(([id, bal]) => ({ id, bal: bal ?? 0 }))
      .sort((a, b) => b.bal - a.bal);

    const medals = ['🥇', '🥈', '🥉'];
    const creditRows = await Promise.all(sorted.slice(0, 20).map(async (e, i) => {
      const u  = await fetchUser(e.id);
      const av = u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png`
        : `https://cdn.discordapp.com/embed/avatars/0.png`;
      return `<tr>
        <td>${medals[i] ?? `<span class="badge badge-gray">#${i + 1}</span>`}</td>
        <td style="display:flex;align-items:center;gap:8px">
          <img src="${av}" style="width:26px;height:26px;border-radius:50%">
          ${u.username ?? e.id}
        </td>
        <td><strong>⬡ ${e.bal.toLocaleString()}</strong></td>
        ${S.isAdmin ? `
          <td style="display:flex;gap:4px">
            <button class="btn btn-success btn-sm" onclick="adjustCredits('${e.id}','${u.username ?? e.id}')">Adjust</button>
            <button class="btn btn-danger btn-sm" onclick="resetCredits('${e.id}')">Reset</button>
          </td>` : '<td>—</td>'}
      </tr>`;
    }));

    const shopRows = shop.map(item => `
      <tr>
        <td style="color:var(--accent);font-weight:700;white-space:nowrap">#${item.id}</td>
        <td>${item.emoji ?? '🔹'} <strong>${item.name}</strong></td>
        <td>⬡ ${item.price.toLocaleString()}</td>
        <td style="max-width:200px;font-size:.82rem">${item.description}</td>
        <td>${item.roleId ? `<code>@role:${item.roleId}</code>` : '—'}</td>
        ${S.isAdmin ? `<td style="display:flex;gap:6px">
          <button class="btn btn-secondary btn-sm" onclick='openShopEditModal(${JSON.stringify(item)})'>Edit</button>
          <button class="btn btn-danger btn-sm" onclick="deleteShopItem(${item.id})">Delete</button>
        </td>` : '<td>—</td>'}
      </tr>`);

    el.innerHTML = `
      <div class="card">
        <div class="card-title">💎 Hex Credits Leaderboard</div>
        <div class="card-desc">
          Members earn credits automatically: <strong>1 credit/message</strong> and <strong>1 credit/minute in voice</strong>.
          Staff can also grant credits with <code>!hexgive</code> or award them through Secret Ops.
        </div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>#</th><th>User</th><th>Balance</th><th>Action</th></tr></thead>
            <tbody>${creditRows.join('') || '<tr><td colspan="4" class="no-data">No credits data yet.</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-title">🛒 Hex Shop</div>
        <div class="card-desc">Items members can buy with their Hex Credits using <code>!hexbuy &lt;id&gt;</code>.</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>#</th><th>Item</th><th>Price</th><th>Description</th><th>Role Grant</th><th>Action</th></tr></thead>
            <tbody>${shopRows.join('') || '<tr><td colspan="6" class="no-data">No shop items yet.</td></tr>'}</tbody>
          </table>
        </div>

        ${S.isAdmin ? `
        <hr class="divider">
        <div class="card-title">Add Shop Item</div>
        <div class="form-grid mt8">
          <div class="field">
            <label class="field-label">Item Name</label>
            <input type="text" id="sh-name" placeholder="e.g. VIP Access">
          </div>
          <div class="field">
            <label class="field-label">Price (credits)</label>
            <input type="number" id="sh-price" min="0" placeholder="500">
          </div>
          <div class="field">
            <label class="field-label">Item ID (optional — leave blank to auto-assign)</label>
            <input type="number" id="sh-id" min="1" placeholder="e.g. 1">
          </div>
          <div class="field">
            <label class="field-label">Role to Grant (optional)</label>
            <select id="sh-role"><option value="">None (no role)</option>${roleOpts()}</select>
          </div>
          <div class="field">
            <label class="field-label">Duration (minutes, 0=permanent)</label>
            <input type="number" id="sh-duration" min="0" placeholder="0">
          </div>
        </div>
        <div class="field mt8">
          <label class="field-label">Description</label>
          <input type="text" id="sh-desc" placeholder="What does this item do?">
        </div>
        <div class="save-row mt16">
          <button class="btn btn-success" onclick="addShopItem()">Add to Shop</button>
        </div>` : ''}
      </div>

      <div class="card">
        <div class="card-title">Commands Reference</div>
        <div class="table-wrap mt8">
          <table>
            <thead><tr><th>Command</th><th>Description</th></tr></thead>
            <tbody>
              <tr><td><code>!hexbal [@user]</code></td><td>Check your/someone's balance</td></tr>
              <tr><td><code>!hextop</code></td><td>Credits leaderboard</td></tr>
              <tr><td><code>!hexpay @user &lt;amount&gt;</code></td><td>Transfer credits to another member</td></tr>
              <tr><td><code>!hexshop</code></td><td>Browse the shop</td></tr>
              <tr><td><code>!hexbuy &lt;id&gt;</code></td><td>Purchase a shop item</td></tr>
              <tr><td><code>!hexgive @user &lt;amount&gt;</code></td><td>Staff: give credits</td></tr>
              <tr><td><code>!hextake @user &lt;amount&gt;</code></td><td>Staff: remove credits</td></tr>
              <tr><td><code>!hexadditem name | desc | price [role:@role]</code></td><td>Staff: add shop item</td></tr>
            </tbody>
          </table>
        </div>
      </div>`;
  } catch (err) {
    el.innerHTML = `<p class="no-data">Failed: ${err.message}</p>`;
  }
}

window.adjustCredits = async function(uid, username) {
  const amount = parseInt(prompt(`Adjust credits for ${username}.\nEnter a positive number to add, negative to subtract:`));
  if (!Number.isFinite(amount) || amount === 0) return toast('Invalid amount.', 'error');
  try {
    await api(`/hexcredits/${uid}`, 'PATCH', { amount });
    toast(`Credits ${amount > 0 ? 'added' : 'deducted'} for ${username}.`, 'success');
    renderEconomy();
  } catch (err) { toast(err.message, 'error'); }
};

window.resetCredits = async function(uid) {
  if (!confirm('Reset this user\'s credits to 0?')) return;
  try {
    await api(`/hexcredits/${uid}`, 'DELETE');
    toast('Credits reset.', 'success');
    renderEconomy();
  } catch (err) { toast(err.message, 'error'); }
};

window.addShopItem = async function() {
  const name     = document.getElementById('sh-name').value.trim();
  const price    = parseInt(document.getElementById('sh-price').value) || 0;
  const desc     = document.getElementById('sh-desc').value.trim();
  const idRaw    = parseInt(document.getElementById('sh-id').value);
  const roleId   = document.getElementById('sh-role').value || null;
  const duration = parseInt(document.getElementById('sh-duration').value) || null;
  if (!name) return toast('Enter an item name.', 'error');
  const payload = { name, description: desc, price, roleId, duration };
  if (!isNaN(idRaw) && idRaw > 0) payload.id = idRaw;
  try {
    await api('/hexshop', 'POST', payload);
    toast(`"${name}" added to shop!`, 'success');
    renderEconomy();
  } catch (err) { toast(err.message, 'error'); }
};

window.deleteShopItem = async function(itemId) {
  if (!confirm(`Delete shop item #${itemId}?`)) return;
  try {
    await api(`/hexshop/${itemId}`, 'DELETE');
    toast('Item removed from shop.', 'success');
    renderEconomy();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Shop Edit Modal ────────────────────────────────────────────────────────── */

function ensureShopModal() {
  if (document.getElementById('shop-edit-overlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'shop-edit-overlay';
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-title">
        <span>✏️ Edit Shop Item</span>
        <button class="modal-close" onclick="closeShopEditModal()">✕</button>
      </div>
      <input type="hidden" id="edit-sh-id">
      <div class="form-grid">
        <div class="field">
          <label class="field-label">Item Name</label>
          <input type="text" id="edit-sh-name" placeholder="e.g. VIP Access">
        </div>
        <div class="field">
          <label class="field-label">Price (credits)</label>
          <input type="number" id="edit-sh-price" min="0" placeholder="500">
        </div>
        <div class="field">
          <label class="field-label">Emoji</label>
          <input type="text" id="edit-sh-emoji" placeholder="🔹">
        </div>
        <div class="field">
          <label class="field-label">Duration (minutes, 0 = permanent)</label>
          <input type="number" id="edit-sh-duration" min="0" placeholder="0">
        </div>
      </div>
      <div class="field mt8">
        <label class="field-label">Description</label>
        <input type="text" id="edit-sh-desc" placeholder="What does this item do?">
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" onclick="closeShopEditModal()">Cancel</button>
        <button class="btn btn-primary" onclick="saveShopEdit()">Save Changes</button>
      </div>
    </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay) closeShopEditModal(); });
  document.body.appendChild(overlay);
}

window.openShopEditModal = function(item) {
  ensureShopModal();
  document.getElementById('edit-sh-id').value       = item.id;
  document.getElementById('edit-sh-name').value     = item.name ?? '';
  document.getElementById('edit-sh-price').value    = item.price ?? 0;
  document.getElementById('edit-sh-emoji').value    = item.emoji ?? '';
  document.getElementById('edit-sh-desc').value     = item.description ?? '';
  document.getElementById('edit-sh-duration').value = item.duration ?? 0;
  requestAnimationFrame(() => document.getElementById('shop-edit-overlay').classList.add('open'));
};

window.closeShopEditModal = function() {
  const overlay = document.getElementById('shop-edit-overlay');
  if (overlay) overlay.classList.remove('open');
};

window.saveShopEdit = async function() {
  const id       = parseInt(document.getElementById('edit-sh-id').value);
  const name     = document.getElementById('edit-sh-name').value.trim();
  const price    = parseInt(document.getElementById('edit-sh-price').value) || 0;
  const desc     = document.getElementById('edit-sh-desc').value.trim();
  const emoji    = document.getElementById('edit-sh-emoji').value.trim() || null;
  const duration = parseInt(document.getElementById('edit-sh-duration').value) || null;
  if (!name) return toast('Item name cannot be empty.', 'error');
  try {
    await api(`/hexshop/${id}`, 'PATCH', { name, description: desc, price, emoji, duration });
    toast(`Item #${id} updated!`, 'success');
    closeShopEditModal();
    renderEconomy();
  } catch (err) { toast(err.message, 'error'); }
};

/* ── Shared ─────────────────────────────────────────────────────────────────── */
function loading() {
  return `<div class="no-data"><div class="spinner" style="margin:0 auto 12px"></div>Loading…</div>`;
}

/* ── Init ──────────────────────────────────────────────────────────────────── */
async function init() {
  try {
    const { user, guilds } = await fetch('/auth/me').then(r => {
      if (!r.ok) throw new Error('unauth');
      return r.json();
    });
    S.user   = user;
    S.guilds = guilds;

    const avatarUrl = user.avatar
      ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`
      : `https://cdn.discordapp.com/embed/avatars/${(user.discriminator ?? 0) % 5}.png`;
    document.getElementById('user-avatar').src = avatarUrl;
    document.getElementById('user-tag').textContent = user.username;

    const sel = document.getElementById('guild-select');
    guilds.forEach(g => {
      const opt = document.createElement('option');
      opt.value = g.id; opt.textContent = g.name;
      sel.appendChild(opt);
    });
    if (guilds.length === 1) {
      sel.value = guilds[0].id;
      await selectGuild(guilds[0].id);
    }

    document.getElementById('loading-screen').style.display = 'none';
    document.getElementById('app').style.display = '';
  } catch {
    location.href = '/';
  }
}

init();
