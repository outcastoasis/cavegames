const test = require("node:test");
const assert = require("node:assert/strict");
const { readOnlyStatisticsFixture, ids, makeEvening } = require("./helpers/readOnlyStatisticsFixture");

for (const cached of [true, false]) {
  test(`an active year returns corrected existing results with ${cached ? "stale" : "missing"} caches and no writes`, async (t) => {
    const f = await readOnlyStatisticsFixture(t, { cached });
    const before = JSON.stringify(f.db);
    const annual = await f.request(`/stats/user/${ids[0]}?year=2026`);
    assert.equal(annual.status, 200);
    assert.equal(annual.data.totalPoints, 50);
    assert.equal(annual.data.eveningsAttended, 2);
    assert.equal(annual.data.averagePlacement, 2.5);
    assert.deepEqual(annual.data.placementTrend.map((entry) => entry.place), [1, 4]);
    assert.equal(annual.data.isFinal, false);
    assert.equal(annual.data.yearStatus, "active");
    const board = await f.request("/stats/leaderboard?year=2026");
    assert.equal(board.status, 200);
    assert.deepEqual(board.data, []);
    assert.equal(annual.data.annualRank, undefined);
    const totals = await f.request("/stats/evenings?year=2026");
    assert.equal(totals.status, 200);
    assert.equal(totals.data.totalEvenings, 2);
    assert.equal(totals.data.avgPoints, 100);
    assert.equal(totals.data.isFinal, false);
    const multi = await f.request(`/stats/user/${ids[0]}/all`);
    assert.equal(multi.status, 200);
    assert.equal(multi.data.global.avgPlacement, 2.5);
    const games = await f.request("/stats/games?year=2026");
    assert.equal(games.status, 200);
    assert.equal(games.data[0].timesPlayed, 2);
    assert.deepEqual(f.writes, []);
    assert.equal(JSON.stringify(f.db), before);
  });
}

for (const yearStatus of ["planned", "active", "closed"]) {
  test(`tied leaders are equal and final winners exist only in a ${yearStatus} year when closed`, async (t) => {
    const f = await readOnlyStatisticsFixture(t, { yearStatus });
    f.db.evenings[1] = makeEvening(2, [10, 20, 15, 5]);
    const before = JSON.stringify(f.db);
    const result = await f.request("/stats/leaderboard?year=2026");
    assert.equal(result.status, 200);
    if (yearStatus === "closed") {
      assert.deepEqual(result.data.map((entry) => entry.rank), [1, 1, 3, 4]);
      assert.deepEqual(result.data.filter((entry) => entry.isYearWinner).map((entry) => entry.userId), ids.slice(0, 2));
    } else assert.deepEqual(result.data, []);
    assert.equal(JSON.stringify(f.db), before);
    assert.deepEqual(f.writes, []);
  });
}

test("old persisted evening rankings are corrected in list, detail and archive responses without saves", async (t) => {
  const f = await readOnlyStatisticsFixture(t, { yearStatus: "closed" });
  f.db.evenings[0].status = "gesperrt";
  const before = JSON.stringify(f.db);
  const result = await f.request(`/evenings/${f.db.evenings[0]._id}`);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.placements.map((entry) => entry.place), [1, 2, 3, 4]);
  assert.deepEqual(result.data.winnerIds, [ids[0]]);
  for (const path of ["/evenings", "/evenings/archived"]) {
    const list = await f.request(path);
    assert.equal(list.status, 200);
    const evening = list.data.find((entry) => entry._id === f.db.evenings[0]._id);
    assert.equal(evening.placements.length, 4);
    assert.deepEqual(evening.winnerIds, [ids[0]]);
  }
  assert.equal(JSON.stringify(f.db), before);
  assert.deepEqual(f.writes, []);
});

test("overall averages weight a one-evening year and a nine-evening year correctly", async (t) => {
  const f = await readOnlyStatisticsFixture(t, { cached: false });
  f.db.evenings = [makeEvening(0, [40, 30, 20, 10], { spieljahr: 2025, status: "gesperrt" }),
    ...Array.from({ length: 9 }, (_, index) => makeEvening(index, [20, 40, 30, 10], { spieljahr: 2026 }))];
  const before = JSON.stringify(f.db);
  const result = await f.request(`/stats/user/${ids[0]}/all`);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.years, [2025, 2026]);
  assert.equal(result.data.global.avgPlacement, 2.8);
  assert.equal(JSON.stringify(f.db), before);
  assert.deepEqual(f.writes, []);
});

