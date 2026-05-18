require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const express = require('express');
const axios   = require('axios');
const router  = express.Router();
const dm      = require('../../utils/dataManager');

const DISCORD_API = 'https://discord.com/api/v10';
const bh = () => ({ Authorization: `Bot ${process.env.DISCORD_TOKEN}` });

// ─── middleware ────────────────────────────────────────────────────────────────

function requireAuth(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: 'Unauthenticated' });
  next();
}

function requireAdmin(req, res, next) {
  const guild = req.session.guilds?.find(g => g.id === req.guildId);
  if (!guild?.isAdmin) return res.status(403).json({ error: 'Administrator permission required' });
  next();
}

function resolveGuild(req, res, next) {
  const guildId = req.query.guildId ?? req.body?.guildId ?? req.params?.guildId;
  if (!guildId) return res.status(400).json({ error: 'guildId required' });
  if (!req.session.guilds?.some(g => g.id === guildId))
    return res.status(403).json({ error: 'Forbidden' });
  req.guildId = guildId;
  next();
}

const auth = [requireAuth, resolveGuild];

// ─── guild data ───────────────────────────────────────────────────────────────

router.get('/guild', requireAuth, resolveGuild, async (req, res) => {
  try {
    const [gRes, chRes, rolesRes] = await Promise.all([
      axios.get(`${DISCORD_API}/guilds/${req.guildId}?with_counts=true`, { headers: bh() }),
      axios.get(`${DISCORD_API}/guilds/${req.guildId}/channels`,         { headers: bh() }),
      axios.get(`${DISCORD_API}/guilds/${req.guildId}/roles`,            { headers: bh() }),
    ]);
    res.json({ guild: gRes.data, channels: chRes.data, roles: rolesRes.data });
  } catch (err) {
    res.status(500).json({ error: err.response?.data?.message ?? err.message });
  }
});

// fetch any user's public info (for resolving IDs to tags in the UI)
router.get('/user/:userId', requireAuth, async (req, res) => {
  try {
    const r = await axios.get(`${DISCORD_API}/users/${req.params.userId}`, { headers: bh() });
    res.json(r.data);
  } catch {
    res.json({ id: req.params.userId, username: req.params.userId, discriminator: '0' });
  }
});

// ─── config ───────────────────────────────────────────────────────────────────

router.get('/config', ...auth, (req, res) => {
  res.json(dm.read('guildConfig.json')[req.guildId] ?? {});
});

router.patch('/config', ...auth, (req, res) => {
  const ALLOWED = [
    'modLogChannel', 'mutedRole', 'levelUpChannel',
    'ticketCategory', 'staffRole', 'ticketNotifyChannel', 'xpPerMessage', 'xpCooldown',
    'autoRole', 'panelTitle', 'panelDesc', 'panelButton', 'panelColor',
    'jailRole', 'exileRole', 'staffReviewChannel', 'appealInfo',
    'welcomeChannel', 'welcomeMessage', 'welcomeEmbed', 'welcomeEmbedColor', 'welcomeEmbedTitle',
    'inviteLogChannel',
  ];
  const config = dm.read('guildConfig.json');
  config[req.guildId] ??= {};
  for (const key of ALLOWED) {
    if (req.body[key] !== undefined) config[req.guildId][key] = req.body[key];
  }
  dm.write('guildConfig.json', config);
  res.json({ success: true, config: config[req.guildId] });
});

// ─── warnings ─────────────────────────────────────────────────────────────────

router.get('/warnings', ...auth, (req, res) => {
  res.json(dm.read('warnings.json')[req.guildId] ?? {});
});

router.delete('/warnings/:userId', ...auth, (req, res) => {
  const w = dm.read('warnings.json');
  if (w[req.guildId]) delete w[req.guildId][req.params.userId];
  dm.write('warnings.json', w);
  res.json({ success: true });
});

router.delete('/warnings/:userId/:index', ...auth, (req, res) => {
  const w    = dm.read('warnings.json');
  const list = w[req.guildId]?.[req.params.userId];
  const idx  = parseInt(req.params.index);
  if (list && idx >= 0 && idx < list.length) {
    list.splice(idx, 1);
    if (!list.length) delete w[req.guildId][req.params.userId];
    dm.write('warnings.json', w);
  }
  res.json({ success: true });
});

// ─── leveling ────────────────────────────────────────────────────────────────

router.get('/levels', ...auth, (req, res) => {
  res.json(dm.read('levels.json')[req.guildId] ?? {});
});

router.delete('/levels/:userId', ...auth, (req, res) => {
  const l = dm.read('levels.json');
  if (l[req.guildId]) delete l[req.guildId][req.params.userId];
  dm.write('levels.json', l);
  res.json({ success: true });
});

router.patch('/levelroles', ...auth, (req, res) => {
  const { levelRoles } = req.body;
  if (typeof levelRoles !== 'object') return res.status(400).json({ error: 'Invalid' });
  const config = dm.read('guildConfig.json');
  (config[req.guildId] ??= {}).levelRoles = levelRoles;
  dm.write('guildConfig.json', config);
  res.json({ success: true });
});

// ─── ticket panel (sends embed+button via Discord REST) ───────────────────────

