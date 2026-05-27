const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = ['rank', 'leaderboard', 'setlevelchannel', 'addlevelrole', 'hexxp', 'setxpboostrole'];

// XP earned per eligible message
const XP_PER_MESSAGE = 15;
// Cooldown in ms before a user can earn XP again (prevents spam farming)
const XP_COOLDOWN_MS = 60_000;

// In-memory cooldown map: `${guildId}-${userId}` → timestamp
const xpCooldowns = new Map();

// ─── XP math ─────────────────────────────────────────────────────────────────

// XP required to advance FROM `level` to `level + 1`
function xpForLevel(level) {
  return 5 * level ** 2 + 50 * level + 100;
}

// Given a cumulative totalXp, return { level, currentXp, xpNeeded }
function getLevelData(totalXp) {
  let level = 0;
  let remaining = totalXp;
  while (remaining >= xpForLevel(level)) {
    remaining -= xpForLevel(level);
    level++;
  }
  return { level, currentXp: remaining, xpNeeded: xpForLevel(level) };
}

// ─── XP handler (called for every message) ───────────────────────────────────

async function handleMessage(message, client) {
  if (!message.guild || message.author.bot) return;

  // Read per-guild XP settings (dashboard-configurable), fall back to defaults
  const gc       = dm.read('guildConfig.json')[message.guild.id] ?? {};
  const cooldown = (gc.xpCooldown   ?? XP_COOLDOWN_MS / 1000) * 1000; // stored as seconds

  // Check if user has the XP boost role — doubles XP and bypasses cooldown
  const hasBoost = gc.xpBoostRole
    ? message.member.roles.cache.has(gc.xpBoostRole)
    : false;

  const baseXp = gc.xpPerMessage ?? XP_PER_MESSAGE;
  const xpGain = hasBoost ? baseXp * 2 : baseXp;

  const key = `${message.guild.id}-${message.author.id}`;
  const now = Date.now();
  if (!hasBoost && xpCooldowns.has(key) && now - xpCooldowns.get(key) < cooldown) return;
  xpCooldowns.set(key, now);

  const levels = dm.read('levels.json');
  levels[message.guild.id] ??= {};
  levels[message.guild.id][message.author.id] ??= { totalXp: 0 };

  const userData = levels[message.guild.id][message.author.id];
  const before   = getLevelData(userData.totalXp);

  userData.totalXp += xpGain;
  dm.write('levels.json', levels);

  const after = getLevelData(userData.totalXp);
  if (after.level > before.level) {
    await announceLevel(message, client, after.level, message.guild.id);
    await grantLevelRole(message.member, after.level, message.guild.id);
  }
}

async function announceLevel(message, client, newLevel, guildId) {
  const config    = dm.read('guildConfig.json');
  const channelId = config[guildId]?.levelUpChannel;
  const channel   = channelId
    ? message.guild.channels.cache.get(channelId)
    : message.channel;
  if (!channel) return;

  const embed = new EmbedBuilder()
    .setColor('#FFD700')
    .setTitle('🎉 Level Up!')
    .setDescription(`${message.author} has reached **Level ${newLevel}**!`)
    .setThumbnail(message.author.displayAvatarURL())
    .setTimestamp();

  channel.send({ embeds: [embed] }).catch(() => {});
}

async function grantLevelRole(member, level, guildId) {
  const config     = dm.read('guildConfig.json');
  const levelRoles = config[guildId]?.levelRoles ?? {};
  const roleId     = levelRoles[String(level)];
  if (!roleId) return;

  const role = member.guild.roles.cache.get(roleId);
  if (role) await member.roles.add(role).catch(() => {});
}

// ─── !hexxp @user <amount> → give XP ─────────────────────────────────────────

async function handleHexXP(message, args, client) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ You need Moderate Members permission to give XP.');

  const target = message.mentions.members.first();
  if (!target) return message.reply('❌ Mention a user: `!hexxp @user <amount>`');

  const amount = parseInt(args[1]);
  if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000)
    return message.reply('❌ Provide a valid amount between 1 and 1,000,000.');

  const levels = dm.read('levels.json');
  levels[message.guild.id] ??= {};
  levels[message.guild.id][target.id] ??= { totalXp: 0 };

  const userData = levels[message.guild.id][target.id];
  const before   = getLevelData(userData.totalXp);

  userData.totalXp += amount;
  dm.write('levels.json', levels);

  const after = getLevelData(userData.totalXp);

  const embed = new EmbedBuilder()
    .setColor('#FFD700')
    .setTitle('⭐ XP Added')
    .setDescription(`**+${amount.toLocaleString()} XP** given to ${target}`)
    .addFields(
      { name: 'Total XP', value: `${userData.totalXp.toLocaleString()}`, inline: true },
      { name: 'Level',    value: `${before.level} → **${after.level}**`, inline: true },
    )
    .setFooter({ text: `Added by ${message.author.tag}` })
    .setTimestamp();

  message.reply({ embeds: [embed] });

  // Fire level-up announcements and role rewards for every level crossed
  for (let lvl = before.level + 1; lvl <= after.level; lvl++) {
    await announceLevel({ guild: message.guild, channel: message.channel, author: target.user }, client, lvl, message.guild.id);
    await grantLevelRole(target, lvl, message.guild.id);
  }
}

