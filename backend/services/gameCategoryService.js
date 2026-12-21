const GameCategory = require("../models/GameCategory");
const { HistoryError } = require("./historyProtectionService");

const normalizeCategoryName = (name) => name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("de-CH");

function categoryView(category) {
  return { _id: category._id, name: category.name, group: category.group, archived: category.archived === true };
}

// The same read path is used for catalog, evening details and statistics.
async function withGameCategories(games) {
  const plain = games.map((game) => game?.toObject?.() || game);
  const ids = [...new Set(plain.flatMap((game) => (game?.categoryIds || []).map(String)))];
  const categories = ids.length ? await GameCategory.find({ _id: { $in: ids } }).lean() : [];
  const byId = new Map(categories.map((category) => [String(category._id), categoryView(category)]));
  return plain.map((game) => {
    if (!game || !Array.isArray(game.categoryIds)) return game;
    const resolved = game.categoryIds.map((id) => byId.get(String(id))).filter(Boolean)
      .sort((first, second) => Number(second.group === "format") - Number(first.group === "format") || first.name.localeCompare(second.name, "de-CH"));
    return { ...game, categories: resolved, category: resolved.map((item) => item.name).join(", ") };
  });
}

async function withEveningGameCategories(games) {
  const catalog = await withGameCategories(games.map((entry) => entry.gameId));
  return games.map((entry, index) => ({ ...entry, gameId: catalog[index] }));
}

// A write on each referenced category serializes assignments against archive/merge.
async function validateCategoryAssignment(ids, session, currentIds = []) {
  if (!Array.isArray(ids) || new Set(ids.map(String)).size !== ids.length) {
    throw new HistoryError(400, "Jede Kategorie darf nur einmal ausgewählt werden.");
  }
  const existing = new Set(currentIds.map(String));
  for (const id of [...ids].sort()) {
    const filter = { _id: id, ...(existing.has(String(id)) ? {} : { archived: { $ne: true } }) };
    const result = await GameCategory.updateOne(filter, { $inc: { __v: 1 } }, { session, timestamps: false });
    if (result.matchedCount !== 1) throw new HistoryError(409, "Eine Kategorie ist nicht mehr verfügbar. Bitte die Auswahl aktualisieren.", "CATEGORY_UNAVAILABLE");
  }
}

function rejectFreeCategory(category) {
  if (category) throw new HistoryError(400, "Bitte die App neu laden und eine Kategorie aus dem Katalog auswählen.", "CATEGORY_SELECTION_REQUIRED");
}

module.exports = { normalizeCategoryName, categoryView, withGameCategories, withEveningGameCategories, validateCategoryAssignment, rejectFreeCategory };
