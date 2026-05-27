const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { logMod } = require('../utils/logger');
const { logHistory } = require('../utils/historyLogger');
const dm = require('../utils/dataManager');

const commands = [
  // ── Core actions ─────────────────────────────────────────────────────────
  'hexhammer', 'voidkick', 'silence', 'shadowmute', 'hexghost',
  'hexunghost', 'purgehex',
  // ── Jail system ───────────────────────────────────────────────────────────
  'hexjail', 'hexfree',
  // ── Strike system ─────────────────────────────────────────────────────────
  'hexstrike', 'hexunstrike',
  // ── Scan / tracking ───────────────────────────────────────────────────────
  'hexscan', 'hexwatch', 'hexunwatch',
  'hexmark', 'hexunmark',
  'blacklist',
  // ── Channel control ───────────────────────────────────────────────────────
  'hexfreeze', 'hexthaw', 'hexcleanse',
  // ── Exile ─────────────────────────────────────────────────────────────────
  'hexexile', 'hexreturn',
  // ── Staff tools ───────────────────────────────────────────────────────────
  'hexcourt', 'hexappeal', 'hexreport', 'hexcase',
  // ── Config setters ────────────────────────────────────────────────────────
  'setmodlog', 'setmutedrole', 'setjailrole', 'setexilerole',
  'setstaffchannel', 'setappealinfo',
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseDuration(str) {
  if (!str) return null;
  const m = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!m) return null;
  const units = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return parseInt(m[1]) * units[m[2].toLowerCase()];
}

function fmtDuration(ms) {
  if (ms >= 86_400_000) return `${ms / 86_400_000}d`;
  if (ms >= 3_600_000)  return `${ms / 3_600_000}h`;
  if (ms >= 60_000)     return `${ms / 60_000}m`;
  return `${ms / 1_000}s`;
}

function hasPerm(message, perm) {
  if (!message.member.permissions.has(perm)) {
    message.reply('❌ You don\'t have permission to run that command.');
    return false;
  }
  return true;
}

async function resolveMember(message, args) {
  // 1. Parse <@USER_ID> directly from raw message content — always reliable
  const mentionMatch = message.content.match(/<@!?(\d{17,20})>/);
  if (mentionMatch) return message.guild.members.fetch(mentionMatch[1]).catch(() => null);

  // 2. Discord.js members cache
  const fromMembers = message.mentions.members?.first();
  if (fromMembers) return fromMembers;

  // 3. Discord.js users collection → fetch member
  const fromUsers = message.mentions.users?.first();
  if (fromUsers) return message.guild.members.fetch(fromUsers.id).catch(() => null);

  // 4. Plain user ID passed as first arg
  if (args[0]) {
    const id = args[0].replace(/[<@!>]/g, '');
    if (/^\d{17,20}$/.test(id))
      return message.guild.members.fetch(id).catch(() => null);
  }

  return null;
}

function gc(guildId) {
  return dm.read('guildConfig.json')[guildId] ?? {};
}

// ─── !hexhammer @user [reason] → ban ─────────────────────────────────────────

