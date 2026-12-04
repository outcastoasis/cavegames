const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../../models/User");
const Game = require("../../models/Game");
const Evening = require("../../models/Evening");
const Poll = require("../../models/Poll");
const UserStat = require("../../models/UserStat");
const Year = require("../../models/Year");
const AuthSession = require("../../models/AuthSession");
const PushSubscription = require("../../models/PushSubscription");
const NotificationPreference = require("../../models/NotificationPreference");
const NotificationDelivery = require("../../models/NotificationDelivery");
const upload = require("../../utils/uploadService");
const push = require("../../services/pushNotificationService");
const { testModeMiddleware } = require("../../utils/testMode");

const ids = Object.fromEntries(["admin", "player", "unused", "testUser", "game", "testGame", "evening", "poll", "entry"]
  .map((key, index) => [key, `64b0000000000000000000${String(index + 1).padStart(2, "0")}`]));
const clone = (value) => JSON.parse(JSON.stringify(value));
function valuesAt(value, path) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((item) => valuesAt(item, path));
  if (!path.length) return [value];
  return valuesAt(value[path[0]], path.slice(1));
}
function matches(record, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") return expected.some((part) => matches(record, part));
    const values = valuesAt(record, key.split("."));
    if (expected && typeof expected === "object" && "$ne" in expected) return !values.some((v) => String(v) === String(expected.$ne));
    if (expected && typeof expected === "object" && "$in" in expected) return values.some((v) => expected.$in.some((e) => String(v) === String(e)));
    return values.some((v) => String(v) === String(expected));
  });
}
class Query {
  constructor(read, Model) { this.read = read; this.Model = Model; this.populates = []; }
  session(session) { assert.equal(session.historyTest, true); return this; }
  select() { return this; }
  sort() { return this; }
  limit() { return this; }
  lean() { return this; }
  populate(...args) { this.populates.push(args); return this; }
  async exec() {
    const result = await this.read();
    for (const [path, select] of this.populates) await this.Model.populate(result, typeof path === "object" ? path : { path, select });
    return result;
  }
  then(resolve, reject) { return this.exec().then(resolve, reject); }
}

