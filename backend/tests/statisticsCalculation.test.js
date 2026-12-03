const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateEveningStats,
  calculateRecordedEveningStats,
  buildUserStatsForEvenings,
} = require("../utils/stats");
const { rankByPoints, averagePlacement } = require("../utils/ranking");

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
