const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Year = require("../models/Year");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const User = require("../models/User");
const operations = require("../services/appOperationService");
const { swissDayBounds } = require("../utils/planningDate");

test("player poll routes against an isolated MongoDB replica set", async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  const { admin, player } = await seed();
  await Year.create([
    { year: 2025, status: "closed" },
    { year: 2026, status: "active" },
    { year: 2027, status: "planned" },
    { year: 2028, status: "planned" },
    { year: 2026, status: "active", isTestData: true },
  ]);
  const dates = ["2026-12-10T18:00:00Z", "2026-12-11T18:00:00Z"];
  const makePoll = async (year, status = "offen", isTestData = false, fixedDate = dates[0]) => {
    const fixed = status !== "offen";
    const evening = await Evening.create({
      spieljahr: year, status, isTestData, date: fixed ? fixedDate : null,
      spielleiterId: admin._id, location: "Spielkeller", participantIds: [admin._id],
    });
    const poll = await Poll.create({
      eveningId: evening._id, createdBy: player._id, isTestData,
      options: dates.map((date) => ({ date, votes: [admin._id] })),
      ...(fixed ? { finalizedOption: fixedDate } : {}),
    });
    evening.pollId = poll._id;
    await evening.save();
    return poll;
  };
  const active = await makePoll(2026);
  const planned = await makePoll(2027);
  const later = await makePoll(2028);
  const fixed = await makePoll(2026, "fixiert");
  const completed = await makePoll(2026, "abgeschlossen", false, dates[1]);
  const plannedFixed = await makePoll(2027, "fixiert");
  const archivedOpen = await makePoll(2025); // Inconsistent old data must also stay hidden.
  const archivedFixed = await makePoll(2025, "gesperrt");
  const testPoll = await makePoll(2026, "offen", true);
  const orphan = await makePoll(2030);
  const unlinked = await makePoll(2027);
  await Evening.updateOne({ _id: unlinked.eveningId }, { $set: { pollId: new mongoose.Types.ObjectId() } });
  const missingEvening = await makePoll(2028);
  await Evening.deleteOne({ _id: missingEvening.eveningId });
  const ids = (polls) => polls.map((poll) => String(poll._id));
  const snapshot = async () => JSON.stringify(await Promise.all([Year, Evening, Poll, User].map((Model) =>
    Model.collection.find({}).sort({ _id: 1 }).toArray())));

  await t.test("initial read fetches all eligible open polls, no history or archived poll documents, without writing", async (sub) => {
    const before = await snapshot();
    const queries = [];
    const find = Poll.collection.find.bind(Poll.collection);
    sub.mock.method(Poll.collection, "find", (filter, options) => {
      queries.push(filter);
      const forbidden = [fixed, completed, plannedFixed, archivedOpen, archivedFixed, testPoll, orphan, missingEvening];
      for (const poll of forbidden) assert.ok(!filter._id.$in.some((id) => String(id) === String(poll._id)));
      return find(filter, options);
    });
    const response = await request("/polls/player", { user: player });
    assert.equal(response.status, 200);
    assert.deepEqual(ids(response.data.polls), ids([active, planned, later]));
    assert.equal(response.data.polls[0].eveningId.spielleiterId.displayName, "Admin");
    assert.equal(response.data.polls[0].eveningId.location, "Spielkeller");
    assert.equal(response.data.polls[1].yearStatus, "planned");
    assert.deepEqual(response.data.historyYears, [{ year: 2026, status: "active" }, { year: 2027, status: "planned" }]);
    assert.equal(queries.length, 1);
    sub.mock.restoreAll();
    assert.equal(await snapshot(), before);
  });

  await t.test("history reads only the requested eligible year's fixed polls, newest first", async () => {
    const response = await request("/polls/player?view=history&year=2026", { user: player });
    assert.equal(response.status, 200);
    assert.deepEqual(ids(response.data.polls), ids([completed, fixed]));
    const next = await request("/polls/player?view=history&year=2027", { user: player });
    assert.deepEqual(ids(next.data.polls), ids([plannedFixed]));
  });

  await t.test("evening cards receive references without implicitly fetching any poll documents", async (sub) => {
    sub.mock.method(Poll.collection, "find", () => { throw new Error("Evening lists must not preload polls"); });
    const response = await request("/evenings", { user: player });
    assert.equal(response.status, 200);
    assert.equal(response.data.find((evening) => String(evening._id) === String(active.eveningId)).pollId, String(active._id));
  });

  await t.test("archived and unknown years never trigger evening or poll reads", async (sub) => {
    sub.mock.method(Poll, "find", () => { throw new Error("Archived polls must not be queried"); });
    sub.mock.method(Evening, "find", () => { throw new Error("Archived evenings must not be queried"); });
    for (const year of [2025, 2099]) {
      const response = await request(`/polls/player?view=history&year=${year}`, { user: player });
      assert.equal(response.status, 200);
      assert.deepEqual(response.data.polls, []);
    }
  });

  await t.test("direct links identify eligible history and cannot revive archived polls", async () => {
    const response = await request(`/polls/player?poll=${fixed._id}`, { user: player });
    assert.equal(response.data.targetHistoryYear, 2026);
    assert.ok(!ids(response.data.polls).includes(String(fixed._id)));
    const archived = await request(`/polls/player?poll=${archivedFixed._id}`, { user: player });
    assert.equal(archived.data.targetHistoryYear, null);
    assert.deepEqual(ids(archived.data.polls), ids([active, planned, later]));
  });

  await t.test("the test scope cannot read live polls and live cannot read test history", async () => {
    const response = await request("/polls/player", { user: player, testMode: true });
    assert.equal(response.status, 200);
    assert.deepEqual(ids(response.data.polls), ids([testPoll]));
    assert.deepEqual(response.data.historyYears, []);
    const history = await request("/polls/player?view=history&year=2027", { user: player, testMode: true });
    assert.deepEqual(history.data.polls, []);
  });

  await t.test("authentication, view and year inputs are checked through the real routes", async () => {
    assert.equal((await request("/polls/player")).status, 401);
    for (const query of ["view=all", "view=history", "view=history&year=oops", "view=history&year=2026.0", "view=history&year=9999", "view=open&view=history"]) {
      assert.equal((await request(`/polls/player?${query}`, { user: player })).status, 400);
    }
  });

  await t.test("same dates in active and planned years collect independent votes, including concurrent saves", async () => {
    const responses = await Promise.all([active, planned].map((poll, index) => request(`/polls/${poll._id}/vote`, {
      user: player, method: "PATCH", body: { optionDates: [dates[index]] },
    })));
    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    const a = await Poll.findById(active._id);
    const b = await Poll.findById(planned._id);
    assert.deepEqual(a.options.map((option) => option.votes.some((id) => String(id) === String(player._id))), [true, false]);
    assert.deepEqual(b.options.map((option) => option.votes.some((id) => String(id) === String(player._id))), [false, true]);
    assert.ok(a.options.every((option) => option.votes.some((id) => String(id) === String(admin._id))));
  });

  await t.test("finalizing a planned poll moves it to that year's lazy history and preserves other open polls", async () => {
    const result = await request(`/polls/${planned._id}/finalize`, {
      user: admin, method: "PATCH", body: { finalizedDate: dates[0] },
    });
    assert.equal(result.status, 200);
    const response = await request("/polls/player", { user: player });
    assert.deepEqual(ids(response.data.polls), ids([active, later]));
    const history = await request("/polls/player?view=history&year=2027", { user: player });
    assert.ok(ids(history.data.polls).includes(String(planned._id)));
    assert.equal((await request(`/polls/${planned._id}/vote`, {
      user: player, method: "PATCH", body: { optionDates: [dates[1]] },
    })).status, 409);
  });

  await t.test("dashboard batches open poll reminders and shares the player eligibility rules", async (sub) => {
    await Poll.updateOne({ _id: later._id }, { $set: { responses: [{ userId: player._id, status: "unavailable" }] } });
    const open = await makePoll(2028);
    const wrongScope = await makePoll(2027);
    await Poll.updateOne({ _id: wrongScope._id }, { $set: { isTestData: true } });
    const pollReads = [];
    const find = Poll.collection.find.bind(Poll.collection);
    sub.mock.method(Poll.collection, "find", (filter, options) => {
      pollReads.push(filter);
      assert.deepEqual(options.projection, { eveningId: 1, "responses.userId": 1, "responses.status": 1, "options.votes": 1 });
      return find(filter, options);
    });
    const response = await request("/evenings/dashboard", { user: player });
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.pendingPolls, [{ pollId: String(open._id), spieljahr: 2028 }]);
    assert.equal(pollReads.length, 1);
    for (const poll of [archivedOpen, archivedFixed, orphan, fixed, testPoll]) {
      assert.ok(!pollReads[0]._id.$in.some((id) => String(id) === String(poll._id)));
    }
  });

  await t.test("evening projections preserve participation, archived recaps and test scope", async () => {
    const now = new Date();
    const [start, end] = swissDayBounds(now);
    const host = { spielleiterId: admin._id, spieljahr: 2026 };
    const [today, next, recap, candidate] = await Evening.create([
      { ...host, status: "fixiert", date: start, participantIds: [admin._id], declinedParticipantIds: [player._id] },
      { ...host, status: "fixiert", date: end },
      { ...host, status: "gesperrt", spieljahr: 2025, date: new Date(+now - 1), participantIds: [player._id],
        groupPhotoUrl: "https://example.test/recap.png", playerPoints: [{ userId: player._id, points: 42 }] },
      { ...host, status: "offen", location: "Spielkeller" },
    ]);
    const dashboard = await request("/evenings/dashboard", { user: player });
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.data.todayEvening._id, String(today._id));
    assert.equal(dashboard.data.nextEvening, null);
    assert.deepEqual(dashboard.data.todayEvening.participation, { status: "declined", canEdit: true });
    assert.equal(dashboard.data.lastEvening._id, String(recap._id));
    assert.equal(dashboard.data.lastEvening.groupPhotoUrl, recap.groupPhotoUrl);
    assert.deepEqual(dashboard.data.lastEvening.winnerIds, [String(player._id)]);
    assert.deepEqual(dashboard.data.lastEvening.playerPoints, [{ userId: String(player._id), points: 42 }]);
    assert.deepEqual(dashboard.data.dashboardStats, { myEvenings: 1, hostedEvenings: 0 });
    assert.ok(!Object.hasOwn(dashboard.data.lastEvening, "games"));

    const cards = await request("/evenings/cards", { user: player });
    assert.equal(cards.status, 200);
    assert.ok(cards.data.some((card) => card._id === String(next._id)));
    assert.ok(!cards.data.some((card) => card._id === String(recap._id)));
    const todayCard = cards.data.find((card) => card._id === String(today._id));
    assert.equal(todayCard.participantCount, 1);
    assert.equal(todayCard.gamesPlayedCount, 0);
    assert.ok(!Object.hasOwn(todayCard, "participantRefs"));
    assert.equal((await request("/evenings/cards", { user: player, testMode: true })).data.length, 1);

    assert.equal((await request("/evenings/poll-candidates", { user: player })).status, 403);
    const candidates = await request("/evenings/poll-candidates", { user: admin });
    assert.deepEqual(ids(candidates.data), [String(candidate._id)]);
    assert.equal(candidates.data[0].spielleiterRef.displayName, "Admin");
    assert.equal((await request("/evenings/dashboard")).status, 401);
  });
  // Response completion releases operation admission asynchronously. Drain it
  // before the fixture disconnects its isolated database.
  const deadline = Date.now() + 2000;
  while ((await operations.state()).operations.length) {
    assert.ok(Date.now() < deadline, "Route operations did not finish");
    await new Promise(setImmediate);
  }
});
