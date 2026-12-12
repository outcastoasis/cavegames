const express = require("express");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Evening = require("../../models/Evening");
const UserStat = require("../../models/UserStat");
const Year = require("../../models/Year");
const User = require("../../models/User");
const Game = require("../../models/Game");
const Poll = require("../../models/Poll");
const { testModeMiddleware } = require("../../utils/testMode");
const statsRoutes = require("../../routes/statsRoutes");
const eveningRoutes = require("../../routes/eveningRoutes");

const ids = [1, 2, 3, 4].map((n) => `64b00000000000000000000${n}`);
const clone = (value) => JSON.parse(JSON.stringify(value));
function matches(doc, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (value && typeof value === "object" && "$ne" in value) return String(doc[key]) !== String(value.$ne);
    if (value && typeof value === "object" && "$in" in value) return value.$in.some((entry) => String(entry) === String(doc[key]));
    return String(value) === String(doc[key]);
  });
}
class Query {
  constructor(read) { this.read = read; }
  select() { return this; }
  populate() { return this; }
  sort() { return this; }
  lean() { return this; }
  then(resolve, reject) { return Promise.resolve().then(this.read).then(resolve, reject); }
}
function makeEvening(index, points, overrides = {}) {
  return {
    _id: `64b00000000000000000001${index}`, spieljahr: 2026, status: "abgeschlossen",
    date: `2026-0${index + 1}-10T18:00:00.000Z`, createdAt: "2026-01-01T00:00:00Z",
    spielleiterId: ids[0], participantIds: ids, isTestData: false,
    games: [{ _id: `64b00000000000000000002${index}`, gameId: "64b000000000000000000030",
      scores: points.map((points, userIndex) => ({ userId: ids[userIndex], points })) }],
    // Deliberately stale but nonempty production-style cached results.
    playerPoints: ids.map((userId) => ({ userId, points: 999 })),
    placements: ids.slice(0, 3).map((userId, i) => ({ userId, place: i + 1 })),
    winnerIds: [ids[3]], totalPoints: 3996,
    ...overrides,
  };
}

async function readOnlyStatisticsFixture(t, { yearStatus = "active", cached = true } = {}) {
  const db = {
    evenings: [
      makeEvening(1, [40, 30, 20, 10]),
      makeEvening(2, [10, 40, 30, 20]),
      makeEvening(3, [9999, 9999, 9999, 9999], { status: "fixiert" }),
      makeEvening(4, [9999, 9999, 9999, 9999], { status: "offen", date: null }),
    ],
    stats: cached ? ids.map((userId, i) => ({
      _id: `64b00000000000000000004${i}`, userId, spieljahr: 2026,
      totalPoints: 999, totalWins: 99, averagePlacement: 1, isTestData: false,
    })) : [],
    years: [{ _id: "64b000000000000000000050", year: 2026, status: yearStatus, isTestData: false }],
    users: ids.map((_id, i) => ({ _id, username: `user${i}`, displayName: `Spieler ${i + 1}`,
      role: i === 0 ? "admin" : "spieler", active: true, tokenVersion: 0, isTestData: false })),
    games: [{ _id: "64b000000000000000000030", name: "Testspiel" }],
  };
  const writes = [];
  // Fail closed if ANY tested read path tries to write, including its previous
  // lazy rebuild fallback. No live database connection is established.
  t.mock.method(mongoose, "connect", () => { throw new Error("Database connections are forbidden in this test"); });
  for (const [Model, collection] of [[Evening, "evenings"], [UserStat, "stats"], [Year, "years"], [User, "users"], [Game, "games"]]) {
    t.mock.method(Model, "find", (filter = {}) => new Query(() =>
      db[collection].filter((record) => matches(record, filter)).map((record) => Model.hydrate(clone(record)))));
    t.mock.method(Model, "findOne", (filter = {}) => new Query(() => {
      const raw = db[collection].find((record) => matches(record, filter));
      return raw ? Model.hydrate(clone(raw)) : null;
    }));
  }
  for (const Model of [Evening, UserStat, Year, User, Game, Poll]) {
    const failWrite = () => {
      writes.push(Model.modelName);
      throw new Error(`Unexpected write to ${Model.modelName}`);
    };
    for (const method of ["create", "bulkWrite", "deleteMany", "deleteOne", "updateOne", "updateMany", "findOneAndUpdate", "findOneAndDelete"]) {
      t.mock.method(Model, method, failWrite);
    }
    t.mock.method(Model.prototype, "save", failWrite);
    for (const method of ["insertOne", "insertMany", "updateOne", "updateMany", "deleteOne", "deleteMany", "bulkWrite"]) {
      t.mock.method(Model.collection, method, failWrite);
    }
  }
  process.env.JWT_SECRET = "read-only-statistics-test-secret";
  const app = express();
  app.use(testModeMiddleware);
  app.use("/api/stats", statsRoutes);
  app.use("/api/evenings", eveningRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const request = async (path, { testMode = false, authenticated = true } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      headers: {
        ...(authenticated ? { Authorization: `Bearer ${jwt.sign({ userId: ids[0], tokenVersion: 0 }, process.env.JWT_SECRET)}` } : {}),
        ...(testMode ? { "X-Test-Mode": "true" } : {}),
      },
    });
    return { status: response.status, data: await response.json() };
  };
  return { db, writes, request };
}

module.exports = { readOnlyStatisticsFixture, ids, makeEvening };
