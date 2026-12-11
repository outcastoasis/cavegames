const test = require("node:test");
const assert = require("node:assert/strict");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Evening = require("../models/Evening");
const Game = require("../models/Game");
const Year = require("../models/Year");
const UserStat = require("../models/UserStat");
const notifications = require("../services/pushNotificationService");

test("evening review and finish use the same checks in isolated MongoDB", { timeout: 90_000 }, async (t) => {
  const sendResults = t.mock.method(notifications, "sendResultsAvailableNotification", async () => {});
  await integrationDatabase(t);
  const { admin, player } = await seed();
  await Year.create([{ year: 2026, status: "active" }, { year: 2027, status: "planned" }]);
  const game = await Game.create({ name: "Codenames", createdBy: admin._id });
  const request = await routeServer(t);
  const scores = [{ userId: admin._id, points: 18 }, { userId: player._id, points: 18 }];
  const createEvening = (changes = {}) => Evening.create({
    spieljahr: 2026, status: "fixiert", date: new Date("2026-12-11T18:30:00Z"),
    spielleiterId: admin._id, participantIds: [admin._id, player._id],
    games: [{ gameId: game._id, scores }], ...changes,
  });
  const preview = (evening, user = admin) => request(`/evenings/${evening._id}/close-preview`, { user });
  const close = (evening, expectedVersion) => request(`/evenings/${evening._id}/status`, {
    user: admin, method: "PATCH", body: { status: "abgeschlossen", expectedVersion },
  });
  const updateScores = (evening, entry, scores) => request(`/evenings/${evening._id}/games/${entry._id}`, {
    user: admin, method: "PATCH", body: { scores },
  });

  await t.test("direct finishes reject missing or invalid data without saving status or statistics", async () => {
    const revision = (await Year.findOne({ year: 2026 })).__v;
    for (const [changes, code] of [
      [{ date: null }, "INVALID_DATE"],
      [{ participantIds: [] }, "NO_PARTICIPANTS"],
      [{ games: [] }, "NO_GAMES"],
      [{ games: [{ scores }] }, "INVALID_GAME"],
      [{ games: [{ gameId: game._id, scores: scores.slice(0, 1) }] }, "MISSING_SCORES"],
      [{ games: [{ gameId: game._id, scores: [...scores, scores[0]] }] }, "INVALID_SCORES"],
      [{ games: [{ gameId: game._id, scores: [{ ...scores[0], points: -1 }, scores[1]] }] }, "INVALID_SCORES"],
    ]) {
      const evening = await createEvening(changes);
      const review = await preview(evening);
      assert.equal(review.status, 200);
      assert.ok(review.data.preview.blockers.some((issue) => issue.code === code));
      assert.deepEqual(review.data.preview.placements, []);
      const response = await close(evening);
      assert.equal(response.status, 409);
      assert.equal(response.data.code, "EVENING_CLOSE_BLOCKED");
      assert.ok(response.data.blockers.some((issue) => issue.code === code));
      assert.equal((await Evening.findById(evening._id)).status, "fixiert");
    }
    assert.equal((await Year.findOne({ year: 2026 })).__v, revision);
    assert.equal(await UserStat.countDocuments(), 0);
    assert.equal(sendResults.mock.callCount(), 0);
    const yearly = await request("/years/2026/close-preview", { user: admin });
    assert.equal(yearly.status, 200);
    assert.equal(yearly.data.preview.canClose, false);
  });

  await t.test("new scores need explicit entry, including zeros", async () => {
    const evening = await createEvening({ games: [] });
    const entryRoute = `/evenings/${evening._id}/games`;
    const created = await request(entryRoute, { user: admin, method: "POST",
      body: { gameId: String(game._id), requestId: "closing-review-0001" } });
    assert.equal(created.status, 201);
    const [entry] = (await Evening.findById(evening._id)).games;
    assert.ok(entry.scores.every((score) => score.points === 0 && score.awaitingPoints));
    const { data } = await preview(evening);
    assert.deepEqual(data.preview.blockers[0].participantNames, ["Admin", "Player"]);
    assert.equal(data.preview.blockers[0].allUnrecorded, true);
    assert.deepEqual(data.preview.warnings, []);
    assert.equal((await updateScores(evening, entry, [
      { userId: admin._id, points: 0 }, { userId: player._id, points: "" },
    ])).status, 200);
    const [partial] = (await preview(evening)).data.preview.blockers;
    assert.deepEqual(partial.participantNames, ["Player"]);
    assert.equal(partial.allUnrecorded, false);
    assert.equal((await updateScores(evening, entry, scores.map((score) => ({ ...score, points: 0 })))).status, 200);
    const ready = (await preview(evening)).data.preview;
    assert.deepEqual(ready.blockers, []);
    assert.equal(ready.warnings[0].code, "ALL_ZERO");
    assert.equal(ready.hasPhoto, false);
    assert.deepEqual(ready.placements.map(({ place, points }) => ({ place, points })),
      [{ place: 1, points: 0 }, { place: 1, points: 0 }]);
    assert.equal((await close(evening, ready.version)).status, 200);
    assert.equal((await Evening.findById(evening._id)).status, "abgeschlossen");
  });

  await t.test("adding a participant leaves a score open and invalidates an earlier review", async () => {
    const evening = await createEvening({ participantIds: [admin._id],
      games: [{ gameId: game._id, scores: scores.slice(0, 1) }],
      groupPhotoUrl: "https://example.test/abendfoto.jpg" });
    const ready = (await preview(evening)).data.preview;
    assert.equal(ready.hasPhoto, true);
    assert.deepEqual(ready.blockers, []);
    const added = await request(`/evenings/${evening._id}/participants`, {
      user: admin, method: "POST", body: { userId: player._id },
    });
    assert.equal(added.status, 200);
    const stale = await close(evening, ready.version);
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, "EVENING_CHANGED");
    assert.deepEqual((await preview(evening)).data.preview.blockers[0].participantNames, ["Player"]);
    assert.equal((await close(evening)).data.code, "EVENING_CLOSE_BLOCKED");
  });

  await t.test("the preview is limited to admins or the assigned leader and to fixed evenings in the active year", async () => {
    const evening = await createEvening();
    assert.equal((await preview(evening, player)).status, 403);
    assert.equal((await preview(await createEvening({ spielleiterId: player._id }), player)).status, 200);
    assert.equal((await preview(await createEvening({ spieljahr: 2027 }))).status, 409);
    assert.equal((await preview(await createEvening({ status: "abgeschlossen" }))).status, 409);
    assert.equal((await request(`/evenings/${evening._id}/close-preview`, { user: admin, testMode: true })).status, 404);
  });

  await t.test("parallel finishes of the same version publish results once", async () => {
    const evening = await createEvening();
    const { version } = (await preview(evening)).data.preview;
    const replies = await Promise.all([close(evening, version), close(evening, version)]);
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
    assert.equal((await Evening.findById(evening._id)).totalPoints, 36);
    await new Promise(setImmediate);
    assert.equal(sendResults.mock.calls.filter(({ arguments: [notice] }) =>
      String(notice.eveningId) === String(evening._id)).length, 1);
  });
});
