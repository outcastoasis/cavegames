const { createHash } = require("node:crypto");
const mongoose = require("mongoose");
const { normalizeCategoryName } = require("../services/gameCategoryService");

const definitions = [
  ["Kartenspiel", "format", ["Karten", "Kartenspiele", "Krtenspiel", "Cards"]],
  ["Brettspiel", "format", ["Brettspiele", "Brett"]],
  ["Würfelspiel", "format", ["Würfel"]],
  ["Digitales Spiel", "format", []],
  ["Gesellschaftsspiel", "format", []],
  ["Strategiespiel", "character", ["Strategie", "Strategy"]],
  ["Partyspiel", "character", ["Party"]],
  ["Quizspiel", "character", ["Quiz"]],
  ["Geschicklichkeitsspiel", "character", ["Geschicklichkeit"]],
  ["Deduktionsspiel", "character", ["Deduktion"]],
  ["Wortspiel", "character", []],
  ["Musikspiel", "character", ["Musik"]],
  ["Glücksspiel", "character", ["Glück"]],
  ["Kooperatives Spiel", "character", ["Kooperativ", "Kooperation"]],
];

function proposedCategories(existing = []) {
  const byName = new Map(existing.map((category) => [category.normalizedName, category]));
  return definitions.map(([name, group]) => {
    const normalizedName = normalizeCategoryName(name);
    return byName.get(normalizedName) || {
      _id: new mongoose.Types.ObjectId(createHash("sha256").update(`cavegames/category/${normalizedName}`).digest("hex").slice(0, 24)),
      name, normalizedName, group, archived: false,
    };
  });
}

function proposeAssignment(value, categories) {
  if (typeof value !== "string" || !value.trim()) return [];
  const aliases = new Map();
  for (const [name, , variants] of definitions) {
    const category = categories.find((item) => item.normalizedName === normalizeCategoryName(name) && !item.archived);
    if (category) for (const alias of [name, ...variants]) aliases.set(normalizeCategoryName(alias), category._id);
  }
  const ids = value.split(/[,;/]+/u).map((part) => aliases.get(normalizeCategoryName(part)));
  return ids.every(Boolean) ? [...new Map(ids.map((id) => [String(id), id])).values()] : null;
}

function upgradeLegacyBackup(data) {
  const categories = proposedCategories();
  return {
    ...data,
    gamecategories: categories,
    games: data.games.map((game) => {
      const ids = proposeAssignment(game.category, categories);
      return ids === null ? game : { ...game, categoryIds: ids };
    }),
  };
}

module.exports = { proposedCategories, proposeAssignment, upgradeLegacyBackup };