async function handleHexhammer(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.BanMembers)) return;
  const target = await resolveMember(message, args);
  if (!target)          return message.reply('❌ Mention a user or provide their ID.');
  if (!target.bannable) return message.reply('❌ I cannot ban that user (check role hierarchy).');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  await target.ban({ reason, deleteMessageSeconds: 86_400 });
  message.reply(`🔨 **${target.user.tag}** has been hammered out. Reason: ${reason}`);
  await logMod(message.client, message.guild.id, {
    type: 'HexHammer (Ban)', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
  logHistory(message.guild.id, target.id, { action: 'HexHammer (Ban)', reason, moderator: message.author.tag, moderatorId: message.author.id });
}

// ─── !voidkick @user [reason] → kick ─────────────────────────────────────────

async function handleVoidkick(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.KickMembers)) return;
  const target = await resolveMember(message, args);
  if (!target)         return message.reply('❌ Mention a user or provide their ID.');
  if (!target.kickable) return message.reply('❌ I cannot kick that user (check role hierarchy).');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  await target.kick(reason);
  message.reply(`👢 **${target.user.tag}** has been void-kicked. Reason: ${reason}`);
  await logMod(message.client, message.guild.id, {
    type: 'VoidKick (Kick)', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
  logHistory(message.guild.id, target.id, { action: 'VoidKick (Kick)', reason, moderator: message.author.tag, moderatorId: message.author.id });
}

// ─── !silence @user <duration> [reason] → timeout ────────────────────────────

async function handleSilence(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target)             return message.reply('❌ Mention a user.');
  if (!target.moderatable) return message.reply('❌ I cannot timeout that user.');

  const durationMs = parseDuration(args[1]);
  if (!durationMs) return message.reply('❌ Provide a valid duration, e.g. `10m`, `1h`, `2d`.');
  if (durationMs > 28 * 86_400_000) return message.reply('❌ Timeout cannot exceed 28 days.');

  const reason = args.slice(2).join(' ') || 'No reason provided';
  await target.timeout(durationMs, reason);
  message.reply(`🤐 **${target.user.tag}** has been silenced for **${fmtDuration(durationMs)}**. Reason: ${reason}`);
  await logMod(message.client, message.guild.id, {
    type: 'Silence (Timeout)', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: `${reason} (${fmtDuration(durationMs)})`,
  });
  logHistory(message.guild.id, target.id, { action: `Silence (Timeout ${fmtDuration(durationMs)})`, reason, moderator: message.author.tag, moderatorId: message.author.id });
}

// ─── !shadowmute / !hexghost @user [reason] → silent mute ────────────────────

async function silentMute(message, args, label) {
  if (!hasPerm(message, PermissionFlagsBits.ManageRoles)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const mutedRoleId = gc(message.guild.id).mutedRole;
  if (!mutedRoleId) return message.reply('❌ No muted role set. Use `!setmutedrole @role` first.');
  const mutedRole = message.guild.roles.cache.get(mutedRoleId);
  if (!mutedRole) return message.reply('❌ Muted role not found.');
  if (target.roles.cache.has(mutedRoleId)) return message.reply('❌ That user is already muted.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  await target.roles.add(mutedRole, reason);
  // Silent — no public reply, just delete the command message
  message.delete().catch(() => {});
  target.user.send(`🔇 You have been muted in **${message.guild.name}**.`).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: label, target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
}

async function handleHexghost(message, args)   { return silentMute(message, args, 'HexGhost (Silent Mute)'); }
async function handleShadowmute(message, args) { return silentMute(message, args, 'ShadowMute (Silent Mute)'); }

// ─── !hexunghost @user → remove silent mute ──────────────────────────────────

async function handleHexunghost(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageRoles)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const mutedRoleId = gc(message.guild.id).mutedRole;
  if (!mutedRoleId) return message.reply('❌ No muted role configured.');
  if (!target.roles.cache.has(mutedRoleId)) return message.reply('❌ That user is not muted.');

  await target.roles.remove(mutedRoleId);
  message.delete().catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: 'HexUnghost (Unmute)', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: 'Silent unmute',
  });
}

// ─── !purgehex <amount> → bulk delete ────────────────────────────────────────

async function handlePurgehex(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageMessages)) return;
  const amount = parseInt(args[0]);
  if (!Number.isInteger(amount) || amount < 1 || amount > 100)
    return message.reply('❌ Provide a number between 1 and 100.');

  await message.delete().catch(() => {});
  const deleted = await message.channel.bulkDelete(amount, true).catch(() => null);
  if (!deleted) return message.channel.send('❌ Failed — messages older than 14 days cannot be bulk-deleted.');

  const notice = await message.channel.send(`🧹 Purged **${deleted.size}** message(s).`);
  setTimeout(() => notice.delete().catch(() => {}), 4_000);
}

// ─── !hexjail @user [reason] → strip all roles, apply jail role ──────────────

