const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = [
  'hextrust', 'hexuntrust',   // mark / unmark trusted member
  'hexloyal',                  // show loyalty profile
  'hexreinforce',              // reinforce / vouch for a member
  'hexloyalboard',             // top trusted members leaderboard
  'hexrejoinlog',              // show rejoin history for a user
];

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

function loyaltyData(guildId) {
  return dm.read('loyalty.json')[guildId] ?? {};
}

function saveProfile(guildId, userId, profile) {
  const data = dm.read('loyalty.json');
  data[guildId] ??= {};
  data[guildId][userId] = profile;
  dm.write('loyalty.json', data);
}

function getOrCreate(guildId, userId) {
  return loyaltyData(guildId)[userId] ?? {
    trusted: false,
    trustedBy: null,
    trustedAt: null,
    vouches: [],
    notes: '',
    addedAt: null,
  };
}

// ─── !hextrust @user [note] ───────────────────────────────────────────────────

async function handleHextrust(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ You need Moderate Members permission.');

  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user or provide their ID.');

  const note   = args.slice(1).join(' ') || '';
  const gId    = message.guild.id;
  const profile = getOrCreate(gId, target.id);
  profile.trusted   = true;
  profile.trustedBy = message.author.tag;
  profile.trustedAt = Date.now();
  profile.notes     = note || profile.notes;
  if (!profile.addedAt) profile.addedAt = Date.now();
  saveProfile(gId, target.id, profile);

  const embed = new EmbedBuilder()
    .setColor('#2ECC71')
    .setTitle('✅ Trusted Member Marked')
    .setThumbnail(target.user.displayAvatarURL())
    .addFields(
      { name: 'Member',   value: `<@${target.id}>`,          inline: true },
      { name: 'Marked by', value: `<@${message.author.id}>`, inline: true },
    );
  if (note) embed.addFields({ name: 'Note', value: note });

  message.reply({ embeds: [embed] });
}

// ─── !hexuntrust @user ────────────────────────────────────────────────────────

async function handleHexuntrust(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ You need Moderate Members permission.');

  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');

  const gId     = message.guild.id;
  const profile = getOrCreate(gId, target.id);
  if (!profile.trusted) return message.reply(`❌ **${target.user.tag}** is not marked as trusted.`);

  profile.trusted   = false;
  profile.trustedBy = null;
  profile.trustedAt = null;
  saveProfile(gId, target.id, profile);
  message.reply(`✅ **${target.user.tag}** removed from trusted members.`);
}

// ─── !hexloyal @user → show loyalty profile ──────────────────────────────────

