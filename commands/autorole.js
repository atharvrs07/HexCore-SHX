const { PermissionFlagsBits } = require('discord.js');
const dm = require('../utils/dataManager');

const commands = ['setautorole', 'removeautorole'];

// Called by the guildMemberAdd event in index.js
async function handleMemberJoin(member) {
  const roleId = dm.read('guildConfig.json')[member.guild.id]?.autoRole;
  if (!roleId) return;
  const role = member.guild.roles.cache.get(roleId);
  if (role) await member.roles.add(role).catch(() => {});
}

async function handleSetAutoRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ You need Administrator permission.');

  const role = message.mentions.roles.first();
  if (!role) return message.reply('❌ Please mention a role.');

  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).autoRole = role.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Auto-role set to **${role.name}**. New members will receive this role on join.`);
}

async function handleRemoveAutoRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ You need Administrator permission.');

  const config = dm.read('guildConfig.json');
  if (config[message.guild.id]) delete config[message.guild.id].autoRole;
  dm.write('guildConfig.json', config);
  message.reply('✅ Auto-role disabled.');
}

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'setautorole':    return handleSetAutoRole(message, args);
      case 'removeautorole': return handleRemoveAutoRole(message, args);
    }
  } catch (err) {
    console.error(`[AutoRole] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute, handleMemberJoin };