async function handleHexjail(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageRoles)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const jailRoleId = gc(message.guild.id).jailRole;
  if (!jailRoleId) return message.reply('❌ No jail role set. Configure it in the dashboard → Moderation, or use `!setjailrole @role`.');
  const jailRole = message.guild.roles.cache.get(jailRoleId);
  if (!jailRole) return message.reply('❌ Jail role not found.');
  if (target.roles.cache.has(jailRoleId)) return message.reply('❌ That user is already jailed.');

  const reason = args.slice(1).join(' ') || 'No reason provided';

  // Save all current roles (excluding @everyone and roles above the bot)
  const botHighest = message.guild.members.me.roles.highest;
  const savedRoleIds = target.roles.cache
    .filter(r => r.id !== message.guild.id && r.comparePositionTo(botHighest) < 0)
    .map(r => r.id);

  const jailed = dm.read('jailedRoles.json');
  jailed[message.guild.id] ??= {};
  jailed[message.guild.id][target.id] = savedRoleIds;
  dm.write('jailedRoles.json', jailed);

  // Replace all roles with just the jail role
  await target.roles.set([jailRole], reason);

  message.reply(`🔒 **${target.user.tag}** jailed — ${savedRoleIds.length} role(s) stripped. Reason: ${reason}`);
  target.user.send(`🔒 You have been jailed in **${message.guild.name}**.\nReason: ${reason}`).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: 'HexJail', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: `${reason} (${savedRoleIds.length} roles stripped)`,
  });
  logHistory(message.guild.id, target.id, { action: 'HexJail', reason, moderator: message.author.tag, moderatorId: message.author.id });
}

// ─── !hexfree @user → restore roles, remove jail role ────────────────────────

async function handleHexfree(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageRoles)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const jailRoleId = gc(message.guild.id).jailRole;
  if (!jailRoleId) return message.reply('❌ No jail role configured.');
  if (!target.roles.cache.has(jailRoleId)) return message.reply('❌ That user is not jailed.');

  // Restore saved roles
  const jailed     = dm.read('jailedRoles.json');
  const savedIds   = jailed[message.guild.id]?.[target.id] ?? [];
  const validRoles = savedIds.filter(id => message.guild.roles.cache.has(id));

  if (validRoles.length) {
    await target.roles.set(validRoles).catch(() => {});
    delete jailed[message.guild.id][target.id];
    dm.write('jailedRoles.json', jailed);
    message.reply(`🔓 **${target.user.tag}** freed — ${validRoles.length} role(s) restored.`);
  } else {
    await target.roles.remove(jailRoleId);
    message.reply(`🔓 **${target.user.tag}** has been freed.`);
  }

  target.user.send(`🔓 You have been released from jail in **${message.guild.name}**.`).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: 'HexFree', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: `Freed — ${validRoles.length} roles restored`,
  });
  logHistory(message.guild.id, target.id, { action: 'HexFree', reason: `Freed — ${validRoles.length} roles restored`, moderator: message.author.tag, moderatorId: message.author.id });
}

// ─── !hexstrike @user [reason] → 1/3 strike system ──────────────────────────

