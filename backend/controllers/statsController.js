const { sendInputError } = require("../utils/inputValidation");
// backend/controllers/statsController.js
const { isObjectIdOrHexString } = require("mongoose");
const Evening = require("../models/Evening");
const User = require("../models/User");
const Year = require("../models/Year");
const Game = require("../models/Game");
const { withGameCategories } = require("../services/gameCategoryService");
const { calculateRecordedEveningStats, knownRate } = require("../utils/stats");
const { readStatistics } = require("../services/readStatisticsService");
const { averagePlacement } = require("../utils/ranking");
const { getYearStatus, YEAR_STATUSES } = require("../utils/yearLifecycle");
const { scopedFilter } = require("../utils/testMode");
const { namedResults, rankStatistics, readYearResult, resultState, eveningLedger } = require("../services/yearResultService");

async function hasStatsProfile(req) {
  const { userId } = req.params;
  if (String(req.user._id) === userId) return true;
  if (!isObjectIdOrHexString(userId)) return false;
  return Boolean(await User.findOne(scopedFilter(req, { _id: userId })).select("_id"));
}

/**
 * 🔢 Leaderboard für ein Jahr
 * GET /api/stats/leaderboard?year=2025
 */
exports.getLeaderboard = async (req, res) => {
  try {
    const year = parseInt(req.query.year);
    if (!year) return res.status(400).json({ error: "Year erforderlich" });

    const { record, state, snapshot, statistics } = await readYearResult(year, req.isTestMode, { publishedOnly: true });
    res.set("Cache-Control", "private, no-store");
    if (state !== "published") return res.json([]);
    const yearStatus = record ? getYearStatus(record) : null;
    const { leaderboard } = await namedResults(snapshot?.players || rankStatistics(statistics || []));
    return res.json(leaderboard.map((entry) => ({
      ...entry,
      yearStatus,
      isLeading: entry.rank === 1,
      isYearWinner: yearStatus === YEAR_STATUSES.CLOSED && entry.rank === 1,
    })));
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("❌ Fehler in getLeaderboard:", err.message);
    res.status(500).json({ error: "Fehler beim Laden der Rangliste" });
  }
};

/**
 * 🧑 Einzelne User-Statistik pro Jahr
 * GET /api/stats/user/:userId?year=2025
 */
