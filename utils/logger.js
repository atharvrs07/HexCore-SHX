const { EmbedBuilder } = require('discord.js');
const dm = require('./dataManager');

const ACTION_COLORS = {
  // Legacy
  Ban:           '#E74C3C',
  Kick:          '#E67E22',
  Mute:          '#95A5A6',
  Unmute:        '#2ECC71',
  Warn:          '#F1C40F',
  ClearWarnings: '#2ECC71',
  Timeout:       '#E67E22',
  Lock:          '#E74C3C',
  Unlock:        '#2ECC71',
  // HexCore custom commands
  'HexHammer (Ban)':        '#E74C3C',
  'VoidKick (Kick)':        '#E67E22',
  'Silence (Timeout)':      '#E67E22',
  'HexGhost (Silent Mute)': '#95A5A6',
  'ShadowMute (Silent Mute)':'#95A5A6',
  'HexUnghost (Unmute)':    '#2ECC71',
  'HexJail':                '#8E44AD',
  'HexFree':                '#2ECC71',
  'HexFreeze (Lock)':       '#3498DB',
  'HexThaw (Unlock)':       '#1ABC9C',
  'HexCleanse':             '#3498DB',
  'HexGhost':               '#95A5A6',
  'HexWatch':               '#F39C12',
  'HexUnwatch':             '#2ECC71',
  'HexMark (Flag)':         '#E74C3C',
  'HexUnmark':              '#2ECC71',
  'HexExile':               '#8E44AD',
  'HexReturn':              '#2ECC71',
  'HexCourt':               '#9B59B6',
  'HexReport':              '#E67E22',
  'Blacklist':              '#E74C3C',
  'Auto-Ban (3 Strikes)':   '#E74C3C',
};

async function logMod(client, guildId, action) {
  const config = dm.read('guildConfig.json');
  const logChannelId = config[guildId]?.modLogChannel;
  if (!logChannelId) return;

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;

  const channel = guild.channels.cache.get(logChannelId);
  if (!channel) return;

  const embed = new EmbedBuilder()
    .setColor(ACTION_COLORS[action.type] ?? '#FF0000')
    .setTitle(`🔨 ${action.type}`)
    .addFields(
      { name: 'User',      value: `${action.target}\n\`${action.targetId}\``, inline: true },
      { name: 'Moderator', value: action.moderator,                            inline: true },
      { name: 'Reason',    value: action.reason ?? 'No reason provided' },
    )
    .setTimestamp();

  await channel.send({ embeds: [embed] }).catch(() => {});
}

module.exports = { logMod };
