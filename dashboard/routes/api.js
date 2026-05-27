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
    'creditsPerMessage', 'creditsPerVoiceMinute',
    'trollRole', 'xpBoostRole',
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

// ─── mod history ─────────────────────────────────────────────────────────────

router.get('/history/:userId', ...auth, (req, res) => {
  const history = dm.read('userHistory.json')[req.guildId]?.[req.params.userId] ?? [];
  res.json(history);
});

router.delete('/history/:userId', ...auth, requireAdmin, (req, res) => {
  const data = dm.read('userHistory.json');
  if (data[req.guildId]) delete data[req.guildId][req.params.userId];
  dm.write('userHistory.json', data);
  res.json({ success: true });
});

// ─── loyalty ──────────────────────────────────────────────────────────────────

router.get('/loyalty', ...auth, (req, res) => {
  res.json(dm.read('loyalty.json')[req.guildId] ?? {});
});

router.patch('/loyalty/:userId', ...auth, (req, res) => {
  const { trusted, notes } = req.body;
  const data = dm.read('loyalty.json');
  data[req.guildId] ??= {};
  data[req.guildId][req.params.userId] ??= { trusted: false, vouches: [], addedAt: Date.now() };
  if (trusted !== undefined) data[req.guildId][req.params.userId].trusted = !!trusted;
  if (notes   !== undefined) data[req.guildId][req.params.userId].notes   = notes;
  dm.write('loyalty.json', data);
  res.json({ success: true });
});

router.get('/rejoinlog', ...auth, (req, res) => {
  res.json(dm.read('rejoinTracker.json')[req.guildId] ?? {});
});

// ─── secret ops ───────────────────────────────────────────────────────────────

router.get('/secretops', ...auth, (req, res) => {
  const data = dm.read('secretOps.json')[req.guildId] ?? { ops: [] };
  res.json(data.ops ?? []);
});

router.post('/secretops', ...auth, (req, res) => {
  const { title, description, reward } = req.body;
  if (!title) return res.status(400).json({ error: 'title required' });
  const data = dm.read('secretOps.json');
  data[req.guildId] ??= { ops: [], nextId: 1 };
  const opId = data[req.guildId].nextId++;
  data[req.guildId].ops.push({
    id: opId, title, description: description || '', reward: parseInt(reward) || 0,
    status: 'active', createdBy: 'Dashboard', createdById: null,
    assignedTo: [], createdAt: Date.now(), completedAt: null,
  });
  dm.write('secretOps.json', data);
  res.json({ success: true, id: opId });
});

router.patch('/secretops/:opId', ...auth, (req, res) => {
  const { status } = req.body;
  const data = dm.read('secretOps.json');
  const ops  = data[req.guildId]?.ops;
  if (!ops) return res.status(404).json({ error: 'No ops data' });
  const op = ops.find(o => o.id === parseInt(req.params.opId));
  if (!op) return res.status(404).json({ error: 'Op not found' });
  if (status) op.status = status;
  if (status === 'completed') op.completedAt = Date.now();
  dm.write('secretOps.json', data);
  res.json({ success: true });
});

router.delete('/secretops/:opId', ...auth, (req, res) => {
  const data = dm.read('secretOps.json');
  if (data[req.guildId]?.ops)
    data[req.guildId].ops = data[req.guildId].ops.filter(o => o.id !== parseInt(req.params.opId));
  dm.write('secretOps.json', data);
  res.json({ success: true });
});

// ─── hex credits / economy ────────────────────────────────────────────────────

router.get('/hexcredits', ...auth, (req, res) => {
  res.json(dm.read('hexCredits.json')[req.guildId] ?? {});
});

router.patch('/hexcredits/:userId', ...auth, requireAdmin, (req, res) => {
  const amount = parseInt(req.body.amount);
  if (!Number.isFinite(amount)) return res.status(400).json({ error: 'Invalid amount' });
  const data = dm.read('hexCredits.json');
  data[req.guildId] ??= {};
  data[req.guildId][req.params.userId] = Math.max(0, (data[req.guildId][req.params.userId] ?? 0) + amount);
  dm.write('hexCredits.json', data);
  res.json({ success: true, balance: data[req.guildId][req.params.userId] });
});

router.delete('/hexcredits/:userId', ...auth, requireAdmin, (req, res) => {
  const data = dm.read('hexCredits.json');
  if (data[req.guildId]) delete data[req.guildId][req.params.userId];
  dm.write('hexCredits.json', data);
  res.json({ success: true });
});

// ─── hex shop ─────────────────────────────────────────────────────────────────

router.get('/hexshop', ...auth, (req, res) => {
  const data = dm.read('hexShop.json')[req.guildId] ?? { items: [] };
  res.json(data.items ?? []);
});

router.post('/hexshop', ...auth, requireAdmin, (req, res) => {
  const { name, description, price, roleId, emoji, duration, id: requestedId } = req.body;
  if (!name || price === undefined) return res.status(400).json({ error: 'name and price required' });
  const data = dm.read('hexShop.json');
  data[req.guildId] ??= { items: [], nextId: 1 };
  data[req.guildId].items ??= [];

  let newId;
  if (requestedId) {
    const rid = parseInt(requestedId);
    if (data[req.guildId].items.some(i => i.id === rid))
      return res.status(400).json({ error: `Item ID #${rid} is already taken.` });
    newId = rid;
    if (rid >= data[req.guildId].nextId) data[req.guildId].nextId = rid + 1;
  } else {
    newId = data[req.guildId].nextId++;
  }

  data[req.guildId].items.push({
    id: newId, name, description: description || '', price: parseInt(price) || 0,
    roleId: roleId || null, emoji: emoji || null, duration: duration ? parseInt(duration) : null, stock: -1,
  });
  dm.write('hexShop.json', data);
  res.json({ success: true, id: newId });
});

router.patch('/hexshop/:itemId', ...auth, requireAdmin, (req, res) => {
  const data = dm.read('hexShop.json');
  const item = (data[req.guildId]?.items ?? []).find(i => i.id === parseInt(req.params.itemId));
  if (!item) return res.status(404).json({ error: 'Item not found.' });
  const { name, description, price, emoji, duration } = req.body;
  if (name       !== undefined) item.name        = name;
  if (description!== undefined) item.description = description;
  if (price      !== undefined) item.price       = parseInt(price) || 0;
  if (emoji      !== undefined) item.emoji       = emoji || null;
  if (duration   !== undefined) item.duration    = duration ? parseInt(duration) : null;
  dm.write('hexShop.json', data);
  res.json({ success: true });
});

router.delete('/hexshop/:itemId', ...auth, requireAdmin, (req, res) => {
  const data = dm.read('hexShop.json');
  if (data[req.guildId]?.items)
    data[req.guildId].items = data[req.guildId].items.filter(i => i.id !== parseInt(req.params.itemId));
  dm.write('hexShop.json', data);
  res.json({ success: true });
});

// ─── voice time ───────────────────────────────────────────────────────────────

router.get('/voicetime', ...auth, (req, res) => {
  const raw = dm.read('voiceTime.json')[req.guildId] ?? {};
  // Filter out session keys
  const clean = Object.fromEntries(Object.entries(raw).filter(([k]) => /^\d{17,20}$/.test(k)));
  res.json(clean);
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
