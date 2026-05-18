const {
  PermissionFlagsBits, ChannelType,
  EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder, AttachmentBuilder,
} = require('discord.js');
const dm = require('../utils/dataManager');

const commands = ['ticket', 'closeticket', 'ticketpanel', 'setticketcategory', 'setstaffrole'];

// ─── Shared: create the ticket channel ───────────────────────────────────────

async function createTicketChannel(user, guild) {
  const config   = dm.read('guildConfig.json');
  const gc       = config[guild.id] ?? {};
  const tickets  = dm.read('tickets.json');
  const gTickets = tickets[guild.id] ?? {};

  // Prevent duplicate open tickets
  const existing = Object.entries(gTickets).find(([, t]) => t.userId === user.id && t.open);
  if (existing) {
    const ch = guild.channels.cache.get(existing[0]);
    if (ch) return { error: `You already have an open ticket: ${ch}` };
  }

  // Increment global ticket counter
  config[guild.id] ??= {};
  const num = (config[guild.id].ticketCount ?? 0) + 1;
  config[guild.id].ticketCount = num;
  dm.write('guildConfig.json', config);

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
  ];
  if (gc.staffRole) {
    overwrites.push({
      id: gc.staffRole,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory],
    });
  }

  const opts = {
    name: `ticket-${String(num).padStart(4, '0')}`,
    type: ChannelType.GuildText,
    permissionOverwrites: overwrites,
    topic: `Support ticket for ${user.username} (${user.id}) | Use !closeticket to close.`,
  };

  if (gc.ticketCategory) {
    const cat = guild.channels.cache.get(gc.ticketCategory);
    if (cat?.type === ChannelType.GuildCategory) opts.parent = gc.ticketCategory;
  }

  const channel = await guild.channels.create(opts);

  tickets[guild.id] ??= {};
  tickets[guild.id][channel.id] = {
    userId: user.id, userTag: user.tag,
    opened: Date.now(), open: true, number: num,
  };
  dm.write('tickets.json', tickets);

  if (gc.ticketNotifyChannel) {
    const notifyCh = guild.channels.cache.get(gc.ticketNotifyChannel);
    if (notifyCh) {
      const notifyEmbed = new EmbedBuilder()
        .setColor('#5865f2')
        .setTitle('🎫 New Ticket Opened')
        .addFields(
          { name: 'User',    value: `<@${user.id}> (${user.tag ?? user.username})`, inline: true },
          { name: 'Ticket',  value: `<#${channel.id}>`,                             inline: true },
          { name: 'Number',  value: `#${String(num).padStart(4, '0')}`,             inline: true },
        )
        .setTimestamp();
      notifyCh.send({ embeds: [notifyEmbed] }).catch(() => {});
    }
  }

  return { channel, gc, num };
}

// ─── Shared: send welcome message inside the ticket ──────────────────────────

async function sendWelcomeMessage(channel, user, gc) {
  const closeBtn = new ButtonBuilder()
    .setCustomId('hexcore:close_ticket')
    .setLabel('Close Ticket')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('🔒');

  const embed = new EmbedBuilder()
    .setColor('#5865f2')
    .setTitle(`🎫 Ticket #${dm.read('tickets.json')[channel.guild.id]?.[channel.id]?.number ?? '?'}`)
    .setDescription(
      `Welcome <@${user.id}>! Our staff will be with you shortly.\n\n` +
      `Describe your issue and we\'ll get back to you. ` +
      `Click **Close Ticket** or use \`!closeticket\` when done.`
    )
    .setFooter({ text: channel.guild.name })
    .setTimestamp();

  const ping = `<@${user.id}>${gc.staffRole ? ` <@&${gc.staffRole}>` : ''}`;
  await channel.send({ content: ping, embeds: [embed], components: [new ActionRowBuilder().addComponents(closeBtn)] });
}

// ─── Shared: close a ticket channel ──────────────────────────────────────────

