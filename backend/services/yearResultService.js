const Year = require("../models/Year");
const User = require("../models/User");
const UserStat = require("../models/UserStat");
const { normalizeId } = require("../utils/eveningParticipants");
const { modeFilter } = require("../utils/testMode");
const { getYearStatus, YEAR_STATUSES } = require("../utils/yearLifecycle");
const { rankByPoints } = require("../utils/ranking");
const { calculateRecordedEveningStats } = require("../utils/stats");
const { validateEveningClosing } = require("../utils/eveningClosing");
const { readStatistics } = require("./readStatisticsService");

const CLOSED = YEAR_STATUSES.CLOSED;
const reference = (id) => normalizeId(id);

function rankStatistics(statistics) {
  return rankByPoints(statistics.map((stat) => ({ userId: stat.userId, totalPoints: stat.totalPoints, stat })), "totalPoints")
    .map(({ rank, stat }) => ({ rank, stat }));
}

function buildYearResult(evenings, statistics) {
  const players = rankStatistics(statistics);
  const scored = evenings.map((evening) => ({ evening, ...calculateRecordedEveningStats(evening) }))
    .filter(({ playerPoints }) => playerPoints.length);
  const complete = scored.filter(({ evening }) => !validateEveningClosing(evening).blockers.length);
  const awards = [];
  function add(kind, value, userIds, evening) {
    if (userIds.length) awards.push({ kind, value, userIds, ...(evening && { eveningId: evening._id, date: evening.date }) });
  }

  const leaders = players.filter(({ rank }) => rank === 1);
  if (leaders[0]?.stat.totalPoints > 0) {
    add("champion", leaders[0].stat.totalPoints, leaders.map(({ stat }) => stat.userId));
  }
  if (scored.length > 1 && scored.length === evenings.length) {
    add("attendance", scored.length, players.filter(({ stat }) => stat.eveningsAttended === scored.length).map(({ stat }) => stat.userId));
  }

  const hosted = new Map();
  const positiveWinners = new Set();
  const narrowWins = [];
  const topScores = [];
  for (const { evening, playerPoints, winnerIds } of scored) {
    const hostId = reference(evening.spielleiterId);
    if (hostId) hosted.set(hostId, (hosted.get(hostId) || 0) + 1);
    if (playerPoints[0].points > 0) winnerIds.forEach((id) => positiveWinners.add(reference(id)));
  }
  for (const { evening, playerPoints, winnerIds } of complete) {
    const [first, second] = playerPoints;
    if (first.points > 0) topScores.push({ evening, value: first.points, userIds: winnerIds });
    if (second && winnerIds.length === 1) {
      narrowWins.push({ evening, value: first.points - second.points, userIds: winnerIds });
    }
  }
  function addEveningAwards(kind, entries, value) {
    const found = new Set();
    for (const { evening, value: score, userIds } of entries) {
      if (score !== value) continue;
      const newRecipients = userIds.filter((id) => !found.has(reference(id)));
      newRecipients.forEach((id) => found.add(reference(id)));
      add(kind, score, newRecipients, evening);
    }
  }
  // A partial import cannot establish an evening record or the smallest margin for a whole year.
  if (complete.length === evenings.length) {
    addEveningAwards("record", topScores, Math.max(0, ...topScores.map(({ value }) => value)));
    addEveningAwards("close", narrowWins, Math.min(...narrowWins.map(({ value }) => value)));
  }
  const mostWins = Math.max(0, ...players.map(({ stat }) => stat.totalWins));
  add("wins", mostWins, players.filter(({ stat }) => stat.totalWins === mostWins && positiveWinners.has(reference(stat.userId)))
    .map(({ stat }) => stat.userId));
  const mostHosted = Math.max(0, ...hosted.values());
  add("host", mostHosted, [...hosted].filter(([, count]) => count === mostHosted).map(([id]) => id));

  return {
    ruleVersion: 1, players, awards,
    counts: {
      evenings: scored.length,
      players: players.length,
      ...(complete.length === evenings.length && { games: complete.reduce((sum, { evening }) => sum + evening.games.length, 0) }),
    },
    photoEveningId: scored.findLast(({ evening }) => evening.groupPhotoUrl)?.evening._id,
  };
}

