const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Evening = require("../models/Evening");
const Year = require("../models/Year");
const User = require("../models/User");
const Game = require("../models/Game");
const UserStat = require("../models/UserStat");
const stats = require("../utils/stats");
const format = require("../services/backupFormatService");
const operations = require("../services/appOperationService");
const { buildEveningUpcomingPayload } = require("../services/pushNotificationService");

const idOf = (value) => String(value?._id ?? value);
const raw = (evening) => Evening.collection.findOne({ _id: evening._id });

test("participation and safe roster corrections through real routes and isolated MongoDB", async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  const scenario = async ({ status = "fixiert", yearStatus = "active", points, isTestData = false } = {}) => {
    const people = await seed();
    const leader = await User.create({ username: "leader", displayName: "Leitung", passwordHash: "test", isTestData });
    await Year.create({ year: 2026, status: yearStatus, isTestData });
    const game = await Game.create({ name: "Teilnahmetest", createdBy: people.admin._id, isTestData });
    const evening = await Evening.create({ spieljahr: 2026, status, isTestData,
      date: new Date(), spielleiterId: leader._id,
      participantIds: points === undefined ? [leader._id] : [leader._id, people.player._id],
      games: points === undefined ? [] : [{ gameId: game._id, scores: [
        { userId: leader._id, points: 12 }, { userId: people.player._id, points },
      ] }],
    });
    return { ...people, leader, evening, game, isTestData };
  };
  const answer = (s, status, user = s.player) => request(`/evenings/${s.evening._id}/participation`,
    { user, method: "PATCH", body: { status }, testMode: s.isTestData });
  const remove = (s, user = s.leader, body) => request(`/evenings/${s.evening._id}/participants/${s.player._id}`,
    { user, method: "DELETE", body, testMode: s.isTestData });

  await t.test("unanswered legacy records stay neutral and reads do not migrate them", async () => {
    const s = await scenario();
    const before = await raw(s.evening);
    assert.equal(before.declinedParticipantIds, undefined);
    for (const path of ["/evenings", `/evenings/${s.evening._id}`]) {
      const result = await request(path, { user: s.player });
      assert.equal(result.status, 200);
      const evening = Array.isArray(result.data) ? result.data[0] : result.data;
      assert.deepEqual(evening.participation, { status: "pending", canEdit: true });
      assert.deepEqual(evening.declinedParticipantRefs, []);
    }
    assert.deepEqual(await raw(s.evening), before);
  });

  await t.test("first decline, repeated decline, confirmation and decline replace one another", async () => {
    const s = await scenario();
    for (const status of ["declined", "declined", "confirmed", "confirmed", "declined"]) {
      const result = await answer(s, status);
      assert.equal(result.status, 200, JSON.stringify(result.data));
      const saved = await raw(s.evening);
      assert.deepEqual(saved.participantIds.map(idOf), status === "confirmed" ? [idOf(s.leader), idOf(s.player)] : [idOf(s.leader)]);
      assert.deepEqual(saved.declinedParticipantIds.map(idOf), status === "declined" ? [idOf(s.player)] : []);
      const detail = await request(`/evenings/${s.evening._id}`, { user: s.leader });
      assert.equal(detail.data.declinedParticipantRefs[0]?.displayName, status === "declined" ? s.player.displayName : undefined);
    }
  });

  for (const yearStatus of ["planned", "active"]) {
    await t.test(`answers are possible on the event day in a ${yearStatus} year`, async () => {
      const s = await scenario({ yearStatus });
      assert.equal((await answer(s, "confirmed")).status, 200);
      assert.equal((await answer(s, "declined")).status, 200);
    });
  }

  for (const options of [{ status: "offen" }, { status: "abgeschlossen" }, { status: "gesperrt" },
    { yearStatus: "closed" }, { points: 0 }]) {
    await t.test(`self-service is unavailable for ${JSON.stringify(options)} for players and admins`, async () => {
      const s = await scenario(options);
      const before = await raw(s.evening);
      for (const user of [s.player, s.admin]) {
        const result = await request(`/evenings/${s.evening._id}`, { user });
        assert.equal(result.data.participation.canEdit, false);
        for (const status of ["confirmed", "declined"]) assert.equal((await answer(s, status, user)).status, 409);
        assert.ok([400, 409].includes((await request(`/evenings/${s.evening._id}/participants`, { user, method: "POST" })).status));
      }
      assert.deepEqual(await raw(s.evening), before);
    });
  }

  await t.test("leaders cannot decline themselves and cannot be removed", async () => {
    const s = await scenario();
    const detail = await request(`/evenings/${s.evening._id}`, { user: s.leader });
    const cards = await request("/evenings/cards", { user: s.leader });
    const dashboard = await request("/evenings/dashboard", { user: s.leader });
    for (const evening of [detail.data, cards.data[0], dashboard.data.todayEvening]) {
      assert.deepEqual(evening.participation, { status: "confirmed", canEdit: false, lockedReason: "leader" });
    }
    assert.equal((await answer(s, "declined", s.leader)).status, 409);
    const result = await request(`/evenings/${s.evening._id}/participants/${s.leader._id}`, { user: s.admin, method: "DELETE" });
    assert.equal(result.data.code, "CANNOT_REMOVE_LEADER");
  });

  for (const actor of ["admin", "leader"]) {
    await t.test(`${actor} can remove zero scores without affecting other results or creating a decline`, async () => {
      const s = await scenario({ points: 0 });
      const before = await raw(s.evening);
      assert.equal((await remove(s, s[actor])).status, 200);
      const after = await raw(s.evening);
      assert.deepEqual(after.participantIds.map(idOf), [idOf(s.leader)]);
      assert.deepEqual(after.games[0].scores, before.games[0].scores.slice(0, 1));
      assert.equal(after.declinedParticipantIds, undefined);
    });

    await t.test(`${actor} cannot remove positive points, even with the old deletion confirmation`, async () => {
      const s = await scenario({ points: 15 });
      const before = await raw(s.evening);
      const result = await remove(s, s[actor], { confirmScoreDeletion: true });
      assert.equal(result.status, 400);
      assert.equal(result.data.code, "INVALID_INPUT");
      const withoutObsoleteField = await remove(s, s[actor]);
      assert.equal(withoutObsoleteField.status, 409);
      assert.equal(withoutObsoleteField.data.code, "PARTICIPANT_HAS_POINTS");
      assert.deepEqual(await raw(s.evening), before);
    });
  }

  await t.test("a zero-point player cannot remove themselves after the first game", async () => {
    const s = await scenario({ points: 0 });
    assert.equal((await remove(s, s.player)).status, 409);
  });

  await t.test("adding a declined player clears the decline and retains existing scores while initializing zeros", async () => {
    const s = await scenario();
    await answer(s, "declined");
    const addGame = await request(`/evenings/${s.evening._id}/games`, { user: s.leader, method: "POST",
      body: { gameId: idOf(s.game), requestId: "participation-add-game-1" } });
    assert.equal(addGame.status, 201);
    const before = await raw(s.evening);
    const result = await request(`/evenings/${s.evening._id}/participants`, { user: s.leader, method: "POST", body: { userId: idOf(s.player) } });
    assert.equal(result.status, 200);
    const after = await raw(s.evening);
    assert.deepEqual(after.declinedParticipantIds, []);
    assert.deepEqual(after.games[0].scores.slice(0, 1), before.games[0].scores);
    assert.equal(after.games[0].scores[1].points, 0);
  });

  await t.test("assigning a previously declined leader clears the decline and preserves other participants", async () => {
    const s = await scenario();
    await answer(s, "declined");
    const result = await request(`/evenings/${s.evening._id}`, { user: s.admin, method: "PATCH",
      body: { spielleiterId: idOf(s.player) } });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const saved = await raw(s.evening);
    assert.deepEqual(saved.declinedParticipantIds, []);
    assert.deepEqual(saved.participantIds.map(idOf), [idOf(s.leader), idOf(s.player)]);
    assert.equal((await answer(s, "declined")).status, 409);
  });

  await t.test("deleting the last game restores self-service while a remaining game keeps it locked", async () => {
    const s = await scenario({ points: 0 });
    assert.equal((await answer(s, "declined")).status, 409);
    const result = await request(`/evenings/${s.evening._id}/games/${s.evening.games[0]._id}`,
      { user: s.leader, method: "DELETE" });
    assert.equal(result.status, 200);
    assert.equal((await answer(s, "declined")).status, 200);
  });

  await t.test("completed zero-point corrections rebuild statistics, positive points remain protected", async () => {
    const s = await scenario({ status: "abgeschlossen", points: 0 });
    await stats.rebuildUserStatsForYear(2026);
    assert.equal(await UserStat.countDocuments({ userId: s.player._id }), 1);
    assert.equal((await remove(s, s.admin)).status, 200);
    assert.equal(await UserStat.countDocuments({ userId: s.player._id }), 0);
    assert.equal((await UserStat.findOne({ userId: s.leader._id })).totalPoints, 12);
  });

  await t.test("failed saves roll back answer and roster together", async (sub) => {
    const s = await scenario();
    const before = await raw(s.evening);
    sub.mock.method(Evening.prototype, "save", async () => { throw new Error("Simulated answer failure"); });
    assert.equal((await answer(s, "declined")).status, 500);
    assert.deepEqual(await raw(s.evening), before);
  });

  await t.test("first game and self-service cannot overwrite each other", async () => {
    for (let i = 0; i < 4; i++) {
      const s = await scenario();
      const [reply, game] = await Promise.all([
        answer(s, "confirmed"),
        request(`/evenings/${s.evening._id}/games`, { user: s.leader, method: "POST",
          body: { gameId: idOf(s.game), requestId: `participation-race-game-${i}` } }),
      ]);
      assert.ok([200, 409].includes(reply.status));
      assert.equal(game.status, 201);
      const saved = await raw(s.evening);
      assert.equal(saved.games.length, 1);
      assert.deepEqual(saved.games[0].scores.map((score) => idOf(score.userId)), saved.participantIds.map(idOf));
      assert.equal((await answer(s, "declined")).status, 409);
    }
  });

  await t.test("a concurrent points edit and removal never discard a saved score", async () => {
    const s = await scenario({ points: 0 });
    const entry = s.evening.games[0];
    const [removal, edit] = await Promise.all([
      remove(s),
      request(`/evenings/${s.evening._id}/games/${entry._id}`, { user: s.leader, method: "PATCH",
        body: { expectedVersion: s.evening.__v, scores: [
          { userId: idOf(s.leader), points: 12 }, { userId: idOf(s.player), points: 15 },
        ] } }),
    ]);
    assert.ok([200, 409].includes(removal.status));
    assert.ok([200, 400, 409].includes(edit.status));
    const saved = await raw(s.evening);
    if (edit.status === 200) {
      assert.equal(removal.status, 409);
      assert.equal(saved.games[0].scores.find((score) => idOf(score.userId) === idOf(s.player)).points, 15);
    } else {
      assert.equal(removal.status, 200);
      assert.equal(saved.participantIds.some((id) => idOf(id) === idOf(s.player)), false);
    }
  });

  await t.test("invalid and unauthenticated answers preserve data; body user IDs cannot change other people", async () => {
    const s = await scenario();
    const before = await raw(s.evening);
    assert.equal((await answer(s, "pending")).status, 400);
    assert.equal((await request("/evenings/invalid/participation", { user: s.player, method: "PATCH", body: { status: "declined" } })).status, 400);
    assert.equal((await request(`/evenings/${s.evening._id}/participation`, { method: "PATCH", body: { status: "declined" } })).status, 401);
    assert.deepEqual(await raw(s.evening), before);
    assert.equal((await request(`/evenings/${s.evening._id}/participation`, { user: s.player, method: "PATCH",
      body: { status: "declined", userId: idOf(s.leader) } })).status, 400);
    assert.deepEqual((await raw(s.evening)).participantIds.map(idOf), [idOf(s.leader)]);
  });

  await t.test("test data answers stay isolated", async () => {
    const s = await scenario({ isTestData: true });
    assert.equal((await request(`/evenings/${s.evening._id}/participation`, { user: s.admin, method: "PATCH", body: { status: "declined" } })).status, 404);
    assert.equal((await answer(s, "declined", s.admin)).status, 200);
    assert.deepEqual((await request("/evenings", { user: s.admin })).data, []);
  });

  await t.test("declines survive backup v2 and keep user references protected", async () => {
    const s = await scenario();
    await answer(s, "declined");
    const deletion = await request(`/users/${s.player._id}`, { user: s.admin, method: "DELETE" });
    assert.equal(deletion.data.code, "USER_IN_USE");
    const data = Object.fromEntries(await Promise.all(format.MODELS.map(async (Model) =>
      [Model.collection.collectionName, await Model.collection.find({}).toArray()])));
    const payload = { format: "cavegames-backup", version: 2, scope: "all", media: "links", createdAt: new Date().toISOString(), data };
    const restored = format.decode(format.encode(payload).buffer).payload;
    assert.deepEqual(restored.data.evenings[0].declinedParticipantIds.map(idOf), [idOf(s.player)]);
    assert.deepEqual((await format.validate(restored)).warnings, []);
    restored.data.evenings[0].declinedParticipantIds = [new mongoose.Types.ObjectId()];
    assert.match((await format.validate(restored)).warnings.join(), /historische Referenzlücken/);
    await User.updateOne({ _id: s.player._id }, { $set: { active: false } });
    const detail = await request(`/evenings/${s.evening._id}`, { user: s.leader });
    assert.equal(detail.data.declinedParticipantRefs[0].displayName, s.player.displayName);
  });

  await t.test("schema validation rejects duplicate declines and contradictory participation", async () => {
    const s = await scenario();
    for (const ids of [[s.player._id, s.player._id], [s.leader._id]]) {
      s.evening.declinedParticipantIds = ids;
      await assert.rejects(s.evening.validate(), { name: "ValidationError" });
    }
    assert.match(buildEveningUpcomingPayload({ date: new Date(), participationStatus: "declined" }).body, /abgesagt/);
  });

  await t.test("missing historical decline references retain their identities without a read migration", async () => {
    const s = await scenario();
    const missingIds = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    await Evening.collection.updateOne({ _id: s.evening._id }, { $set: { declinedParticipantIds: missingIds } });
    const before = await raw(s.evening);
    for (const path of ["/evenings", `/evenings/${s.evening._id}`]) {
      const result = await request(path, { user: s.leader });
      const evening = Array.isArray(result.data) ? result.data[0] : result.data;
      assert.deepEqual(evening.declinedParticipantRefs.map(idOf), missingIds.map(idOf));
      assert.ok(evening.declinedParticipantRefs.every((person) => person.displayName === "Gelöschter Spieler"));
    }
    assert.deepEqual(await raw(s.evening), before);
  });

  // Admission is released asynchronously after the HTTP response finishes.
  await new Promise(setImmediate);
  while ((await operations.state()).operations.length) await new Promise(setImmediate);
});
