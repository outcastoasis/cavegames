const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateEveningStats,
  calculateRecordedEveningStats,
  buildUserStatsForEvenings,
} = require("../utils/stats");
const { rankByPoints, averagePlacement } = require("../utils/ranking");
const { eveningLedger } = require("../services/yearResultService");

const users = [1, 2, 3, 4, 5].map((n) => `64b00000000000000000000${n}`);
function evening(points, overrides = {}) {
  return {
    _id: "64b000000000000000000010", spieljahr: 2026,
    date: new Date("2026-09-01T17:30:00Z"), status: "abgeschlossen",
    participantIds: users.slice(0, points.length), spielleiterId: users[0],
    games: [{ gameId: "64b000000000000000000020", scores: points.map((points, index) => ({ userId: users[index], points })) }],
    ...overrides,
  };
}

for (const [points, places] of [
  [[40, 30, 20, 10], [1, 2, 3, 4]],
  [[40, 40, 20, 10], [1, 1, 3, 4]],
  [[40, 30, 30, 10], [1, 2, 2, 4]],
  [[40, 40, 40, 10, 10], [1, 1, 1, 4, 4]],
  [[0, 0, 0, 0], [1, 1, 1, 1]],
]) {
  test(`all placements are retained for ${points.join(", ")}`, () => {
    const input = evening(points);
    const before = JSON.stringify(input);
    const result = calculateEveningStats(input);
    assert.deepEqual(result.placements.map((entry) => entry.place), places);
    assert.equal(result.winnerIds.length, places.filter((place) => place === 1).length);
    assert.equal(JSON.stringify(input), before);
  });
}

test("rank order is stable while wins and attendance never break a points tie", () => {
  const entries = [
    { userId: users[1], totalPoints: 50, totalWins: 100 },
    { userId: users[0], totalPoints: 50, totalWins: 0 },
    { userId: users[2], totalPoints: 40, totalWins: 200 },
  ];
  const ranked = rankByPoints(entries, "totalPoints");
  assert.deepEqual(ranked.map((entry) => entry.rank), [1, 1, 3]);
  assert.deepEqual(ranked.map((entry) => entry.userId), users.slice(0, 3));
  assert.equal(entries[0].rank, undefined);
});

test("existing top-three caches are ignored when original game scores exist", () => {
  const first = evening([40, 30, 20, 10], {
    playerPoints: users.slice(0, 4).map((userId) => ({ userId, points: 999 })),
    placements: users.slice(0, 3).map((userId) => ({ userId, place: 1 })),
    winnerIds: [users[3]],
  });
  const second = evening([10, 40, 30, 20], {
    _id: "64b000000000000000000011", date: new Date("2026-10-01T17:30:00Z"),
  });
  const before = JSON.stringify([first, second]);
  const stats = buildUserStatsForEvenings([first, second], { year: 2026 });
  const firstUser = stats.find((stat) => String(stat.userId) === users[0]);
  assert.equal(firstUser.averagePlacement, 2.5);
  assert.deepEqual(firstUser.placementTrend.map((entry) => entry.place), [1, 4]);
  assert.equal(firstUser.totalPoints, 50);
  assert.equal(firstUser.totalWins, 1);
  assert.equal(firstUser.otherPlaces, 1);
  assert.equal(JSON.stringify([first, second]), before);
});

test("legacy evening totals without game records remain available with full rankings", () => {
  const legacy = evening([], {
    games: undefined, participantIds: users.slice(0, 4), gamesPlayedCount: 2,
    playerPoints: users.slice(0, 4).map((userId, index) => ({ userId, points: 30 - index * 10 })),
    placements: users.slice(0, 3).map((userId, index) => ({ userId, place: index + 1 })),
  });
  const before = JSON.stringify(legacy);
  const result = calculateRecordedEveningStats(legacy);
  assert.equal(result.placements[3].place, 4);
  assert.equal(result.gamesPlayedCount, 2);
  const stats = buildUserStatsForEvenings([legacy], { year: 2026 });
  assert.equal(stats.find((stat) => String(stat.userId) === users[3]).averagePlacement, 4);
  assert.equal(JSON.stringify(legacy), before);
});

test("overall placement is weighted by actual evenings and retains decimals", () => {
  const stats = [
    { averagePlacement: 1, placementTrend: [{ place: 1 }] },
    { averagePlacement: 3, placementTrend: Array.from({ length: 9 }, () => ({ place: 3 })) },
  ];
  assert.equal(averagePlacement(stats), 2.8);
  assert.equal(averagePlacement([{ placementTrend: [{ place: null }] }]), null);
  assert.equal(averagePlacement([]), null);
});