router.post('/ticketpanel', ...auth, async (req, res) => {
  const { channelId, title, description, buttonLabel, color } = req.body;
  if (!channelId) return res.status(400).json({ error: 'channelId required' });

  const hexColor = (color || '#5865f2').replace('#', '');
  try {
    await axios.post(`${DISCORD_API}/channels/${channelId}/messages`, {
      embeds: [{
        title:       title       || '🎫 Support Tickets',
        description: description || 'Need help? Click the button below to open a private support ticket.\nOur staff team will assist you as soon as possible.',
        color:       parseInt(hexColor, 16),
        timestamp:   new Date().toISOString(),
      }],
      components: [{
        type: 1,
        components: [{
          type: 2, style: 1,
          label:     buttonLabel || 'Open Ticket',
          emoji:     { name: '🎫' },
          custom_id: 'hexcore:create_ticket',
        }],
      }],
    }, { headers: bh() });

    // Persist panel appearance to config so !ticketpanel bot command uses same settings
    const config = dm.read('guildConfig.json');
    config[req.guildId] ??= {};
    Object.assign(config[req.guildId], {
      panelTitle:  title       || null,
      panelDesc:   description || null,
      panelButton: buttonLabel || null,
      panelColor:  color       || null,
    });
    dm.write('guildConfig.json', config);

    res.json({ success: true });
  } catch (err) {
    const msg = err.response?.data?.message ?? err.message;
    res.status(500).json({ error: msg });
  }
});

// ─── tickets ─────────────────────────────────────────────────────────────────

router.get('/tickets', ...auth, (req, res) => {
  res.json(dm.read('tickets.json')[req.guildId] ?? {});
});

// ─── reaction roles ───────────────────────────────────────────────────────────

router.get('/reactionroles', ...auth, (req, res) => {
  res.json(dm.read('reactionRoles.json')[req.guildId] ?? {});
});

router.post('/reactionroles', ...auth, (req, res) => {
  const { messageId, channelId, emoji, roleId } = req.body;
  if (!messageId || !channelId || !emoji || !roleId)
    return res.status(400).json({ error: 'Missing fields' });
  const rr = dm.read('reactionRoles.json');
  rr[req.guildId] ??= {};
  rr[req.guildId][messageId] ??= { channelId, roles: {} };
  rr[req.guildId][messageId].roles[emoji] = roleId;
  dm.write('reactionRoles.json', rr);
  res.json({ success: true });
});

router.delete('/reactionroles', ...auth, (req, res) => {
  const { messageId, emoji } = req.body;
  const rr  = dm.read('reactionRoles.json');
  const msg = rr[req.guildId]?.[messageId];
  if (msg?.roles?.[emoji]) {
    delete msg.roles[emoji];
    if (!Object.keys(msg.roles).length) delete rr[req.guildId][messageId];
    dm.write('reactionRoles.json', rr);
  }
  res.json({ success: true });
});

// ─── custom commands ──────────────────────────────────────────────────────────

router.get('/customcommands', ...auth, (req, res) => {
  res.json(dm.read('customCommands.json')[req.guildId] ?? {});
});

router.post('/customcommands', ...auth, (req, res) => {
  const { name, response } = req.body;
  if (!name || !response) return res.status(400).json({ error: 'Missing name or response' });
  const c = dm.read('customCommands.json');
  (c[req.guildId] ??= {})[name.toLowerCase()] = response;
  dm.write('customCommands.json', c);
  res.json({ success: true });
});

router.delete('/customcommands/:name', ...auth, (req, res) => {
  const c = dm.read('customCommands.json');
  if (c[req.guildId]) delete c[req.guildId][req.params.name];
  dm.write('customCommands.json', c);
  res.json({ success: true });
});

// ─── invites ──────────────────────────────────────────────────────────────────

router.get('/invites', ...auth, (req, res) => {
  res.json(dm.read('invites.json')[req.guildId] ?? {});
});

router.delete('/invites/:userId', ...auth, requireAdmin, (req, res) => {
  const data = dm.read('invites.json');
  if (data[req.guildId]) delete data[req.guildId][req.params.userId];
  dm.write('invites.json', data);
  res.json({ success: true });
});

// ─── dashboard access ─────────────────────────────────────────────────────────

router.get('/dashboardusers', ...auth, async (req, res) => {
  const users = dm.read('guildConfig.json')[req.guildId]?.dashboardUsers ?? [];
  const resolved = await Promise.all(users.map(async id => {
    try {
      const r = await axios.get(`${DISCORD_API}/users/${id}`, { headers: bh() });
      return { id, username: r.data.username, avatar: r.data.avatar };
    } catch {
      return { id, username: id, avatar: null };
    }
  }));
  res.json(resolved);
});

router.post('/dashboardusers', ...auth, requireAdmin, async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId required' });
  const config = dm.read('guildConfig.json');
  config[req.guildId] ??= {};
  config[req.guildId].dashboardUsers ??= [];
  if (!config[req.guildId].dashboardUsers.includes(userId))
    config[req.guildId].dashboardUsers.push(userId);
  dm.write('guildConfig.json', config);
  res.json({ success: true });
});

router.delete('/dashboardusers/:userId', ...auth, requireAdmin, (req, res) => {
  const config = dm.read('guildConfig.json');
  if (config[req.guildId]?.dashboardUsers)
    config[req.guildId].dashboardUsers =
      config[req.guildId].dashboardUsers.filter(id => id !== req.params.userId);
  dm.write('guildConfig.json', config);
  res.json({ success: true });
});

module.exports = router;