async function closeTicket(channel, guild, closedBy) {
  const config = dm.read('guildConfig.json');
  const gc     = config[guild.id] ?? {};

  await channel.send('🔒 Closing ticket — saving transcript…');

  const transcript = await generateTranscript(channel);

  if (gc.modLogChannel) {
    const logCh = guild.channels.cache.get(gc.modLogChannel);
    if (logCh) {
      const tickets = dm.read('tickets.json');
      const td      = tickets[guild.id]?.[channel.id] ?? {};
      const embed   = new EmbedBuilder()
        .setColor('#E74C3C')
        .setTitle('🎫 Ticket Closed')
        .addFields(
          { name: 'Channel',   value: channel.name,                                      inline: true },
          { name: 'Opened by', value: td.userTag ?? 'Unknown',                           inline: true },
          { name: 'Closed by', value: closedBy.tag ?? closedBy.username,                 inline: true },
          { name: 'Opened at', value: td.opened ? `<t:${Math.floor(td.opened/1000)}:F>` : '—', inline: true },
        )
        .setTimestamp();
      const attachment = new AttachmentBuilder(
        Buffer.from(transcript, 'utf-8'),
        { name: `transcript-${channel.name}.txt` }
      );
      logCh.send({ embeds: [embed], files: [attachment] }).catch(() => {});
    }
  }

  const tickets = dm.read('tickets.json');
  if (tickets[guild.id]?.[channel.id]) {
    tickets[guild.id][channel.id].open = false;
    dm.write('tickets.json', tickets);
  }

  setTimeout(() => channel.delete().catch(() => {}), 5_000);
}

// ─── Shared: generate transcript ─────────────────────────────────────────────

async function generateTranscript(channel) {
  const msgs   = await channel.messages.fetch({ limit: 100 });
  const sorted = [...msgs.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines  = sorted.map(m => {
    const t = new Date(m.createdTimestamp).toISOString();
    const c = m.content || '[no text]';
    const f = m.attachments.size ? ` [${m.attachments.size} file(s)]` : '';
    return `[${t}] ${m.author.tag}: ${c}${f}`;
  });
  return [`Transcript — #${channel.name}`, `Generated: ${new Date().toISOString()}`, '='.repeat(60), ...lines].join('\n');
}

// ─── !ticket ─────────────────────────────────────────────────────────────────

async function handleTicket(message) {
  const result = await createTicketChannel(message.author, message.guild);
  if (result.error) return message.reply(`❌ ${result.error}`);
  await sendWelcomeMessage(result.channel, message.author, result.gc);
  message.reply(`✅ Your ticket has been created: ${result.channel}`);
}

// ─── !closeticket ────────────────────────────────────────────────────────────

async function handleCloseTicket(message) {
  const tickets    = dm.read('tickets.json');
  const ticketData = tickets[message.guild.id]?.[message.channel.id];
  if (!ticketData?.open) return message.reply('❌ This channel is not an open ticket.');

  const gc      = dm.read('guildConfig.json')[message.guild.id] ?? {};
  const isOwner = ticketData.userId === message.author.id;
  const isStaff = gc.staffRole ? message.member.roles.cache.has(gc.staffRole) : false;
  const isAdmin = message.member.permissions.has(PermissionFlagsBits.Administrator);
  if (!isOwner && !isStaff && !isAdmin)
    return message.reply('❌ Only the ticket owner or staff can close this ticket.');

  await closeTicket(message.channel, message.guild, message.author);
}

// ─── !ticketpanel ────────────────────────────────────────────────────────────

async function handleTicketPanel(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ You need Administrator permission.');

  const config = dm.read('guildConfig.json');
  const gc     = config[message.guild.id] ?? {};

  const embed = new EmbedBuilder()
    .setColor(gc.panelColor ? parseInt(gc.panelColor.replace('#',''), 16) : 0x5865f2)
    .setTitle(gc.panelTitle || '🎫 Support Tickets')
    .setDescription(gc.panelDesc || 'Need help? Click the button below to open a private support ticket.\nOur staff team will assist you as soon as possible.')
    .setFooter({ text: message.guild.name })
    .setTimestamp();

  const button = new ButtonBuilder()
    .setCustomId('hexcore:create_ticket')
    .setLabel(gc.panelButton || 'Open Ticket')
    .setStyle(ButtonStyle.Primary)
    .setEmoji('🎫');

  await message.channel.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] });
  message.delete().catch(() => {});
}

