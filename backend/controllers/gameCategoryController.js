const mongoose = require("mongoose");
const Game = require("../models/Game");
const GameCategory = require("../models/GameCategory");
const { HistoryError, sendHistoryError } = require("../services/historyProtectionService");
const { categoryView, normalizeCategoryName } = require("../services/gameCategoryService");
const { sendInputError } = require("../utils/inputValidation");

function liveAdmin(req) {
  if (req.isTestMode) throw new HistoryError(403, "Der Kategorienkatalog ist im Testmodus schreibgeschützt.");
}

function handleError(res, error) {
  if (sendInputError(res, error)) return;
  if (sendHistoryError(res, error)) return;
  if (error.code === 11000) return res.status(409).json({ error: "Eine Kategorie mit diesem Namen existiert bereits." });
  console.error("Kategorienaktion fehlgeschlagen:", error.name);
  res.status(500).json({ error: "Kategorienaktion fehlgeschlagen." });
}

exports.getCategories = async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === "true";
    if (includeArchived && req.user.role !== "admin") throw new HistoryError(403, "Nur Admins dürfen archivierte Kategorien verwalten.");
    const categories = await GameCategory.find(includeArchived ? {} : { archived: { $ne: true } }).sort({ group: 1, name: 1 });
    res.json(categories.map(categoryView));
  } catch (error) { handleError(res, error); }
};

exports.createCategory = async (req, res) => {
  try {
    liveAdmin(req);
    const { name, group } = req.body;
    const category = await GameCategory.create({ name, normalizedName: normalizeCategoryName(name), group });
    res.status(201).json(categoryView(category));
  } catch (error) { handleError(res, error); }
};

exports.updateCategory = async (req, res) => {
  try {
    liveAdmin(req);
    const { name, group, archived } = req.body;
    const changes = {};
    if (name !== undefined) Object.assign(changes, { name, normalizedName: normalizeCategoryName(name) });
    if (group !== undefined) changes.group = group;
    if (archived !== undefined) changes.archived = archived;
    const category = await GameCategory.findByIdAndUpdate(req.params.id, { $set: changes, $inc: { __v: 1 } }, { new: true, runValidators: true });
    if (!category) throw new HistoryError(404, "Kategorie nicht gefunden.");
    res.json(categoryView(category));
  } catch (error) { handleError(res, error); }
};

exports.mergeCategory = async (req, res) => {
  try {
    liveAdmin(req);
    const { id } = req.params;
    const { targetId } = req.body;
    if (id === targetId) throw new HistoryError(400, "Bitte eine andere Zielkategorie auswählen.");
    await mongoose.connection.transaction(async (session) => {
      const source = await GameCategory.findByIdAndUpdate(id, { $set: { archived: true }, $inc: { __v: 1 } }, { session });
      const target = await GameCategory.findOneAndUpdate({ _id: targetId, archived: { $ne: true } }, { $inc: { __v: 1 } }, { session });
      if (!source || !target) throw new HistoryError(409, "Quell- oder Zielkategorie nicht verfügbar.");
      const sourceId = source._id;
      await Game.updateMany({ categoryIds: sourceId }, [
        { $set: { categoryIds: { $setUnion: [{ $setDifference: ["$categoryIds", [sourceId]] }, [target._id]] }, __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] } } },
      ], { session });
    });
    res.json({ message: "Kategorien zusammengeführt." });
  } catch (error) { handleError(res, error); }
};

require("../middleware/validateInput").validatedControllers("gameCategory", module.exports);