async function handleHexstrike(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');
  if (target.id === message.author.id) return message.reply('❌ You cannot strike yourself.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  const strikes = dm.read('strikes.json');
  strikes[message.guild.id] ??= {};
  strikes[message.guild.id][target.id] ??= [];
  strikes[message.guild.id][target.id].push({
    reason, moderator: message.author.tag,
    moderatorId: message.author.id, timestamp: Date.now(),
  });
  dm.write('strikes.json', strikes);

  const count = strikes[message.guild.id][target.id].length;
  const bars   = '🟥'.repeat(count) + '⬛'.repeat(Math.max(0, 3 - count));
  message.reply(`⚡ Strike **${count}/3** issued to **${target.user.tag}**. ${bars}\nReason: ${reason}`);
  target.user.send(
    `⚡ You have received strike **${count}/3** in **${message.guild.name}**.\nReason: ${reason}`
  ).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: `HexStrike (${count}/3)`, target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
  logHistory(message.guild.id, target.id, { action: `HexStrike (${count}/3)`, reason, moderator: message.author.tag, moderatorId: message.author.id });

  // Auto-ban on 3rd strike
  if (count >= 3 && target.bannable) {
    await target.ban({ reason: `Auto-ban: 3 strikes reached. Last: ${reason}` }).catch(() => {});
    message.channel.send(`🔨 **${target.user.tag}** has been automatically banned after reaching 3 strikes.`);
    await logMod(message.client, message.guild.id, {
      type: 'Auto-Ban (3 Strikes)', target: target.user.tag, targetId: target.id,
      moderator: 'HexCore [Auto]', reason: `3 strikes reached. Last reason: ${reason}`,
    });
  }
}

// ─── !hexunstrike @user → remove last strike ─────────────────────────────────

async function handleHexunstrike(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const strikes = dm.read('strikes.json');
  const list = strikes[message.guild.id]?.[target.id];
  if (!list?.length) return message.reply(`✅ **${target.user.tag}** has no strikes.`);

  list.pop();
  if (!list.length) delete strikes[message.guild.id][target.id];
  dm.write('strikes.json', strikes);

  const remaining = list.length;
  const bars = '🟥'.repeat(remaining) + '⬛'.repeat(3 - remaining);
  message.reply(`✅ Removed last strike from **${target.user.tag}**. Now at **${remaining}/3**. ${bars}`);
  await logMod(message.client, message.guild.id, {
    type: 'HexUnstrike', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: `Strike removed (now ${remaining}/3)`,
  });
}

// ─── !hexscan @user → full status report ─────────────────────────────────────

async function handleHexscan(message, args) {
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const gId      = message.guild.id;
  const uId      = target.id;
  const warnings = dm.read('warnings.json')[gId]?.[uId] ?? [];
  const strikes  = dm.read('strikes.json')[gId]?.[uId] ?? [];
  const onWatch  = dm.read('watchlist.json')[gId]?.[uId];
  const flagged  = dm.read('flagged.json')[gId]?.[uId];
  const blisted  = dm.read('blacklist.json')[gId]?.[uId];

  const strikeBars = '🟥'.repeat(strikes.length) + '⬛'.repeat(Math.max(0, 3 - strikes.length));
  const embed = new EmbedBuilder()
    .setColor(strikes.length >= 3 ? '#E74C3C' : strikes.length > 0 ? '#F1C40F' : '#2ECC71')
    .setTitle(`🔍 HexScan — ${target.user.tag}`)
    .setThumbnail(target.user.displayAvatarURL())
    .addFields(
      { name: '⚡ Strikes',   value: `${strikes.length}/3  ${strikeBars}`,              inline: true },
      { name: '⚠️ Warnings',  value: `${warnings.length}`,                               inline: true },
      { name: '👁️ Watchlist', value: onWatch ? `✅ Yes\n_${onWatch.reason}_` : '❌ No', inline: true },
      { name: '🚩 Flagged',   value: flagged  ? `✅ Yes\n_${flagged.reason}_`  : '❌ No', inline: true },
      { name: '🚫 Blacklist', value: blisted  ? `✅ Yes\n_${blisted.reason}_`  : '❌ No', inline: true },
      { name: 'Account Age',  value: `<t:${Math.floor(target.user.createdTimestamp / 1000)}:R>`, inline: true },
    );

  if (strikes.length) {
    embed.addFields({
      name: 'Strike History',
      value: strikes.map((s, i) =>
        `**${i + 1}.** ${s.reason} — by ${s.moderator} <t:${Math.floor(s.timestamp / 1000)}:R>`
      ).join('\n'),
    });
  }
  if (warnings.length) {
    embed.addFields({
      name: 'Recent Warnings',
      value: warnings.slice(-3).map((w, i) =>
        `**${i + 1}.** ${w.reason} — by ${w.moderator} <t:${Math.floor(w.timestamp / 1000)}:R>`
      ).join('\n') + (warnings.length > 3 ? `\n_…and ${warnings.length - 3} more_` : ''),
    });
  }

  message.reply({ embeds: [embed] });
}

// ─── !hexwatch @user [reason] → add to watchlist ─────────────────────────────

async function handleHexwatch(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  const wl = dm.read('watchlist.json');
  wl[message.guild.id] ??= {};
  wl[message.guild.id][target.id] = { reason, addedBy: message.author.tag, timestamp: Date.now() };
  dm.write('watchlist.json', wl);

  message.reply(`👁️ **${target.user.tag}** added to the watchlist. Reason: ${reason}`);
  await logMod(message.client, message.guild.id, {
    type: 'HexWatch', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
}

// ─── !hexunwatch @user → remove from watchlist ───────────────────────────────

async function handleHexunwatch(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const wl = dm.read('watchlist.json');
  if (!wl[message.guild.id]?.[target.id]) return message.reply('❌ That user is not on the watchlist.');
  delete wl[message.guild.id][target.id];
  dm.write('watchlist.json', wl);

  message.reply(`✅ **${target.user.tag}** removed from the watchlist.`);
  await logMod(message.client, message.guild.id, {
    type: 'HexUnwatch', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: 'Removed from watchlist',
  });
}

// ─── !hexfreeze [reason] → lock channel ──────────────────────────────────────

async function handleHexfreeze(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageChannels)) return;
  const reason = args.join(' ') || 'Channel frozen';
  await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, { SendMessages: false });
  message.reply(`🧊 Channel frozen. Reason: ${reason}`);
  await logMod(message.client, message.guild.id, {
    type: 'HexFreeze (Lock)', target: `#${message.channel.name}`, targetId: message.channel.id,
    moderator: message.author.tag, reason,
  });
}