exports.getUserStats = async (req, res) => {
  try {
    const { userId } = req.params;
    const year = parseInt(req.query.year);
    if (!year) return res.status(400).json({ error: "Jahr erforderlich" });

    const { record: yearDoc, state, snapshot, statistics } = await readYearResult(year, req.isTestMode);
    const players = snapshot?.players || rankStatistics(statistics || []);
    const player = players.find(({ stat }) => String(stat.userId) === userId);
    const stat = player?.stat;
    if (!stat) {
      if (!yearDoc) return res.status(404).json({ error: "Spieljahr nicht gefunden" });
      if (!(await hasStatsProfile(req))) return res.status(404).json({ error: "Benutzer nicht gefunden" });
      return res.json(null);
    }

    const yearStatus = yearDoc ? getYearStatus(yearDoc) : null;
    res.set("Cache-Control", "private, no-store").json({ ...stat, eveningResults: eveningLedger(stat).reverse(),
      yearStatus, isFinal: yearStatus === YEAR_STATUSES.CLOSED, yearResultState: state,
      ...(state === "published" && { annualRank: player.rank }),
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("❌ Fehler in getUserStats:", err.message);
    res.status(500).json({ error: "Fehler beim Abrufen der Statistik" });
  }
};

/**
 * 📅 Abend-Statistiken pro Jahr
 * GET /api/stats/evenings?year=2025
 */
exports.getEveningStats = async (req, res) => {
  try {
    const year = parseInt(req.query.year);
    if (!year) return res.status(400).json({ error: "Jahr erforderlich" });

    const [evenings, yearDoc] = await Promise.all([
      Evening.find(scopedFilter(req, {
        spieljahr: year,
        status: { $in: ["abgeschlossen", "gesperrt"] },
      })),
      Year.findOne(scopedFilter(req, { year })),
    ]);
    const scored = evenings.map((evening) => ({ evening, result: calculateRecordedEveningStats(evening) }))
      .filter(({ result }) => result.playerPoints.length);
    const yearStatus = yearDoc ? getYearStatus(yearDoc) : null;

    const totalEvenings = scored.length;
    const totalParticipants = scored.reduce(
      (sum, { result }) => sum + result.participantCount,
      0
    );
    const totalPoints = scored.reduce(
      (sum, { result }) => sum + result.totalPoints,
      0
    );
    const maxPoints = Math.max(0, ...scored.map(({ result }) => result.maxPoints));
    const mostParticipants = Math.max(0, ...scored.map(({ result }) => result.participantCount));

    const organizerMap = {};
    scored.forEach(({ evening }) => {
      const orgId = evening.spielleiterId?.toString();
      if (orgId) organizerMap[orgId] = (organizerMap[orgId] || 0) + 1;
    });

    res.json({
      yearStatus,
      isFinal: yearStatus === YEAR_STATUSES.CLOSED,
      totalEvenings,
      avgParticipants: totalEvenings
        ? Math.round(totalParticipants / totalEvenings)
        : 0,
      avgPoints: totalEvenings ? Math.round(totalPoints / totalEvenings) : 0,
      maxPoints,
      mostParticipants,
      organizers: organizerMap,
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("❌ Fehler in getEveningStats:", err.message);
    res.status(500).json({ error: "Fehler beim Abrufen der Abendstatistik" });
  }
};

/**
 * 🎲 Spielstatistik
 * GET /api/stats/games?year=2025
 */
exports.getGameStats = async (req, res) => {
  try {
    const year = parseInt(req.query.year);

    const evenings = await Evening.find(
      scopedFilter(
        req,
        year
          ? { spieljahr: year, status: { $in: ["abgeschlossen", "gesperrt"] } }
          : { status: { $in: ["abgeschlossen", "gesperrt"] } }
      )
    );

    const gameCountMap = {};
    evenings.forEach((e) => {
      e.games?.forEach((g) => {
        const id = g.gameId?.toString();
        if (id) gameCountMap[id] = (gameCountMap[id] || 0) + 1;
      });
    });

    const gameIds = Object.keys(gameCountMap);
    const gameDocs = await Game.find({ _id: { $in: gameIds } });

    const gamesById = new Map((await withGameCategories(gameDocs)).map((game) => [String(game._id), game]));
    const stats = gameIds.map((gameId) => ({
      gameId,
      name: gamesById.get(gameId)?.name || "Gelöschtes Spiel",
      category: gamesById.get(gameId)?.category,
      categories: gamesById.get(gameId)?.categories,
      timesPlayed: gameCountMap[gameId],
    }));

    stats.sort((a, b) => b.timesPlayed - a.timesPlayed);

    res.json(stats);
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("❌ Fehler in getGameStats:", err.message);
    res.status(500).json({ error: "Fehler beim Abrufen der Spielstatistik" });
  }
};

exports.getUserStatsAllYears = async (req, res) => {
  try {
    const { userId } = req.params;

    const yearDocs = await Year.find(scopedFilter(req)).select("+result").lean();
    const statistics = await readStatistics({ isTestData: req.isTestMode });
    const docsByYear = new Map(yearDocs.map((record) => [record.year, record]));
    const stats = statistics.filter((entry) => String(entry.userId) === userId && !docsByYear.get(entry.spieljahr)?.resultRevision);
    const rankByYear = new Map();
    for (const record of yearDocs) {
      const player = record.result?.players.find(({ stat }) => String(stat.userId) === userId);
      if (!player) continue;
      stats.push(player.stat);
      if (resultState(record) === "published") rankByYear.set(record.year, player.rank);
    }
    for (const stat of stats) {
      if (docsByYear.get(stat.spieljahr)?.resultRevision || resultState(docsByYear.get(stat.spieljahr)) !== "published") continue;
      const player = rankStatistics(statistics.filter((entry) => entry.spieljahr === stat.spieljahr))
        .find((row) => String(row.stat.userId) === userId);
      if (player) rankByYear.set(stat.spieljahr, player.rank);
    }
    stats.sort((a, b) => a.spieljahr - b.spieljahr);

    if (!stats.length && !(await hasStatsProfile(req))) {
      return res.status(404).json({ error: "Benutzer nicht gefunden" });
    }

    // Liste aller Jahre
    const years = stats.map((s) => s.spieljahr);

    const totals = stats.reduce((acc, stat) => {
      const scored = stat.eveningsScored ?? stat.eveningsAttended;
      if (Number.isFinite(stat.totalPoints)) {
        acc.points += stat.totalPoints;
        if (scored > 0) {
          acc.pointsWithCount += stat.totalPoints;
          acc.scored += scored;
        }
      }
      if (knownRate(stat.eveningsAttended, stat.totalPossibleEvenings) !== null) {
        acc.attended += stat.eveningsAttended;
        acc.possible += stat.totalPossibleEvenings;
      }
      if (knownRate(stat.totalWins, scored) !== null) {
        acc.wins += stat.totalWins;
        acc.ranked += scored;
      }
      return acc;
    }, { points: 0, pointsWithCount: 0, scored: 0, attended: 0, possible: 0, wins: 0, ranked: 0 });

    const avgPlacement = averagePlacement(stats);

    // Jahr für Jahr
    const byYear = {};
    stats.forEach((s) => {
      byYear[s.spieljahr] = {
        totalPoints: s.totalPoints,
        eveningsAttended: s.eveningsAttended,
        winRate: s.winRate,
        attendanceRate: s.attendanceRate,
        firstPlaces: s.firstPlaces,
        secondPlaces: s.secondPlaces,
        thirdPlaces: s.thirdPlaces,
        otherPlaces: s.otherPlaces,
        totalPossibleEvenings: s.totalPossibleEvenings,
        ...(rankByYear.has(s.spieljahr) && { annualRank: rankByYear.get(s.spieljahr) }),
      };
    });

    res.set("Cache-Control", "private, no-store").json({
      years,
      byYear,
      global: {
        totalPoints: totals.points,
        avgPoints: totals.scored ? totals.pointsWithCount / totals.scored : null,
        attendanceRate: totals.possible ? Math.round(100 * totals.attended / totals.possible) : null,
        winRate: totals.ranked ? Math.round(100 * totals.wins / totals.ranked) : null,
        avgPlacement,
      },
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("❌ Fehler in getUserStatsAllYears:", err.message);
    res
      .status(500)
      .json({ error: "Fehler beim Abrufen der Multi-Year Statistik" });
  }
};

require("../middleware/validateInput").validatedControllers("stats", module.exports);
