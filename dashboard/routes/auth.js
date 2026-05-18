const express = require('express');
const axios   = require('axios');
const router  = express.Router();
const dm      = require('../../utils/dataManager');

const DISCORD_API = 'https://discord.com/api/v10';
const OAUTH_BASE  = 'https://discord.com/api/oauth2/authorize';
const TOKEN_URL   = 'https://discord.com/api/oauth2/token';
const ADMIN_PERM  = BigInt(0x8);

function callbackUrl() {
  return process.env.CALLBACK_URL ||
    `http://localhost:${process.env.PORT || process.env.DASHBOARD_PORT || 3000}/auth/callback`;
}

router.get('/login', (req, res) => {
  const params = new URLSearchParams({
    client_id:     process.env.DISCORD_CLIENT_ID,
    redirect_uri:  callbackUrl(),
    response_type: 'code',
    scope:         'identify guilds',
  });
  res.redirect(`${OAUTH_BASE}?${params}`);
});

router.get('/callback', async (req, res) => {
  const { code } = req.query;
  if (!code) return res.redirect('/?error=missing_code');

  try {
    const tokenRes = await axios.post(TOKEN_URL, new URLSearchParams({
      client_id:     process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type:    'authorization_code',
      code,
      redirect_uri:  callbackUrl(),
    }), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });

    const { access_token } = tokenRes.data;
    const bh = { Authorization: `Bearer ${access_token}` };
    const bk = { Authorization: `Bot ${process.env.DISCORD_TOKEN}` };

    const [userRes, userGuildsRes, botGuildsRes] = await Promise.all([
      axios.get(`${DISCORD_API}/users/@me`,        { headers: bh }),
      axios.get(`${DISCORD_API}/users/@me/guilds`, { headers: bh }),
      axios.get(`${DISCORD_API}/users/@me/guilds`, { headers: bk }),
    ]);

    const botGuildIds = new Set(botGuildsRes.data.map(g => g.id));
    const config = dm.read('guildConfig.json');

    const adminGuilds = userGuildsRes.data
      .filter(g => botGuildIds.has(g.id) && (BigInt(g.permissions) & ADMIN_PERM) === ADMIN_PERM)
      .map(g => ({ ...g, isAdmin: true }));

    const adminGuildIds = new Set(adminGuilds.map(g => g.id));
    const grantedGuilds = userGuildsRes.data
      .filter(g =>
        botGuildIds.has(g.id) &&
        !adminGuildIds.has(g.id) &&
        config[g.id]?.dashboardUsers?.includes(userRes.data.id)
      )
      .map(g => ({ ...g, isAdmin: false }));

    req.session.user   = userRes.data;
    req.session.guilds = [...adminGuilds, ...grantedGuilds];
    res.redirect('/dashboard.html');
  } catch (err) {
    console.error('[Auth]', err.response?.data ?? err.message);
    res.redirect('/?error=auth_failed');
  }
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

router.get('/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Unauthenticated' });
  res.json({ user: req.session.user, guilds: req.session.guilds ?? [] });
});

module.exports = router;
