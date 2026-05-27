const dm = require('./dataManager');

/**
 * Log a moderation action to userHistory.json
 * @param {string} guildId
 * @param {string} targetId
 * @param {Object} entry
 * @param {string} entry.action     - e.g. 'HexHammer (Ban)'
 * @param {string} entry.reason
 * @param {string} entry.moderator  - moderator tag
 * @param {string} entry.moderatorId
 * @param {number} [entry.timestamp] - defaults to Date.now()
 */
function logHistory(guildId, targetId, entry) {
  const history = dm.read('userHistory.json');
  history[guildId] ??= {};
  history[guildId][targetId] ??= [];
  history[guildId][targetId].push({
    action:      entry.action      ?? 'Unknown',
    reason:      entry.reason      ?? 'No reason provided',
    moderator:   entry.moderator   ?? 'Unknown',
    moderatorId: entry.moderatorId ?? '0',
    timestamp:   entry.timestamp   ?? Date.now(),
  });
  dm.write('userHistory.json', history);
}

/**
 * Get all history entries for a user in a guild
 * @param {string} guildId
 * @param {string} targetId
 * @returns {Array}
 */
function getHistory(guildId, targetId) {
  return dm.read('userHistory.json')[guildId]?.[targetId] ?? [];
}

/**
 * Clear all history for a user in a guild
 */
function clearHistory(guildId, targetId) {
  const history = dm.read('userHistory.json');
  if (history[guildId]?.[targetId]) {
    delete history[guildId][targetId];
    dm.write('userHistory.json', history);
  }
}

module.exports = { logHistory, getHistory, clearHistory };