test("live and test statistics are kept separate without migrating either scope", async (t) => {
  const f = await readOnlyStatisticsFixture(t);
  f.db.evenings.push(makeEvening(5, [7, 6, 5, 4], { isTestData: true }));
  f.db.years.push({ year: 2026, status: "active", isTestData: true });
  const before = JSON.stringify(f.db);
  const live = await f.request(`/stats/user/${ids[0]}?year=2026`);
  const testData = await f.request(`/stats/user/${ids[0]}?year=2026`, { testMode: true });
  assert.equal(live.data.totalPoints, 50);
  assert.equal(testData.data.totalPoints, 7);
  assert.equal(testData.data.isTestData, true);
  assert.equal(JSON.stringify(f.db), before);
  assert.deepEqual(f.writes, []);
});

test("legacy evening totals without original games retain their points and recover lower placements", async (t) => {
  const f = await readOnlyStatisticsFixture(t);
  f.db.evenings = [makeEvening(1, [], {
    games: [], gamesPlayedCount: 3,
    playerPoints: ids.map((userId, index) => ({ userId, points: 40 - index * 10 })),
  })];
  const before = JSON.stringify(f.db);
  const result = await f.request(`/stats/user/${ids[3]}?year=2026`);
  assert.equal(result.status, 200);
  assert.equal(result.data.totalPoints, 10);
  assert.equal(result.data.averagePlacement, 4);
  assert.equal(JSON.stringify(f.db), before);
  assert.deepEqual(f.writes, []);
});

test("summary-only imported years remain available without being erased", async (t) => {
  const f = await readOnlyStatisticsFixture(t);
  f.db.evenings = [makeEvening(1, [100, 100, 100, 100], { status: "fixiert" })];
  f.db.stats[0].totalPoints = 123;
  const before = JSON.stringify(f.db);
  const result = await f.request(`/stats/user/${ids[0]}?year=2026`);
  assert.equal(result.status, 200);
  assert.equal(result.data.totalPoints, 123);
  assert.equal(JSON.stringify(f.db), before);
  assert.deepEqual(f.writes, []);
});

test("a stale generated cache is no substitute for the remaining recorded evenings", async (t) => {
  const f = await readOnlyStatisticsFixture(t);
  f.db.evenings = [];
  f.db.stats = [{ ...f.db.stats[0], eveningsScored: 2 }];
  const before = JSON.stringify(f.db);
  assert.deepEqual(await f.request(`/stats/user/${ids[0]}?year=2026`), { status: 200, data: null });
  assert.equal(JSON.stringify(f.db), before);
});

test("existing profiles without statistics return successful empty results without writes", async (t) => {
  const f = await readOnlyStatisticsFixture(t, { cached: false });
  f.db.evenings = [];
  const before = JSON.stringify(f.db);
  const board = await f.request("/stats/leaderboard?year=2026");
  assert.equal(board.status, 200);
  assert.deepEqual(board.data, []);
  for (const userId of ids.slice(0, 2)) {
    const annual = await f.request(`/stats/user/${userId}?year=2026`);
    assert.deepEqual(annual, { status: 200, data: null });
    const multi = await f.request(`/stats/user/${userId}/all`);
    assert.equal(multi.status, 200);
    assert.deepEqual(multi.data.years, []);
    assert.deepEqual(multi.data.byYear, {});
    assert.equal(multi.data.global.avgPlacement, null);
  }
  const unknown = "64b000000000000000000099";
  assert.equal((await f.request(`/stats/user/${unknown}?year=2026`)).status, 404);
  assert.equal((await f.request(`/stats/user/${unknown}/all`)).status, 404);
  assert.equal((await f.request(`/stats/user/${ids[0]}?year=2020`)).status, 404);
  const total = await f.request("/stats/evenings?year=2026");
  assert.equal(total.data.maxPoints, 0);
  assert.equal(total.data.mostParticipants, 0);
  assert.equal(JSON.stringify(f.db), before);
  assert.deepEqual(f.writes, []);
});

test("a missing user profile does not remove historical points or crash the leaderboard", async (t) => {
  const f = await readOnlyStatisticsFixture(t, { yearStatus: "closed" });
  f.db.users = f.db.users.filter((user) => user._id !== ids[1]);
  const result = await f.request("/stats/leaderboard?year=2026");
  assert.equal(result.status, 200);
  assert.equal(result.data[0].userId, ids[1]);
  assert.equal(result.data[0].name, "Gelöschter Spieler");
  assert.equal(result.data[0].totalPoints, 70);
  assert.deepEqual(f.writes, []);
});

test("statistics still require authentication", async (t) => {
  const f = await readOnlyStatisticsFixture(t);
  assert.equal((await f.request("/stats/leaderboard?year=2026", { authenticated: false })).status, 401);
  assert.deepEqual(f.writes, []);
});