// ─── !rank ───────────────────────────────────────────────────────────────────

async function handleRank(message, args) {
  const target   = message.mentions.members.first() ?? message.member;
  const levels   = dm.read('levels.json');
  const userData = levels[message.guild.id]?.[target.id];
  const totalXp  = userData?.totalXp ?? 0;
  const { level, currentXp, xpNeeded } = getLevelData(totalXp);

  const guildData = levels[message.guild.id] ?? {};
  const sorted    = Object.entries(guildData).sort(([, a], [, b]) => b.totalXp - a.totalXp);
  const rank      = sorted.findIndex(([id]) => id === target.id) + 1;

  const BAR_WIDTH = 20;
  const filled    = xpNeeded > 0 ? Math.round((currentXp / xpNeeded) * BAR_WIDTH) : BAR_WIDTH;
  const bar       = '█'.repeat(filled) + '░'.repeat(BAR_WIDTH - filled);

  const embed = new EmbedBuilder()
    .setColor('#5865F2')
    .setAuthor({ name: target.displayName, iconURL: target.user.displayAvatarURL() })
    .setTitle('📊 Rank Card')
    .addFields(
      { name: 'Level',  value: `**${level}**`,                    inline: true },
      { name: 'Rank',   value: rank ? `**#${rank}**` : 'N/A',     inline: true },
      { name: 'XP',     value: `**${totalXp}** total`,             inline: true },
      { name: `Progress  [${currentXp} / ${xpNeeded} XP]`, value: `\`${bar}\`` },
    )
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !leaderboard ────────────────────────────────────────────────────────────

async function handleLeaderboard(message) {
  const levels    = dm.read('levels.json');
  const guildData = levels[message.guild.id] ?? {};
  const sorted    = Object.entries(guildData)
    .sort(([, a], [, b]) => b.totalXp - a.totalXp)
    .slice(0, 10);

  if (!sorted.length) return message.reply('Nobody has earned XP yet!');

  const rows = await Promise.all(
    sorted.map(async ([userId, data], i) => {
      const user  = await message.client.users.fetch(userId).catch(() => ({ tag: 'Unknown User' }));
      const { level } = getLevelData(data.totalXp);
      return `**#${i + 1}** ${user.tag} — Level **${level}** · ${data.totalXp} XP`;
    })
  );

  const embed = new EmbedBuilder()
    .setColor('#FFD700')
    .setTitle(`🏆 ${message.guild.name} — Leaderboard`)
    .setDescription(rows.join('\n'))
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── config setters ──────────────────────────────────────────────────────────

async function handleSetLevelChannel(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply('❌ You need Administrator permission.');
  }
  const channel = message.mentions.channels.first();
  if (!channel) return message.reply('❌ Please mention a channel.');

  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).levelUpChannel = channel.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Level-up announcements will be sent to ${channel}.`);
}

async function handleAddLevelRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply('❌ You need Administrator permission.');
  }
  const level = parseInt(args[0]);
  const role  = message.mentions.roles.first();
  if (!Number.isInteger(level) || level < 1) return message.reply('❌ Provide a valid level number.');
  if (!role) return message.reply('❌ Please mention a role.');

  const config = dm.read('guildConfig.json');
  const gc = (config[message.guild.id] ??= {});
  gc.levelRoles ??= {};
  gc.levelRoles[String(level)] = role.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ **${role.name}** will be granted at Level **${level}**.`);
}

// ─── !setxpboostrole ─────────────────────────────────────────────────────────

async function handleSetXpBoostRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ Only administrators can set the XP boost role.');

  const role = message.mentions.roles.first() ?? message.guild.roles.cache.get(args[0]);
  if (!role) return message.reply('❌ Please mention a valid role. Usage: `!setxpboostrole @role`');

  const config = dm.read('guildConfig.json');
  config[message.guild.id] ??= {};
  config[message.guild.id].xpBoostRole = role.id;
  dm.write('guildConfig.json', config);

  return message.reply(
    `✅ XP boost role set to **${role.name}**.\n` +
    `Members with this role will earn **double XP** and have **no cooldown** between messages.`
  );
}

// ─── dispatcher ──────────────────────────────────────────────────────────────

async function execute(command, message, args, client) {
  try {
    switch (command) {
      case 'rank':           return handleRank(message, args);
      case 'leaderboard':    return handleLeaderboard(message);
      case 'setlevelchannel':return handleSetLevelChannel(message, args);
      case 'addlevelrole':   return handleAddLevelRole(message, args);
      case 'hexxp':          return handleHexXP(message, args, client);
      case 'setxpboostrole': return handleSetXpBoostRole(message, args);
    }
  } catch (err) {
    console.error(`[Leveling] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute, handleMessage };