// ─── !hexthaw → unlock channel ───────────────────────────────────────────────

async function handleHexthaw(message) {
  if (!hasPerm(message, PermissionFlagsBits.ManageChannels)) return;
  await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, { SendMessages: null });
  message.reply('🌊 Channel thawed — chat is open again.');
  await logMod(message.client, message.guild.id, {
    type: 'HexThaw (Unlock)', target: `#${message.channel.name}`, targetId: message.channel.id,
    moderator: message.author.tag, reason: 'Channel unlocked',
  });
}

// ─── !hexcleanse @user → delete user's recent messages ───────────────────────

async function handleHexcleanse(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageMessages)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const fetched = await message.channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!fetched) return message.reply('❌ Could not fetch messages.');

  const cutoff  = Date.now() - 13.9 * 24 * 60 * 60 * 1000; // 14 days in ms
  const toDelete = fetched.filter(m => m.author.id === target.id && m.createdTimestamp > cutoff);
  await message.delete().catch(() => {});
  if (!toDelete.size) return message.channel.send(`ℹ️ No recent messages found from **${target.user.tag}**.`);

  await message.channel.bulkDelete(toDelete, true).catch(() => {});
  const notice = await message.channel.send(`🧹 Cleansed **${toDelete.size}** message(s) from **${target.user.tag}**.`);
  setTimeout(() => notice.delete().catch(() => {}), 5_000);
  await logMod(message.client, message.guild.id, {
    type: 'HexCleanse', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: `Deleted ${toDelete.size} messages`,
  });
}

// ─── !hexmark @user [reason] → flag suspicious user ──────────────────────────

