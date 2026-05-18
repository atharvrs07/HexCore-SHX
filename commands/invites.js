const { EmbedBuilder } = require('discord.js');
const dm = require('../utils/dataManager');

// ─── In-memory cache ──────────────────────────────────────────────────────────
// guildId → Map(code → { uses, maxUses, inviterId, inviterTag })
const inviteCache = new Map();

// ─── Populate cache on ready ──────────────────────────────────────────────────

async function init(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      const invites = await guild.invites.fetch();
      inviteCache.set(guild.id, buildCache(invites));
    } catch {
      // Bot lacks Manage Guild in this server — tracking will be unavailable
    }
  }
  console.log(`[Invites] Cached invites for ${inviteCache.size} guild(s).`);
}

function buildCache(invites) {
  return new Map(
    invites.map(inv => [inv.code, {
      uses:        inv.uses     ?? 0,
      maxUses:     inv.maxUses  ?? 0,
      inviterId:   inv.inviter?.id       ?? null,
      inviterTag:  inv.inviter?.username ?? 'Unknown',
    }])
  );
}

// ─── Keep cache in sync with created / deleted invites ────────────────────────

function onInviteCreate(invite) {
  const cache = inviteCache.get(invite.guild.id) ?? new Map();
  cache.set(invite.code, {
    uses:       invite.uses     ?? 0,
    maxUses:    invite.maxUses  ?? 0,
    inviterId:  invite.inviter?.id       ?? null,
    inviterTag: invite.inviter?.username ?? 'Unknown',
  });
  inviteCache.set(invite.guild.id, cache);
}

function onInviteDelete(invite) {
  inviteCache.get(invite.guild.id)?.delete(invite.code);
}

// ─── guildMemberAdd handler ───────────────────────────────────────────────────

async function handleMemberJoin(member, client) {
  const gc = dm.read('guildConfig.json')[member.guild.id] ?? {};

  let usedInvite   = null;
  let inviterInfo  = null;

  try {
    const freshInvites = await member.guild.invites.fetch();
    const cached       = inviteCache.get(member.guild.id) ?? new Map();

    // Find which invite's use count went up
    usedInvite = freshInvites.find(inv => {
      const c = cached.get(inv.code);
      return c !== undefined && inv.uses > c.uses;
    }) ?? null;

    if (usedInvite?.inviter) {
      inviterInfo = {
        id:       usedInvite.inviter.id,
        tag:      usedInvite.inviter.username,
        code:     usedInvite.code,
        uses:     usedInvite.uses,
        maxUses:  usedInvite.maxUses,
      };
    }

    // Refresh cache with new counts
    inviteCache.set(member.guild.id, buildCache(freshInvites));
  } catch {
    // MANAGE_GUILD unavailable — skip tracking
  }

  // ── Persist invite count ──────────────────────────────────────────────────
  if (inviterInfo?.id) {
    const data = dm.read('invites.json');
    data[member.guild.id] ??= {};
    data[member.guild.id][inviterInfo.id] ??= { count: 0, invitedUsers: [] };
    data[member.guild.id][inviterInfo.id].count++;
    if (!data[member.guild.id][inviterInfo.id].invitedUsers.includes(member.id))
      data[member.guild.id][inviterInfo.id].invitedUsers.push(member.id);
    dm.write('invites.json', data);
  }

  // ── Post to invite log channel ────────────────────────────────────────────
  if (!gc.inviteLogChannel) return;
  const logCh = member.guild.channels.cache.get(gc.inviteLogChannel);
  if (!logCh) return;

  const totalInvites = inviterInfo?.id
    ? (dm.read('invites.json')[member.guild.id]?.[inviterInfo.id]?.count ?? 0)
    : 0;

  const remaining = !inviterInfo         ? '—'
    : inviterInfo.maxUses === 0          ? '∞'
    : String(inviterInfo.maxUses - inviterInfo.uses);

  const embed = new EmbedBuilder()
    .setColor('#5865f2')
    .setAuthor({
      name:    member.user.username,
      iconURL: member.user.displayAvatarURL({ dynamic: true }),
    })
    .setTitle('📨 New Member Joined')
    .addFields(
      {
        name:   'Member',
        value:  `<@${member.id}>\n\`${member.user.username}\``,
        inline: true,
      },
      {
        name:   'Invited by',
        value:  inviterInfo
          ? `<@${inviterInfo.id}>\n\`${inviterInfo.tag}\``
          : 'Unknown / Vanity URL',
        inline: true,
      },
      {
        name:   'Total invites',
        value:  inviterInfo ? `**${totalInvites}**` : '—',
        inline: true,
      },
      {
        name:   'Invite code',
        value:  inviterInfo ? `\`${inviterInfo.code}\`` : '—',
        inline: true,
      },
      {
        name:   'Link uses',
        value:  inviterInfo ? `${inviterInfo.uses} used · ${remaining} left` : '—',
        inline: true,
      },
      {
        name:   'Account age',
        value:  `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>`,
        inline: true,
      },
    )
    .setFooter({ text: `Member #${member.guild.memberCount}` })
    .setTimestamp();

  logCh.send({ embeds: [embed] }).catch(() => {});
}

module.exports = { init, onInviteCreate, onInviteDelete, handleMemberJoin };