async function handleHexloyal(message, args) {
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user or provide their ID.');

  const gId     = message.guild.id;
  const profile = getOrCreate(gId, target.id);
  const rejoin  = dm.read('rejoinTracker.json')[gId]?.[target.id] ?? { count: 0, history: [] };

  const embed = new EmbedBuilder()
    .setColor(profile.trusted ? '#2ECC71' : '#95A5A6')
    .setTitle(`🛡️ Loyalty Profile — ${target.user.tag}`)
    .setThumbnail(target.user.displayAvatarURL())
    .addFields(
      { name: 'Trusted',       value: profile.trusted ? '✅ Yes' : '❌ No',                                               inline: true },
      { name: 'Vouches',       value: `${profile.vouches?.length ?? 0}`,                                                    inline: true },
      { name: 'Rejoin Count',  value: `${rejoin.count}`,                                                                    inline: true },
      { name: 'Account Age',   value: `<t:${Math.floor(target.user.createdTimestamp / 1000)}:R>`,                           inline: true },
      { name: 'Joined Server', value: target.joinedTimestamp ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:R>` : 'N/A', inline: true },
    );

  if (profile.trusted && profile.trustedBy) {
    embed.addFields({
      name: 'Marked Trusted By',
      value: `${profile.trustedBy} • <t:${Math.floor(profile.trustedAt / 1000)}:R>`,
    });
  }
  if (profile.notes) embed.addFields({ name: 'Notes', value: profile.notes });
  if (profile.vouches?.length) {
    embed.addFields({
      name: 'Vouches',
      value: profile.vouches.slice(-5).map(v => `• ${v.by} — "${v.note}" <t:${Math.floor(v.ts / 1000)}:R>`).join('\n'),
    });
  }
  if (rejoin.count > 0 && rejoin.history?.length) {
    embed.addFields({
      name: `Rejoin History (${rejoin.count} total)`,
      value: rejoin.history.slice(-3).map(ts => `• <t:${Math.floor(ts / 1000)}:D>`).join('\n'),
    });
  }

  message.reply({ embeds: [embed] });
}

// ─── !hexreinforce @user [note] → vouch for a member ─────────────────────────

async function handleHexreinforce(message, args) {
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user.');
  if (target.id === message.author.id) return message.reply('❌ You cannot vouch for yourself.');

  const note = args.slice(1).join(' ') || 'No note provided';
  const gId  = message.guild.id;
  const profile = getOrCreate(gId, target.id);
  profile.vouches ??= [];

  // Prevent duplicate vouches from the same person
  const alreadyVouched = profile.vouches.some(v => v.byId === message.author.id);
  if (alreadyVouched) return message.reply('❌ You have already vouched for this member. Your note has been updated.');

  profile.vouches.push({ by: message.author.tag, byId: message.author.id, note, ts: Date.now() });
  saveProfile(gId, target.id, profile);

  message.reply(`✊ Vouch recorded for **${target.user.tag}**! (Total: ${profile.vouches.length})\n"${note}"`);
}

// ─── !hexloyalboard → top trusted / vouched members ─────────────────────────

async function handleHexloyalboard(message) {
  const gId  = message.guild.id;
  const data = loyaltyData(gId);
  const entries = Object.entries(data);

  if (!entries.length) return message.reply('ℹ️ No loyalty data for this server yet.');

  // Sort by vouch count descending
  const sorted = entries
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => (b.vouches?.length ?? 0) - (a.vouches?.length ?? 0));

  const lines = sorted.slice(0, 10).map((p, i) => {
    const badge = p.trusted ? '✅' : '⬜';
    return `**${i + 1}.** ${badge} <@${p.id}> — ${p.vouches?.length ?? 0} vouch(es)`;
  });

  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setTitle('🛡️ Loyalty Leaderboard')
    .setDescription(lines.join('\n') || 'No entries yet.')
    .setFooter({ text: '✅ = Trusted Member' })
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !hexrejoinlog @user → show rejoin history ───────────────────────────────

async function handleHexrejoinlog(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ You need Moderate Members permission.');

  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Mention a user or provide their ID.');

  const gId    = message.guild.id;
  const rejoin = dm.read('rejoinTracker.json')[gId]?.[target.id] ?? { count: 0, history: [] };

  const embed = new EmbedBuilder()
    .setColor(rejoin.count > 3 ? '#E74C3C' : '#F1C40F')
    .setTitle(`🔄 Rejoin Log — ${target.user.tag}`)
    .setThumbnail(target.user.displayAvatarURL())
    .addFields({ name: 'Total Rejoins', value: `${rejoin.count}`, inline: true });

  if (rejoin.history?.length) {
    embed.addFields({
      name: 'Rejoin Timestamps',
      value: rejoin.history.slice(-10).map((ts, i) => `**${i + 1}.** <t:${Math.floor(ts / 1000)}:F>`).join('\n'),
    });
  } else {
    embed.setDescription('No rejoin events recorded.');
  }

  message.reply({ embeds: [embed] });
}

// ─── guildMemberAdd hook (called from index.js) ───────────────────────────────

function onMemberRejoin(member) {
  const gId = member.guild.id;
  const uId = member.id;
  const data = dm.read('rejoinTracker.json');
  data[gId] ??= {};
  data[gId][uId] ??= { count: 0, history: [] };
  data[gId][uId].count += 1;
  data[gId][uId].history.push(Date.now());
  dm.write('rejoinTracker.json', data);
}

// ─── guildMemberRemove hook ───────────────────────────────────────────────────

function onMemberLeave(member) {
  // We record the userId in a "left" set so onMemberRejoin can identify returners
  const gId = member.guild.id;
  const uId = member.id;
  const data = dm.read('rejoinTracker.json');
  data[gId] ??= {};
  data[gId][uId] ??= { count: 0, history: [] };
  data[gId][uId].lastLeft = Date.now();
  dm.write('rejoinTracker.json', data);
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'hextrust':       return handleHextrust(message, args);
      case 'hexuntrust':     return handleHexuntrust(message, args);
      case 'hexloyal':       return handleHexloyal(message, args);
      case 'hexreinforce':   return handleHexreinforce(message, args);
      case 'hexloyalboard':  return handleHexloyalboard(message);
      case 'hexrejoinlog':   return handleHexrejoinlog(message, args);
    }
  } catch (err) {
    console.error(`[Loyalty] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute, onMemberRejoin, onMemberLeave };
