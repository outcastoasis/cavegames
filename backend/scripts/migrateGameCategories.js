// Explicit, reviewable data migration. Never called from server startup.
const fs = require("node:fs/promises");
const mongoose = require("mongoose");
const Game = require("../models/Game");
const GameCategory = require("../models/GameCategory");
const { proposedCategories, proposeAssignment } = require("../utils/gameCategoryMigration");
const format = require("../services/backupFormatService");
const { capture } = require("../services/backupService");

async function preview() {
  const existing = await GameCategory.find({}).lean();
  const categories = proposedCategories(existing);
  const all = [...existing, ...categories.filter((category) => !existing.some((item) => String(item._id) === String(category._id)))];
  const games = await Game.find({ categoryIds: { $exists: false } }).select("name category isTestData archived __v").lean();
  return {
    database: mongoose.connection.name,
    categories: all.map(({ _id, name, group, archived }) => ({ id: String(_id), name, group, archived: archived === true })),
    games: games.map((game) => ({
      id: String(game._id), name: game.name, previousCategory: game.category ?? null,
      version: game.__v ?? null, test: game.isTestData === true, archived: game.archived === true,
      categoryIds: proposeAssignment(game.category, categories)?.map(String) ?? null,
    })),
  };
}

async function apply(plan) {
  if (plan.database !== mongoose.connection.name || !Array.isArray(plan.games) || !Array.isArray(plan.categories)) throw new Error("Ungültiger Plan oder abweichende Zieldatenbank.");
  // Explicit index provisioning also supports installations with autoIndex disabled.
  await GameCategory.createIndexes();
  await Game.createIndexes();
  const result = await mongoose.connection.transaction(async (session) => {
    const existing = await GameCategory.find({}).session(session).lean();
    const seeds = proposedCategories(existing);
    const approved = new Map(plan.categories.map((category) => [category.id, category]));
    for (const seed of seeds) {
      const item = approved.get(String(seed._id));
      if (!item || item.name !== seed.name || item.group !== seed.group || item.archived !== (seed.archived === true)) throw new Error("Kategorienkatalog seit Vorschau verändert. Neue Vorschau erstellen.");
      if (!existing.some((category) => String(category._id) === String(seed._id))) await GameCategory.create([seed], { session });
    }
    const available = new Map((await GameCategory.find({ archived: { $ne: true } }).session(session).lean()).map((category) => [String(category._id), category]));
    let updated = 0;
    for (const entry of plan.games) {
      if (entry.categoryIds === null) continue;
      if (!Array.isArray(entry.categoryIds) || new Set(entry.categoryIds).size !== entry.categoryIds.length || entry.categoryIds.some((id) => {
        const current = available.get(id);
        const reviewed = approved.get(id);
        return !current || !reviewed || current.name !== reviewed.name || current.group !== reviewed.group || reviewed.archived;
      })) throw new Error(`Ungültige oder inzwischen geänderte Kategoriezuordnung für ${entry.name}.`);
      const game = await Game.findById(entry.id).session(session).lean();
      if (!game || (game.category ?? null) !== entry.previousCategory || game.name !== entry.name) throw new Error(`Spiel seit Vorschau verändert: ${entry.name}.`);
      if (Array.isArray(game.categoryIds)) {
        if (JSON.stringify(game.categoryIds.map(String).sort()) === JSON.stringify([...entry.categoryIds].sort())) continue;
        throw new Error(`Spiel bereits anders zugeordnet: ${entry.name}.`);
      }
      if ((game.__v ?? null) !== entry.version) throw new Error(`Spiel seit Vorschau verändert: ${entry.name}.`);
      await Game.updateOne({ _id: game._id }, { $set: { categoryIds: entry.categoryIds }, $inc: { __v: 1 } }, { session, timestamps: false });
      updated++;
    }
    return updated;
  });
  return result;
}

async function run() {
  const [action, file, backupFile] = process.argv.slice(2);
  if (!process.env.MONGODB_URI || !["--preview", "--backup", "--apply"].includes(action)) throw new Error("MONGODB_URI ausdrücklich setzen und --preview PLAN.json, --backup BACKUP.json.gz oder --apply PLAN.json BACKUP.json.gz verwenden.");
  if (action === "--backup" && !file) throw new Error("Bitte einen neuen Backup-Dateipfad angeben.");
  if (action === "--apply" && (!file || !backupFile || process.env.CONFIRM_CATEGORY_BACKUP !== "yes" || process.env.CONFIRM_ALL_APP_INSTANCES_STOPPED !== "yes")) throw new Error("Geprüfter Plan, aktuelle Backup-Datei und angehaltene App-Instanzen sind erforderlich.");
  await mongoose.connect(process.env.MONGODB_URI, { autoCreate: false, autoIndex: false });
  if (action === "--preview") {
    const content = JSON.stringify(await preview(), null, 2);
    if (file) await fs.writeFile(file, content, { flag: "wx" });
    else console.log(content);
  } else if (action === "--backup") {
    const backup = await capture();
    await format.validate(format.decode(backup.buffer).payload);
    await fs.writeFile(file, backup.buffer, { flag: "wx" });
    console.log("Backup erstellt und validiert.");
  } else {
    const backup = format.decode(await fs.readFile(backupFile));
    await format.validate(backup.payload);
    const current = await capture(backup.payload.createdAt);
    if (current.sha256 !== backup.sha256) throw new Error("Die Datenbank entspricht nicht der gesicherten Datei. Bitte eine aktuelle Kopie mit --backup erstellen.");
    const plan = JSON.parse((await fs.readFile(file, "utf8")).replace(/^\uFEFF/u, ""));
    const updated = await apply(plan);
    const after = format.decode((await capture()).buffer).payload.data;
    verifyPreservedData(backup.payload.data, after);
    console.log(`${updated} Spiele zugeordnet. Spiel-IDs, übrige Spielfelder, Abende, Punktestände, Jahre und andere Anwendungsdaten stimmen mit der Sicherheitskopie überein.`);
  }
}

function verifyPreservedData(before, after) {
  const originalGame = ({ categoryIds, __v, ...game }) => game;
  for (const name of Object.keys(before)) {
    if (name === "gamecategories") continue;
    const previous = name === "games" ? before[name].map(originalGame) : before[name];
    const current = name === "games" ? after[name].map(originalGame) : after[name];
    if (format.EJSON.stringify(previous, { relaxed: false }) !== format.EJSON.stringify(current, { relaxed: false })) {
      throw new Error(`Datenabweichung nach Migration im Bereich ${name}. App vor weiterer Prüfung angehalten lassen.`);
    }
  }
  const gamesAfter = new Map(after.games.map((game) => [String(game._id), game]));
  for (const game of before.games.filter((entry) => Array.isArray(entry.categoryIds))) {
    if (format.EJSON.stringify(game.categoryIds) !== format.EJSON.stringify(gamesAfter.get(String(game._id))?.categoryIds)) {
      throw new Error("Bereits vorhandene Kategoriezuordnung wurde verändert. App vor weiterer Prüfung angehalten lassen.");
    }
  }
}

if (require.main === module) run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
module.exports = { preview, apply, verifyPreservedData };
