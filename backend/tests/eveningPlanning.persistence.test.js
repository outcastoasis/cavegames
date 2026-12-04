const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const Year = require("../models/Year");
const UserStat = require("../models/UserStat");
const { saveEveningPlanning } = require("../services/eveningPlanningService");

// Exercise real Mongoose save/query generation. The collection boundary is
// replaced so this checks version predicates and session propagation without
// pretending to verify a live MongoDB transaction or driver retries.
for (const matchedCount of [1, 0]) {
  test(`date-only corrections use a version predicate and ${matchedCount ? "commit" : "reject stale data"}`, async (t) => {
    class TestSession { constructor() { this.hasEnded = false; } }
    const session = new TestSession();
    t.mock.method(mongoose.connection, "transaction", (operation) => operation(session));
    t.mock.method(Year, "findOne", () => ({ session: async () => ({ status: "active" }) }));
    t.mock.method(Year.collection, "updateOne", async (filter, update, options) => {
      assert.equal(options.session, session);
      assert.deepEqual(update, { $inc: { __v: 1 } });
      return { matchedCount: 1 };
    });
    t.mock.method(Evening, "find", () => ({ sort() { return this; }, session: async () => [] }));
    t.mock.method(UserStat.collection, "deleteMany", async (filter, options) => {
      assert.equal(options.session, session);
      return { deletedCount: 0 };
    });
    let eveningWrite;
    let pollWrite;
    t.mock.method(Evening.collection, "updateOne", async (filter, update, options) => {
      eveningWrite = { filter, update, options };
      return { acknowledged: true, matchedCount };
    });
    t.mock.method(Poll.collection, "updateOne", async (filter, update, options) => {
      pollWrite = { filter, update, options };
      return { acknowledged: true, matchedCount: 1 };
    });
    const evening = Evening.hydrate({
      _id: "64b000000000000000000010", __v: 7,
      spielleiterId: "64b000000000000000000001",
      pollId: "64b000000000000000000020",
      spieljahr: 2026, status: "abgeschlossen", date: new Date("2026-12-10T19:00:00Z"),
    });
    const current = Evening.hydrate(evening.toObject());
    t.mock.method(Evening, "findOne", () => ({ session: async () => current }));
    evening.date = new Date("2026-12-15T18:30:00Z");
    const save = saveEveningPlanning({
      user: { role: "admin", _id: "64b000000000000000000001" }, isTestMode: false,
    }, evening);
    if (matchedCount) {
      await save;
      assert.equal(evening.__v, 8);
      assert.equal(pollWrite.options.session, session);
      assert.equal(String(pollWrite.filter.eveningId), String(evening._id));
      assert.deepEqual(pollWrite.filter.isTestData, { $ne: true });
      assert.equal(pollWrite.update.$set.finalizedOption.toISOString(), evening.date.toISOString());
    } else {
      await assert.rejects(save, { name: "VersionError" });
      assert.equal(pollWrite, undefined);
    }
    assert.equal(eveningWrite.filter.__v, 7);
    assert.equal(eveningWrite.update.$inc.__v, 1);
    assert.equal(eveningWrite.options.session, session);
    assert.equal(eveningWrite.update.$set.status, undefined);
  });
}
