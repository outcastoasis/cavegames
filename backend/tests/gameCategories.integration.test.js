const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Game = require("../models/Game");
const GameCategory = require("../models/GameCategory");
const Evening = require("../models/Evening");
const Year = require("../models/Year");
const UserStat = require("../models/UserStat");
const format = require("../services/backupFormatService");
const { preview, apply, verifyPreservedData } = require("../scripts/migrateGameCategories");

test("categories preserve old games, rounds and results in an isolated MongoDB replica set", { timeout: 180_000 }, async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  const s = await seed();
  const call = (path, method = "GET", body, user = s.admin, testMode = false) => request(path, { method, body, user, testMode });
  const game = await Game.create({ name: "Codenames", category: "Krtenspiel", description: "Hinweis\nZweite Zeile", createdBy: s.admin._id });
  const unknown = await Game.create({ name: "Unknown", category: "Unklare Altangabe", archived: true });
  await Year.create({ year: 2026, status: "active" });
  const evening = await Evening.create({ spieljahr: 2026, status: "fixiert", spielleiterId: s.admin._id, participantIds: [s.admin._id], games: [{ gameId: game._id, scores: [{ userId: s.admin._id, points: 12 }] }] });
  const snapshot = async () => format.EJSON.stringify(await Promise.all([Evening.find({}).lean(), Year.find({}).lean(), UserStat.find({}).lean()]));
  const before = await snapshot();

  await t.test("preview is read-only, migration preserves original documents and is repeatable", async () => {
    // Simulate an existing deployment without the new collection or its index.
    await GameCategory.collection.drop();
    const backup = format.decode((await require("../services/backupService").capture()).buffer).payload;
    await format.validate(backup);
    const plan = await preview();
    assert.equal(await GameCategory.countDocuments(), 0);
    assert.equal(plan.games.find((entry) => entry.id === String(unknown._id)).categoryIds, null);
    assert.equal(await apply(plan), 1);
    assert.equal(await apply(plan), 0);
    assert.equal(await snapshot(), before);
    assert.equal((await Game.findById(game._id)).category, "Krtenspiel");
    assert.equal((await Game.findById(unknown._id)).categoryIds, undefined);
    const after = format.decode((await require("../services/backupService").capture()).buffer).payload;
    verifyPreservedData(backup.data, after.data);
  });

  const cards = await GameCategory.findOne({ normalizedName: "kartenspiel" });
  const strategy = await GameCategory.findOne({ normalizedName: "strategiespiel" });
  const cardId = String(cards._id);
  const strategyId = String(strategy._id);
  await t.test("authenticated catalog and details return categories and descriptions; roles, scopes and malformed assignments are validated", async () => {
    const detail = await call(`/evenings/${evening._id}`, "GET", undefined, s.player);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.games[0].gameId.description, "Hinweis\nZweite Zeile");
    assert.equal(detail.data.games[0].gameId.categories[0].name, "Kartenspiel");
    const list = await call(`/games?categoryId=${cardId}`);
    assert.deepEqual(list.data.map((item) => item._id), [String(game._id)]);
    assert.equal((await call("/games/categories", "POST", { name: "Neue Kategorie", group: "format" }, s.player)).status, 403);
    assert.equal((await call("/games/categories", "POST", { name: "Neue Kategorie", group: "format" }, s.admin, true)).status, 403);
    assert.equal((await call("/games/categories", "POST", { name: "  KARTENSPIEL  ", group: "format" })).status, 409);
    assert.equal((await call("/games", "POST", { name: "Free text", category: "Krtenspiel" })).status, 400);
    assert.equal((await call(`/games/${game._id}`, "PATCH", { categoryIds: [cardId, cardId] })).status, 400);
    assert.equal((await call(`/games/${game._id}`, "PATCH", { categoryIds: [String(new mongoose.Types.ObjectId())] })).status, 409);
  });

  await t.test("rename, archive and merge preserve game IDs and scores, and prevent new assignments to archived categories", async () => {
    assert.equal((await call(`/games/${game._id}`, "PATCH", { categoryIds: [cardId, strategyId] })).status, 200);
    assert.equal((await call(`/games/categories/${cardId}`, "PATCH", { name: "Kartenspiele" })).status, 200);
    assert.equal((await call(`/games/categories/${cardId}`, "PATCH", { archived: true })).status, 200);
    assert.equal((await call("/games", "POST", { name: "Blocked", categoryIds: [cardId] })).status, 409);
    assert.equal((await call(`/games/${game._id}`, "PATCH", { categoryIds: [cardId, strategyId], description: "Updated" })).status, 200);
    assert.equal((await call(`/games/categories/${cardId}/merge`, "POST", { targetId: strategyId })).status, 200);
    assert.deepEqual((await Game.findById(game._id)).categoryIds.map(String), [strategyId]);
    assert.equal(await snapshot(), before);
    const archive = await require("../services/backupService").capture();
    const restored = format.decode(archive.buffer).payload;
    await format.validate(restored);
    assert.ok(restored.data.gamecategories.length);
  });

  await t.test("an actual v1 restore creates the catalog and preserves legacy game references and points", async () => {
    const legacy = await seed();
    const oldGame = await Game.create({ name: "Altes Kartenspiel", category: "Karten" });
    const oldEvening = await Evening.create({ spieljahr: 2025, status: "gesperrt", games: [{ gameId: oldGame._id, scores: [{ userId: legacy.player._id, points: 19 }] }] });
    const backup = require("../services/backupService");
    const payload = format.decode((await backup.capture()).buffer).payload;
    payload.version = 1;
    delete payload.data.gamecategories;
    const oldArchive = format.encode(payload);
    const prepared = await backup.prepare(legacy.actor, oldArchive.buffer);
    await backup.restore(prepared.ticket, oldArchive.buffer, true);
    const result = await Game.findById(oldGame._id);
    const category = await GameCategory.findById(result.categoryIds[0]);
    assert.equal(category.name, "Kartenspiel");
    assert.equal(result.category, "Karten");
    const originalRound = (await Evening.findById(oldEvening._id)).games[0];
    assert.equal(String(originalRound.gameId), String(oldGame._id));
    assert.equal(originalRound.scores[0].points, 19);
  });
});
