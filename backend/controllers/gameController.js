const { sendInputError } = require("../utils/inputValidation");
const Game = require("../models/Game");
const mongoose = require("mongoose");
const { deleteFromCloudinary } = require("../utils/uploadService");
const { scopedFilter } = require("../utils/testMode");
const {
  HistoryError, requireId, gameReferenceInfo, referenceUser,
  lockForDeletion, sendHistoryError,
} = require("../services/historyProtectionService");
const { withGameCategories, validateCategoryAssignment, rejectFreeCategory } = require("../services/gameCategoryService");

exports.getGames = async (req, res) => {
  try {
    const filter = req.isTestMode ? {} : scopedFilter(req);
    const includeArchived = req.query.includeArchived === "true";
    if (includeArchived && req.user.role !== "admin") {
      return res.status(403).json({ error: "Nur Admins dürfen den archivierten Katalog verwalten." });
    }
    if (!includeArchived) filter.archived = { $ne: true };
    if (req.query.categoryId) filter.categoryIds = req.query.categoryId;
    const games = await Game.find(filter).sort({ name: 1 });
    const views = await withGameCategories(games);
    if (req.user.role === "admin" && includeArchived) {
      const references = await gameReferenceInfo(games.map((game) => game._id));
      return res.json(views.map((game) => ({ ...game, ...references.get(String(game._id)) })));
    }
    res.json(views);
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler beim Laden der Spiele:", err.message);
    res.status(500).json({ error: "Fehler beim Laden der Spiele" });
  }
};

exports.createGame = async (req, res) => {
  try {
    const { name, category, categoryIds = [], description, imageUrl } = req.body;
    rejectFreeCategory(category);
    const cleanName = String(name || "").trim();
    const createdBy = req.user._id || req.user.userId;

    if (!cleanName) {
      return res.status(400).json({ error: "Spielname ist erforderlich" });
    }

    const existing = await Game.findOne({ name: cleanName });
    if (existing) {
      if (existing.archived === true) {
        throw new HistoryError(409,
          "Ein Spiel mit diesem Namen ist archiviert. Bitte in der Spieleverwaltung wiederherstellen.", "GAME_ARCHIVED");
      }
      if (req.isTestMode) {
        return res.json((await withGameCategories([existing]))[0]);
      }
      return res.status(409).json({ error: "Spiel bereits vorhanden" });
    }

    const newGame = await mongoose.connection.transaction(async (session) => {
      await referenceUser(req, createdBy, session, { account: true });
      await validateCategoryAssignment(categoryIds, session);
      const game = new Game({
        name: cleanName, categoryIds, description, imageUrl,
        createdBy, isTestData: req.isTestMode,
      });
      await game.save({ session });
      return game;
    });

    res.status(201).json((await withGameCategories([newGame]))[0]);
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    if (err.code === 11000) return res.status(409).json({ error: "Spiel bereits vorhanden" });
    console.error("Fehler beim Erstellen des Spiels:", err.message);
    res.status(500).json({ error: "Fehler beim Erstellen des Spiels" });
  }
};

exports.getGameById = async (req, res) => {
  try {
    const filter = req.isTestMode
      ? { _id: req.params.id }
      : scopedFilter(req, { _id: req.params.id });
    const game = await Game.findOne(filter);
    if (!game) return res.status(404).json({ error: "Spiel nicht gefunden" });
    res.json((await withGameCategories([game]))[0]);
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({ error: "Fehler beim Abrufen des Spiels" });
  }
};

exports.updateGame = async (req, res) => {
  try {
    requireId(req.params.id);
    rejectFreeCategory(req.body.category);
    const payload = Object.fromEntries(["name", "categoryIds", "description", "imageUrl", "archived"]
      .filter((field) => Object.hasOwn(req.body, field)).map((field) => [field, req.body[field]]));
    if (Object.hasOwn(payload, "archived") && typeof payload.archived !== "boolean") {
      throw new HistoryError(400, "Ungültiger Archivierungsstatus");
    }
    if (payload.name != null) payload.name = String(payload.name).trim();

    const filter = scopedFilter(req, { _id: req.params.id });
    const update = (session) => Game.findOneAndUpdate(filter,
      { $set: payload, $inc: { __v: 1 } }, { new: true, runValidators: true, ...(session ? { session } : {}) });
    const updated = Object.hasOwn(payload, "categoryIds")
      ? await mongoose.connection.transaction(async (session) => {
        const current = await Game.findOne(filter).session(session);
        if (!current) return null;
        await validateCategoryAssignment(payload.categoryIds, session, current.categoryIds);
        return update(session);
      }) : await update();

    if (!updated) {
      return res.status(404).json({ error: "Spiel nicht gefunden" });
    }

    res.json((await withGameCategories([updated]))[0]);
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    if (["ValidationError", "CastError"].includes(err.name)) return res.status(400).json({ error: "Bitte die Spielfelder prüfen." });
    if (err.code === 11000) return res.status(409).json({ error: "Spielname bereits vergeben" });
    res.status(500).json({ error: "Fehler beim Aktualisieren des Spiels" });
  }
};

exports.deleteGame = async (req, res) => {
  try {
    requireId(req.params.id);
    const deleted = await mongoose.connection.transaction(async (session) => {
      const filter = scopedFilter(req, { _id: req.params.id });
      const game = await Game.findOne(filter).session(session);
      if (!game) throw new HistoryError(404, "Spiel nicht gefunden");
      await lockForDeletion(Game, filter, session);
      const references = await gameReferenceInfo([game._id], session);
      if (!references.get(String(game._id)).canDelete) {
        throw new HistoryError(409, "Dieses Spiel wird in Abenden verwendet. Bitte stattdessen archivieren.", "GAME_IN_USE");
      }
      await Game.deleteOne(filter, { session });
      return game;
    });

    if (deleted.imagePublicId) {
      try { await deleteFromCloudinary(deleted.imagePublicId); }
      catch (error) {
        console.error("Bilddatei eines gelöschten Spiels konnte nicht entfernt werden:", error.message);
        return res.json({ message: "Spiel gelöscht", warning: "Die zugehörige Bilddatei konnte nicht entfernt werden." });
      }
    }

    res.json({ message: "Spiel gelöscht" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    res.status(500).json({ error: "Fehler beim Löschen des Spiels" });
  }
};

require("../middleware/validateInput").validatedControllers("game", module.exports);
