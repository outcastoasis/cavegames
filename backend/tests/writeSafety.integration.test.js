const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("crypto");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const User = require("../models/User");
const Year = require("../models/Year");
const Evening = require("../models/Evening");
const Game = require("../models/Game");
const AuthSession = require("../models/AuthSession");
const UserStat = require("../models/UserStat");
const stats = require("../utils/stats");

async function scenario({ isTestData = false } = {}) {
  const s = await seed();
  await Year.create({ year: 2026, status: "active", isTestData });
  const evening = await Evening.create({ spieljahr: 2026, status: "fixiert", isTestData,
    spielleiterId: s.admin._id, participantIds: [s.admin._id, s.player._id] });
  const game = await Game.create({ name: "Existing game", createdBy: s.admin._id });
  return { ...s, evening, game, isTestData };
}

test("write safety on an isolated real MongoDB replica set", { timeout: 180_000 }, async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  t.mock.method(console, "error", () => {});
  const call = (s, method, path, body, user = s.admin) => request(path, { method, body, user, testMode: s.isTestData });
  const add = (s, body, user) => call(s, "POST", `/evenings/${s.evening._id}/games`, body, user);
  const activeCount = () => User.countDocuments({ role: "admin", active: true, isTestData: { $ne: true } });

  await t.test("last live admin cannot demote themselves; inactive and test admins do not count", async () => {
    const s = await scenario();
    await User.create([
      { username: "inactive", displayName: "Inactive", passwordHash: "hash", role: "admin", active: false },
      { username: "testadmin", displayName: "Test admin", passwordHash: "hash", role: "admin", isTestData: true },
    ]);
    const before = await User.findById(s.admin._id).lean();
    const result = await call(s, "PATCH", `/users/${s.admin._id}`, { role: "spieler", displayName: "Must roll back" });
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "LAST_ACTIVE_ADMIN");
    assert.match(result.data.error, /Mindestens ein aktiver Admin/);
    assert.deepEqual(await User.findById(s.admin._id).lean(), before);
    assert.equal(await activeCount(), 1);
  });

  await t.test("self-deactivation and self-deletion remain forbidden", async () => {
    const s = await scenario();
    assert.equal((await call(s, "PATCH", `/users/${s.admin._id}`, { active: false })).status, 400);
    assert.equal((await call(s, "DELETE", `/users/${s.admin._id}`)).status, 400);
    assert.equal(await activeCount(), 1);
  });

  await t.test("promoting another live user allows self-demotion and immediately removes server admin rights", async () => {
    const s = await scenario();
    assert.equal((await call(s, "PATCH", `/users/${s.player._id}`, { role: "admin" })).status, 200);
    assert.equal((await call(s, "PATCH", `/users/${s.admin._id}`, { role: "spieler" })).status, 200);
    assert.equal((await call(s, "PATCH", `/users/${s.player._id}`, { role: "spieler" })).status, 403);
    assert.equal(await activeCount(), 1);
  });

  await t.test("inactive admins can be demoted and test admins can be removed", async () => {
    const s = await scenario();
    const inactive = await User.create({ username: "inactive", displayName: "Inactive", passwordHash: "hash", role: "admin", active: false });
    assert.equal((await call(s, "PATCH", `/users/${inactive._id}`, { role: "spieler" })).status, 200);
    const testAdmin = await User.create({ username: "testadmin", displayName: "Test admin", passwordHash: "hash", role: "admin", isTestData: true });
    assert.equal((await request(`/users/${testAdmin._id}`, { method: "DELETE", user: s.admin, testMode: true })).status, 200);
    assert.equal(await activeCount(), 1);
  });

  await t.test("an additional admin can be deactivated or deleted; failed cleanup rolls back the entire action", async (sub) => {
    const s = await scenario();
    await User.updateOne({ _id: s.player._id }, { $set: { role: "admin" } });
    assert.equal((await call(s, "PATCH", `/users/${s.player._id}`, { active: false })).status, 200);
    assert.equal(await activeCount(), 1);
    await User.updateOne({ _id: s.player._id }, { $set: { active: true } });
    await Evening.updateOne({ _id: s.evening._id }, { $set: { participantIds: [s.admin._id] } });
    const original = AuthSession.deleteMany;
    sub.mock.method(AuthSession, "deleteMany", () => { throw new Error("Simulated cleanup failure"); });
    assert.equal((await call(s, "DELETE", `/users/${s.player._id}`)).status, 500);
    assert.equal(await activeCount(), 2);
    AuthSession.deleteMany = original;
    assert.equal((await call(s, "DELETE", `/users/${s.player._id}`)).status, 200);
    assert.equal(await activeCount(), 1);
  });

  for (const kind of ["demotion", "deactivation", "deletion"]) {
    await t.test(`parallel self-demotion versus ${kind} preserves an active admin`, async (sub) => {
      const s = await scenario();
      await User.updateOne({ _id: s.player._id }, { $set: { role: "admin" } });
      // Pause the first real write after it owns the shared admin lock. The
      // contender reads both admins before commit, proving snapshot write skew
      // is prevented by a write conflict and transaction retry, not timing.
      let acquired, release, contender;
      const held = new Promise((resolve) => { acquired = resolve; });
      const resume = new Promise((resolve) => { release = resolve; });
      const reached = new Promise((resolve) => { contender = resolve; });
      const original = User.collection.updateOne.bind(User.collection);
      let first = true;
      sub.mock.method(User.collection, "updateOne", async (...args) => {
        if (args[0].role === "admin" && args[1].$inc?.__v) {
          if (first) {
            first = false;
            const result = await original(...args);
            acquired();
            await resume;
            return result;
          }
          contender();
        }
        return original(...args);
      });
      const a = call(s, "PATCH", `/users/${s.admin._id}`, { role: "spieler" });
      const wait = (promise) => Promise.race([promise, new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error("Admin contender did not reach shared lock")), 10_000);
        timer.unref();
      })]);
      let b;
      try {
        await wait(held);
        b = kind === "demotion"
          ? call(s, "PATCH", `/users/${s.player._id}`, { role: "spieler" }, s.player)
          : call(s, kind === "deletion" ? "DELETE" : "PATCH", `/users/${s.player._id}`, kind === "deletion" ? undefined : { active: false });
        await wait(reached);
      } finally { release(); }
      const results = await Promise.all([a, b]);
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
      assert.equal(results.find((result) => result.status === 409).data.code, "LAST_ACTIVE_ADMIN");
      assert.equal(await activeCount(), 1);
    });
  }

  await t.test("invalid role and active values are rejected without writes", async () => {
    const s = await scenario();
    for (const body of [{ role: "owner" }, { role: null }, { active: "false" }, { active: null }]) {
      assert.equal((await call(s, "PATCH", `/users/${s.admin._id}`, body)).status, 400);
    }
    assert.equal(await activeCount(), 1);
  });

  for (const isTestData of [false, true]) {
    await t.test(`${isTestData ? "test" : "live"}: parallel repeated additions create a single entry; a new key allows another round`, async () => {
      const s = await scenario({ isTestData });
      const body = { requestId: randomUUID(), gameId: String(s.game._id) };
      const results = await Promise.all([add(s, body), add(s, body), add(s, body)]);
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 200, 201]);
      let saved = await Evening.findById(s.evening._id);
      assert.equal(saved.games.length, 1);
      assert.equal(saved.gameAddRequests.length, 1);
      assert.deepEqual(saved.games[0].scores.map((score) => score.points), [0, 0]);
      const revision = saved.__v;
      assert.equal((await add(s, body)).status, 200);
      assert.equal((await Evening.findById(s.evening._id)).__v, revision);
      assert.equal((await add(s, { ...body, requestId: randomUUID() })).status, 201);
      saved = await Evening.findById(s.evening._id);
      assert.equal(saved.games.length, 2);
    });
  }

  await t.test("new catalog game and evening entry commit once together even with parallel repeats", async () => {
    const s = await scenario();
    const category = await require("../models/GameCategory").create({ name: "Kartenspiel", normalizedName: "kartenspiel", group: "format" });
    const body = { requestId: randomUUID(), newGame: { name: " Brand new ", categoryIds: [String(category._id)] } };
    const results = await Promise.all([add(s, body), add(s, body)]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 201]);
    assert.equal(await Game.countDocuments({ name: "Brand new" }), 1);
    assert.equal((await Evening.findById(s.evening._id)).games.length, 1);
    assert.deepEqual((await Game.findOne({ name: "Brand new" })).categoryIds.map(String), [String(category._id)]);
    const format = require("../services/backupFormatService");
    const archive = await require("../services/backupService").capture();
    const restored = format.decode(archive.buffer).payload;
    await format.validate(restored);
    const receipt = restored.data.evenings.find((entry) => String(entry._id) === String(s.evening._id)).gameAddRequests[0];
    assert.equal(receipt.key, body.requestId);
    assert.equal(String(receipt.actorId), String(s.admin._id));
  });

  await t.test("a failure after catalog creation rolls back game, receipt and entry; retry succeeds", async (sub) => {
    const s = await scenario();
    const body = { requestId: randomUUID(), newGame: { name: "Atomic new game" } };
    const mock = sub.mock.method(Evening.collection, "updateOne", () => { throw new Error("Simulated evening save failure"); });
    assert.equal((await add(s, body)).status, 500);
    assert.equal(await Game.countDocuments({ name: "Atomic new game" }), 0);
    assert.equal((await Evening.findById(s.evening._id)).games.length, 0);
    mock.mock.restore();
    assert.equal((await add(s, body)).status, 201);
    assert.equal((await Evening.findById(s.evening._id)).gameAddRequests.length, 1);
  });

  await t.test("a replay cannot recreate a deleted entry or reuse its key for another payload or actor", async () => {
    const s = await scenario();
    const body = { requestId: randomUUID(), gameId: String(s.game._id) };
    assert.equal((await add(s, body)).status, 201);
    const saved = await Evening.findById(s.evening._id);
    assert.equal((await call(s, "DELETE", `/evenings/${saved._id}/games/${saved.games[0]._id}`)).status, 200);
    assert.equal((await add(s, body)).status, 200);
    assert.equal((await Evening.findById(saved._id)).games.length, 0);
    assert.equal((await add(s, { ...body, notes: "Different operation" })).status, 409);
    await User.updateOne({ _id: s.player._id }, { $set: { role: "admin" } });
    assert.equal((await add(s, body, s.player)).status, 409);
  });

  await t.test("keyed additions on a completed evening refresh statistics once and roll back completely on failure", async (sub) => {
    const s = await scenario();
    await Evening.updateOne({ _id: s.evening._id }, { $set: { status: "abgeschlossen", games: [
      { gameId: s.game._id, scores: [{ userId: s.admin._id, points: 12 }, { userId: s.player._id, points: 0 }] },
    ] } });
    await stats.rebuildUserStatsForYear(2026);
    const before = await Evening.findById(s.evening._id).lean();
    const yearBefore = await Year.findOne({ year: 2026 }).lean();
    const statsBefore = await UserStat.find({}).sort({ _id: 1 }).lean();
    const body = { requestId: randomUUID(), newGame: { name: "Completed evening addition" } };
    const mock = sub.mock.method(UserStat.collection, "bulkWrite", () => { throw new Error("Simulated stats failure after writes"); });
    assert.equal((await add(s, body)).status, 500);
    assert.equal(await Game.countDocuments({ name: body.newGame.name }), 0);
    assert.deepEqual(await Evening.findById(s.evening._id).lean(), before);
    assert.deepEqual(await Year.findOne({ year: 2026 }).lean(), yearBefore);
    assert.deepEqual(await UserStat.find({}).sort({ _id: 1 }).lean(), statsBefore);
    mock.mock.restore();
    assert.equal((await add(s, body)).status, 201);
    const saved = await Evening.findById(s.evening._id).lean();
    assert.equal(saved.gamesPlayedCount, 2);
    assert.equal(saved.totalPoints, 12);
    assert.ok(saved.games[1].scores.every(({ awaitingPoints }) => awaitingPoints));
    const statsAfter = await UserStat.find({}).sort({ _id: 1 }).lean();
    assert.equal((await add(s, body)).status, 200);
    assert.deepEqual(await Evening.findById(s.evening._id).lean(), saved);
    assert.deepEqual(await UserStat.find({}).sort({ _id: 1 }).lean(), statsAfter);
  });

  await t.test("new keyed endpoint retains auth, status, year, archived-game and scope protections", async () => {
    const s = await scenario();
    const body = () => ({ requestId: randomUUID(), gameId: String(s.game._id) });
    assert.equal((await add(s, body(), s.player)).status, 403);
    assert.equal((await request(`/evenings/${s.evening._id}/games`, { method: "POST", body: body() })).status, 401);
    for (const status of ["offen", "gesperrt"]) {
      await Evening.updateOne({ _id: s.evening._id }, { $set: { status } });
      assert.equal((await add(s, body())).status, 409);
    }
    await Evening.updateOne({ _id: s.evening._id }, { $set: { status: "fixiert" } });
    await Game.updateOne({ _id: s.game._id }, { $set: { archived: true } });
    assert.equal((await add(s, body())).status, 400);
    await Game.updateOne({ _id: s.game._id }, { $set: { archived: false, isTestData: true } });
    assert.equal((await add(s, body())).status, 400);
    assert.equal((await add(s, { requestId: randomUUID(), gameId: new mongoose.Types.ObjectId().toString() })).status, 400);
    await Year.updateOne({ year: 2026 }, { $set: { status: "closed" } });
    assert.equal((await add(s, body())).status, 409);
    assert.equal((await Evening.findById(s.evening._id)).games.length, 0);
  });

  await t.test("invalid keyed payloads are rejected without catalog side effects", async () => {
    const s = await scenario();
    for (const body of [
      { gameId: String(s.game._id) },
      { requestId: "short", gameId: String(s.game._id) },
      { requestId: randomUUID(), newGame: { name: 3 } },
      { requestId: randomUUID(), newGame: { name: "" } },
      { requestId: randomUUID(), newGame: { name: "Valid", category: {} } },
      { requestId: randomUUID(), newGame: { name: "Valid" }, gameId: String(s.game._id) },
      { requestId: randomUUID(), gameId: "bad-id" },
    ]) assert.equal((await add(s, body)).status, 400);
    assert.equal(await Game.countDocuments({}), 1);
  });

  await t.test("scores reject a stale browser revision without overwriting concurrent changes", async () => {
    const s = await scenario();
    await add(s, { requestId: randomUUID(), gameId: String(s.game._id) });
    const saved = await Evening.findById(s.evening._id);
    const path = `/evenings/${saved._id}/games/${saved.games[0]._id}`;
    const scores = (points) => saved.games[0].scores.map((score) => ({ userId: String(score.userId), points }));
    assert.equal((await call(s, "PATCH", path, { scores: scores(12), expectedVersion: saved.__v })).status, 200);
    const result = await call(s, "PATCH", path, { scores: scores(99), expectedVersion: saved.__v });
    assert.equal(result.status, 409);
    assert.match(result.data.error, /Eingaben bleiben erhalten/);
    assert.deepEqual((await Evening.findById(saved._id)).games[0].scores.map((score) => score.points), [12, 12]);
    assert.equal((await call(s, "PATCH", path, { scores: scores(99), expectedVersion: "1" })).status, 400);
  });
});
