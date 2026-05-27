const { EmbedBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const { getHistory, clearHistory } = require('../utils/historyLogger');
const dm = require('../utils/dataManager');

const commands = ['hexhistory', 'hexch'];

// Active history threads: guildId -> userId -> threadId
let activeThreads = {};

async function resolveMember(message, args) {
  const mentionMatch = message.content.match(/<@!?(\d{17,20})>/);
  if (mentionMatch) return message.guild.members.fetch(mentionMatch[1]).catch(() => null);
  const fromMembers = message.mentions.members?.first();
  if (fromMembers) return fromMembers;
  if (args[0]) {
    const id = args[0].replace(/[<@!>]/g, '');
    if (/^\d{17,20}$/.test(id)) return message.guild.members.fetch(id).catch(() => null);
  }
  return null;
}

// ─── !hexhistory @user → open private thread with full mod history ────────────

async function handleHexhistory(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    return message.reply('❌ You need Moderate Members permission to view history.');
  }

  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user or provide their ID.');

  const gId   = message.guild.id;
  const uId   = target.id;
  const history = getHistory(gId, uId);

  // ── Build history embed ──────────────────────────────────────────────────────
  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setTitle(`📂 Moderation History — ${target.user.tag}`)
    .setThumbnail(target.user.displayAvatarURL())
    .setFooter({ text: `User ID: ${uId} • Use !hexch to close this thread` })
    .setTimestamp();

  // Quick stats
  const strikes  = dm.read('strikes.json')[gId]?.[uId] ?? [];
  const warnings = dm.read('warnings.json')[gId]?.[uId] ?? [];
  const onWatch  = dm.read('watchlist.json')[gId]?.[uId];
  const flagged  = dm.read('flagged.json')[gId]?.[uId];
  const blisted  = dm.read('blacklist.json')[gId]?.[uId];

  embed.addFields(
    { name: '⚡ Strikes',   value: `${strikes.length}/3`,      inline: true },
    { name: '⚠️ Warnings',  value: `${warnings.length}`,        inline: true },
    { name: '👁️ Watchlist', value: onWatch ? 'Yes' : 'No',     inline: true },
    { name: '🚩 Flagged',   value: flagged  ? 'Yes' : 'No',    inline: true },
    { name: '🚫 Blacklist', value: blisted  ? 'Yes' : 'No',    inline: true },
    { name: 'Joined',       value: target.joinedAt ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>` : 'Unknown', inline: true },
  );

  if (!history.length) {
    embed.setDescription('✅ No moderation actions on record for this user.');
  } else {
    embed.setDescription(`**${history.length}** moderation action(s) on record.`);

    // Group by action type for summary
    const actionCounts = {};
    for (const entry of history) {
      actionCounts[entry.action] = (actionCounts[entry.action] ?? 0) + 1;
    }
    const summaryLines = Object.entries(actionCounts)
      .map(([action, count]) => `• **${action}** × ${count}`)
      .join('\n');
    embed.addFields({ name: 'Summary', value: summaryLines });

    // Recent 10 actions in detail
    const recent = history.slice(-10).reverse();
    const actionLines = recent.map((e, i) => {
      const ts = Math.floor(e.timestamp / 1000);
      return `**${i + 1}.** \`${e.action}\` — ${e.reason}\n` +
             `    › by **${e.moderator}** • <t:${ts}:R>`;
    }).join('\n\n');
    embed.addFields({ name: `Recent Actions (last ${recent.length})`, value: actionLines });

    if (history.length > 10) {
      embed.addFields({ name: 'Note', value: `Showing last 10 of ${history.length} total actions.` });
    }
  }

  // ── Create or reuse private thread ──────────────────────────────────────────
  try {
    // Close any existing thread for this user
    const existingThreadId = activeThreads[gId]?.[uId];
    if (existingThreadId) {
      const existingThread = message.guild.channels.cache.get(existingThreadId);
      if (existingThread) {
        await existingThread.delete('New history thread opened').catch(() => {});
      }
    }

    // Create a new private thread in the current channel
    const thread = await message.channel.threads.create({
      name: `hex-history-${target.user.username.slice(0, 20)}`,
      autoArchiveDuration: 60,
      type: ChannelType.PrivateThread,
      reason: `Mod history for ${target.user.tag}`,
    });

    activeThreads[gId] ??= {};
    activeThreads[gId][uId] = thread.id;

    // Store in data so it survives restarts
    const td = dm.read('tempRoles.json'); // reuse file for thread tracking
    td[`thread_${gId}_${uId}`] = { threadId: thread.id, openedBy: message.author.id };
    dm.write('tempRoles.json', td);

    await thread.members.add(message.author.id);
    await thread.send({ embeds: [embed] });

    await message.reply(`📂 History thread created: ${thread}. Type \`!hexch\` inside to close it.`);
  } catch (err) {
    console.error('[hexhistory] Thread creation failed:', err.message);
    // Fallback: reply directly if threads not supported
    await message.reply({ embeds: [embed] });
  }
}

// ─── !hexch → close the history thread ───────────────────────────────────────

async function handleHexch(message) {
  if (!message.channel.isThread()) {
    return message.reply('❌ Use this command inside a history thread to close it.');
  }
  if (!message.channel.name.startsWith('hex-history-')) {
    return message.reply('❌ This is not a HexCore history thread.');
  }
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    return message.reply('❌ You need Moderate Members permission to close this thread.');
  }

  await message.reply('🔒 Closing history thread…');

  // Clean up tracking data
  const td = dm.read('tempRoles.json');
  for (const key of Object.keys(td)) {
    if (td[key]?.threadId === message.channel.id) {
      delete td[key];
      break;
    }
  }
  dm.write('tempRoles.json', td);

  // Clean up in-memory tracking
  for (const gId of Object.keys(activeThreads)) {
    for (const uId of Object.keys(activeThreads[gId])) {
      if (activeThreads[gId][uId] === message.channel.id) {
        delete activeThreads[gId][uId];
      }
    }
  }

  setTimeout(() => message.channel.delete('Closed by moderator via !hexch').catch(() => {}), 1500);
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'hexhistory': return handleHexhistory(message, args);
      case 'hexch':      return handleHexch(message);
    }
  } catch (err) {
    console.error(`[History] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute };
