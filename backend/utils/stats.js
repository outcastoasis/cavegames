// backend/utils/stats.js
const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const UserStat = require("../models/UserStat");
const { modeFilter } = require("./testMode");
const { rankByPoints } = require("./ranking");

const { normalizeId } = require("./eveningParticipants");

function recordedPoints(entries, participants) {
  const points = new Map();
  for (const entry of entries || []) {
    const userId = normalizeId(entry?.userId);
    if (entry?.awaitingPoints || !Number.isFinite(entry?.points) ||
        !mongoose.isObjectIdOrHexString(userId) || (participants && !participants.has(userId))) continue;
    // Identical historical duplicates count once. Conflicting copies cannot establish a score.
    points.set(userId, points.has(userId) && points.get(userId) !== entry.points ? null : entry.points);
  }
  return [...points].filter(([, value]) => value !== null);
}

function calculateEveningStats(evening, roster = evening?.participantIds || []) {
  const participants = new Set(roster.map(normalizeId));
  const games = evening?.games || [];
  const pointsByPlayer = new Map();
  const countByGame = new Map();
  let totalPoints = 0;
  let maxPoints = null;

  for (const game of games) {
    const gameId = normalizeId(game.gameId);
    if (mongoose.isObjectIdOrHexString(gameId)) {
      countByGame.set(gameId, (countByGame.get(gameId) || 0) + 1);
    }
    for (const [userId, points] of recordedPoints(game.scores, participants)) {
      pointsByPlayer.set(userId, (pointsByPlayer.get(userId) || 0) + points);
      totalPoints += points;
      if (maxPoints === null || points > maxPoints) maxPoints = points;
    }
  }

  const ranked = rankByPoints([...pointsByPlayer].map(([userId, points]) => ({ userId, points })));
  return {
    winnerIds: ranked.filter(({ rank }) => rank === 1).map(({ userId }) => new mongoose.Types.ObjectId(userId)),
    placements: ranked.map(({ userId, rank }) => ({ userId, place: rank })),
    playerPoints: ranked.map(({ userId, points }) => ({ userId: new mongoose.Types.ObjectId(userId), points })),
    totalPoints,
    maxPoints: maxPoints ?? 0,
    gameCount: [...countByGame].map(([gameId, count]) => ({ gameId: new mongoose.Types.ObjectId(gameId), count })),
    participantCount: participants.size,
    gamesPlayedCount: games.length,
  };
}

// Original game scores take precedence. Older records can have game scores
// without a roster, or only the stored per-player evening totals.
function calculateRecordedEveningStats(evening) {
  const roster = evening.participantIds || [];
  if (evening.games?.length) {
    const participants = roster.length ? roster : [...new Set(evening.games.flatMap((game) =>
      recordedPoints(game.scores).map(([id]) => id)))];
    return calculateEveningStats(evening, participants);
  }
  if (!evening.playerPoints?.length) return calculateEveningStats(evening);

  const participants = roster.length ? new Set(roster.map(normalizeId)) : null;
  const ranked = rankByPoints(recordedPoints(evening.playerPoints, participants)
    .map(([userId, points]) => ({ userId, points })));
  return {
    winnerIds: ranked.filter((entry) => entry.rank === 1).map((entry) => entry.userId),
    placements: ranked.map((entry) => ({ userId: entry.userId, place: entry.rank })),
    playerPoints: ranked.map(({ userId, points }) => ({ userId, points })),
    totalPoints: ranked.reduce((sum, entry) => sum + entry.points, 0),
    maxPoints: evening.maxPoints ?? 0,
    participantCount: roster.length || ranked.length,
    gamesPlayedCount: evening.gamesPlayedCount ?? 0,
    gameCount: evening.gameCount || [],
  };
}

// Pure calculation: accepts completed evenings and never mutates source data
// or performs database writes. Used for reads of existing production records.
function buildUserStatsForEvenings(evenings, { year, isTestData = false }) {
  if (!evenings.length) return [];

  const results = evenings.map((evening) => {
    const date = evening.date || evening.createdAt;
    const parsed = date ? new Date(date) : null;
    return {
      evening,
      date: parsed && Number.isFinite(parsed.getTime()) ? parsed : null,
      calculated: calculateRecordedEveningStats(evening),
    };
  }).filter(({ calculated }) => calculated.playerPoints.length)
    .sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
  const totalPossibleEvenings = results.length;

  // userId → [{date, points, place, isWinner, isSpielleiter}]
  const userMap = new Map();

  for (const { evening: e, date, calculated } of results) {
    const pointsByUser = new Map(calculated.playerPoints.map(({ userId, points }) => [normalizeId(userId), points]));
    const placeByUser = new Map(calculated.placements.map(({ userId, place }) => [normalizeId(userId), place]));

    const roster = e.participantIds?.length
      ? e.participantIds
      : calculated.playerPoints.map((entry) => entry.userId);
    const participantIds = new Set(roster
      .map(normalizeId)
      .filter((id) => mongoose.Types.ObjectId.isValid(id)));
    participantIds.forEach((uid) => {
      const points = pointsByUser.get(uid) ?? null;
      const place = placeByUser.get(uid) ?? null;
      const isWinner = place === 1;
      const isSpielleiter = normalizeId(e.spielleiterId) === uid;

      if (!userMap.has(uid)) userMap.set(uid, []);
      userMap.get(uid).push({
        date,
        points,
        place,
        isWinner,
        isSpielleiter,
        eveningId: e._id,
      });
    });
  }

  const statistics = [];

  const eveningIds = results.map(({ evening }) => normalizeId(evening._id));
  for (const [userId, entries] of userMap.entries()) {
    const scored = entries.filter(({ points }) => points !== null);
    if (!scored.length) continue;
    const dated = entries.filter(({ date }) => date);
    const eveningsAttended = entries.length;
    const totalPoints = scored.reduce((sum, e) => sum + e.points, 0);
    const bestEveningPoints = Math.max(...scored.map((e) => e.points));
    const worstEveningPoints = Math.min(...scored.map((e) => e.points));

    const totalWins = entries.filter((e) => e.isWinner).length;
    const avgPoints = totalPoints / scored.length;

    const secondPlaces = entries.filter((e) => e.place === 2).length;
    const thirdPlaces = entries.filter((e) => e.place === 3).length;

    const firstPlaces = entries.filter((e) => e.place === 1).length;
    const otherPlaces = entries.filter((e) => e.place > 3).length;

    // Durchschnittliche Platzierung (nur gültige Plätze)
    const validPlaces = entries.filter((e) => e.place != null);
    const averagePlacement = validPlaces.length
      ? validPlaces.reduce((s, e) => s + e.place, 0) / validPlaces.length
      : null;

    // Score-Trend / Platzierungs-Trend
    const scoreTrend = dated.map((e) => ({
      date: e.date,
      points: e.points,
      eveningId: e.eveningId,
    }));

    const placementTrend = dated.map((e) => ({
      date: e.date,
      place: e.place ?? null,
      eveningId: e.eveningId,
    }));

    // Teilnahmequote
    const attendanceRate = totalPossibleEvenings
      ? Math.round((eveningsAttended / totalPossibleEvenings) * 100)
      : 0;

    // Spielleiterrolle-Anzahl
    const spielleiterCount = entries.filter((e) => e.isSpielleiter).length;

    // Peak Performance: Durchschnitt der besten 3 Abende
    const top3 = scored.sort((a, b) => b.points - a.points).slice(0, 3);
    const peakPerformance = top3.reduce((sum, e) => sum + e.points, 0) / top3.length;

    // **Teilnahme-Streak**
    let longestAttendanceStreak = 0;
    let currentAttendanceStreak = 0;

    // **Abwesenheits-Streak**
    let longestAbsenceStreak = 0;
    let currentAbsenceStreak = 0;

    // Two evenings may share a timestamp; membership is identified by ID.
    const datesUser = new Set(entries.map((e) => normalizeId(e.eveningId)));

    for (const d of eveningIds) {
      if (datesUser.has(d)) {
        currentAttendanceStreak++;
        longestAttendanceStreak = Math.max(
          longestAttendanceStreak,
          currentAttendanceStreak
        );
        currentAbsenceStreak = 0;
      } else {
        currentAbsenceStreak++;
        longestAbsenceStreak = Math.max(
          longestAbsenceStreak,
          currentAbsenceStreak
        );
        currentAttendanceStreak = 0;
      }
    }

    const winRate = Math.round((totalWins / scored.length) * 100);

    statistics.push({
      userId: new mongoose.Types.ObjectId(userId),
      spieljahr: Number(year),
      isTestData,
      totalPoints,
      totalWins,
      eveningsAttended,
      eveningsScored: scored.length,
      avgPoints,
      bestEveningPoints,
      worstEveningPoints,
      totalPossibleEvenings,
      secondPlaces,
      thirdPlaces,
      firstPlaces,
      otherPlaces,
      averagePlacement,
      winRate,
      attendanceRate,
      longestAttendanceStreak,
      longestAbsenceStreak,
      spielleiterCount,
      peakPerformance,
      scoreTrend,
      placementTrend,
    });
  }

  return statistics;
}

// Existing explicit write workflow (completion/correction/recalculation).
// Read endpoints must use the pure calculation above, not this writer.
async function rebuildUserStatsForYear(year, options = {}) {
  if (!year) return;
  const isTestData = options.isTestData === true;
  if (!options.session) {
    const { lockYear, transactionOptions } = require("../services/yearWriteService");
    return mongoose.connection.transaction(async (session) => {
      await lockYear(year, { session, isTestData, allowedStatuses: ["planned", "active", "closed"] });
      return rebuildUserStatsForYear(year, { ...options, session });
    }, transactionOptions);
  }
  const { session } = options;
  const evenings = await Evening.find(modeFilter(isTestData, {
    spieljahr: year, status: { $in: ["abgeschlossen", "gesperrt"] },
  })).sort({ date: 1, createdAt: 1, _id: 1 }).session(session);
  const statistics = buildUserStatsForEvenings(evenings, { year, isTestData });
  const bulkOps = statistics.map(({ userId, spieljahr, ...fields }) => ({
    updateOne: {
      filter: modeFilter(isTestData, { userId, spieljahr }),
      update: { $set: fields },
      upsert: true,
    },
  }));

  await UserStat.deleteMany(modeFilter(isTestData, { spieljahr: year }), { session });

  if (bulkOps.length) {
    await UserStat.bulkWrite(bulkOps, { session });
  }
  return statistics;
}

function hasGeneratedEveningStats(evening) {
  return ["abgeschlossen", "gesperrt"].includes(evening.status) ||
    ["totalPoints", "maxPoints", "gamesPlayedCount", "participantCount"]
      .some((field) => evening[field] != null) ||
    ["winnerIds", "placements", "playerPoints", "gameCount"]
      .some((field) => evening[field]?.length > 0);
}

function knownRate(count, total) {
  return Number.isFinite(count) && Number.isFinite(total) && total > 0 && count >= 0 && count <= total
    ? count / total : null;
}

module.exports = {
  calculateEveningStats,
  calculateRecordedEveningStats,
  buildUserStatsForEvenings,
  rebuildUserStatsForYear,
  hasGeneratedEveningStats,
  knownRate,
};
