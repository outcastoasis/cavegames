const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Evening = require("../../models/Evening");
const Poll = require("../../models/Poll");
const Year = require("../../models/Year");
const User = require("../../models/User");
const stats = require("../../utils/stats");
const push = require("../../services/pushNotificationService");
const { testModeMiddleware } = require("../../utils/testMode");

const ids = {
  admin: "64b000000000000000000001",
  leader: "64b000000000000000000002",
  otherLeader: "64b000000000000000000003",
  player: "64b000000000000000000004",
  own: "64b000000000000000000010",
  target: "64b000000000000000000011",
  poll: "64b000000000000000000020",
  game: "64b000000000000000000030",
  entry: "64b000000000000000000031",
};
const dates = ["2026-12-10T19:00:00.000Z", "2026-12-11T19:00:00.000Z"];
const manualDate = "2026-12-15T18:30:00.000Z";
const copy = (value) => JSON.parse(JSON.stringify(value));
let active;

// Controllers and actual Express middleware run unchanged. Only persistence,
// transaction execution and external notifications are replaced; no real DB or
// Cloudinary/push service is contacted. This does not test MongoDB's driver.
stats.rebuildUserStatsForYear = async (...args) => active.rebuilds.push(args);
for (const name of Object.keys(push).filter((name) => name.startsWith("send"))) {
  push[name] = async (payload) => active.notifications.push({ name, payload });
}
const eveningRoutes = require("../../routes/eveningRoutes");
const pollRoutes = require("../../routes/pollRoutes");

function matches(doc, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === "object" && "$ne" in value) {
      return String(doc[key]) !== String(value.$ne);
    }
    return String(doc[key]) === String(value);
  });
}

class Query {
  constructor(read) { this.read = read; }
  session(session) { this.transactionSession = session; return this; }
  populate() { return this; }
  select() { return this; }
  sort() { return this; }
  then(resolve, reject) { return Promise.resolve().then(this.read).then(resolve, reject); }
}

