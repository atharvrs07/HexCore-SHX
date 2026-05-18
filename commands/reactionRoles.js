const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = ['addreactionrole', 'removereactionrole', 'listreactionroles'];

// ─── emoji helpers ────────────────────────────────────────────────────────────

// Convert a MessageReaction emoji to a consistent storage key
function reactionToKey(emoji) {
  if (emoji.id) {
    return `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
  }
  return emoji.name; // unicode emoji
}

// ─── !addreactionrole <messageId> <emoji> @role ───────────────────────────────

async function handleAddReactionRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply('❌ You need Administrator permission.');
  }

  const [messageId, rawEmoji] = args;
  const role = message.mentions.roles.first();

  if (!messageId || !rawEmoji || !role) {
    return message.reply('❌ Usage: `!addreactionrole <messageId> <emoji> @role`');
  }

  const targetMsg = await message.channel.messages.fetch(messageId).catch(() => null);
  if (!targetMsg) return message.reply('❌ Message not found in this channel.');

  const rrData = dm.read('reactionRoles.json');
  rrData[message.guild.id] ??= {};
  rrData[message.guild.id][messageId] ??= { channelId: message.channel.id, roles: {} };
  rrData[message.guild.id][messageId].roles[rawEmoji] = role.id;
  dm.write('reactionRoles.json', rrData);

  await targetMsg.react(rawEmoji).catch(() => {});
  message.reply(`✅ Reaction role added: ${rawEmoji} → **${role.name}**`);
}

// ─── !removereactionrole <messageId> <emoji> ─────────────────────────────────

async function handleRemoveReactionRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply('❌ You need Administrator permission.');
  }

  const [messageId, rawEmoji] = args;
  if (!messageId || !rawEmoji) {
    return message.reply('❌ Usage: `!removereactionrole <messageId> <emoji>`');
  }

  const rrData  = dm.read('reactionRoles.json');
  const msgData = rrData[message.guild.id]?.[messageId];

  if (!msgData?.roles?.[rawEmoji]) {
    return message.reply('❌ No reaction role found for that emoji on that message.');
  }

  delete rrData[message.guild.id][messageId].roles[rawEmoji];
  if (!Object.keys(rrData[message.guild.id][messageId].roles).length) {
    delete rrData[message.guild.id][messageId];
  }
  dm.write('reactionRoles.json', rrData);
  message.reply(`✅ Removed reaction role for ${rawEmoji}.`);
}

// ─── !listreactionroles ───────────────────────────────────────────────────────

async function handleListReactionRoles(message) {
  const rrData    = dm.read('reactionRoles.json');
  const guildData = rrData[message.guild.id] ?? {};

  if (!Object.keys(guildData).length) {
    return message.reply('No reaction roles are configured.');
  }

  const lines = [];
  for (const [msgId, data] of Object.entries(guildData)) {
    lines.push(`**Message:** \`${msgId}\` in <#${data.channelId}>`);
    for (const [emoji, roleId] of Object.entries(data.roles)) {
      const role = message.guild.roles.cache.get(roleId);
      lines.push(`  ${emoji} → ${role ? `**${role.name}**` : `\`${roleId}\``}`);
    }
  }

  const embed = new EmbedBuilder()
    .setColor('#5865F2')
    .setTitle('Reaction Roles')
    .setDescription(lines.join('\n'))
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── reaction event handlers ─────────────────────────────────────────────────

async function handleReactionAdd(reaction, user, client) {
  if (user.bot) return;

  if (reaction.partial) {
    try { await reaction.fetch(); } catch { return; }
  }
  if (reaction.message.partial) {
    try { await reaction.message.fetch(); } catch { return; }
  }

  const guild = reaction.message.guild;
  if (!guild) return;

  const rrData  = dm.read('reactionRoles.json');
  const msgData = rrData[guild.id]?.[reaction.message.id];
  if (!msgData) return;

  const key    = reactionToKey(reaction.emoji);
  const roleId = msgData.roles[key];
  if (!roleId) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  const role   = guild.roles.cache.get(roleId);
  if (member && role) await member.roles.add(role).catch(() => {});
}

async function handleReactionRemove(reaction, user, client) {
  if (user.bot) return;

  if (reaction.partial) {
    try { await reaction.fetch(); } catch { return; }
  }
  if (reaction.message.partial) {
    try { await reaction.message.fetch(); } catch { return; }
  }

  const guild = reaction.message.guild;
  if (!guild) return;

  const rrData  = dm.read('reactionRoles.json');
  const msgData = rrData[guild.id]?.[reaction.message.id];
  if (!msgData) return;

  const key    = reactionToKey(reaction.emoji);
  const roleId = msgData.roles[key];
  if (!roleId) return;

  const member = await guild.members.fetch(user.id).catch(() => null);
  const role   = guild.roles.cache.get(roleId);
  if (member && role) await member.roles.remove(role).catch(() => {});
}

// init is called once the client is ready — no special startup work needed
// since we read reactionRoles.json fresh on every event.
function init(client) {
  const count = Object.values(dm.read('reactionRoles.json'))
    .flatMap(g => Object.keys(g)).length;
  console.log(`[ReactionRoles] Watching ${count} message(s).`);
}

// ─── dispatcher ──────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'addreactionrole':    return handleAddReactionRole(message, args);
      case 'removereactionrole': return handleRemoveReactionRole(message, args);
      case 'listreactionroles':  return handleListReactionRoles(message);
    }
  } catch (err) {
    console.error(`[ReactionRoles] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute, handleReactionAdd, handleReactionRemove, init };
