const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = ['hextroll', 'settrollrole'];

// ─── Troll content pools ──────────────────────────────────────────────────────

const NICKNAMES = [
  'Professional Doofus',
  'Certified Gremlin',
  'Big Confusion',
  'Sneaky Noodle',
  'Walking Red Flag',
  'Local Menace',
  'Suspicious Individual',
  'Chaos Agent',
  'Lord of Nothing',
  'Professional Overthinker',
  'Unhinged Unit',
  'Village Clown',
  'Suspicious Activity',
  'Error 404: Brain',
  'Sir Talks Too Much',
];

const FAKE_BAN_REASONS = [
  'Being too suspicious',
  'Excessive vibes',
  'Unauthorized breathing',
  'Owning a suspicious username',
  'Crimes against the server',
  'Vibing without a permit',
];

const TAUNT_LINES = [
  '🎯 {user} was just flagged as today\'s most suspicious member.',
  '💀 {user}, the council has been watching you. Very closely.',
  '🕵️ Unusual activity detected from {user}... investigating.',
  '😂 {user} just tripped over nothing. We all saw it.',
  '👁️ {user} has been chosen. They do not know yet.',
  '🃏 Studies show that {user} is statistically the most unhinged person here.',
  '🚨 {user} was caught doing something. We won\'t say what.',
  '🤡 Attention: {user} has been demoted to Court Jester. Effective immediately.',
  '📋 HexCore internal report: {user} — threat level: extremely goofy.',
  '🔎 {user}\'s search history has been flagged for review by the SilentHex council.',
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ─── !settrollrole ────────────────────────────────────────────────────────────

async function handleSettrollrole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ Only administrators can set the troll role.');

  const role = message.mentions.roles.first() ?? message.guild.roles.cache.get(args[0]);
  if (!role) return message.reply('❌ Please mention a valid role. Usage: `!settrollrole @role`');

  const config = dm.read('guildConfig.json');
  config[message.guild.id] ??= {};
  config[message.guild.id].trollRole = role.id;
  dm.write('guildConfig.json', config);

  return message.reply(`✅ Troll role set to **${role.name}**. Members with this role can use \`!hextroll\`.`);
}

// ─── Troll effects ────────────────────────────────────────────────────────────

async function effectFakeBanDM(target, invoker, guild) {
  const reason = pick(FAKE_BAN_REASONS);
  await target.user.send(
    `🔨 **You have been permanently banned from ${guild.name}.**\n` +
    `**Reason:** ${reason}\n\n` +
    `If you believe this is a mistake, you may appeal at the official appeal channel.`
  ).catch(() => {});

  setTimeout(async () => {
    await target.user.send(
      `😂 lol jk, you got trolled by **${invoker.user.tag}**.\n` +
      `You're not actually banned. Relax. 💀`
    ).catch(() => {});
  }, 5_000);
}

async function effectNickname(target) {
  const original = target.nickname ?? null;
  const funny = pick(NICKNAMES);
  await target.setNickname(funny, 'hextroll').catch(() => {});
  setTimeout(async () => {
    await target.setNickname(original, 'hextroll restore').catch(() => {});
  }, 60_000);
}

async function effectVCChaos(target) {
  if (!target.voice?.channelId) return false;

  const roll = Math.floor(Math.random() * 3);

  if (roll === 0) {
    await target.voice.setMute(true, 'hextroll').catch(() => {});
    setTimeout(() => target.voice.setMute(false, 'hextroll restore').catch(() => {}), 8_000);
  } else if (roll === 1) {
    await target.voice.setDeafen(true, 'hextroll').catch(() => {});
    setTimeout(() => target.voice.setDeafen(false, 'hextroll restore').catch(() => {}), 8_000);
  } else {
    const voiceChannels = target.guild.channels.cache
      .filter(c => c.isVoiceBased() && c.id !== target.voice.channelId)
      .toJSON();
    if (voiceChannels.length > 0) {
      const dest = pick(voiceChannels);
      await target.voice.setChannel(dest, 'hextroll').catch(() => {});
    }
  }
  return true;
}

async function effectTaunt(message, target) {
  const line = pick(TAUNT_LINES).replace('{user}', `<@${target.id}>`);
  await message.channel.send(line).catch(() => {});
}

// ─── !hextroll ────────────────────────────────────────────────────────────────

async function handleHextroll(message, args) {
  const gId = message.guild.id;
  const gc  = dm.read('guildConfig.json')[gId] ?? {};

  if (!gc.trollRole)
    return message.reply('❌ No troll role configured. Ask an admin to run `!settrollrole @role`.');
  if (!message.member.roles.cache.has(gc.trollRole))
    return message.reply('❌ You don\'t have the troll role.');

  // Resolve target
  const targetId = message.mentions.members?.first()?.id ?? args[0]?.replace(/\D/g, '');
  if (!targetId) return message.reply('❌ Usage: `!hextroll @user`');
  const target = await message.guild.members.fetch(targetId).catch(() => null);
  if (!target) return message.reply('❌ Member not found.');
  if (target.user.bot) return message.reply('❌ You can\'t troll a bot.');
  if (target.id === message.author.id) return message.reply('❌ You can\'t troll yourself.');
  if (target.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ You can\'t troll an administrator.');

  // Pick 1–3 random effects
  const EFFECTS = ['fakeBan', 'nickname', 'vc', 'taunt'];
  const count   = Math.floor(Math.random() * 3) + 1; // 1, 2, or 3
  const chosen  = shuffle(EFFECTS).slice(0, count);

  for (const effect of chosen) {
    if (effect === 'fakeBan')  await effectFakeBanDM(target, message.member, message.guild);
    if (effect === 'nickname') await effectNickname(target);
    if (effect === 'vc')       await effectVCChaos(target);
    if (effect === 'taunt')    await effectTaunt(message, target);
  }

  // Minimal public confirmation (doesn't reveal what fired)
  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setDescription(`🃏 Troll deployed on <@${target.id}>.`)
    .setFooter({ text: `Trolled by ${message.author.tag}` })
    .setTimestamp();

  await message.reply({ embeds: [embed] });
}

// ─── exports ──────────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  if (command === 'hextroll')     return handleHextroll(message, args);
  if (command === 'settrollrole') return handleSettrollrole(message, args);
}

module.exports = { commands, execute };
