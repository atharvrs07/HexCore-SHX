const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

// Commands used to manage custom commands (distinct from the custom commands themselves)
const managementCommands = ['addcommand', 'deletecommand', 'listcommands'];

// ─── !addcommand <name> <response> ───────────────────────────────────────────

async function handleAddCommand(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply('❌ You need Administrator permission.');
  }

  const [name, ...parts] = args;
  if (!name || !parts.length) {
    return message.reply('❌ Usage: `!addcommand <name> <response>`');
  }

  const commandName = name.toLowerCase();
  if (managementCommands.includes(commandName)) {
    return message.reply('❌ That name is reserved for a built-in command.');
  }

  const response = parts.join(' ');
  const data = dm.read('customCommands.json');
  (data[message.guild.id] ??= {})[commandName] = response;
  dm.write('customCommands.json', data);

  message.reply(`✅ Custom command \`!${commandName}\` created.`);
}

// ─── !deletecommand <name> ───────────────────────────────────────────────────

async function handleDeleteCommand(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
    return message.reply('❌ You need Administrator permission.');
  }

  const name = args[0]?.toLowerCase();
  if (!name) return message.reply('❌ Usage: `!deletecommand <name>`');

  const data = dm.read('customCommands.json');
  if (!data[message.guild.id]?.[name]) {
    return message.reply(`❌ No custom command named \`!${name}\` found.`);
  }

  delete data[message.guild.id][name];
  dm.write('customCommands.json', data);
  message.reply(`✅ Custom command \`!${name}\` deleted.`);
}

// ─── !listcommands ───────────────────────────────────────────────────────────

async function handleListCommands(message) {
  const data  = dm.read('customCommands.json');
  const names = Object.keys(data[message.guild.id] ?? {});

  if (!names.length) return message.reply('No custom commands configured for this server.');

  const embed = new EmbedBuilder()
    .setColor('#5865F2')
    .setTitle('Custom Commands')
    .setDescription(names.map(n => `\`!${n}\``).join('  '))
    .setTimestamp();

  message.reply({ embeds: [embed] });
}

// ─── custom command execution (called from index.js as a fallback) ────────────

async function handleCustomCommand(command, message) {
  const data     = dm.read('customCommands.json');
  const response = data[message.guild.id]?.[command];
  if (response) await message.channel.send(response).catch(() => {});
}

// ─── dispatcher (management commands only) ───────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'addcommand':    return handleAddCommand(message, args);
      case 'deletecommand': return handleDeleteCommand(message, args);
      case 'listcommands':  return handleListCommands(message);
    }
  } catch (err) {
    console.error(`[CustomCommands] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { managementCommands, execute, handleCustomCommand };
