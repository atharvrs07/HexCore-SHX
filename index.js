require('dotenv').config();
const { Client, GatewayIntentBits, Partials } = require('discord.js');

const moderation     = require('./commands/moderation');
const leveling       = require('./commands/leveling');
const tickets        = require('./commands/tickets');
const reactionRoles  = require('./commands/reactionRoles');
const customCommands = require('./commands/customCommands');
const autorole       = require('./commands/autorole');
const welcome        = require('./commands/welcome');
const invites        = require('./commands/invites');
const history        = require('./commands/history');
const loyalty        = require('./commands/loyalty');
const clanstats      = require('./commands/clanstats');
const secretops      = require('./commands/secretops');
const hexcredits     = require('./commands/hexcredits');
const troll          = require('./commands/troll');

const dm     = require('./utils/dataManager');
const PREFIX = process.env.PREFIX ?? '!';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,          // privileged — enable in Dev Portal
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,        // privileged — enable in Dev Portal
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildVoiceStates,      // for voice time tracking
    GatewayIntentBits.GuildPresences,        // privileged — enable in Dev Portal (for online count)
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

// ─── ready ───────────────────────────────────────────────────────────────────

client.once('ready', () => {
  console.log(`✅  HexCore online — logged in as ${client.user.tag}`);
  console.log(`    Prefix : ${PREFIX}`);
  console.log(`    Guilds : ${client.guilds.cache.size}`);
  reactionRoles.init(client);
  invites.init(client);

  // Check for expired temp roles every 60 seconds
  setInterval(() => hexcredits.checkTempRoles(client).catch(console.error), 60_000);
});

// ─── message handler ─────────────────────────────────────────────────────────

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;

  // Passive credit earning (1 per message)
  hexcredits.onMessage(message);

  await leveling.handleMessage(message, client).catch(console.error);

  if (!message.content.startsWith(PREFIX)) return;

  const args    = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = args.shift().toLowerCase();
  if (!command) return;

  if (moderation.commands.includes(command))
    return moderation.execute(command, message, args, client);
  if (leveling.commands.includes(command))
    return leveling.execute(command, message, args, client);
  if (tickets.commands.includes(command))
    return tickets.execute(command, message, args, client);
  if (reactionRoles.commands.includes(command))
    return reactionRoles.execute(command, message, args, client);
  if (autorole.commands.includes(command))
    return autorole.execute(command, message, args, client);
  if (history.commands.includes(command))
    return history.execute(command, message, args, client);
  if (loyalty.commands.includes(command))
    return loyalty.execute(command, message, args, client);
  if (clanstats.commands.includes(command))
    return clanstats.execute(command, message, args, client);
  if (secretops.commands.includes(command))
    return secretops.execute(command, message, args, client);
  if (hexcredits.commands.includes(command))
    return hexcredits.execute(command, message, args, client);
  if (troll.commands.includes(command))
    return troll.execute(command, message, args, client);
  if (customCommands.managementCommands.includes(command))
    return customCommands.execute(command, message, args, client);

  await customCommands.handleCustomCommand(command, message).catch(console.error);
});

// ─── interaction handler (buttons) ───────────────────────────────────────────

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isButton()) return;
  if (interaction.customId === 'hexcore:create_ticket')
    return tickets.handleTicketButton(interaction, client).catch(console.error);
  if (interaction.customId === 'hexcore:close_ticket')
    return tickets.handleCloseButton(interaction, client).catch(console.error);
});

// ─── member join ──────────────────────────────────────────────────────────────

client.on('guildMemberAdd', (member) => {
  autorole.handleMemberJoin(member).catch(console.error);
  welcome.handleMemberJoin(member).catch(console.error);
  invites.handleMemberJoin(member, client).catch(console.error);
  loyalty.onMemberRejoin(member); // track rejoins
});

// ─── member leave ─────────────────────────────────────────────────────────────

client.on('guildMemberRemove', (member) => {
  loyalty.onMemberLeave(member);
});

// ─── invite tracking ──────────────────────────────────────────────────────────

client.on('inviteCreate', invite => invites.onInviteCreate(invite));
client.on('inviteDelete', invite => invites.onInviteDelete(invite));

// ─── reaction role events ─────────────────────────────────────────────────────

client.on('messageReactionAdd', (reaction, user) => {
  reactionRoles.handleReactionAdd(reaction, user, client).catch(console.error);
});

client.on('messageReactionRemove', (reaction, user) => {
  reactionRoles.handleReactionRemove(reaction, user, client).catch(console.error);
});

// ─── voice state tracking (time + credits) ───────────────────────────────────

client.on('voiceStateUpdate', (oldState, newState) => {
  const member = newState.member ?? oldState.member;
  if (!member || member.user.bot) return;

  const gId   = member.guild.id;
  const uId   = member.id;
  const leftVC  = oldState.channelId && !newState.channelId;
  const joinedVC = !oldState.channelId && newState.channelId;

  if (joinedVC) {
    // Record join time for credits
    hexcredits.onVoiceJoin(member);
    // Record voice session start for time tracking (stored as top-level key)
    const vtData = dm.read('voiceTime.json');
    vtData[`session_${gId}_${uId}`] = Date.now();
    dm.write('voiceTime.json', vtData);
  }

  if (leftVC) {
    // Award credits
    hexcredits.onVoiceLeave(member);

    // Record total voice minutes in voiceTime.json
    const vtData     = dm.read('voiceTime.json');
    const sessionKey = `session_${gId}_${uId}`;
    const joinedAt   = vtData[sessionKey];
    if (joinedAt) {
      const minsSpent = Math.floor((Date.now() - joinedAt) / 60_000);
      delete vtData[sessionKey];
      vtData[gId] ??= {};
      vtData[gId][uId] = (vtData[gId][uId] ?? 0) + minsSpent;
      dm.write('voiceTime.json', vtData);
    }
  }
});

// ─── error guard ─────────────────────────────────────────────────────────────

client.on('error', err => console.error('[Client error]', err));
client.on('warn',  msg => console.warn('[Client warn]', msg));

process.on('unhandledRejection', err => console.error('[Unhandled rejection]', err));

// ─── login ───────────────────────────────────────────────────────────────────

client.login(process.env.DISCORD_TOKEN);
