const { EmbedBuilder } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = ['clanstats', 'hexstats'];

// ─── !clanstats / !hexstats ───────────────────────────────────────────────────

async function handleClanstats(message, client) {
  const guild  = message.guild;
  const gId    = guild.id;

  // Fetch all members if not cached
  await guild.members.fetch().catch(() => {});

  const totalMembers   = guild.memberCount;
  const humanMembers   = guild.members.cache.filter(m => !m.user.bot).size;
  const botCount       = guild.members.cache.filter(m => m.user.bot).size;
  const onlineMembers  = guild.members.cache.filter(m =>
    m.presence?.status === 'online' || m.presence?.status === 'dnd' || m.presence?.status === 'idle'
  ).size;

  // ── XP leaders ────────────────────────────────────────────────────────────
  const levelData = dm.read('levels.json')[gId] ?? {};
  const xpSorted  = Object.entries(levelData)
    .map(([id, data]) => ({ id, xp: data.xp ?? 0, level: data.level ?? 0 }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 5);

  // ── Voice time leaders ────────────────────────────────────────────────────
  const voiceData  = dm.read('voiceTime.json')[gId] ?? {};
  const voiceSorted = Object.entries(voiceData)
    .map(([id, mins]) => ({ id, mins: mins ?? 0 }))
    .sort((a, b) => b.mins - a.mins)
    .slice(0, 5);

  // ── Recent recruits (members joined in last 7 days) ───────────────────────
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recentRecruits = guild.members.cache
    .filter(m => !m.user.bot && m.joinedTimestamp > sevenDaysAgo)
    .sort((a, b) => b.joinedTimestamp - a.joinedTimestamp)
    .first(5);

  // ── Invites leader ────────────────────────────────────────────────────────
  const inviteData = dm.read('invites.json')[gId] ?? {};
  const inviteSorted = Object.entries(inviteData)
    .map(([id, data]) => ({ id, count: data.count ?? 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  // ── Loyalty / trusted count ───────────────────────────────────────────────
  const loyaltyData   = dm.read('loyalty.json')[gId] ?? {};
  const trustedCount  = Object.values(loyaltyData).filter(p => p.trusted).length;
  const watchlistData = dm.read('watchlist.json')[gId] ?? {};
  const watchlistCount = Object.keys(watchlistData).length;

  // ── Credits top ───────────────────────────────────────────────────────────
  const creditsData = dm.read('hexCredits.json')[gId] ?? {};
  const creditsSorted = Object.entries(creditsData)
    .map(([id, bal]) => ({ id, bal: bal ?? 0 }))
    .sort((a, b) => b.bal - a.bal)
    .slice(0, 3);

  // ── Build embed ───────────────────────────────────────────────────────────
  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setTitle(`⬡ ${guild.name} — Clan Stats`)
    .setThumbnail(guild.iconURL() ?? null)
    .setTimestamp()
    .setFooter({ text: 'HexCore Clan Management' });

  embed.addFields(
    { name: '👥 Members',    value: `**${humanMembers}** humans + ${botCount} bots\n(${onlineMembers} online now)`, inline: true },
    { name: '🛡️ Trusted',   value: `${trustedCount} members`,                                                       inline: true },
    { name: '👁️ Watchlist', value: `${watchlistCount} flagged`,                                                      inline: true },
  );

  // XP Top 5
  if (xpSorted.length) {
    const xpLines = await Promise.all(xpSorted.map(async (e, i) => {
      const member = guild.members.cache.get(e.id);
      const name   = member?.displayName ?? e.id;
      return `**${i + 1}.** ${name} — Level ${e.level} (${e.xp.toLocaleString()} XP)`;
    }));
    embed.addFields({ name: '⭐ Top XP Grinders', value: xpLines.join('\n') || 'No data yet' });
  }

  // Voice Top 5
  if (voiceSorted.length) {
    const voiceLines = await Promise.all(voiceSorted.map(async (e, i) => {
      const member = guild.members.cache.get(e.id);
      const name   = member?.displayName ?? e.id;
      const hours  = Math.floor(e.mins / 60);
      const mins   = e.mins % 60;
      return `**${i + 1}.** ${name} — ${hours}h ${mins}m`;
    }));
    embed.addFields({ name: '🎙️ Top Voice Users', value: voiceLines.join('\n') || 'No data yet' });
  }

  // Invite leaders
  if (inviteSorted.length) {
    const inviteLines = await Promise.all(inviteSorted.map(async (e, i) => {
      const member = guild.members.cache.get(e.id);
      const name   = member?.displayName ?? e.id;
      return `**${i + 1}.** ${name} — ${e.count} invite(s)`;
    }));
    embed.addFields({ name: '📨 Top Inviters', value: inviteLines.join('\n') || 'No data yet' });
  }

  // Credits leaders
  if (creditsSorted.length) {
    const creditLines = await Promise.all(creditsSorted.map(async (e, i) => {
      const member = guild.members.cache.get(e.id);
      const name   = member?.displayName ?? e.id;
      return `**${i + 1}.** ${name} — ⬡ ${e.bal.toLocaleString()} credits`;
    }));
    embed.addFields({ name: '💎 Credit Leaders', value: creditLines.join('\n') || 'No data yet' });
  }

  // Recent recruits
  if (recentRecruits.length) {
    const recruitLines = recentRecruits.map((m, i) =>
      `**${i + 1}.** ${m.displayName} — joined <t:${Math.floor(m.joinedTimestamp / 1000)}:R>`
    );
    embed.addFields({ name: '🆕 Recent Recruits (7 days)', value: recruitLines.join('\n') });
  } else {
    embed.addFields({ name: '🆕 Recent Recruits', value: 'No new members in the last 7 days.' });
  }

  // Secret Ops summary
  const opsData  = dm.read('secretOps.json')[gId] ?? { ops: [] };
  const activeOps = (opsData.ops ?? []).filter(op => op.status === 'active');
  embed.addFields({ name: '🕵️ Active Secret Ops', value: `${activeOps.length} operation(s) running`, inline: true });

  message.reply({ embeds: [embed] });
}

async function execute(command, message, args, client) {
  try {
    return handleClanstats(message, client);
  } catch (err) {
    console.error(`[ClanStats] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute };
