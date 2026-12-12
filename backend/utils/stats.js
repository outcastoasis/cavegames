// backend/utils/stats.js
const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const UserStat = require("../models/UserStat");
const { modeFilter } = require("./testMode");
const { rankByPoints } = require("./ranking");

/**
 * Berechnet alle finalen Abendstatistiken.
 * Erwartet ein Evening-Dokument mit:
 *  - .games   (Array mit gameId und scores)
 *  - .participantIds (Array der teilnehmenden User)
 */
function calculateEveningStats(evening) {
  if (!evening?.games?.length) {
    return {
      winnerIds: [],
      maxPoints: 0,
      totalPoints: 0,
      placements: [],
      playerPoints: [],
      gameCount: [],
      participantCount: evening?.participantIds?.length || 0,
      gamesPlayedCount: 0,
    };
  }

  const playerPointsMap = {};
  const participantIds = new Set(
    (evening.participantIds || []).map(
      (id) => id?._id?.toString?.() || id?.toString?.(),
    ),
  );
  let totalPoints = 0;
  let maxPoints = 0;
  const gameCountMap = {};

  for (const game of evening.games) {
    let rawGameId = game.gameId?._id?.toString?.() || game.gameId?.toString?.();

    if (rawGameId && mongoose.Types.ObjectId.isValid(rawGameId)) {
      gameCountMap[rawGameId] = (gameCountMap[rawGameId] || 0) + 1;
    }

    for (const score of game.scores || []) {
      const uid = score.userId?._id?.toString?.() || score.userId?.toString?.();
      if (
        !uid ||
        !mongoose.Types.ObjectId.isValid(uid) ||
        !participantIds.has(uid)
      )
        continue;

      const pts = Number(score.points) || 0;

      playerPointsMap[uid] = (playerPointsMap[uid] || 0) + pts;
      totalPoints += pts;
      if (pts > maxPoints) maxPoints = pts;
    }
  }

  const playerIds = Object.keys(playerPointsMap);
  if (!playerIds.length) {
    return {
      winnerIds: [],
      maxPoints: 0,
      totalPoints: 0,
      placements: [],
      playerPoints: [],
      gameCount: [],
      participantCount: evening.participantIds.length,
      gamesPlayedCount: evening.games.length,
    };
  }

  const sortedPlayers = rankByPoints(playerIds
    .map((userId) => ({
      userId,
      points: playerPointsMap[userId],
    })));

  const placements = sortedPlayers.map((player) => ({
    userId: player.userId,
    place: player.rank,
  }));

  const highest = sortedPlayers[0].points;

  const winnerIds = sortedPlayers
    .filter((p) => p.points === highest)
    .map((p) =>
      mongoose.Types.ObjectId.isValid(p.userId)
        ? new mongoose.Types.ObjectId(p.userId)
        : null
    )
    .filter(Boolean);

  const gameCount = Object.entries(gameCountMap).map(([gameId, count]) => ({
    gameId: mongoose.Types.ObjectId.isValid(gameId)
      ? new mongoose.Types.ObjectId(gameId)
      : null,
    count,
  }));

  return {
    winnerIds,
    maxPoints,
    totalPoints,
    placements,
    playerPoints: sortedPlayers.map((p) => ({
      userId: mongoose.Types.ObjectId.isValid(p.userId)
        ? new mongoose.Types.ObjectId(p.userId)
        : null,
      points: p.points,
    })),
    gameCount,
    participantCount: evening.participantIds.length,
    gamesPlayedCount: evening.games.length,
  };
}

// Read compatibility for imported evenings that only contain player totals.
// Never discard those totals just because the original games are unavailable.
function calculateRecordedEveningStats(evening) {
  if (evening.games?.length || !evening.playerPoints?.length) {
    return calculateEveningStats(evening);
  }
  const ranked = rankByPoints(evening.playerPoints.map((entry) => ({
    userId: entry.userId,
    points: Number(entry.points) || 0,
  })));
  return {
    winnerIds: ranked.filter((entry) => entry.rank === 1).map((entry) => entry.userId),
    placements: ranked.map((entry) => ({ userId: entry.userId, place: entry.rank })),
    playerPoints: ranked.map(({ userId, points }) => ({ userId, points })),
    totalPoints: ranked.reduce((sum, entry) => sum + entry.points, 0),
    maxPoints: evening.maxPoints ?? 0,
    participantCount: evening.participantIds?.length ?? ranked.length,
    gamesPlayedCount: evening.gamesPlayedCount ?? 0,
    gameCount: evening.gameCount || [],
  };
}

// Pure calculation: accepts completed evenings and never mutates source data
// or performs database writes. Used for reads of existing production records.
function buildUserStatsForEvenings(evenings, { year, isTestData = false }) {
  if (!evenings.length) return [];

  const totalPossibleEvenings = evenings.length;

  // userId → [{date, points, place, isWinner, isSpielleiter}]
  const userMap = new Map();

  for (const e of evenings) {
    const date = e.date || e.createdAt || new Date();
    const calculated = calculateRecordedEveningStats(e);

    const pointsByUser = new Map();
    calculated.playerPoints.forEach((p) => {
      if (!p.userId) return;
      pointsByUser.set(p.userId.toString(), Number(p.points) || 0);
    });

    const placeByUser = new Map();
    calculated.placements.forEach((pl) => {
      if (!pl.userId) return;
      placeByUser.set(pl.userId.toString(), pl.place);
    });

    const winnerSet = new Set(calculated.winnerIds.map((id) => id.toString()));

    const roster = e.participantIds?.length
      ? e.participantIds
      : calculated.playerPoints.map((entry) => entry.userId);
    const participantIds = new Set(roster
      .map((id) => String(id?._id ?? id ?? ""))
      .filter((id) => mongoose.Types.ObjectId.isValid(id)));
    participantIds.forEach((uid) => {
      const points = pointsByUser.get(uid) ?? 0;
      const place = placeByUser.get(uid) ?? null;
      const isWinner = winnerSet.has(uid);
      const isSpielleiter = e.spielleiterId?.toString() === uid ? true : false;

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

  for (const [userId, entries] of userMap.entries()) {
    entries.sort((a, b) => a.date - b.date);

    const eveningsAttended = entries.length;
    const totalPoints = entries.reduce((sum, e) => sum + e.points, 0);
    const bestEveningPoints = Math.max(...entries.map((e) => e.points));
    const worstEveningPoints = Math.min(...entries.map((e) => e.points));

    const totalWins = entries.filter((e) => e.isWinner).length;
    const avgPoints = eveningsAttended ? totalPoints / eveningsAttended : 0;

    const secondPlaces = entries.filter((e) => e.place === 2).length;
    const thirdPlaces = entries.filter((e) => e.place === 3).length;

    const firstPlaces = entries.filter((e) => e.place === 1).length;
    const otherPlaces = entries.filter(
      (e) => e.place !== 1 && e.place !== 2 && e.place !== 3
    ).length;

    // Durchschnittliche Platzierung (nur gültige Plätze)
    const validPlaces = entries.filter((e) => e.place != null);
    const averagePlacement = validPlaces.length
      ? validPlaces.reduce((s, e) => s + e.place, 0) / validPlaces.length
      : null;

    // Score-Trend / Platzierungs-Trend
    const scoreTrend = entries.map((e) => ({
      date: e.date,
      points: e.points,
      eveningId: e.eveningId,
    }));

    const placementTrend = entries.map((e) => ({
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
    const top3 = [...entries].sort((a, b) => b.points - a.points).slice(0, 3);
    const peakPerformance =
      top3.length > 0
        ? Math.round(top3.reduce((sum, e) => sum + e.points, 0) / top3.length)
        : 0;

    // **Teilnahme-Streak**
    let longestAttendanceStreak = 0;
    let currentAttendanceStreak = 0;

    // **Abwesenheits-Streak**
    let longestAbsenceStreak = 0;
    let currentAbsenceStreak = 0;

    // Two evenings may share a timestamp; membership is identified by ID.
    const datesAll = evenings.map((e) => e._id.toString());
    const datesUser = new Set(entries.map((e) => e.eveningId.toString()));

    for (const d of datesAll) {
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

    const winRate = eveningsAttended
      ? Math.round((totalWins / eveningsAttended) * 100)
      : 0;

    statistics.push({
      userId: new mongoose.Types.ObjectId(userId),
      spieljahr: Number(year),
      isTestData,
      totalPoints,
      totalWins,
      eveningsAttended,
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

module.exports = {
  calculateEveningStats,
  calculateRecordedEveningStats,
  buildUserStatsForEvenings,
  rebuildUserStatsForYear,
  hasGeneratedEveningStats,
};
