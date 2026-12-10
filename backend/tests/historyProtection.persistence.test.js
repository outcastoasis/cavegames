const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const User = require("../models/User");
const Game = require("../models/Game");
const Evening = require("../models/Evening");
const AuthSession = require("../models/AuthSession");
const PushSubscription = require("../models/PushSubscription");
const { referenceUser, referenceGame } = require("../services/historyProtectionService");
const { updateUser } = require("../controllers/userController");
const { ensureTestUsers } = require("../utils/testUsers");
const Year = require("../models/Year");
const { saveEveningWithReferences } = require("../services/eveningPlanningService");
const id = "64b000000000000000000001";
const otherId = "64b000000000000000000002";
class TestSession { constructor() { this.hasEnded = false; } }

// Real Mongoose casts and generates these commands. Collection methods are
// replaced, so no MongoDB server, startup migrations or live data are touched.
for (const testMode of [false, true]) {
  test(`reference locks generate real Mongo commands with shared session in ${testMode ? "test" : "live"} mode`, async (t) => {
    const session = new TestSession();
    const writes = [];
    for (const Model of [User, Game]) {
      t.mock.method(Model.collection, "updateOne", async (filter, update, options) => {
        writes.push({ model: Model.modelName, filter, update, options });
        return { matchedCount: 1 };
      });
    }
    const req = { isTestMode: testMode, user: { _id: id } };
    await referenceUser(req, otherId, session);
    await referenceUser(req, id, session, { account: true });
    await referenceGame(req, otherId, session);
    for (const write of writes) {
      assert.equal(write.options.session, session);
      assert.ok(write.filter._id instanceof mongoose.Types.ObjectId);
      assert.deepEqual(write.update, { $inc: { __v: 1 } });
      assert.equal(write.update.$set?.updatedAt, undefined);
    }
    assert.equal(writes[0].filter.active, true);
    assert.equal(Boolean(writes[0].filter.$or), testMode);
    assert.deepEqual(writes[1].filter.isTestData, { $ne: true });
    assert.deepEqual(writes[2].filter.archived, { $ne: true });
    assert.deepEqual(writes[2].filter.isTestData, testMode ? undefined : { $ne: true });
  });
}

test("a missing referenced record rejects the write rather than creating a dangling reference", async (t) => {
  t.mock.method(Game.collection, "updateOne", async () => ({ matchedCount: 0 }));
  await assert.rejects(referenceGame({ isTestMode: false }, otherId, new TestSession()), { status: 400 });
});

test("deactivation save shares the transaction and does not overwrite its reference lock version", async (t) => {
  const session = new TestSession();
  const user = User.hydrate({ _id: otherId, username: "player", displayName: "Player", passwordHash: "test",
    active: true, role: "spieler", tokenVersion: 4, __v: 7 });
  t.mock.method(mongoose.connection, "transaction", (operation) => operation(session));
  t.mock.method(User, "findOne", () => ({ session: async () => user }));
  t.mock.method(Evening, "exists", () => ({ session: async () => null }));
  const writes = [];
  t.mock.method(User.collection, "updateOne", async (filter, update, options) => {
    writes.push({ filter, update, options });
    return { matchedCount: 1 };
  });
  const cleanups = [];
  for (const Model of [AuthSession, PushSubscription]) {
    t.mock.method(Model.collection, "deleteMany", async (filter, options) => {
      cleanups.push({ filter, options });
      return { deletedCount: 1 };
    });
  }
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await updateUser({ params: { id: otherId }, body: { active: false }, user: { _id: id }, isTestMode: false }, res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].update, { $inc: { __v: 1 } });
  assert.equal(writes[1].update.$set.active, false);
  assert.equal(writes[1].update.$set.tokenVersion, 5);
  assert.equal(writes[1].update.$set.__v, undefined);
  assert.equal(writes[1].filter.__v, undefined);
  assert.ok([...writes, ...cleanups].every((write) => write.options.session === session));
});

test("test-user regeneration cannot match and overwrite a live account with a reserved username", async (t) => {
  const writes = [];
  t.mock.method(User.collection, "updateOne", async (filter, update, options) => {
    writes.push({ filter, update, options });
    const error = new Error("Unique live username collision");
    error.code = 11000;
    throw error;
  });
  await assert.rejects(ensureTestUsers(), { code: 11000 });
  assert.equal(writes.length, 4);
  assert.ok(writes.every((write) => write.filter.isTestData === true && write.options.upsert === true));
});

for (const matchedCount of [1, 0]) {
  test(`adding a game uses a version predicate and ${matchedCount ? "shares the reference transaction" : "rejects a stale evening"}`, async (t) => {
    const session = new TestSession();
    t.mock.method(mongoose.connection, "transaction", (operation) => operation(session));
    const evening = Evening.hydrate({
      _id: "64b000000000000000000010", __v: 7, spielleiterId: id,
      spieljahr: 2026, status: "fixiert", participantIds: [id], games: [],
    });
    const current = Evening.hydrate(evening.toObject());
    t.mock.method(Evening, "findOne", () => ({ session: async () => current }));
    t.mock.method(Year, "findOne", () => ({ session: async () => ({ status: "active" }) }));
    t.mock.method(Year.collection, "updateOne", async (filter, update, options) => {
      assert.equal(options.session, session);
      assert.deepEqual(update, { $inc: { __v: 1 } });
      return { matchedCount: 1 };
    });
    let fence;
    let write;
    t.mock.method(Game.collection, "updateOne", async (filter, update, options) => {
      fence = { filter, update, options };
      return { matchedCount: 1 };
    });
    t.mock.method(Evening.collection, "updateOne", async (filter, update, options) => {
      write = { filter, update, options };
      return { matchedCount };
    });
    evening.games.push({ gameId: otherId, scores: [{ userId: id, points: 0 }] });
    const save = saveEveningWithReferences({ user: { _id: id, role: "admin" }, isTestMode: false },
      evening, { gameId: otherId, gameplay: true, manage: true });
    if (matchedCount) await save;
    else await assert.rejects(save, { name: "VersionError" });
    assert.equal(write.filter.__v, 7);
    assert.equal(write.update.$inc.__v, 1);
    assert.equal(write.options.session, session);
    assert.equal(fence.options.session, session);
    assert.deepEqual(fence.filter.archived, { $ne: true });
  });
}