async function handleHexmark(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  const fl = dm.read('flagged.json');
  fl[message.guild.id] ??= {};
  fl[message.guild.id][target.id] = { reason, flaggedBy: message.author.tag, timestamp: Date.now() };
  dm.write('flagged.json', fl);

  message.reply(`🚩 **${target.user.tag}** has been flagged as suspicious. Reason: ${reason}`);
  await logMod(message.client, message.guild.id, {
    type: 'HexMark (Flag)', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
}

// ─── !hexunmark @user → remove flag ──────────────────────────────────────────

async function handleHexunmark(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const fl = dm.read('flagged.json');
  if (!fl[message.guild.id]?.[target.id]) return message.reply('❌ That user is not flagged.');
  delete fl[message.guild.id][target.id];
  dm.write('flagged.json', fl);

  message.reply(`✅ Flag removed from **${target.user.tag}**.`);
  await logMod(message.client, message.guild.id, {
    type: 'HexUnmark', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: 'Flag removed',
  });
}

// ─── !hexexile @user [reason] → apply exile role ─────────────────────────────

async function handleHexexile(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageRoles)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const exileRoleId = gc(message.guild.id).exileRole;
  if (!exileRoleId) return message.reply('❌ No exile role set. Use `!setexilerole @role` first.');
  const exileRole = message.guild.roles.cache.get(exileRoleId);
  if (!exileRole) return message.reply('❌ Exile role not found.');
  if (target.roles.cache.has(exileRoleId)) return message.reply('❌ That user is already in exile.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  await target.roles.add(exileRole, reason);
  message.reply(`⛓️ **${target.user.tag}** has been exiled. Reason: ${reason}`);
  target.user.send(`⛓️ You have been exiled in **${message.guild.name}**.\nReason: ${reason}`).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: 'HexExile', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
  logHistory(message.guild.id, target.id, { action: 'HexExile', reason, moderator: message.author.tag, moderatorId: message.author.id });
}

// ─── !hexreturn @user → remove exile role ────────────────────────────────────

async function handleHexreturn(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ManageRoles)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const exileRoleId = gc(message.guild.id).exileRole;
  if (!exileRoleId) return message.reply('❌ No exile role configured.');
  if (!target.roles.cache.has(exileRoleId)) return message.reply('❌ That user is not in exile.');

  await target.roles.remove(exileRoleId);
  message.reply(`✅ **${target.user.tag}** has been returned from exile.`);
  target.user.send(`✅ You have been returned from exile in **${message.guild.name}**.`).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: 'HexReturn', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason: 'Exile lifted',
  });
}

// ─── !hexcourt @user [reason] → summon for staff review ──────────────────────