test("separate evenings sharing a timestamp do not merge attendance", () => {
  const first = evening([20, 10]);
  const second = evening([30], {
    _id: "64b000000000000000000011", participantIds: [users[1]],
    games: [{ gameId: "64b000000000000000000020", scores: [{ userId: users[1], points: 30 }] }],
  });
  const firstUser = buildUserStatsForEvenings([first, second], { year: 2026 })
    .find((stat) => String(stat.userId) === users[0]);
  assert.equal(firstUser.longestAttendanceStreak, 1);
  assert.equal(firstUser.longestAbsenceStreak, 1);
});

test("empty years and evenings produce no invented winners", () => {
  assert.deepEqual(calculateEveningStats(evening([])).winnerIds, []);
  assert.deepEqual(buildUserStatsForEvenings([], { year: 2026 }), []);
});

test("an open score remains unknown while an explicit zero counts for attendance and rank", () => {
  const partial = evening([0, 4, 0]);
  partial.games[0].scores[0].awaitingPoints = true;
  const pending = evening([0], { _id: "64b000000000000000000011" });
  pending.games[0].scores[0].awaitingPoints = true;
  const previous = evening([8, 0, 0], { _id: "64b000000000000000000012", date: new Date("2026-08-01") });
  const result = calculateEveningStats(partial);
  assert.deepEqual(result.placements, [{ userId: users[1], place: 1 }, { userId: users[2], place: 2 }]);
  const stats = buildUserStatsForEvenings([partial, pending, previous], { year: 2026 });
  const first = stats.find(({ userId }) => String(userId) === users[0]);
  assert.equal(first.eveningsAttended, 2);
  assert.equal(first.eveningsScored, 1);
  assert.equal(first.totalPossibleEvenings, 2);
  assert.equal(first.avgPoints, 8);
  assert.equal(first.worstEveningPoints, 8);
  assert.equal(first.winRate, 100);
  assert.equal(first.otherPlaces, 0);
  assert.deepEqual(first.scoreTrend.map(({ points }) => points), [8, null]);
  const zero = stats.find(({ userId }) => String(userId) === users[2]);
  assert.equal(zero.totalPoints, 0);
  assert.equal(zero.eveningsScored, 2);
  assert.equal(zero.secondPlaces, 2);
});

test("historical scores retain decimals and cannot be doubled or attributed to a non-participant", () => {
  const historical = evening([1.5, 0]);
  historical.games[0].scores.push({ userId: users[0], points: 1.5 }, { userId: users[2], points: 40 });
  assert.equal(calculateRecordedEveningStats(historical).totalPoints, 1.5);
  const noRoster = evening([1.5, 0], { participantIds: [] });
  assert.equal(calculateRecordedEveningStats(noRoster).participantCount, 2);
  assert.equal(calculateRecordedEveningStats(noRoster).totalPoints, 1.5);
  const summary = evening([], { games: [], participantIds: users.slice(0, 2), playerPoints: [
    { userId: users[0], points: 1.5 }, { userId: users[0], points: 2.5 },
    { userId: users[1], points: 0 }, { userId: users[2], points: 10 },
  ] });
  assert.deepEqual(calculateRecordedEveningStats(summary).placements, [{ userId: users[1], place: 1 }]);
});

test("overall placement uses available historical summaries with the correct weight", () => {
  assert.equal(averagePlacement([
    { averagePlacement: 3, firstPlaces: 1, otherPlaces: 2, placementTrend: [{ place: 1 }] },
    { averagePlacement: 2, eveningsAttended: 2 },
    { averagePlacement: null, eveningsAttended: 5 },
  ]), 2.6);
});

test("a points ledger matches by evening, or by an unambiguous legacy date", () => {
  const first = "64b000000000000000000010";
  const second = "64b000000000000000000011";
  const day = "2026-08-21T18:00:00.000Z";
  const otherDay = "2026-09-01T18:00:00.000Z";
  const legacy = "2026-10-01T18:00:00.000Z";
  const results = eveningLedger({
    scoreTrend: [{ date: day, eveningId: first, points: 0 }, { date: day, eveningId: second, points: 6 },
      { date: otherDay, points: null }, { date: legacy, points: 1.5 }],
    placementTrend: [{ date: otherDay, place: null }, { date: day, eveningId: second, place: 2 },
      { date: legacy, place: 4 }, { date: day, place: 1 }],
  });
  assert.deepEqual(results.map(({ points, place }) => [points, place]), [[1.5, 4], [null, null], [6, 2], [0, null]]);
});
