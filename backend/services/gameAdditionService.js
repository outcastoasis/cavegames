const { createHash } = require("crypto");
const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const Game = require("../models/Game");
const { scopedFilter } = require("../utils/testMode");
const { PlanningError } = require("./eveningPlanningService");
const { referenceUser, referenceGame } = require("./historyProtectionService");
const { lockYear, transactionOptions } = require("./yearWriteService");
const { calculateEveningStats, hasGeneratedEveningStats, rebuildUserStatsForYear } = require("../utils/stats");
const { validateCategoryAssignment, rejectFreeCategory } = require("./gameCategoryService");

async function addGameOnce(req) {
  const { requestId, gameId, newGame, notes } = req.body;
  if (typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
    throw new PlanningError(400, "Die Speicherkennung fehlt oder ist ungültig. Bitte die App neu laden und den Dialog erneut öffnen.");
  }
  if (Boolean(gameId) === Boolean(newGame) ||
      (gameId && !mongoose.isObjectIdOrHexString(gameId)) ||
      (notes !== undefined && typeof notes !== "string")) {
    throw new PlanningError(400, "Bitte genau ein gültiges Spiel auswählen oder erfassen.");
  }
  const fields = ["name", "category", "imageUrl", "description"];
  if (newGame && (typeof newGame !== "object" || Array.isArray(newGame) ||
      fields.some((field) => newGame[field] !== undefined && typeof newGame[field] !== "string") ||
      (newGame.categoryIds !== undefined && (!Array.isArray(newGame.categoryIds) || newGame.categoryIds.some((id) => !mongoose.isObjectIdOrHexString(id)))) ||
      !newGame.name?.trim())) {
    throw new PlanningError(400, "Bitte die Angaben zum neuen Spiel prüfen.");
  }
  const cleanGame = newGame ? Object.fromEntries(fields.map((field) => [field, (newGame[field] || "").trim()])) : null;
  // Preserve old fingerprints for retries of requests saved before categories were introduced.
  if (cleanGame && newGame.categoryIds !== undefined) cleanGame.categoryIds = [...newGame.categoryIds].sort();
  const fingerprint = createHash("sha256").update(JSON.stringify([gameId || null, cleanGame, notes || ""])).digest("hex");
  return mongoose.connection.transaction(async (session) => {
    const evening = await Evening.findOne(scopedFilter(req, { _id: req.params.id })).session(session);
    if (!evening) throw new PlanningError(404, "Abend nicht gefunden");
    if (req.user.role !== "admin" && String(evening.spielleiterId) !== String(req.user._id)) {
      throw new PlanningError(403, "Keine Berechtigung für diese Aktion");
    }
    const receipt = evening.gameAddRequests?.find((entry) => entry.key === requestId);
    if (receipt) {
      if (String(receipt.actorId) !== String(req.user._id) || receipt.fingerprint !== fingerprint) {
        throw new PlanningError(409, "Diese Speicherkennung gehört zu einer anderen Eingabe. Bitte den Dialog erneut öffnen.");
      }
      return false;
    }
    if (evening.status !== "fixiert" && !(evening.status === "abgeschlossen" && req.user.role === "admin")) {
      throw new PlanningError(409, "In diesem Abend können keine neuen Spiele erfasst werden.");
    }
    if (!evening.games.length && evening.playerPoints.length) {
      throw new PlanningError(409, "Für diesen Abend sind nur historische Abendsummen vorhanden. Beim Hinzufügen eines Spiels würden diese überschrieben.");
    }
    await lockYear(evening.spieljahr, { session, isTestData: req.isTestMode, allowedStatuses: ["active"] });
    let selectedId = gameId;
    if (cleanGame) {
      rejectFreeCategory(cleanGame.category);
      const existing = await Game.findOne({ name: cleanGame.name }).session(session);
      if (existing) throw new PlanningError(409, "Ein Spiel mit diesem Namen existiert bereits. Bitte aus der Spieleliste auswählen.");
      await referenceUser(req, req.user._id, session, { account: true });
      const { category, categoryIds = [], ...details } = cleanGame;
      await validateCategoryAssignment(categoryIds, session);
      const game = new Game({ ...details, categoryIds, createdBy: req.user._id, isTestData: req.isTestMode });
      await game.save({ session });
      selectedId = game._id;
    } else {
      await referenceGame(req, selectedId, session);
    }
    evening.games.push({ gameId: selectedId, notes,
      scores: evening.participantIds.map((userId) => ({
        userId, points: 0, awaitingPoints: true,
      })) });
    if (!evening.gameAddRequests) evening.gameAddRequests = [];
    evening.gameAddRequests.push({ key: requestId, actorId: req.user._id, fingerprint });
    const refresh = hasGeneratedEveningStats(evening);
    if (refresh) Object.assign(evening, calculateEveningStats(evening));
    evening.increment();
    await evening.save({ session });
    if (refresh) await rebuildUserStatsForYear(evening.spieljahr, { session, isTestData: req.isTestMode });
    return true;
  }, transactionOptions);
}

module.exports = { addGameOnce };
