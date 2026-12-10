const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Poll = require("../models/Poll");
const Evening = require("../models/Evening");
const Year = require("../models/Year");
const push = require("../services/pushNotificationService");

const dates = ["2090-12-10T18:00:00.000Z", "2090-12-11T18:00:00.000Z", "2090-12-12T18:00:00.000Z"];
const idOf = (id) => String(id?._id ?? id);
const optionsOf = (poll) => poll.options.map((option) => ({ _id: idOf(option), date: option.date.toISOString() }));

test("admin poll editing preserves option identity and serializes with planning writes", async (t) => {
  await integrationDatabase(t);
  const notifications = [];
  t.mock.method(push, "sendPollUpdatedNotification", async (message) => { notifications.push(message); });
  const request = await routeServer(t);
  const { admin, player } = await seed();
  await Year.create([{ year: 2090, status: "active" }, { year: 2090, status: "active", isTestData: true }]);
  const create = async (isTestData = false) => {
    const evening = await Evening.create({ spieljahr: 2090, status: "offen", spielleiterId: player._id, isTestData });
    const poll = await Poll.create({ eveningId: evening._id, createdBy: player._id, isTestData,
      options: dates.slice(0, 2).map((date, index) => ({ date, votes: index ? [admin._id] : [admin._id, player._id] })),
      responses: [admin, player].map((user) => ({ userId: user._id, status: "available" })) });
    evening.pollId = poll._id;
    await evening.save();
    return poll;
  };
  const edit = (poll, options, extra = {}) => request(`/polls/${poll._id}`, {
    user: admin, method: "PATCH", body: { options, expectedOptionsVersion: poll.optionsVersion ?? 0 }, ...extra,
  });
  const snapshot = (poll) => Poll.collection.findOne({ _id: poll._id });

  await t.test("correcting and reordering dates keeps IDs, votes and responses without push", async () => {
    const poll = await create();
    const options = optionsOf(poll).reverse();
    options[1].date = dates[2];
    const count = notifications.length;
    const result = await edit(poll, options);
    assert.equal(result.status, 200);
    const saved = await Poll.findById(poll._id);
    assert.deepEqual(saved.options.map(idOf), options.map((option) => option._id));
    assert.deepEqual(saved.options[1].votes.map(idOf), [admin, player].map(idOf));
    assert.deepEqual(saved.responses.toObject(), poll.responses.toObject());
    assert.equal(saved.optionsVersion, 1);
    assert.equal(notifications.length, count);
  });

  await t.test("replacement at the same date starts empty and drops only orphaned available responses", async () => {
    const poll = await create();
    const result = await edit(poll, [optionsOf(poll)[1], { date: dates[0] }]);
    assert.equal(result.status, 200);
    const saved = await Poll.findById(poll._id);
    assert.equal(idOf(saved.options[0]), idOf(poll.options[1]));
    assert.notEqual(idOf(saved.options[1]), idOf(poll.options[0]));
    assert.deepEqual(saved.options[1].votes, []);
    assert.deepEqual(saved.options[0].votes.map(idOf), [idOf(admin)]);
    assert.deepEqual(saved.responses.map((response) => idOf(response.userId)), [idOf(admin)]);
    await new Promise(setImmediate);
    assert.equal(idOf(notifications.at(-1).pollId), idOf(poll));
  });

  await t.test("deletion preserves declines; additions reset declines and send exactly one push event", async () => {
    const poll = await create();
    poll.options.push({ date: dates[2], votes: [] });
    poll.options.forEach((option) => { option.votes = option.votes.filter((id) => idOf(id) !== idOf(player)); });
    poll.responses[1].status = "unavailable";
    await poll.save();
    const count = notifications.length;
    assert.equal((await edit(poll, optionsOf(poll).slice(0, 2))).status, 200);
    let saved = await Poll.findById(poll._id);
    assert.equal(saved.responses[1].status, "unavailable");
    assert.equal(notifications.length, count);
    assert.equal((await edit(saved, [...optionsOf(saved), { date: dates[2] }])).status, 200);
    saved = await Poll.findById(poll._id);
    assert.deepEqual(saved.responses.map((response) => idOf(response.userId)), [idOf(admin)]);
    await new Promise(setImmediate);
    assert.equal(notifications.length, count + 1);
  });

  await t.test("a vote made after opening the editor survives saving", async () => {
    const poll = await create();
    const result = await request(`/polls/${poll._id}/vote`, { user: player, method: "PATCH",
      body: { optionDates: [dates[1]], responseStatus: "available" } });
    assert.equal(result.status, 200);
    assert.equal((await edit(poll, optionsOf(poll))).status, 200);
    const saved = await Poll.findById(poll._id);
    assert.equal(saved.options[0].votes.map(idOf).includes(idOf(player)), false);
    assert.equal(saved.options[1].votes.map(idOf).includes(idOf(player)), true);
    assert.equal(saved.optionsVersion, 0, "saving unchanged options must not invalidate player drafts");
  });

  await t.test("two concurrent admin edits cannot overwrite each other", async () => {
    const poll = await create();
    const results = await Promise.all([
      edit(poll, [{ ...optionsOf(poll)[0], date: dates[2] }, optionsOf(poll)[1]]),
      edit(poll, [optionsOf(poll)[0], { ...optionsOf(poll)[1], date: dates[2] }]),
    ]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  });

  await t.test("stale votes cannot vote on a replacement with the same date; refreshed users can vote", async () => {
    const poll = await create();
    assert.equal((await edit(poll, [optionsOf(poll)[1], { date: dates[0] }])).status, 200);
    const before = await snapshot(poll);
    const body = { optionDates: [dates[0]], responseStatus: "available", expectedOptionsVersion: 0 };
    assert.equal((await request(`/polls/${poll._id}/vote`, { user: player, method: "PATCH", body })).status, 409);
    assert.deepEqual(await snapshot(poll), before);
    const result = await request("/polls/player", { user: player });
    assert.equal(result.data.polls.find((entry) => entry._id === idOf(poll)).optionsVersion, 1);
    body.expectedOptionsVersion = 1;
    assert.equal((await request(`/polls/${poll._id}/vote`, { user: player, method: "PATCH", body })).status, 200);
    const saved = await Poll.findById(poll._id);
    assert.deepEqual(saved.options[1].votes.map(idOf), [idOf(player)]);
  });

  await t.test("invalid options, IDs, injected votes, and versions do not mutate data", async () => {
    const poll = await create();
    const original = optionsOf(poll);
    for (const body of [
      { options: [original[0]] },
      { options: Array.from({ length: 6 }, () => original[0]) },
      { options: [original[0], original[0]] },
      { options: [original[0], { ...original[1], date: original[0].date }] },
      { options: [original[0], { _id: idOf(new mongoose.Types.ObjectId()), date: dates[2] }] },
      { options: [original[0], { date: "not-a-date" }] },
      { options: [original[0], { date: "2090-12-12T18:07:00Z" }] },
      { options: [original[0], { date: "2000-12-12T18:00:00Z" }] },
      { options: [{ ...original[0], votes: [idOf(player)] }, original[1]] },
      { options: original, expectedOptionsVersion: "0" },
      { options: original, expectedOptionsVersion: -1 },
    ]) {
      const before = await snapshot(poll);
      const result = await edit(poll, original, { body: { expectedOptionsVersion: 0, ...body } });
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.deepEqual(await snapshot(poll), before);
    }
  });

  await t.test("legacy dates, absent option version and absent responses remain editable", async () => {
    const poll = await create();
    await Poll.collection.updateOne({ _id: poll._id }, { $unset: { optionsVersion: "", responses: "" },
      $set: { "options.0.date": new Date("2000-12-10T18:07:00Z") } });
    const legacy = await Poll.findById(poll._id);
    assert.equal((await edit(legacy, [...optionsOf(legacy), { date: dates[2] }])).status, 200);
    const saved = await snapshot(poll);
    assert.equal(saved.responses, undefined);
    assert.equal(saved.options[0].date.toISOString(), "2000-12-10T18:07:00.000Z");
  });

  await t.test("only admins can edit, and fixed or locked polls cannot change", async () => {
    const poll = await create();
    assert.equal((await edit(poll, optionsOf(poll), { user: player })).status, 403);
    assert.equal((await edit(poll, optionsOf(poll), { user: undefined })).status, 401);
    await Evening.updateOne({ _id: poll.eveningId }, { $set: { status: "fixiert", date: dates[0] } });
    assert.equal((await edit(poll, optionsOf(poll))).status, 409);
    await Evening.updateOne({ _id: poll.eveningId }, { $set: { status: "gesperrt" } });
    assert.equal((await edit(poll, optionsOf(poll))).status, 409);
  });

  await t.test("test-mode edits remain scoped and propagate the no-push flag", async () => {
    const poll = await create(true);
    assert.equal((await edit(poll, optionsOf(poll))).status, 404);
    assert.equal((await edit(poll, [...optionsOf(poll), { date: dates[2] }], { testMode: true })).status, 200);
    await new Promise(setImmediate);
    assert.equal(notifications.at(-1).isTestData, true);
  });

  await t.test("failed evening write rolls back option edits and sends no push", async (sub) => {
    const poll = await create();
    const before = await snapshot(poll);
    const count = notifications.length;
    sub.mock.method(Evening.prototype, "save", async () => { throw new Error("simulated write failure"); });
    assert.equal((await edit(poll, [...optionsOf(poll), { date: dates[2] }])).status, 500);
    assert.deepEqual(await snapshot(poll), before);
    assert.equal(notifications.length, count);
  });
});
