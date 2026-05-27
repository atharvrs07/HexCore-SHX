const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = [
  'hexop',         // create a new op
  'hexopassign',   // assign op to a member
  'hexopcomplete', // mark op as completed
  'hexopcancel',   // cancel / fail an op
  'hexops',        // list all active ops
  'hexopview',     // view details of a specific op
  'myops',         // show your assigned ops
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getOpsData(guildId) {
  const data = dm.read('secretOps.json');
  data[guildId] ??= { ops: [], nextId: 1 };
  return data;
}

function saveOpsData(data) {
  dm.write('secretOps.json', data);
}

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

function opStatusEmoji(status) {
  return { active: '🟢', completed: '✅', cancelled: '❌', failed: '🔴' }[status] ?? '⬜';
}

// ─── !hexop <title> | <description> [reward:<credits>] ───────────────────────

async function handleHexop(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can create ops.');

  const fullText = args.join(' ');
  if (!fullText) return message.reply([
    '❌ Usage: `!hexop <title> | <description> [reward:<credits>]`',
    'Example: `!hexop Recon Mission | Scout the enemy base reward:500`',
  ].join('\n'));

  // Parse: "Title | Description reward:500"
  const [titlePart, ...rest] = fullText.split('|');
  const title = titlePart.trim();
  const remainder = rest.join('|').trim();

  // Extract reward
  const rewardMatch = remainder.match(/reward:(\d+)/i);
  const reward = rewardMatch ? parseInt(rewardMatch[1]) : 0;
  const description = remainder.replace(/reward:\d+/i, '').trim() || 'No description provided.';

  const gId = message.guild.id;
  const data = getOpsData(gId);
  const opId = data[gId].nextId++;
  data[gId].ops.push({
    id: opId,
    title,
    description,
    reward,
    status: 'active',
    createdBy: message.author.tag,
    createdById: message.author.id,
    assignedTo: [],
    createdAt: Date.now(),
    completedAt: null,
  });
  saveOpsData(data);

  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setTitle(`🕵️ SECRET OP #${opId} CREATED`)
    .setDescription(`> ${description}`)
    .addFields(
      { name: '🎯 Mission',     value: title,            inline: true },
      { name: '💎 Reward',      value: reward > 0 ? `⬡ ${reward} credits` : 'None', inline: true },
      { name: '📌 Status',      value: '🟢 Active',       inline: true },
      { name: 'Created By',     value: `<@${message.author.id}>`, inline: true },
    )
    .setFooter({ text: `Op ID: ${opId} • Use !hexopassign ${opId} @member to assign` })
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !hexopassign <opId> @member ─────────────────────────────────────────────

async function handleHexopassign(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can assign ops.');

  const opId = parseInt(args[0]);
  if (!opId) return message.reply('❌ Usage: `!hexopassign <opId> @member`');

  const target = await resolveMember(message, args.slice(1));
  if (!target) return message.reply('❌ Mention a member to assign.');

  const gId  = message.guild.id;
  const data = getOpsData(gId);
  const op   = data[gId].ops.find(o => o.id === opId);
  if (!op) return message.reply(`❌ Op #${opId} not found.`);
  if (op.status !== 'active') return message.reply(`❌ Op #${opId} is not active.`);
  if (op.assignedTo.includes(target.id)) return message.reply(`❌ **${target.user.tag}** is already assigned to this op.`);

  op.assignedTo.push(target.id);
  saveOpsData(data);

  const embed = new EmbedBuilder()
    .setColor('#9B59B6')
    .setTitle(`🕵️ Op #${opId} — Assignment`)
    .setDescription(`**${target.user.tag}** has been assigned to **${op.title}**.`)
    .addFields(
      { name: '🎯 Mission', value: op.title,   inline: true },
      { name: '💎 Reward',  value: op.reward > 0 ? `⬡ ${op.reward} credits` : 'None', inline: true },
    )
    .setTimestamp();

  message.reply({ embeds: [embed] });
  target.user.send(
    `🕵️ You have been assigned to **Secret Op #${opId}**: **${op.title}**\n\n${op.description}\n\nReward: ${op.reward > 0 ? `⬡ ${op.reward} credits` : 'None'}\n\nGood luck, agent.`
  ).catch(() => {});
}

// ─── !hexopcomplete <opId> [@member] ─────────────────────────────────────────

async function handleHexopcomplete(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can mark ops as completed.');

  const opId = parseInt(args[0]);
  if (!opId) return message.reply('❌ Usage: `!hexopcomplete <opId>`');

  const gId  = message.guild.id;
  const data = getOpsData(gId);
  const op   = data[gId].ops.find(o => o.id === opId);
  if (!op) return message.reply(`❌ Op #${opId} not found.`);
  if (op.status !== 'active') return message.reply(`❌ Op #${opId} is already ${op.status}.`);

  op.status      = 'completed';
  op.completedAt = Date.now();
  op.completedBy = message.author.tag;

  // Award credits to all assigned members
  const creditsData = dm.read('hexCredits.json');
  creditsData[gId] ??= {};
  const rewardedMembers = [];

  if (op.reward > 0 && op.assignedTo.length > 0) {
    for (const memberId of op.assignedTo) {
      creditsData[gId][memberId] = (creditsData[gId][memberId] ?? 0) + op.reward;
      rewardedMembers.push(memberId);
    }
    dm.write('hexCredits.json', creditsData);
  }

  saveOpsData(data);

  const embed = new EmbedBuilder()
    .setColor('#2ECC71')
    .setTitle(`✅ Secret Op #${opId} — COMPLETED`)
    .setDescription(`**${op.title}** has been marked as completed.`)
    .addFields(
      { name: '💎 Reward Distributed',  value: op.reward > 0 ? `⬡ ${op.reward} to ${rewardedMembers.length} agent(s)` : 'None', inline: true },
      { name: 'Completed By',           value: `<@${message.author.id}>`, inline: true },
    )
    .setTimestamp();

  if (rewardedMembers.length) {
    embed.addFields({
      name: 'Agents Rewarded',
      value: rewardedMembers.map(id => `<@${id}>`).join(', '),
    });
  }

  message.reply({ embeds: [embed] });

  // DM assigned members
  for (const memberId of op.assignedTo) {
    const member = message.guild.members.cache.get(memberId);
    if (member) {
      member.user.send(
        `✅ **Secret Op #${opId}: ${op.title}** has been marked complete!\n${op.reward > 0 ? `You received ⬡ ${op.reward} Hex Credits.` : ''}`
      ).catch(() => {});
    }
  }
}

// ─── !hexopcancel <opId> [reason] ────────────────────────────────────────────

async function handleHexopcancel(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can cancel ops.');

  const opId = parseInt(args[0]);
  if (!opId) return message.reply('❌ Usage: `!hexopcancel <opId> [reason]`');

  const gId   = message.guild.id;
  const data  = getOpsData(gId);
  const op    = data[gId].ops.find(o => o.id === opId);
  if (!op) return message.reply(`❌ Op #${opId} not found.`);
  if (op.status !== 'active') return message.reply(`❌ Op #${opId} is already ${op.status}.`);

  const reason = args.slice(1).join(' ') || 'No reason provided';
  op.status       = 'cancelled';
  op.cancelledAt  = Date.now();
  op.cancelReason = reason;
  saveOpsData(data);

  message.reply(`❌ **Secret Op #${opId}: ${op.title}** has been cancelled. Reason: ${reason}`);
}

// ─── !hexops → list all active ops ───────────────────────────────────────────

async function handleHexops(message) {
  const gId  = message.guild.id;
  const data = getOpsData(gId);
  const ops  = data[gId].ops;

  if (!ops.length) return message.reply('ℹ️ No ops have been created yet. Use `!hexop` to create one.');

  const byStatus = { active: [], completed: [], cancelled: [], failed: [] };
  for (const op of ops) {
    (byStatus[op.status] ?? byStatus.cancelled).push(op);
  }

  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setTitle('🕵️ Secret Ops — Mission Board')
    .setTimestamp();

  if (byStatus.active.length) {
    embed.addFields({
      name: `🟢 Active Ops (${byStatus.active.length})`,
      value: byStatus.active.slice(0, 10).map(op =>
        `**#${op.id}** ${op.title} — ${op.assignedTo.length} agent(s) · ${op.reward > 0 ? `⬡ ${op.reward}` : 'No reward'}`
      ).join('\n'),
    });
  } else {
    embed.addFields({ name: '🟢 Active Ops', value: 'None active right now.' });
  }

  if (byStatus.completed.length) {
    embed.addFields({
      name: `✅ Completed (${byStatus.completed.length})`,
      value: byStatus.completed.slice(-5).map(op => `**#${op.id}** ${op.title}`).join('\n'),
    });
  }

  embed.setFooter({ text: `${ops.length} total ops created` });
  message.reply({ embeds: [embed] });
}

// ─── !hexopview <opId> ────────────────────────────────────────────────────────

async function handleHexopview(message, args) {
  const opId = parseInt(args[0]);
  if (!opId) return message.reply('❌ Usage: `!hexopview <opId>`');

  const gId  = message.guild.id;
  const data = getOpsData(gId);
  const op   = data[gId].ops.find(o => o.id === opId);
  if (!op) return message.reply(`❌ Op #${opId} not found.`);

  const embed = new EmbedBuilder()
    .setColor(op.status === 'completed' ? '#2ECC71' : op.status === 'active' ? '#7B2FBE' : '#95A5A6')
    .setTitle(`${opStatusEmoji(op.status)} Secret Op #${op.id} — ${op.title}`)
    .setDescription(op.description)
    .addFields(
      { name: '📌 Status',     value: `${opStatusEmoji(op.status)} ${op.status}`,    inline: true },
      { name: '💎 Reward',     value: op.reward > 0 ? `⬡ ${op.reward} credits` : 'None', inline: true },
      { name: '👥 Agents',     value: op.assignedTo.length ? op.assignedTo.map(id => `<@${id}>`).join(', ') : 'Unassigned', inline: true },
      { name: 'Created By',   value: op.createdBy,                inline: true },
      { name: 'Created',      value: `<t:${Math.floor(op.createdAt / 1000)}:R>`,     inline: true },
    )
    .setTimestamp();

  if (op.completedAt) {
    embed.addFields({ name: 'Completed', value: `<t:${Math.floor(op.completedAt / 1000)}:R>`, inline: true });
  }
  if (op.cancelReason) {
    embed.addFields({ name: 'Cancel Reason', value: op.cancelReason });
  }

  message.reply({ embeds: [embed] });
}

// ─── !myops → show your assigned ops ─────────────────────────────────────────

async function handleMyops(message) {
  const gId  = message.guild.id;
  const data = getOpsData(gId);
  const myOps = (data[gId].ops ?? []).filter(op =>
    op.status === 'active' && op.assignedTo.includes(message.author.id)
  );

  if (!myOps.length) return message.reply('ℹ️ You have no active ops assigned to you.');

  const embed = new EmbedBuilder()
    .setColor('#9B59B6')
    .setTitle('🕵️ Your Active Ops')
    .setDescription(
      myOps.map(op =>
        `**#${op.id} — ${op.title}**\n> ${op.description}\nReward: ${op.reward > 0 ? `⬡ ${op.reward}` : 'None'}`
      ).join('\n\n')
    )
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'hexop':          return handleHexop(message, args);
      case 'hexopassign':    return handleHexopassign(message, args);
      case 'hexopcomplete':  return handleHexopcomplete(message, args);
      case 'hexopcancel':    return handleHexopcancel(message, args);
      case 'hexops':         return handleHexops(message);
      case 'hexopview':      return handleHexopview(message, args);
      case 'myops':          return handleMyops(message);
    }
  } catch (err) {
    console.error(`[SecretOps] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute };
