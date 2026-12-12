const test = require("node:test");
const assert = require("node:assert/strict");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const Evening = require("../models/Evening");
const Game = require("../models/Game");
const User = require("../models/User");
const UserStat = require("../models/UserStat");
const Year = require("../models/Year");

test("the profile uses freshly saved points, verified participation and historical statistics", { timeout: 120_000 }, async (t) => {
  await integrationDatabase(t);
  const { admin, player } = await seed();
  const zero = await User.create({ username: "noa", displayName: "Noa", passwordHash: "test-hash" });
  const request = await routeServer(t);
  const call = (path, options = {}) => request(path, { user: player, ...options });
  const write = (method, path, body) => call(path, { user: admin, method, body });
  const statsPath = `/stats/user/${player._id}`;
  const stats = async (year = 2026) => {
    const response = await call(`${statsPath}?year=${year}`);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return response.data;
  };

  await Year.create([{ year: 2026, status: "active" }, { year: 2025, status: "closed" }]);
  const game = await Game.create({ name: "Codenames", createdBy: admin._id });
  const players = [admin, player, zero].map(({ _id }) => String(_id));
  const create = (date, ids, points, status = "abgeschlossen") => Evening.create({
    spieljahr: 2026, status, date, spielleiterId: admin._id, participantIds: ids,
    games: [{ gameId: game._id, scores: points.map((score, index) => ({ userId: ids[index], points: score })) }],
  });
  const first = await create("2026-12-11T18:00Z", players, [9, 4, 0]);
  const second = await create("2027-01-08T18:00Z", players.slice(0, 2), [0, 7]);
  await create("2027-01-15T18:00Z", players.slice(0, 2), [999, 999], "fixiert");

  const initial = await stats();
  assert.deepEqual([initial.totalPoints, initial.eveningsAttended, initial.avgPoints, initial.winRate, initial.averagePlacement],
    [11, 2, 5.5, 50, 1.5]);
  assert.deepEqual(initial.eveningResults.map(({ eveningId, points, place }) => [eveningId, points, place]), [
    [String(first._id), 4, 2], [String(second._id), 7, 1],
  ]);
  assert.equal(initial.annualRank, undefined);
  assert.equal((await call(`/stats/user/${zero._id}?year=2026`)).data.totalPoints, 0);

  const path = `/evenings/${first._id}/games`;
  const added = await write("POST", path, { gameId: String(game._id), requestId: "profile-statistics-0001" });
  assert.equal(added.status, 201, JSON.stringify(added.data));
  let record = await Evening.findById(first._id);
  const entry = String(record.games[1]._id);
  assert.ok(record.games[1].scores.every(({ awaitingPoints }) => awaitingPoints));
  assert.equal(record.totalPoints, 13);
  assert.equal((await stats()).totalPoints, 11);
  const review = (await call("/years/2026/close-preview", { user: admin })).data.preview;
  assert.equal(review.canClose, false);
  assert.ok(review.blockers.find(({ id }) => id === String(first._id)).issues.some((issue) => /Score für Teilnehmer fehlt/.test(issue)));
  const incomplete = await write("PATCH", `${path}/${entry}`, { expectedVersion: record.__v,
    scores: [{ userId: players[0], points: 0 }, { userId: players[1], points: "" }, { userId: players[2], points: 0 }] });
  assert.equal(incomplete.status, 400);
  assert.equal((await Evening.findById(first._id)).__v, record.__v);
  assert.equal((await UserStat.findOne({ userId: player._id, spieljahr: 2026 })).totalPoints, 11);

  const saved = await write("PATCH", `${path}/${entry}`, { expectedVersion: record.__v,
    scores: [{ userId: players[0], points: 0 }, { userId: players[1], points: 6 }, { userId: players[2], points: 0 }] });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const updated = await stats();
  assert.deepEqual([updated.totalPoints, updated.avgPoints, updated.winRate, updated.averagePlacement, updated.bestEveningPoints],
    [17, 8.5, 100, 1, 10]);
  record = await Evening.findById(first._id);
  assert.ok(record.games[1].scores.every(({ awaitingPoints }) => !awaitingPoints));
  assert.deepEqual(updated.eveningResults.map(({ points, place }) => [points, place]), [[10, 1], [7, 1]]);

  const setZero = await write("PATCH", `${path}/${record.games[0]._id}`, { expectedVersion: record.__v,
    scores: [{ userId: players[0], points: 9 }, { userId: players[1], points: 0 }, { userId: players[2], points: 0 }] });
  assert.equal(setZero.status, 200);
  assert.equal((await stats()).totalPoints, 13);
  assert.equal((await write("DELETE", `${path}/${entry}`)).status, 200);
  assert.deepEqual((await stats()).eveningResults.map(({ points, place }) => [points, place]), [[0, 2], [7, 1]]);
  assert.equal((await write("DELETE", `${path}/${record.games[0]._id}`)).status, 200);
  const remaining = await stats();
  assert.deepEqual([remaining.totalPoints, remaining.eveningsAttended, remaining.totalPossibleEvenings], [7, 1, 1]);
  assert.equal((await call(`/stats/user/${zero._id}?year=2026`)).data, null);
  const group = (await call("/stats/evenings?year=2026")).data;
  assert.deepEqual([group.totalEvenings, group.avgPoints, group.organizers[players[0]]], [1, 7, 1]);

  await UserStat.create({ userId: player._id, spieljahr: 2025, totalPoints: 4.5, eveningsAttended: 3,
    totalWins: 2, averagePlacement: 2.3, scoreTrend: [{ date: "2025-11-10T18:00Z", points: 1.5, eveningId: first._id }],
    placementTrend: [{ date: "2025-11-10T18:00Z", place: 2, eveningId: first._id }] });
  const imported = await stats(2025);
  assert.equal(imported.attendanceRate, null);
  assert.equal(imported.totalPoints, 4.5);
  assert.equal(imported.eveningResults[0].eveningId, undefined);
  assert.equal(imported.eveningResults[0].place, 2);
  const result = await call(`${statsPath}/all`);
  assert.equal(result.status, 200);
  assert.equal(result.data.global.totalPoints, 11.5);
  assert.equal(result.data.global.avgPoints, 2.875);
  assert.equal(result.data.global.attendanceRate, 100);
  assert.equal(result.data.global.winRate, 75);
  assert.equal(result.data.byYear[2025].annualRank, 1);
  assert.equal(result.data.byYear[2026].annualRank, undefined);

  const olderEvening = await Evening.create({
    spieljahr: 2026, status: "abgeschlossen", date: "2026-06-05T18:00Z", spielleiterId: admin._id,
    participantIds: players.slice(0, 2), playerPoints: [{ userId: admin._id, points: 2 }, { userId: player._id, points: 1.5 }],
  });
  assert.equal((await write("PATCH", `/evenings/${olderEvening._id}/recalculate`, {})).status, 200);
  assert.equal((await stats()).totalPoints, 8.5);
  assert.equal((await write("POST", `/evenings/${olderEvening._id}/games`, {
    gameId: String(game._id), requestId: "profile-statistics-0002",
  })).status, 409);
  assert.equal((await Evening.findById(olderEvening._id)).games.length, 0);
  assert.equal((await stats()).totalPoints, 8.5);
});