function resultState(year) {
  if (!year) return "published"; // Historical statistics imported without a Year document.
  const status = getYearStatus(year);
  if (status !== CLOSED) return status;
  return !year.resultRevision || year.resultPublishedAt ? "published" : "unpublished";
}

function publicYear(year) {
  const { result, resultCorrections, ...metadata } = year.toObject?.() || year;
  return metadata;
}

async function namedResults(players, awards = []) {
  const ids = [...new Set([
    ...players.map(({ stat }) => reference(stat.userId)), ...awards.flatMap(({ userIds }) => userIds.map(reference)),
  ])];
  const users = ids.length ? await User.find({ _id: { $in: ids } }).select("displayName profileImageUrl").lean() : [];
  const byId = new Map(users.map((user) => [reference(user._id), user]));
  const name = (id) => byId.get(reference(id))?.displayName || "Gelöschter Spieler";
  return {
    leaderboard: players.map(({ rank, stat }) => ({
      userId: stat.userId, name: name(stat.userId), rank,
      profileImageUrl: byId.get(reference(stat.userId))?.profileImageUrl,
      totalPoints: stat.totalPoints, totalWins: stat.totalWins, eveningsAttended: stat.eveningsAttended,
      avgPoints: stat.avgPoints, winRate: stat.winRate,
    })),
    awards: awards.map(({ kind, value, eveningId, date, userIds }) => ({
      kind, value, eveningId, date, recipients: userIds.map((userId) => ({ userId, name: name(userId) })),
    })),
  };
}

async function readYearResult(year, isTestData, { publishedOnly = false } = {}) {
  const record = await Year.findOne(modeFilter(isTestData, { year })).select("+result").lean();
  const state = resultState(record);
  if (publishedOnly && state !== "published") return { record, state };
  if (record?.resultRevision) return { record, state, snapshot: record.result };
  const statistics = await readStatistics({ year, isTestData });
  return { record, state, statistics, exists: Boolean(record || statistics.length) };
}

async function listRecapYears(isTestData) {
  const [years, imported] = await Promise.all([
    Year.find(modeFilter(isTestData)).select("year status closed resultRevision resultPublishedAt").lean(),
    UserStat.distinct("spieljahr", modeFilter(isTestData)),
  ]);
  const known = new Set(years.map(({ year }) => year));
  return [...years.filter((year) => getYearStatus(year) === CLOSED).map((year) => year.year),
    ...imported.filter((year) => !known.has(year))].sort((a, b) => b - a);
}

function eveningLedger(stat) {
  const scores = stat.scoreTrend || [];
  const placements = stat.placementTrend || [];
  const byId = new Map(placements.filter(({ eveningId }) => eveningId)
    .map((entry) => [reference(entry.eveningId), entry]));
  const timestamp = ({ date }) => date ? new Date(date).getTime() : NaN;
  const uniqueDates = (entries) => {
    const byDate = new Map();
    for (const entry of entries) {
      const time = timestamp(entry);
      if (Number.isFinite(time)) byDate.set(time, byDate.has(time) ? null : entry);
    }
    return byDate;
  };
  const scoresByDate = uniqueDates(scores);
  const placementsByDate = uniqueDates(placements);
  return scores.map((entry) => {
    const { date, points, eveningId } = entry;
    const time = timestamp(entry);
    const dateMatch = scoresByDate.get(time) ? placementsByDate.get(time) : null;
    const match = byId.get(reference(eveningId)) ??
      (dateMatch && (!eveningId || !dateMatch.eveningId) ? dateMatch : null);
    return { date, points, eveningId, place: match?.place ?? null };
  }).reverse();
}

module.exports = {
  buildYearResult, resultState, publicYear, rankStatistics, namedResults, readYearResult, listRecapYears, eveningLedger,
};
