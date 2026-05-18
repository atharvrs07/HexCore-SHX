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
});

// ─── message handler ─────────────────────────────────────────────────────────

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;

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

// ─── autorole ────────────────────────────────────────────────────────────────

client.on('guildMemberAdd', (member) => {
  autorole.handleMemberJoin(member).catch(console.error);
  welcome.handleMemberJoin(member).catch(console.error);
  invites.handleMemberJoin(member, client).catch(console.error);
});

client.on('inviteCreate', invite => invites.onInviteCreate(invite));
client.on('inviteDelete', invite => invites.onInviteDelete(invite));

// ─── reaction role events ─────────────────────────────────────────────────────

client.on('messageReactionAdd', (reaction, user) => {
  reactionRoles.handleReactionAdd(reaction, user, client).catch(console.error);
});

client.on('messageReactionRemove', (reaction, user) => {
  reactionRoles.handleReactionRemove(reaction, user, client).catch(console.error);
});

// ─── error guard ─────────────────────────────────────────────────────────────

client.on('error', err => console.error('[Client error]', err));
client.on('warn',  msg => console.warn('[Client warn]', msg));

process.on('unhandledRejection', err => console.error('[Unhandled rejection]', err));

// ─── login ───────────────────────────────────────────────────────────────────

client.login(process.env.DISCORD_TOKEN);