async function handleHexcourt(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.ModerateMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const config        = gc(message.guild.id);
  const staffChannelId = config.staffReviewChannel;
  const staffRoleId    = config.staffRole;

  const reason = args.slice(1).join(' ') || 'No reason provided';
  const embed = new EmbedBuilder()
    .setColor('#9B59B6')
    .setTitle('⚖️ HexCourt — Staff Review Summoned')
    .setThumbnail(target.user.displayAvatarURL())
    .addFields(
      { name: 'User',       value: `<@${target.id}> (${target.user.tag})`, inline: true },
      { name: 'Summoned by', value: `<@${message.author.id}>`,             inline: true },
      { name: 'Channel',    value: `<#${message.channel.id}>`,             inline: true },
      { name: 'Reason',     value: reason },
    )
    .setTimestamp();

  const ping = staffRoleId ? `<@&${staffRoleId}>` : '@here';
  if (staffChannelId) {
    const staffCh = message.guild.channels.cache.get(staffChannelId);
    if (staffCh) {
      await staffCh.send({ content: `${ping} — staff review requested`, embeds: [embed] });
      message.reply(`⚖️ Staff review summoned in <#${staffChannelId}>.`);
    } else {
      message.reply({ content: `${ping}`, embeds: [embed] });
    }
  } else {
    message.reply({ content: `${ping}`, embeds: [embed] });
  }
  await logMod(message.client, message.guild.id, {
    type: 'HexCourt', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
}

// ─── !hexappeal → show appeal instructions ───────────────────────────────────

async function handleHexappeal(message) {
  const info = gc(message.guild.id).appealInfo;
  if (!info) {
    return message.reply(
      '📋 No appeal instructions set. An admin can configure them with `!setappealinfo <text>`.'
    );
  }
  const embed = new EmbedBuilder()
    .setColor('#5865f2')
    .setTitle('📋 Appeal Instructions')
    .setDescription(info)
    .setFooter({ text: message.guild.name })
    .setTimestamp();
  message.reply({ embeds: [embed] });
}

// ─── !hexreport @user [reason] → report a member ─────────────────────────────

async function handleHexreport(message, args) {
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user to report.');
  if (target.id === message.author.id) return message.reply('❌ You cannot report yourself.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  const config        = gc(message.guild.id);
  const staffChannelId = config.staffReviewChannel ?? config.modLogChannel;

  const embed = new EmbedBuilder()
    .setColor('#E67E22')
    .setTitle('📣 Member Report')
    .setThumbnail(target.user.displayAvatarURL())
    .addFields(
      { name: 'Reported User',  value: `<@${target.id}> (${target.user.tag})`, inline: true },
      { name: 'Reported by',    value: `<@${message.author.id}>`,              inline: true },
      { name: 'Channel',        value: `<#${message.channel.id}>`,             inline: true },
      { name: 'Reason / Notes', value: reason },
    )
    .setTimestamp();

  if (staffChannelId) {
    const staffCh = message.guild.channels.cache.get(staffChannelId);
    if (staffCh) await staffCh.send({ embeds: [embed] });
  }

  message.reply('✅ Your report has been submitted to the staff team. Thank you.');
}

// ─── !hexcase @user → show punishment case format ────────────────────────────

async function handleHexcase(message, args) {
  const target = await resolveMember(message, args);

  const gId  = message.guild.id;
  let caseInfo = '';

  if (target) {
    const strikes  = dm.read('strikes.json')[gId]?.[target.id] ?? [];
    const warnings = dm.read('warnings.json')[gId]?.[target.id] ?? [];
    const flagged  = dm.read('flagged.json')[gId]?.[target.id];
    const onWatch  = dm.read('watchlist.json')[gId]?.[target.id];
    caseInfo = [
      `**User:** ${target.user.tag} (\`${target.id}\`)`,
      `**Strikes:** ${strikes.length}/3`,
      `**Warnings:** ${warnings.length}`,
      `**Flagged:** ${flagged ? 'Yes' : 'No'}`,
      `**On Watchlist:** ${onWatch ? 'Yes' : 'No'}`,
    ].join('\n');
  }

  const embed = new EmbedBuilder()
    .setColor('#95A5A6')
    .setTitle('📋 HexCase — Punishment Case Format')
    .setDescription([
      caseInfo,
      caseInfo ? '─────────────────' : '',
      '**Case Template:**',
      '```',
      `User       : @username (ID)`,
      `Moderator  : @mod`,
      `Action     : [Strike / Jail / Exile / Mute / Ban / etc.]`,
      `Reason     : [Describe the violation]`,
      `Evidence   : [Screenshot link or description]`,
      `Prior hist.: [Previous strikes/warnings if any]`,
      `Date       : ${new Date().toUTCString()}`,
      '```',
    ].filter(Boolean).join('\n'));

  message.reply({ embeds: [embed] });
}

// ─── !blacklist @user [reason] → add to clan blacklist ───────────────────────

async function handleBlacklist(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.BanMembers)) return;
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const reason = args.slice(1).join(' ') || 'No reason provided';
  const bl = dm.read('blacklist.json');
  bl[message.guild.id] ??= {};
  bl[message.guild.id][target.id] = { reason, addedBy: message.author.tag, timestamp: Date.now() };
  dm.write('blacklist.json', bl);

  message.reply(`🚫 **${target.user.tag}** has been added to the clan blacklist. Reason: ${reason}`);
  target.user.send(
    `🚫 You have been blacklisted from **${message.guild.name}**.\nReason: ${reason}`
  ).catch(() => {});
  await logMod(message.client, message.guild.id, {
    type: 'Blacklist', target: target.user.tag, targetId: target.id,
    moderator: message.author.tag, reason,
  });
}

// ─── Config setters ───────────────────────────────────────────────────────────

async function handleSetModLog(message) {
  if (!hasPerm(message, PermissionFlagsBits.Administrator)) return;
  const channel = message.mentions.channels.first();
  if (!channel) return message.reply('❌ Mention a channel.');
  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).modLogChannel = channel.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Mod-log channel set to ${channel}.`);
}

async function handleSetMutedRole(message) {
  if (!hasPerm(message, PermissionFlagsBits.Administrator)) return;
  const role = message.mentions.roles.first();
  if (!role) return message.reply('❌ Mention a role.');
  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).mutedRole = role.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Muted role set to **${role.name}**.`);
}