// Real routes, authorization, Mongoose documents/validation/population; only
// storage and outside services are replaced. Transactions are serialized with
// rollback snapshots. This tests both operation orders, not MongoDB retries.
async function historyFixture(t) {
  const state = { db: {}, writes: [], assets: [], notifications: [] };
  t.mock.method(mongoose, "connect", () => { throw new Error("No database connections allowed"); });
  t.mock.method(upload, "deleteFromCloudinary", async (id) => {
    state.assets.push(id);
    if (state.assetFailure) throw new Error("Simulated asset failure");
  });
  for (const name of Object.keys(push).filter((key) => key.startsWith("send"))) {
    t.mock.method(push, name, async () => state.notifications.push(name));
  }
  // Load after mocks: controllers destructure external-service functions.
  const routeFiles = ["userRoutes", "gameRoutes", "eveningRoutes", "pollRoutes", "testModeRoutes", "statsRoutes", "yearRoutes"];
  for (const name of ["userController", "gameController", "eveningController", "pollController"]) {
    delete require.cache[require.resolve(`../../controllers/${name}`)];
  }
  for (const name of routeFiles) delete require.cache[require.resolve(`../../routes/${name}`)];

  const models = [User, Game, Evening, Poll, UserStat, Year, AuthSession, PushSubscription, NotificationPreference, NotificationDelivery];
  for (const Model of models) {
    const name = Model.modelName;
    state.db[name] = [];
    const find = (filter) => state.db[name].find((doc) => matches(doc, filter));
    const read = (raw) => raw ? Model.hydrate(clone(raw)) : null;
    t.mock.method(Model, "find", (filter = {}) => new Query(() => state.db[name].filter((doc) => matches(doc, filter)).map(read), Model));
    t.mock.method(Model, "findOne", (filter = {}) => new Query(() => read(find(filter)), Model));
    t.mock.method(Model, "findById", (id) => new Query(() => read(find({ _id: id })), Model));
    t.mock.method(Model, "exists", (filter) => new Query(() => find(filter) ? { _id: find(filter)._id } : null, Model));
    const write = (operation, options = {}) => {
      if (options.session) assert.equal(options.session.historyTest, true);
      state.writes.push({ model: name, operation, transaction: Boolean(options.session) });
      if (state.failure === `${name}.${operation}`) throw new Error(`Simulated ${state.failure}`);
    };
    const update = (raw, change) => {
      Object.assign(raw, clone(change.$set || {}));
      for (const [key, amount] of Object.entries(change.$inc || {})) raw[key] = (raw[key] || 0) + amount;
      for (const key of Object.keys(change.$unset || {})) delete raw[key];
    };
    t.mock.method(Model, "updateOne", async (filter, change, options = {}) => {
      write("updateOne", options);
      const raw = find(filter);
      if (raw) update(raw, change);
      return { matchedCount: raw ? 1 : 0 };
    });
    t.mock.method(Model, "findOneAndUpdate", async (filter, change, options = {}) => {
      write("findOneAndUpdate", options);
      const raw = find(filter);
      if (!raw) return null;
      const next = clone(raw);
      update(next, change);
      if (options.runValidators) await read(next).validate();
      Object.assign(raw, next);
      return read(raw);
    });
    t.mock.method(Model, "bulkWrite", async (operations, options = {}) => {
      write("bulkWrite", options);
      for (const { updateOne } of operations) {
        let raw = find(updateOne.filter);
        if (!raw) {
          raw = { userId: String(updateOne.filter.userId), spieljahr: updateOne.filter.spieljahr };
          state.db[name].push(raw);
        }
        update(raw, updateOne.update);
      }
      return { matchedCount: operations.length };
    });
    t.mock.method(Model, "updateMany", async (filter, change, options = {}) => {
      write("updateMany", options);
      const records = state.db[name].filter((doc) => matches(doc, filter));
      records.forEach((raw) => update(raw, change));
      return { matchedCount: records.length };
    });
    for (const method of ["deleteMany", "deleteOne"]) {
      t.mock.method(Model, method, async (filter, options = {}) => {
        write(method, options);
        const victims = state.db[name].filter((doc) => matches(doc, filter)).slice(0, method === "deleteOne" ? 1 : undefined);
        state.db[name] = state.db[name].filter((doc) => !victims.includes(doc));
        return { deletedCount: victims.length };
      });
    }
    t.mock.method(Model.prototype, "save", async function(options = {}) {
      write("save", options);
      await this.validate();
      const index = state.db[name].findIndex((doc) => String(doc._id) === String(this._id));
      const raw = clone(this.toObject());
      raw.__v = (index < 0 ? -1 : state.db[name][index].__v || 0) + 1;
      if (index < 0) state.db[name].push(raw);
      else state.db[name][index] = raw;
      this.__v = raw.__v;
      return this;
    });
  }
  state.db.User = ["admin", "player", "unused", "testUser"].map((key) => ({
    _id: ids[key], username: key, displayName: key, passwordHash: "unused-test-hash",
    role: key === "admin" ? "admin" : "spieler", active: true, tokenVersion: 0,
    isTestData: key === "testUser", __v: 0,
  }));
  state.db.Game = [
    { _id: ids.game, name: "Live game", createdBy: ids.admin, isTestData: false, __v: 0 },
    { _id: ids.testGame, name: "Test game", createdBy: ids.testUser, isTestData: true, __v: 0 },
  ];
  state.db.Year = [{ year: 2026, status: "active", isTestData: false }, { year: 2026, status: "active", isTestData: true }];
  state.evening = (overrides = {}) => {
    const doc = Evening.hydrate({
      _id: ids.evening, spielleiterId: ids.admin, spieljahr: 2026, status: "abgeschlossen", date: "2026-01-01",
      participantIds: [ids.admin, ids.player], isTestData: false, __v: 0,
      games: [{ _id: ids.entry, gameId: ids.game, scores: [{ userId: ids.admin, points: 5 }, { userId: ids.player, points: 10 }] }],
      ...overrides,
    });
    state.db.Evening.push(clone(doc.toObject()));
    return state.db.Evening.at(-1);
  };
  let pending = Promise.resolve();
  t.mock.method(mongoose.connection, "transaction", (operation) => {
    const result = pending.then(async () => {
      if (state.beforeTransaction) { const before = state.beforeTransaction; state.beforeTransaction = null; before(); }
      const snapshot = clone(state.db);
      try { return await operation({ historyTest: true }); }
      catch (error) { state.db = snapshot; throw error; }
    });
    pending = result.catch(() => {});
    return result;
  });
  t.mock.method(console, "error", () => {});
  process.env.JWT_SECRET = "history-tests-only";
  const app = express();
  app.use(express.json());
  app.use(testModeMiddleware);
  for (const [index, prefix] of ["users", "games", "evenings", "polls", "test-mode", "stats", "years"].entries()) {
    app.use(`/api/${prefix}`, require(`../../routes/${routeFiles[index]}`));
  }
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  state.request = async (method, path, body, { actor = "admin", testMode = false, version = 0 } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${jwt.sign({ userId: ids[actor], tokenVersion: version }, process.env.JWT_SECRET)}`,
        ...(testMode ? { "X-Test-Mode": "true" } : {}),
      }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    await new Promise(setImmediate);
    return { status: response.status, data };
  };
  return state;
}
module.exports = { historyFixture, ids, clone };
