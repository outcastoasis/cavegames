const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Year = require("../models/Year");
const Evening = require("../models/Evening");
const User = require("../models/User");
const UserStat = require("../models/UserStat");
const Game = require("../models/Game");
const backup = require("../services/backupFormatService");
const backupService = require("../services/backupService");
const { YearWriteError } = require("../services/yearWriteService");

test("annual results publish and correct a consistent snapshot in an isolated replica set", { timeout: 120_000 }, async (t) => {
  await integrationDatabase(t);
  const { admin, player, actor } = await seed();
  const others = await User.create(["Chris", "Dana", "Eli", "Noa", "Ida"].map((name) => ({
    username: name.toLowerCase(), displayName: name, passwordHash: "test-hash",
  })));
  const [chris, , , noa, ida] = others;
  const participants = [admin, player, ...others.slice(0, 4)].map(({ _id }) => _id);
  const game = await Game.create({ name: "Zug um Zug", createdBy: admin._id });
  const request = await routeServer(t);
  const call = (path, options = {}) => request(path, { user: admin, ...options });
  const annual = `/stats/user/${player._id}?year=2026`;
  const full = "/years/2026/recap";
  const board = "/stats/leaderboard?year=2026";
  const writes = (action, expectedRevision, options = {}) => call(`${full}/${action}`, {
    method: "POST", body: { expectedRevision }, ...options,
  });

  await Year.create([{ year: 2026, status: "active" }, { year: 2027, status: "planned" }, { year: 2026, status: "active", isTestData: true }]);
  const makeEvening = (date, participantIds, entries, extra = {}) => Evening.create({
    spieljahr: 2026, status: "abgeschlossen", date, spielleiterId: admin._id, participantIds,
    games: entries.map((entry) => ({ gameId: game._id,
      scores: entry.map((points, index) => ({ userId: participantIds[index], points })) })), ...extra,
  });
  const reference = await makeEvening("2026-08-21T18:00Z", participants.slice(0, 5), [[4, 3, 2, 0, 1], [1, 3, 0, 2, 0], [2, 0, 2, 2, 0]]);
  const last = await makeEvening("2026-11-13T18:00Z", participants, [[5, 5, 7, 1, 1, 0], [0, 0, 0, 0, 0]]);
  const testNight = await makeEvening("2026-10-01T18:00Z", [admin._id], [[0]], { isTestData: true });

  const preview = await call("/years/2026/close-preview");
  assert.equal(preview.data.preview.canClose, false);
  assert.equal(preview.data.preview.summary.playersTotal, 5);
  assert.equal((await call("/years/2026/close", { method: "POST" })).status, 400);
  assert.equal((await Year.findOne({ year: 2026, isTestData: false })).resultRevision, undefined);
  assert.deepEqual((await call(board, { user: player })).data, []);
  assert.equal((await call(`${full}/presentation`, { user: player })).status, 403);
  assert.equal((await call(`${full}/presentation`)).status, 404);

  await Evening.updateOne({ _id: last._id }, { $push: { "games.1.scores": { userId: noa._id, points: 0 } } });
  const ready = await call("/years/2026/close-preview");
  assert.equal(ready.data.preview.canClose, true);
  assert.equal(ready.data.preview.summary.playersTotal, 6);
  assert.equal(ready.data.preview.warnings.length, 1);
  const close = await call("/years/2026/close", { method: "POST" });
  assert.equal(close.status, 200, JSON.stringify(close.data));
  assert.equal(close.data.year.resultRevision, 1);
  assert.equal(close.data.year.result, undefined);
  assert.equal((await call("/years/2027/activate", { method: "POST" })).status, 200);
  assert.equal((await call("/years/2026", { user: player })).data.year.result, undefined);
  assert.ok((await call("/years", { user: player })).data.every((year) => !year.result && !year.resultCorrections));
  assert.deepEqual((await call(full, { user: player })).data, { year: 2026, state: "unpublished",
    myResult: { totalPoints: 11, eveningsAttended: 2, totalWins: 0 } });
  assert.deepEqual((await call(board, { user: player })).data, []);
  assert.equal((await call(annual, { user: player })).data.annualRank, undefined);
  assert.deepEqual((await call("/years/awards", { user: player })).data, []);
  assert.equal((await call(`${full}/players/${player._id}`, { user: player })).status, 403);
  assert.equal((await writes("publish", 1)).data.code, "YEAR_RESULT_UNREVEALED");
  assert.equal((await writes("reveal", 1, { user: player })).status, 403);
  const presentation = await call(`${full}/presentation`);
  assert.deepEqual(presentation.data.counts, { evenings: 2, players: 6, games: 5 });
  assert.deepEqual(presentation.data.leaderboard.map(({ rank, totalPoints }) => [rank, totalPoints]),
    [[1, 12], [2, 11], [2, 11], [4, 5], [5, 2], [6, 0]]);
  assert.equal((await writes("reveal", 1)).status, 200);
  assert.equal((await call(full, { user: player })).data.state, "unpublished");
  const released = await writes("publish", 1);
  assert.equal(released.status, 200);
  assert.equal((await writes("publish", 1)).data.publishedAt, released.data.publishedAt);
  assert.equal((await call("/evenings/dashboard", { user: player })).data.latestRecapYear, 2026);
  assert.equal((await call(annual, { user: player })).data.annualRank, 2);
  assert.deepEqual((await call(full, { user: ida })).data.myResult, null);
  const night = (await call(`/evenings/${reference._id}`, { user: player })).data;
  assert.equal(night.totalPoints, 22);
  assert.deepEqual(night.placements.map(({ place }) => place), [1, 2, 3, 3, 5]);
  assert.deepEqual((await call(`${full}/players/${player._id}`, { user: player })).data.evenings.map(({ points }) => points), [5, 6]);

  const stored = await Evening.findById(last._id);
  const correct = (body, options) => call(`${full}/evenings/${last._id}`, { method: "PATCH", body, ...options });
  const edit = { expectedRevision: 1, expectedVersion: stored.__v, gameEntryId: String(stored.games[0]._id),
    reason: "Spielzettel geprüft", scores: [{ userId: String(player._id), points: 9 }] };
  assert.equal((await correct(edit, { user: player })).status, 403);
  assert.equal((await correct(edit, { testMode: true })).status, 409);
  assert.equal((await correct({ ...edit, scores: [{ userId: String(ida._id), points: 3 }] })).status, 400);
  assert.equal((await correct({ ...edit, reason: "   " })).status, 400);
  assert.equal((await correct({ ...edit, expectedVersion: edit.expectedVersion + 1 })).data.code, "EVENING_CHANGED");
  const originalUpdate = Year.updateOne;
  const failedSnapshotWrite = t.mock.method(Year, "updateOne", function (filter, update, options) {
    if (update.$push?.resultCorrections) throw new YearWriteError(409, "Simulierter Schreibkonflikt");
    return originalUpdate.call(this, filter, update, options);
  });
  assert.equal((await correct(edit)).status, 409);
  failedSnapshotWrite.mock.restore();
  assert.equal((await Evening.findById(last._id)).games[0].scores[1].points, 5);
  assert.equal((await UserStat.findOne({ userId: player._id, spieljahr: 2026 })).totalPoints, 11);
  assert.equal((await call(full, { user: player })).data.revision, 1);
  assert.deepEqual((await call(`${full}/corrections`)).data, []);
  const races = await Promise.all([correct(edit), correct(edit)]);
  assert.deepEqual(races.map(({ status }) => status).sort(), [200, 409], JSON.stringify(races));
  const current = (await call(full, { user: player })).data;
  assert.deepEqual([current.state, current.revision, current.myResult.rank, current.myResult.totalPoints], ["published", 2, 1, 15]);
  assert.ok(current.correctedAt);
  assert.equal((await call(annual, { user: player })).data.totalPoints, 15);
  assert.equal((await call(`/stats/user/${player._id}/all`, { user: player })).data.byYear[2026].annualRank, 1);
  assert.equal((await call(`${full}/presentation`)).data.leaderboard[0].userId, String(player._id));
  assert.equal((await call(`${full}/corrections`, { user: player })).status, 403);
  const log = (await call(`${full}/corrections`)).data;
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].scores[0], { name: "Player", userId: String(player._id), before: 5, after: 9 });
  assert.equal(log[0].previousAwards.find(({ kind }) => kind === "champion").userIds[0], String(admin._id));
  assert.ok((await call("/years/awards", { user: player })).data[0].awards.some(({ kind, value }) => kind === "record" && value === 9));
  assert.ok(!(await call("/years/awards", { user: chris })).data[0].awards.some(({ kind }) => kind === "record"));
  assert.equal((await Evening.findById(last._id)).status, "gesperrt");

  await UserStat.create({ userId: player._id, spieljahr: 2024, totalPoints: 12, eveningsAttended: 1 });
  assert.ok((await call("/years/recaps", { user: player })).data.includes(2024));
  assert.equal((await call("/years/2024/recap", { user: player })).data.leaderboard[0].totalPoints, 12);
  assert.deepEqual((await call(`/years/2024/recap/players/${player._id}`, { user: player })).data.evenings, []);

  const archive = await backupService.exportBackup(actor);
  const archived = backup.decode(archive.buffer).payload;
  await backup.validate(archived);
  const archivedYear = archived.data.years.find((year) => Number(year.year) === 2026 && !year.isTestData);
  const restored = Year.hydrate(archivedYear);
  assert.equal(restored.result.players[0].stat.totalPoints, 15);
  assert.equal(restored.resultCorrections[0].reason, edit.reason);
  const archivedRevision = archivedYear.resultRevision;
  delete archivedYear.resultRevision;
  await assert.rejects(() => backup.validate(archived), /Ungültiger Jahresabschluss/);
  archivedYear.resultRevision = archivedRevision;

  assert.equal((await call("/years/2026/close", { testMode: true, method: "POST" })).status, 200);
  const testResult = (await call(`${full}/presentation`, { testMode: true })).data;
  assert.deepEqual(testResult.leaderboard.map(({ totalPoints, rank }) => [totalPoints, rank]), [[0, 1]]);
  assert.deepEqual(testResult.awards.map(({ kind }) => kind), ["host"]);
  assert.equal((await writes("reveal", 1, { testMode: true })).status, 200);
  const lockedTestNight = await Evening.findById(testNight._id);
  assert.equal((await call(`${full}/evenings/${testNight._id}`, { testMode: true, method: "PATCH", body: {
    expectedRevision: 1, expectedVersion: lockedTestNight.__v, gameEntryId: String(testNight.games[0]._id),
    reason: "Nachtrag gemäss Spielzettel", scores: [{ userId: String(admin._id), points: 1 }],
  } })).status, 200);
  assert.equal((await writes("publish", 1, { testMode: true })).data.code, "YEAR_RESULT_CHANGED");
  assert.equal((await writes("publish", 2, { testMode: true })).data.code, "YEAR_RESULT_UNREVEALED");
  assert.equal((await writes("reveal", 2, { testMode: true })).status, 200);
  assert.equal((await writes("publish", 2, { testMode: true })).status, 200);
  assert.equal((await call("/test-mode/evenings", { method: "DELETE" })).status, 200);
  assert.equal((await call(`${full}/presentation`, { testMode: true })).status, 404);
  assert.equal((await call(full, { user: player })).data.revision, 2);
  assert.equal((await call("/years/2026", { method: "DELETE" })).status, 200);
  assert.equal(await Year.exists({ year: 2026, isTestData: false, resultRevision: 2 }), null);
  assert.equal(await mongoose.connection.db.collection("evenings").countDocuments({ spieljahr: 2026, isTestData: false }), 0);
  const restore = await backupService.prepare(actor, archive.buffer);
  await backupService.restore(restore.ticket, archive.buffer, true);
  const recovered = await Year.findOne({ year: 2026, isTestData: false }).select("+result +resultCorrections");
  assert.equal(recovered.resultRevision, 2);
  assert.ok(recovered.resultPublishedAt);
  assert.equal(recovered.result.players[0].stat.totalPoints, 15);
  assert.equal(recovered.resultCorrections[0].reason, edit.reason);
});
