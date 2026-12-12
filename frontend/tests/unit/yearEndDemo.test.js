import assert from "node:assert/strict";
import test from "node:test";
import { initialProgress, yearEvenings } from "../../src/demos/jahresabschluss/data.js";
import { calculateYear } from "../../src/demos/jahresabschluss/results.js";

const ready = { ...initialProgress, zeroRecorded: true };
const year = (progress = ready, season = 2026) => calculateYear(yearEvenings(season, progress));

test("the reference evening preserves the five recorded sums and ranks", () => {
  const reference = year().evenings.find(({ id }) => id === "aug-26");
  assert.equal(reference.totalPoints, 22);
  assert.deepEqual(reference.rows.map(({ totalPoints, rank }) => [totalPoints, rank]), [[7, 1], [6, 2], [4, 3], [4, 3], [1, 5]]);
  const jascha = year().leaderboard.find(({ userId }) => userId === "jascha");
  assert.equal(jascha.trend.find(({ eveningId }) => eveningId === "aug-26").totalPoints, 6);
});

test("missing points block closing while an entered zero qualifies for an annual rank", () => {
  const incomplete = year(initialProgress);
  assert.equal(incomplete.canClose, false);
  assert.match(incomplete.evenings.find(({ id }) => id === "nov-26").issues[0], /Skyjo.*Noa/);
  const complete = year();
  assert.equal(complete.canClose, true);
  assert.deepEqual(complete.counts, { evenings: 6, players: 6, games: 12 });
  assert.equal(complete.evenings.find(({ id }) => id === "nov-26").warnings.length, 1);
  const noa = complete.leaderboard.find(({ userId }) => userId === "noa");
  assert.deepEqual([noa.totalPoints, noa.attendance, noa.rank], [0, 1, 6]);
  assert.ok(!complete.leaderboard.some(({ userId }) => userId === "ida"));
});

test("ties skip the following rank and award tied winners equally across seasons", () => {
  const current = year();
  const previous = year(ready, 2025);
  assert.deepEqual(current.leaderboard.map(({ rank }) => rank), [1, 2, 2, 4, 5, 6]);
  assert.deepEqual(previous.leaderboard.map(({ rank }) => rank), [1, 1, 3, 4, 5]);
  assert.deepEqual(previous.awards.find(({ kind }) => kind === "champion").userIds, ["jascha", "jasmin"]);
  assert.ok(previous.evenings.some(({ date }) => date.startsWith("2026-01-09")));
  for (const results of [current, previous]) {
    assert.ok(results.awards.find(({ kind }) => kind === "attendance").userIds.includes("jascha"));
  }
});

test("a score correction recalculates the evening and every dependent result", () => {
  const original = year();
  const corrected = year({ ...ready, closedAt: "2026-12-10", publishedAt: "2026-12-11", change: { reason: "Spielzettel" } });
  const jascha = corrected.leaderboard.find(({ userId }) => userId === "jascha");
  assert.deepEqual([jascha.rank, jascha.totalPoints, jascha.attendance, jascha.wins], [1, 36, 6, 2]);
  assert.deepEqual([jascha.bestEvening.eveningId, jascha.bestEvening.totalPoints], ["dez-26", 9]);
  assert.equal(corrected.evenings.find(({ id }) => id === "dez-26").status, "gesperrt");
  assert.deepEqual(original.winner.leaders.map(({ userId }) => userId), ["jasmin"]);
  assert.deepEqual(corrected.winner.leaders.map(({ userId }) => userId), ["jascha"]);
  assert.deepEqual(corrected.awards.find(({ kind }) => kind === "record").userIds, ["jascha"]);
  assert.deepEqual(corrected.awards.find(({ kind }) => kind === "champion").userIds, ["jascha"]);
  assert.equal(year().leaderboard.find(({ userId }) => userId === "jascha").totalPoints, 32);
});

test("empty years are blocked and all-zero ties retain a rank without score-based awards", () => {
  const blank = calculateYear([]);
  assert.equal(blank.canClose, false);
  assert.deepEqual(blank.awards, []);
  const ref = yearEvenings(2026, ready).find(({ id }) => id === "aug-26");
  const zero = calculateYear([{
    ...ref,
    games: [{ name: "Azul", scores: Object.fromEntries(ref.participantIds.map((id) => [id, 0])) }],
  }]);
  assert.equal(zero.canClose, true);
  assert.deepEqual(zero.leaderboard.map(({ rank }) => rank), [1, 1, 1, 1, 1]);
  assert.deepEqual(zero.awards.map(({ kind }) => kind), ["host"]);
});
