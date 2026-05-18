const { EmbedBuilder } = require('discord.js');
const dm = require('../utils/dataManager');

// ─── Placeholder replacer ─────────────────────────────────────────────────────

function format(template, member) {
  const now = new Date();
  const time = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
  const date = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return template
    .replace(/{user}/g,        `<@${member.id}>`)
    .replace(/{username}/g,    member.user.username)
    .replace(/{server}/g,      member.guild.name)
    .replace(/{memberCount}/g, member.guild.memberCount)
    .replace(/{time}/g,        time)
    .replace(/{date}/g,        date);
}

// ─── guildMemberAdd handler ───────────────────────────────────────────────────

async function handleMemberJoin(member) {
  const gc = dm.read('guildConfig.json')[member.guild.id] ?? {};
  if (!gc.welcomeChannel) return;

  const channel = member.guild.channels.cache.get(gc.welcomeChannel);
  if (!channel) return;

  const msgText = format(
    gc.welcomeMessage || 'Welcome to **{server}**, {user}! 🎉 You are member **#{memberCount}**.',
    member
  );

  if (gc.welcomeEmbed) {
    const titleText = gc.welcomeEmbedTitle
      ? format(gc.welcomeEmbedTitle, member)
      : `Welcome to ${member.guild.name}!`;

    const hexColor = (gc.welcomeEmbedColor || '#5865f2').replace('#', '');

    const embed = new EmbedBuilder()
      .setColor(parseInt(hexColor, 16))
      .setTitle(titleText)
      .setDescription(msgText)
      .setThumbnail(member.user.displayAvatarURL({ dynamic: true, size: 256 }))
      .setFooter({ text: `${member.guild.name} • Member #${member.guild.memberCount}` })
      .setTimestamp();

    channel.send({ embeds: [embed] }).catch(() => {});
  } else {
    channel.send(msgText).catch(() => {});
  }
}

module.exports = { handleMemberJoin };