async function planningFixture(t, {
  status = "offen", yearStatus = "active", isTestData = false,
  hasPoll = true, hasGames = false, finalized = status !== "offen",
} = {}) {
  const state = {
    db: { evenings: {}, polls: {} }, notifications: [], rebuilds: [],
    failure: null, writes: [],
  };
  active = state;
  const base = {
    spieljahr: 2026, status, isTestData, __v: 0,
    date: status === "offen" ? null : dates[0],
    participantIds: [ids.otherLeader, ids.player],
    spielleiterId: ids.otherLeader,
    games: hasGames ? [{
      _id: ids.entry, gameId: ids.game,
      scores: [{ userId: ids.otherLeader, points: 3 }, { userId: ids.player, points: 5 }],
    }] : [],
  };
  state.db.evenings[ids.target] = { ...base, _id: ids.target, pollId: hasPoll ? ids.poll : null };
  state.db.evenings[ids.own] = {
    ...base, _id: ids.own, spielleiterId: ids.leader,
    participantIds: [ids.leader, ids.player], pollId: null,
  };
  if (hasPoll) {
    state.db.polls[ids.poll] = {
      _id: ids.poll, eveningId: ids.target, createdBy: ids.otherLeader, isTestData,
      options: dates.map((date) => ({ date, votes: [] })),
      finalizedOption: finalized ? dates[0] : undefined, __v: 0,
    };
  }
  // Persist schema defaults and embedded IDs once, as MongoDB records would.
  for (const [Model, collection] of [[Evening, "evenings"], [Poll, "polls"]]) {
    for (const [id, raw] of Object.entries(state.db[collection])) {
      state.db[collection][id] = copy(Model.hydrate(raw).toObject());
    }
  }
  const users = Object.fromEntries(["admin", "leader", "otherLeader", "player"].map((role) => [
    ids[role], { _id: ids[role], username: role, displayName: role,
      role: role === "admin" ? "admin" : "spieler", active: true, isTestData: false, tokenVersion: 0 },
  ]));
  t.mock.method(User, "findOne", (filter) => new Query(() =>
    Object.values(users).find((user) => matches(user, filter)) || null));
  t.mock.method(User, "updateOne", async (filter, update, options) => {
    assert.equal(options.session.testTransaction, true);
    return { matchedCount: Object.values(users).some((user) => matches(user, filter)) ? 1 : 0 };
  });
  const year = { year: 2026, status: yearStatus, isTestData };
  t.mock.method(Year, "findOne", (filter) => new Query(() => matches(year, filter) ? year : null));
  t.mock.method(Year, "updateOne", async (filter, update, options) => {
    assert.equal(options.session.testTransaction, true);
    assert.deepEqual(update, { $inc: { __v: 1 } });
    return { matchedCount: matches(year, filter) ? 1 : 0 };
  });

  for (const [Model, collection] of [[Evening, "evenings"], [Poll, "polls"]]) {
    t.mock.method(Model, "findOne", (filter) => new Query(() => {
      const raw = Object.values(state.db[collection]).find((doc) => matches(doc, filter));
      return raw ? Model.hydrate(copy(raw)) : null;
    }));
    t.mock.method(Model.prototype, "save", async function(options = {}) {
      const step = collection === "evenings" ? "evening-save" : "poll-save";
      if (state.failure === step) {
        state.failure = null;
        throw new Error(`Simulated ${step} failure`);
      }
      if (state.failure === "version-conflict" && collection === "evenings") {
        state.failure = null;
        throw new mongoose.Error.VersionError(this, this.__v, ["status"]);
      }
      const raw = state.db[collection][String(this._id)];
      if (collection === "evenings" && raw && this.__v !== raw.__v) {
        throw new mongoose.Error.VersionError(this, this.__v, ["status"]);
      }
      if (options.session) assert.equal(options.session.testTransaction, true);
      await this.validate();
      this.__v = (raw?.__v ?? -1) + 1;
      state.db[collection][String(this._id)] = copy(this.toObject());
      state.writes.push({ step, inTransaction: Boolean(options.session) });
      return this;
    });
  }
  t.mock.method(Poll, "updateOne", async (filter, update, options) => {
    assert.equal(options.session.testTransaction, true);
    if (state.failure === "poll-update") {
      state.failure = null;
      throw new Error("Simulated poll update failure");
    }
    const raw = Object.values(state.db.polls).find((doc) => matches(doc, filter));
    if (!raw) return { matchedCount: 0 };
    if (update.$set) Object.assign(raw, copy(update.$set));
    for (const key of Object.keys(update.$unset || {})) delete raw[key];
    return { matchedCount: 1 };
  });
  t.mock.method(Poll, "deleteOne", async (filter, options) => {
    assert.equal(options.session.testTransaction, true);
    const raw = Object.values(state.db.polls).find((doc) => matches(doc, filter));
    if (raw) delete state.db.polls[raw._id];
    return { deletedCount: raw ? 1 : 0 };
  });

  let pending = Promise.resolve();
  t.mock.method(mongoose.connection, "transaction", (operation) => {
    const result = pending.then(async () => {
      if (state.beforeTransaction) {
        const beforeTransaction = state.beforeTransaction;
        state.beforeTransaction = null;
        beforeTransaction();
      }
      const snapshot = copy(state.db);
      try { return await operation({ testTransaction: true }); }
      catch (error) { state.db = snapshot; throw error; }
    });
    pending = result.catch(() => {});
    return result;
  });
  t.mock.method(console, "error", () => {});
  process.env.JWT_SECRET = "planning-route-test-secret";
  const app = express();
  app.use(express.json());
  app.use(testModeMiddleware);
  app.use("/api/evenings", eveningRoutes);
  app.use("/api/polls", pollRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  state.request = async (method, path, body, { actor = "admin", testMode = isTestData } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(actor ? { Authorization: `Bearer ${jwt.sign({ userId: ids[actor], tokenVersion: 0 }, process.env.JWT_SECRET)}` } : {}),
        ...(testMode ? { "X-Test-Mode": "true" } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    await new Promise(setImmediate);
    return { status: response.status, data };
  };
  state.evening = () => state.db.evenings[ids.target];
  state.poll = () => state.db.polls[ids.poll];
  return state;
}

module.exports = { planningFixture, ids, dates, manualDate };
