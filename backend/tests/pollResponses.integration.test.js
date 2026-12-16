const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Poll = require("../models/Poll");
const Evening = require("../models/Evening");
const Year = require("../models/Year");
const User = require("../models/User");
const format = require("../services/backupFormatService");
const operations = require("../services/appOperationService");
const { getUsersWithoutPollVote } = require("../services/notificationScheduler");

const dates = ["2026-12-10T18:00:00.000Z", "2026-12-11T18:00:00.000Z"];
const idOf = (id) => String(id?._id ?? id);

test("poll response tracking through real routes and isolated MongoDB transactions", async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  const { admin, player } = await seed();
  await Year.create({ year: 2026, status: "active" });
  await Year.create({ year: 2026, status: "active", isTestData: true });
  const create = async (isTestData = false) => {
    const evening = await Evening.create({ spieljahr: 2026, status: "offen", spielleiterId: admin._id, isTestData });
    const poll = await Poll.create({ eveningId: evening._id, createdBy: admin._id, isTestData,
      options: dates.map((date) => ({ date, votes: [admin._id] })) });
    evening.pollId = poll._id;
    await evening.save();
    return poll;
  };
  const vote = (poll, body, user = player, testMode = false) =>
    request(`/polls/${poll._id}/vote`, { user, method: "PATCH", body, testMode });
  const snapshot = (poll) => Poll.collection.findOne({ _id: poll._id });

  await t.test("first decline persists without votes, counts as answered, and is returned in every reader", async () => {
    const poll = await create();
    assert.equal((await vote(poll, { optionDates: [], responseStatus: "unavailable" })).status, 200);
    const saved = await Poll.findById(poll._id);
    assert.deepEqual(saved.responses.map((r) => [idOf(r.userId), r.status]), [[idOf(player), "unavailable"]]);
    assert.ok(saved.options.every((o) => o.votes.map(idOf).join() === idOf(admin)));
    assert.deepEqual(getUsersWithoutPollVote(saved, [admin, player]), []);
    for (const path of [`/polls/${poll._id}`, "/polls/player", "/polls"]) {
      const result = await request(path, { user: admin });
      assert.equal(result.status, 200);
      const row = path === "/polls/player" ? result.data.polls.find((p) => p._id === idOf(poll)) :
        path === "/polls" ? result.data.find((p) => p._id === idOf(poll)) : result.data;
      assert.equal(row.responses[0].userId.displayName, player.displayName);
      assert.equal(row.responses[0].status, "unavailable");
    }
  });

  await t.test("dates, decline and pending replace one another without changing other users", async () => {
    const poll = await create();
    for (const [status, selection] of [["available", dates], ["unavailable", []], ["available", [dates[1]]], ["pending", []]]) {
      assert.equal((await vote(poll, { optionDates: selection, responseStatus: status })).status, 200);
      const saved = await Poll.findById(poll._id);
      assert.deepEqual(saved.options.filter((o) => o.votes.map(idOf).includes(idOf(player))).map((o) => o.date.toISOString()), selection);
      assert.ok(saved.options.every((o) => o.votes.map(idOf).includes(idOf(admin))));
      assert.deepEqual(saved.responses.map((r) => r.status), status === "pending" ? [] : [status]);
      assert.equal(getUsersWithoutPollVote(saved, [player]).length, status === "pending" ? 1 : 0);
    }
  });

  await t.test("legacy votes remain answered and legacy clearing means pending, without read migration", async () => {
    const poll = await create();
    const before = await snapshot(poll);
    assert.equal(before.responses, undefined);
    assert.deepEqual(getUsersWithoutPollVote(poll, [admin, player]).map(idOf), [idOf(player)]);
    await request("/polls/player", { user: player });
    assert.deepEqual(await snapshot(poll), before);
    assert.equal((await vote(poll, { optionDates: [dates[0]] })).status, 200);
    assert.equal((await Poll.findById(poll._id)).responses[0].status, "available");
    assert.equal((await vote(poll, { optionDates: [] })).status, 200);
    assert.equal((await Poll.findById(poll._id)).responses.length, 0);
  });

  await t.test("repeating the same decline leaves one response", async () => {
    const poll = await create();
    const results = await Promise.all([1, 2].map(() => vote(poll, { optionDates: [], responseStatus: "unavailable" })));
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    assert.equal((await Poll.findById(poll._id)).responses.length, 1);
  });

  await t.test("parallel answers from different users retain both independent statuses", async () => {
    const poll = await create();
    const results = await Promise.all([
      vote(poll, { optionDates: [], responseStatus: "unavailable" }),
      vote(poll, { optionDates: [dates[0]], responseStatus: "available" }, admin),
    ]);
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    const saved = await Poll.findById(poll._id);
    assert.equal(saved.responses.length, 2);
    assert.equal(saved.responses.find((r) => idOf(r.userId) === idOf(player)).status, "unavailable");
    assert.deepEqual(saved.options.map((o) => o.votes.map(idOf)), [[idOf(admin)], []]);
  });

  for (const body of [
    { optionDates: [], responseStatus: "available" },
    { optionDates: dates, responseStatus: "unavailable" },
    { optionDates: dates, responseStatus: "pending" },
    { optionDates: [], responseStatus: "unknown" },
    { optionDates: [], responseStatus: null },
    { optionDates: null, responseStatus: "unavailable" },
    { optionDates: ["2026-12-12T18:00:00Z"], responseStatus: "available" },
  ]) {
    await t.test(`invalid response ${JSON.stringify(body)} preserves votes and status`, async () => {
      const poll = await create();
      await vote(poll, { optionDates: [], responseStatus: "unavailable" });
      const before = await snapshot(poll);
      assert.equal((await vote(poll, body)).status, 400);
      assert.deepEqual(await snapshot(poll), before);
    });
  }

  await t.test("failure after writing the poll rolls back response and votes together", async (sub) => {
    const poll = await create();
    const before = await snapshot(poll);
    sub.mock.method(Evening.prototype, "save", async () => { throw new Error("simulated evening write failure"); });
    assert.equal((await vote(poll, { optionDates: [], responseStatus: "unavailable" })).status, 500);
    assert.deepEqual(await snapshot(poll), before);
  });

  await t.test("finalization and decline serialize; fixed history retains accepted responses", async () => {
    const poll = await create();
    await vote(poll, { optionDates: [], responseStatus: "unavailable" });
    const results = await Promise.all([
      request(`/polls/${poll._id}/finalize`, { user: admin, method: "PATCH", body: { finalizedDate: dates[0] } }),
      vote(poll, { optionDates: [dates[1]], responseStatus: "available" }),
    ]);
    assert.equal(results[0].status, 200);
    assert.ok([200, 409].includes(results[1].status));
    const before = await snapshot(poll);
    assert.equal((await vote(poll, { optionDates: [], responseStatus: "unavailable" })).status, 409);
    assert.deepEqual(await snapshot(poll), before);
    const history = await request("/polls/player?view=history&year=2026", { user: player });
    assert.equal(history.data.polls.find((p) => p._id === idOf(poll)).responses.length, 1);
    assert.equal((await request(`/polls/${poll._id}/reopen`, { user: admin, method: "PATCH", body: {} })).status, 200);
    assert.deepEqual((await snapshot(poll)).responses, before.responses);
  });

  await t.test("test declines stay in their scope and unauthenticated writes fail", async () => {
    const poll = await create(true);
    const body = { optionDates: [], responseStatus: "unavailable" };
    assert.equal((await vote(poll, body)).status, 404);
    assert.equal((await vote(poll, body, player, true)).status, 200);
    assert.equal((await request(`/polls/${poll._id}/vote`, { method: "PATCH", body })).status, 401);
    const live = await request("/polls/player", { user: player });
    assert.ok(!live.data.polls.some((p) => p._id === idOf(poll)));
  });

  await t.test("backup v1 round-trips declines and reports missing response user references", async () => {
    const data = Object.fromEntries(await Promise.all(format.MODELS.map(async (Model) =>
      [Model.collection.collectionName, await Model.collection.find({}).toArray()])));
    const payload = { format: "cavegames-backup", version: 1, scope: "all", media: "links",
      createdAt: "2026-12-09T12:00:00Z", data };
    const restored = format.decode(format.encode(payload).buffer).payload;
    assert.equal(format.EJSON.stringify(restored.data.polls, { relaxed: false }), format.EJSON.stringify(data.polls, { relaxed: false }));
    assert.deepEqual((await format.validate(restored)).warnings, []);
    restored.data.polls[0].responses = [{ userId: new mongoose.Types.ObjectId(), status: "unavailable" }];
    assert.match((await format.validate(restored)).warnings.join(), /historische Referenzlücken/);
  });

  await t.test("a decline-only user cannot be deleted and remains visible after deactivation", async () => {
    const user = await User.create({ username: "decliner", displayName: "Absage", passwordHash: "test-hash" });
    const poll = await create();
    assert.equal((await vote(poll, { optionDates: [], responseStatus: "unavailable" }, user)).status, 200);
    const result = await request(`/users/${user._id}`, { user: admin, method: "DELETE" });
    assert.equal(result.status, 409);
    assert.equal(result.data.code, "USER_IN_USE");
    await User.updateOne({ _id: user._id }, { $set: { active: false } });
    const loaded = await request(`/polls/${poll._id}`, { user: admin });
    assert.equal(loaded.data.responses[0].userId.displayName, "Absage");
  });

  await t.test("missing historical users keep their response identity in every reader", async () => {
    const poll = await create();
    const missing = new mongoose.Types.ObjectId();
    const anotherMissing = new mongoose.Types.ObjectId();
    const missingVoter = new mongoose.Types.ObjectId();
    poll.responses = [
      { userId: admin._id, status: "available" },
      { userId: missing, status: "unavailable" },
      { userId: anotherMissing, status: "unavailable" },
    ];
    poll.options[0].votes.push(missingVoter);
    await poll.save();
    const before = await snapshot(poll);
    for (const path of [`/polls/${poll._id}`, "/polls/player", "/polls"]) {
      const result = await request(path, { user: admin });
      const row = path === "/polls/player" ? result.data.polls.find((p) => p._id === idOf(poll)) :
        path === "/polls" ? result.data.find((p) => p._id === idOf(poll)) : result.data;
      assert.equal(row.responses[0].userId.displayName, admin.displayName);
      assert.equal(row.responses[1].userId._id, idOf(missing));
      assert.equal(row.responses[1].userId.displayName, "Gelöschter Spieler");
      assert.equal(row.responses[2].userId._id, idOf(anotherMissing));
      assert.equal(row.responses[2].userId.displayName, "Gelöschter Spieler");
      const voter = row.options[0].votes.find((entry) => entry?._id === idOf(missingVoter));
      assert.equal(voter?.displayName, "Gelöschter Spieler");
    }
    assert.deepEqual(await snapshot(poll), before);
  });

  await t.test("players see profile images by date in open and fixed polls while full responses stay restricted", async () => {
    const voter = await User.create({ username: "privatevoter", displayName: "Private voter", passwordHash: "test-hash",
      profileImageUrl: "https://example.invalid/private-voter.png" });
    const decliner = await User.create({ username: "privatedecline", displayName: "Private decline", passwordHash: "test-hash" });
    const poll = await create();
    const otherPoll = await create();
    await Evening.updateOne({ _id: otherPoll.eveningId }, { spielleiterId: player._id });
    assert.equal((await vote(poll, { optionDates: [dates[0]] }, voter)).status, 200);
    assert.equal((await vote(poll, { optionDates: [dates[1]] })).status, 200);
    assert.equal((await vote(poll, { optionDates: [], responseStatus: "unavailable" }, decliner)).status, 200);

    const read = async (path, user) => {
      const result = await request(path, { user });
      assert.equal(result.status, 200);
      return (result.data.polls || (Array.isArray(result.data) ? result.data : [result.data]))
        .find((row) => row._id === idOf(poll));
    };
    const assertResponseSummary = (row) => {
      assert.deepEqual(row.options.map((option) => option.voteCount), [2, 2]);
      assert.deepEqual(row.responses.map((response) => [response.userId, response.status]), [[idOf(player), "available"]]);
      assert.deepEqual(row.responseCounts, { total: 4, unavailable: 1 });
      for (const identity of [idOf(decliner), decliner.displayName]) {
        assert.ok(!JSON.stringify(row).includes(identity));
      }
    };
    const assertVotingVisible = (row) => {
      assertResponseSummary(row);
      assert.deepEqual(row.options.map((option) => option.votes.map(idOf)), [
        [idOf(admin), idOf(voter)], [idOf(admin), idOf(player)],
      ]);
      const voterProfile = row.options[0].votes.find((entry) => entry._id === idOf(voter));
      assert.deepEqual(voterProfile, {
        _id: idOf(voter), displayName: voter.displayName, profileImageUrl: voter.profileImageUrl,
      });
    };
    const assertNamed = (row) => {
      assert.ok(row.options[0].votes.some((entry) => entry.displayName === voter.displayName &&
        entry.profileImageUrl === voter.profileImageUrl));
      assert.ok(row.responses.some((entry) => entry.userId.displayName === decliner.displayName));
    };

    const paths = [`/polls/${poll._id}`, "/polls"];
    for (const path of paths) {
      const row = await read(path, player);
      assertResponseSummary(row);
      assert.deepEqual(row.options.map((option) => option.votes), [[], [idOf(player)]]);
      assertNamed(await read(path, admin));
    }
    assertVotingVisible(await read("/polls/player", player));
    assertNamed(await read("/polls/player", admin));
    const fixed = await request(`/polls/${poll._id}/finalize`, { user: admin, method: "PATCH", body: { finalizedDate: dates[0] } });
    assert.equal(fixed.status, 200);
    const history = "/polls/player?view=history&year=2026";
    assertVotingVisible(await read(history, player));
    await Evening.updateOne({ _id: poll.eveningId }, { spielleiterId: player._id });
    for (const path of [...paths, history]) assertNamed(await read(path, player));
  });

  await t.test("response details use active eligible accounts and count declines as replies", async () => {
    const [decliner, pending, inactive, testAccount] = await User.create([
      { username: "response-decliner", displayName: "Response decliner", passwordHash: "test-hash" },
      { username: "response-pending", displayName: "Response pending", passwordHash: "test-hash" },
      { username: "response-inactive", displayName: "Response inactive", passwordHash: "test-hash", active: false },
      { username: "response-test", displayName: "Response test", passwordHash: "test-hash", isTestData: true },
    ]);
    const poll = await create();
    await Evening.updateOne({ _id: poll.eveningId }, { spielleiterId: player._id });
    assert.equal((await vote(poll, { optionDates: dates }, player)).status, 200);
    assert.equal((await vote(poll, { optionDates: [], responseStatus: "unavailable" }, decliner)).status, 200);

    const path = `/polls/${poll._id}/responses`;
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, { user: pending })).status, 403);
    assert.equal((await request(path, { user: admin, testMode: true })).status, 404);
    for (const user of [admin, player]) {
      const result = await request(path, { user });
      assert.equal(result.status, 200);
      assert.deepEqual(result.data.options.map((option) => option.votes.map(idOf)),
        [[idOf(admin), idOf(player)], [idOf(admin), idOf(player)]]);
      assert.ok(result.data.responses.some((response) => response.status === "unavailable" &&
        response.userId.displayName === decliner.displayName));
      const pendingIds = result.data.pendingUsers.map(idOf);
      assert.ok(pendingIds.includes(idOf(pending)));
      for (const excluded of [admin, player, decliner, inactive, testAccount]) {
        assert.ok(!pendingIds.includes(idOf(excluded)));
      }
    }

    assert.equal((await request(`/polls/${poll._id}/finalize`, { user: player, method: "PATCH",
      body: { finalizedDate: dates[0] } })).status, 200);
    const completed = await request(path, { user: player });
    assert.equal(completed.status, 200);
    assert.equal(completed.data.pendingUsers, null);
    assert.equal(completed.data.options[0].votes[1].displayName, player.displayName);
  });

  for (const [name, responses] of [
    ["duplicate users", (id) => [{ userId: id, status: "unavailable" }, { userId: id, status: "unavailable" }]],
    ["available without a vote", (id) => [{ userId: id, status: "available" }]],
    ["decline with a vote", (_id, voterId) => [{ userId: voterId, status: "unavailable" }]],
    ["pending stored as a response", (id) => [{ userId: id, status: "pending" }]],
  ]) {
    await t.test(`schema validation rejects ${name}`, async () => {
      const poll = await create();
      poll.responses = responses(player._id, admin._id);
      await assert.rejects(poll.save(), { name: "ValidationError" });
      const data = Object.fromEntries(format.MODELS.map((Model) => [Model.collection.collectionName, []]));
      data.users = [admin.toObject()];
      data.polls = [poll.toObject()];
      await assert.rejects(format.validate({ data }), { status: 400 });
    });
  }

  // Response-finish admission releases may still be completing when fetch
  // resolves. Give them a turn before deciding the database is idle.
  await new Promise(setImmediate);
  while ((await operations.state()).operations.length) await new Promise(setImmediate);
});
