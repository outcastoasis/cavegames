const { sendInputError } = require("../utils/inputValidation");
// backend/controllers/statsController.js
const { isObjectIdOrHexString } = require("mongoose");
const Evening = require("../models/Evening");
const User = require("../models/User");
const Year = require("../models/Year");
const Game = require("../models/Game");
const { calculateRecordedEveningStats } = require("../utils/stats");
const { readStatistics } = require("../services/readStatisticsService");
const { rankByPoints, averagePlacement } = require("../utils/ranking");
const { getYearStatus, YEAR_STATUSES } = require("../utils/yearLifecycle");
const { scopedFilter } = require("../utils/testMode");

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

    const [stats, yearDoc] = await Promise.all([
      readStatistics({ year, isTestData: req.isTestMode }),
      Year.findOne(scopedFilter(req, { year })),
    ]);
    const yearStatus = yearDoc ? getYearStatus(yearDoc) : null;
    const users = await User.find({ _id: { $in: stats.map((stat) => stat.userId) } })
      .select("displayName");
    const names = new Map(users.map((user) => [String(user._id), user.displayName]));
    const result = rankByPoints(stats.map((s) => ({
      userId: s.userId,
      name: names.get(String(s.userId)) || "Gelöschter Spieler",
      totalPoints: s.totalPoints,
      totalWins: s.totalWins,
      eveningsAttended: s.eveningsAttended,
      avgPoints: s.avgPoints,
      winRate:
        s.totalWins && s.eveningsAttended
          ? Math.round((s.totalWins / s.eveningsAttended) * 100)
          : 0,
    })), "totalPoints").map((entry) => ({
      ...entry,
      yearStatus,
      isLeading: entry.rank === 1,
      isYearWinner: yearStatus === YEAR_STATUSES.CLOSED && entry.rank === 1,
    }));

    res.json(result);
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

    const [stats, yearDoc] = await Promise.all([
      readStatistics({ year, isTestData: req.isTestMode }),
      Year.findOne(scopedFilter(req, { year })),
    ]);
    const stat = stats.find((entry) => String(entry.userId) === userId);
    if (!stat) {
      if (!yearDoc) return res.status(404).json({ error: "Spieljahr nicht gefunden" });
      if (!(await hasStatsProfile(req))) return res.status(404).json({ error: "Benutzer nicht gefunden" });
      return res.json(null);
    }

    const yearStatus = yearDoc ? getYearStatus(yearDoc) : null;
    res.json({ ...stat, yearStatus, isFinal: yearStatus === YEAR_STATUSES.CLOSED });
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
    const calculated = evenings.map(calculateRecordedEveningStats);
    const yearStatus = yearDoc ? getYearStatus(yearDoc) : null;

    const totalEvenings = evenings.length;
    const totalParticipants = evenings.reduce(
      (sum, e) => sum + (e.participantIds?.length || 0),
      0
    );
    const totalPoints = calculated.reduce(
      (sum, e) => sum + (e.totalPoints || 0),
      0
    );
    const maxPoints = Math.max(0, ...calculated.map((e) => e.maxPoints || 0));
    const mostParticipants = Math.max(
      0,
      ...evenings.map((e) => e.participantIds?.length || 0)
    );

    const organizerMap = {};
    evenings.forEach((e) => {
      const orgId = e.organizerId?.toString();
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

    const gamesById = new Map(gameDocs.map((game) => [String(game._id), game]));
    const stats = gameIds.map((gameId) => ({
      gameId,
      name: gamesById.get(gameId)?.name || "Gelöschtes Spiel",
      category: gamesById.get(gameId)?.category,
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

    // Alle Statistiken dieses Users laden
    const stats = (await readStatistics({ isTestData: req.isTestMode }))
      .filter((entry) => String(entry.userId) === userId);

    if (!stats.length && !(await hasStatsProfile(req))) {
      return res.status(404).json({ error: "Benutzer nicht gefunden" });
    }

    // Liste aller Jahre
    const years = stats.map((s) => s.spieljahr);

    // Global aggregieren
    const totalPoints = stats.reduce((s, x) => s + x.totalPoints, 0);
    const totalEvenings = stats.reduce((s, x) => s + x.eveningsAttended, 0);
    const totalPossible = stats.reduce(
      (s, x) => s + x.totalPossibleEvenings,
      0
    );
    const totalWins = stats.reduce((s, x) => s + x.totalWins, 0);

    const avgPoints = totalEvenings
      ? Math.round(totalPoints / totalEvenings)
      : 0;

    const attendanceRate = totalPossible
      ? Math.round((totalEvenings / totalPossible) * 100)
      : 0;

    const winRate = totalEvenings
      ? Math.round((totalWins / totalEvenings) * 100)
      : 0;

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
      };
    });

    res.json({
      years,
      byYear,
      global: {
        totalPoints,
        avgPoints,
        attendanceRate,
        winRate,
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
