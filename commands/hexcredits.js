const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = [
  // ── Economy ─────────────────────────────────────────────────────────────
  'hexbal', 'hextop', 'hexpay', 'hexgive', 'hextake',
  // ── Shop ────────────────────────────────────────────────────────────────
  'hexshop', 'hexbuy', 'hexadditem', 'hexremoveitem',
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getBalance(guildId, userId) {
  return dm.read('hexCredits.json')[guildId]?.[userId] ?? 0;
}

function setBalance(guildId, userId, amount) {
  const data = dm.read('hexCredits.json');
  data[guildId] ??= {};
  data[guildId][userId] = Math.max(0, Math.floor(amount));
  dm.write('hexCredits.json', data);
}

function addCredits(guildId, userId, amount) {
  setBalance(guildId, userId, getBalance(guildId, userId) + amount);
}

function deductCredits(guildId, userId, amount) {
  setBalance(guildId, userId, getBalance(guildId, userId) - amount);
}

function getShop(guildId) {
  const data = dm.read('hexShop.json');
  data[guildId] ??= { items: [], nextId: 1 };
  return data;
}

function saveShop(data) {
  dm.write('hexShop.json', data);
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

// ─── !hexbal [@user] → show balance ──────────────────────────────────────────

async function handleHexbal(message, args) {
  let target = await resolveMember(message, args);
  const isSelf = !target || target.id === message.author.id;
  if (!target) target = message.member;

  const gId = message.guild.id;
  const bal = getBalance(gId, target.id);

  const embed = new EmbedBuilder()
    .setColor('#7B2FBE')
    .setTitle(`💎 Hex Credits${isSelf ? '' : ` — ${target.user.tag}`}`)
    .setThumbnail(target.user.displayAvatarURL())
    .setDescription(`**${isSelf ? 'You have' : `${target.displayName} has`} ⬡ ${bal.toLocaleString()} Hex Credits**`)
    .setFooter({ text: 'Earn by chatting, voice chat, completing ops & inviting members' })
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !hextop → credits leaderboard ───────────────────────────────────────────

async function handleHextop(message) {
  const gId   = message.guild.id;
  const data  = dm.read('hexCredits.json')[gId] ?? {};
  const sorted = Object.entries(data)
    .map(([id, bal]) => ({ id, bal: bal ?? 0 }))
    .sort((a, b) => b.bal - a.bal)
    .slice(0, 10);

  if (!sorted.length) return message.reply('ℹ️ Nobody has earned any Hex Credits yet.');

  const medals = ['🥇', '🥈', '🥉'];
  const lines  = await Promise.all(sorted.map(async (e, i) => {
    const member = message.guild.members.cache.get(e.id);
    const name   = member?.displayName ?? e.id;
    const prefix = medals[i] ?? `**${i + 1}.**`;
    return `${prefix} ${name} — ⬡ ${e.bal.toLocaleString()}`;
  }));

  const embed = new EmbedBuilder()
    .setColor('#F1C40F')
    .setTitle('💎 Hex Credits Leaderboard')
    .setDescription(lines.join('\n'))
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !hexpay @user <amount> → transfer credits ───────────────────────────────

async function handleHexpay(message, args) {
  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Usage: `!hexpay @user <amount>`');
  if (target.id === message.author.id) return message.reply('❌ You cannot pay yourself.');

  const amount = parseInt(args[1]);
  if (!Number.isFinite(amount) || amount < 1) return message.reply('❌ Provide a valid positive amount.');

  const gId   = message.guild.id;
  const senderBal = getBalance(gId, message.author.id);
  if (senderBal < amount) return message.reply(`❌ Insufficient credits. You have ⬡ ${senderBal}.`);

  deductCredits(gId, message.author.id, amount);
  addCredits(gId, target.id, amount);

  const embed = new EmbedBuilder()
    .setColor('#2ECC71')
    .setTitle('💸 Credits Transferred')
    .addFields(
      { name: 'From',   value: `<@${message.author.id}>`, inline: true },
      { name: 'To',     value: `<@${target.id}>`,          inline: true },
      { name: 'Amount', value: `⬡ ${amount.toLocaleString()}`, inline: true },
    )
    .setTimestamp();

  message.reply({ embeds: [embed] });
  target.user.send(`💸 You received ⬡ ${amount.toLocaleString()} Hex Credits from **${message.author.tag}** in **${message.guild.name}**!`).catch(() => {});
}

// ─── !hexgive @user <amount> [reason] → admin give ───────────────────────────

async function handleHexgive(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can give credits.');

  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Usage: `!hexgive @user <amount>`');

  const amount = parseInt(args[1]);
  if (!Number.isFinite(amount) || amount < 1) return message.reply('❌ Provide a valid amount.');
  const reason = args.slice(2).join(' ') || 'Staff grant';

  addCredits(message.guild.id, target.id, amount);
  message.reply(`✅ Gave **${target.user.tag}** ⬡ ${amount.toLocaleString()} Hex Credits. (${reason})`);
  target.user.send(`🎁 You received ⬡ ${amount.toLocaleString()} Hex Credits in **${message.guild.name}**! Reason: ${reason}`).catch(() => {});
}

// ─── !hextake @user <amount> [reason] → admin take ───────────────────────────

async function handleHextake(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can take credits.');

  const target = await resolveMember(message, args);
  if (!target) return message.reply('❌ Usage: `!hextake @user <amount>`');

  const amount = parseInt(args[1]);
  if (!Number.isFinite(amount) || amount < 1) return message.reply('❌ Provide a valid amount.');
  const reason = args.slice(2).join(' ') || 'Staff deduction';

  deductCredits(message.guild.id, target.id, amount);
  message.reply(`✅ Removed ⬡ ${amount.toLocaleString()} credits from **${target.user.tag}**. (${reason})`);
}

// ─── !hexshop → list shop items ──────────────────────────────────────────────

async function handleHexshop(message) {
  const gId   = message.guild.id;
  const data  = getShop(gId);
  const items = data[gId].items ?? [];

  if (!items.length) return message.reply('🛒 The shop has no items yet. Staff can add items with `!hexadditem`.');

  const userBal = getBalance(gId, message.author.id);
  const lines   = items.map(item => {
    const canAfford = userBal >= item.price ? '✅' : '❌';
    const stock     = item.stock === -1 ? '∞' : item.stock;
    return `**#${item.id}** ${item.emoji ?? '🔹'} **${item.name}** — ⬡ ${item.price.toLocaleString()} ${canAfford}\n> ${item.description}  •  Stock: ${stock}`;
  });

  const embed = new EmbedBuilder()
    .setColor('#9B59B6')
    .setTitle(`🛒 Hex Shop — ${message.guild.name}`)
    .setDescription(lines.join('\n\n'))
    .setFooter({ text: `Your balance: ⬡ ${userBal.toLocaleString()} • Use !hexbuy <id> to purchase` })
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !hexbuy <itemId> → purchase an item ─────────────────────────────────────

async function handleHexbuy(message, args) {
  const itemId = parseInt(args[0]);
  if (!itemId) return message.reply('❌ Usage: `!hexbuy <itemId>`');

  const gId  = message.guild.id;
  const data = getShop(gId);
  const item = (data[gId].items ?? []).find(i => i.id === itemId);
  if (!item) return message.reply(`❌ Item #${itemId} not found. Check the shop with \`!hexshop\`.`);
  if (item.stock === 0) return message.reply('❌ That item is out of stock.');

  const bal = getBalance(gId, message.author.id);
  if (bal < item.price) return message.reply(`❌ Insufficient credits. You need ⬡ ${item.price.toLocaleString()} but have ⬡ ${bal.toLocaleString()}.`);

  deductCredits(gId, message.author.id, item.price);
  if (item.stock > 0) {
    item.stock -= 1;
    saveShop(data);
  }

  // Grant role reward if configured
  if (item.roleId) {
    const role = message.guild.roles.cache.get(item.roleId);
    if (role) {
      await message.member.roles.add(role).catch(() => {});
    }
  }

  // Temp role (expires in item.duration minutes)
  if (item.roleId && item.duration) {
    const tempRoles = dm.read('tempRoles.json');
    tempRoles[`${gId}_${message.author.id}_${item.roleId}`] = {
      expiresAt: Date.now() + item.duration * 60_000,
      guildId: gId, userId: message.author.id, roleId: item.roleId,
    };
    dm.write('tempRoles.json', tempRoles);
  }

  const embed = new EmbedBuilder()
    .setColor('#2ECC71')
    .setTitle(`🛒 Purchase Successful!`)
    .addFields(
      { name: 'Item',    value: `${item.emoji ?? '🔹'} ${item.name}`,              inline: true },
      { name: 'Paid',    value: `⬡ ${item.price.toLocaleString()}`,                inline: true },
      { name: 'Balance', value: `⬡ ${(bal - item.price).toLocaleString()}`,         inline: true },
    )
    .setDescription(item.roleId ? `✅ Role <@&${item.roleId}> has been granted.` : `✅ ${item.description}`)
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── !hexadditem <name> | <desc> | <price> [role:<roleId>] [emoji:<e>] ────────

async function handleHexadditem(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can add shop items.');

  const full = args.join(' ');
  const parts = full.split('|').map(s => s.trim());
  if (parts.length < 3) return message.reply([
    '❌ Usage: `!hexadditem <name> | <description> | <price> [role:@role] [emoji:🔹]`',
    'Example: `!hexadditem VIP Access | Temporary VIP role for 7 days | 2000 role:@VIP emoji:👑`',
  ].join('\n'));

  const [name, description, priceSection] = parts;
  const priceParts = priceSection.split(' ');
  const price = parseInt(priceParts[0]);
  if (!Number.isFinite(price) || price < 0) return message.reply('❌ Invalid price.');

  // Parse optional flags
  const roleMatch  = full.match(/role:<@&?(\d{17,20})>/);
  const emojiMatch = full.match(/emoji:(\S+)/);
  const durMatch   = full.match(/duration:(\d+)/); // duration in minutes
  const idMatch    = full.match(/id:(\d+)/);       // manual ID override

  const roleId   = roleMatch ? roleMatch[1] : null;
  const emoji    = emojiMatch ? emojiMatch[1] : null;
  const duration = durMatch ? parseInt(durMatch[1]) : null;

  const gId  = message.guild.id;
  const data = getShop(gId);
  data[gId].items ??= [];

  let newId;
  if (idMatch) {
    const requestedId = parseInt(idMatch[1]);
    if (data[gId].items.some(i => i.id === requestedId))
      return message.reply(`❌ An item with ID #${requestedId} already exists. Choose a different ID or remove the \`id:\` flag to auto-assign.`);
    newId = requestedId;
    // Keep nextId ahead of any manually assigned IDs
    if (requestedId >= data[gId].nextId) data[gId].nextId = requestedId + 1;
  } else {
    newId = data[gId].nextId++;
  }

  data[gId].items.push({ id: newId, name, description, price, roleId, emoji, duration, stock: -1 });
  saveShop(data);

  message.reply(`✅ Item **${name}** added to the shop! (ID: #${newId}, Price: ⬡ ${price.toLocaleString()}${roleId ? `, Role: <@&${roleId}>` : ''})`);
}

// ─── !hexremoveitem <itemId> ─────────────────────────────────────────────────

async function handleHexremoveitem(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers))
    return message.reply('❌ Only staff can remove shop items.');

  const itemId = parseInt(args[0]);
  if (!itemId) return message.reply('❌ Usage: `!hexremoveitem <itemId>`');

  const gId  = message.guild.id;
  const data = getShop(gId);
  const idx  = (data[gId].items ?? []).findIndex(i => i.id === itemId);
  if (idx === -1) return message.reply(`❌ Item #${itemId} not found.`);

  const [removed] = data[gId].items.splice(idx, 1);
  saveShop(data);
  message.reply(`✅ Removed **${removed.name}** from the shop.`);
}

// ─── Passive XP earning (called from index.js on messageCreate) ───────────────

function onMessage(message) {
  if (message.author.bot || !message.guild) return;
  const gId = message.guild.id;
  addCredits(gId, message.author.id, 1); // 1 credit per message
}

// ─── Voice join/leave earning (called from index.js voiceStateUpdate) ─────────

const voiceSessions = new Map(); // userId_guildId → joinTimestamp

function onVoiceJoin(member) {
  voiceSessions.set(`${member.id}_${member.guild.id}`, Date.now());
}

function onVoiceLeave(member) {
  const key = `${member.id}_${member.guild.id}`;
  const joined = voiceSessions.get(key);
  if (!joined) return;
  voiceSessions.delete(key);
  const minutesSpent = Math.floor((Date.now() - joined) / 60_000);
  if (minutesSpent >= 1) {
    addCredits(member.guild.id, member.id, minutesSpent); // 1 credit per minute in voice
  }
}

// ─── Temp role expiry checker (called from setInterval in index.js) ────────────

async function checkTempRoles(client) {
  const data = dm.read('tempRoles.json');
  const now  = Date.now();
  let changed = false;

  for (const [key, entry] of Object.entries(data)) {
    if (!entry.expiresAt) continue; // skip thread tracking entries
    if (now >= entry.expiresAt) {
      const guild  = client.guilds.cache.get(entry.guildId);
      const member = guild?.members.cache.get(entry.userId);
      const role   = guild?.roles.cache.get(entry.roleId);
      if (member && role) {
        await member.roles.remove(role).catch(() => {});
      }
      delete data[key];
      changed = true;
    }
  }

  if (changed) dm.write('tempRoles.json', data);
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'hexbal':         return handleHexbal(message, args);
      case 'hextop':         return handleHextop(message);
      case 'hexpay':         return handleHexpay(message, args);
      case 'hexgive':        return handleHexgive(message, args);
      case 'hextake':        return handleHextake(message, args);
      case 'hexshop':        return handleHexshop(message);
      case 'hexbuy':         return handleHexbuy(message, args);
      case 'hexadditem':     return handleHexadditem(message, args);
      case 'hexremoveitem':  return handleHexremoveitem(message, args);
    }
  } catch (err) {
    console.error(`[HexCredits] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute, onMessage, onVoiceJoin, onVoiceLeave, checkTempRoles, addCredits };