// ─── Interaction: button click → create ticket ────────────────────────────────

async function handleTicketButton(interaction, client) {
  await interaction.deferReply({ ephemeral: true });
  try {
    const result = await createTicketChannel(interaction.user, interaction.guild);
    if (result.error) return interaction.editReply(`❌ ${result.error}`);
    await sendWelcomeMessage(result.channel, interaction.user, result.gc);
    await interaction.editReply(`✅ Your ticket has been created: ${result.channel}`);
  } catch (err) {
    console.error('[Tickets] button create:', err);
    interaction.editReply('❌ Failed to create ticket.').catch(() => {});
  }
}

// ─── Interaction: button click → close ticket ────────────────────────────────

async function handleCloseButton(interaction, client) {
  await interaction.deferReply({ ephemeral: true });
  try {
    const tickets    = dm.read('tickets.json');
    const ticketData = tickets[interaction.guild.id]?.[interaction.channel.id];
    if (!ticketData?.open) return interaction.editReply('❌ This is not an open ticket channel.');

    const gc      = dm.read('guildConfig.json')[interaction.guild.id] ?? {};
    const isOwner = ticketData.userId === interaction.user.id;
    const isStaff = gc.staffRole ? interaction.member.roles.cache.has(gc.staffRole) : false;
    const isAdmin = interaction.member.permissions.has(PermissionFlagsBits.Administrator);
    if (!isOwner && !isStaff && !isAdmin)
      return interaction.editReply('❌ Only the ticket owner or staff can close this ticket.');

    await interaction.editReply('🔒 Closing ticket…');
    await closeTicket(interaction.channel, interaction.guild, interaction.user);
  } catch (err) {
    console.error('[Tickets] button close:', err);
    interaction.editReply('❌ Failed to close ticket.').catch(() => {});
  }
}

// ─── Config setters ───────────────────────────────────────────────────────────

async function handleSetTicketCategory(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ You need Administrator permission.');
  const cat = message.guild.channels.cache.get(args[0]);
  if (!cat || cat.type !== ChannelType.GuildCategory)
    return message.reply('❌ Invalid category ID.');

  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).ticketCategory = args[0];
  dm.write('guildConfig.json', config);
  message.reply(`✅ Ticket category set to **${cat.name}**.`);
}

async function handleSetStaffRole(message, args) {
  if (!message.member.permissions.has(PermissionFlagsBits.Administrator))
    return message.reply('❌ You need Administrator permission.');
  const role = message.mentions.roles.first();
  if (!role) return message.reply('❌ Please mention a role.');

  const config = dm.read('guildConfig.json');
  (config[message.guild.id] ??= {}).staffRole = role.id;
  dm.write('guildConfig.json', config);
  message.reply(`✅ Staff role set to **${role.name}**.`);
}

// ─── Dispatcher ───────────────────────────────────────────────────────────────

async function execute(command, message, args) {
  try {
    switch (command) {
      case 'ticket':            return handleTicket(message);
      case 'closeticket':       return handleCloseTicket(message);
      case 'ticketpanel':       return handleTicketPanel(message, args);
      case 'setticketcategory': return handleSetTicketCategory(message, args);
      case 'setstaffrole':      return handleSetStaffRole(message, args);
    }
  } catch (err) {
    console.error(`[Tickets] ${command}:`, err);
    message.reply('❌ An error occurred.').catch(() => {});
  }
}

module.exports = { commands, execute, handleTicketButton, handleCloseButton };