async function handleSetJailRole(message) {
  if (!hasPerm(message, PermissionFlagsBits.Administrator)) return;
  const role = message.mentions.roles.first();
  if (!role) return message.reply('❌ Mention a role.');
  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).jailRole = role.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Jail role set to **${role.name}**.`);
}

async function handleSetExileRole(message) {
  if (!hasPerm(message, PermissionFlagsBits.Administrator)) return;
  const role = message.mentions.roles.first();
  if (!role) return message.reply('❌ Mention a role.');
  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).exileRole = role.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Exile role set to **${role.name}**.`);
}

async function handleSetStaffChannel(message) {
  if (!hasPerm(message, PermissionFlagsBits.Administrator)) return;
  const channel = message.mentions.channels.first();
  if (!channel) return message.reply('❌ Mention a channel.');
  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).staffReviewChannel = channel.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Staff review channel set to ${channel}.`);
}

async function handleSetAppealInfo(message, args) {
  if (!hasPerm(message, PermissionFlagsBits.Administrator)) return;
  const text = args.join(' ');
  if (!text) return message.reply('❌ Provide the appeal instructions text.');
  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).appealInfo = text;
  dm.write('guildConfig.json', config);
  message.reply('✅ Appeal instructions saved.');
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'hexhammer':      return handleHexhammer(message, args);
      case 'voidkick':       return handleVoidkick(message, args);
      case 'silence':        return handleSilence(message, args);
      case 'shadowmute':     return handleShadowmute(message, args);
      case 'hexghost':       return handleHexghost(message, args);
      case 'hexunghost':     return handleHexunghost(message, args);
      case 'purgehex':       return handlePurgehex(message, args);
      case 'hexjail':        return handleHexjail(message, args);
      case 'hexfree':        return handleHexfree(message, args);
      case 'hexstrike':      return handleHexstrike(message, args);
      case 'hexunstrike':    return handleHexunstrike(message, args);
      case 'hexscan':        return handleHexscan(message, args);
      case 'hexwatch':       return handleHexwatch(message, args);
      case 'hexunwatch':     return handleHexunwatch(message, args);
      case 'hexfreeze':      return handleHexfreeze(message, args);
      case 'hexthaw':        return handleHexthaw(message);
      case 'hexcleanse':     return handleHexcleanse(message, args);
      case 'hexmark':        return handleHexmark(message, args);
      case 'hexunmark':      return handleHexunmark(message, args);
      case 'hexexile':       return handleHexexile(message, args);
      case 'hexreturn':      return handleHexreturn(message, args);
      case 'hexcourt':       return handleHexcourt(message, args);
      case 'hexappeal':      return handleHexappeal(message);
      case 'hexreport':      return handleHexreport(message, args);
      case 'hexcase':        return handleHexcase(message, args);
      case 'blacklist':      return handleBlacklist(message, args);
      case 'setmodlog':      return handleSetModLog(message);
      case 'setmutedrole':   return handleSetMutedRole(message);
      case 'setjailrole':    return handleSetJailRole(message);
      case 'setexilerole':   return handleSetExileRole(message);
      case 'setstaffchannel':return handleSetStaffChannel(message);
      case 'setappealinfo':  return handleSetAppealInfo(message, args);
    }
  } catch (err) {
    console.error(`[Moderation] ${command}:`, err);
    message.reply('❌ An error occurred while running that command.').catch(() => {});
  }
}

module.exports = { commands, execute };
