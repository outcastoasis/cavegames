const test = require("node:test");
const assert = require("node:assert/strict");
const { historyFixture, ids, clone } = require("./helpers/historyFixture");
const futurePollDates = require("./helpers/futurePollDates");

const references = [
  ["Evening", "organizerId", (id) => ({ organizerId: id })],
  ["Evening", "spielleiterId", (id) => ({ spielleiterId: id })],
  ["Evening", "participantIds", (id) => ({ participantIds: [id] })],
  ["Evening", "games.scores.userId", (id) => ({ games: [{ scores: [{ userId: id, points: 10 }] }] })],
  ["Evening", "winnerIds", (id) => ({ winnerIds: [id] })],
  ["Evening", "placements.userId", (id) => ({ placements: [{ userId: id, place: 1 }] })],
  ["Evening", "playerPoints.userId", (id) => ({ playerPoints: [{ userId: id, points: 10 }] })],
  ["Poll", "createdBy", (id) => ({ createdBy: id })],
  ["Poll", "options.votes", (id) => ({ options: [{ date: "2026-01-01", votes: [id] }] })],
  ["Poll", "responses.userId", (id) => ({ responses: [{ userId: id, status: "unavailable" }] })],
  ["UserStat", "userId", (id) => ({ userId: id })],
  ["Game", "createdBy", (id) => ({ name: "Previously created game", createdBy: id })],
];
for (const [model, path, make] of references) {
  for (const isTestData of [false, true]) {
    test(`deletion protects ${isTestData ? "test" : "live"} ${model}.${path}`, async (t) => {
      const f = await historyFixture(t);
      f.db[model].push({ ...make(ids.unused), isTestData });
      f.db.User.find((u) => u._id === ids.unused).profileImagePublicId = "keep-avatar";
      const before = clone(f.db);
      const result = await f.request("DELETE", `/users/${ids.unused}`);
      assert.equal(result.status, 409);
      assert.equal(result.data.code, "USER_IN_USE");
      assert.deepEqual(f.db, before);
      assert.deepEqual(f.assets, []);
    });
  }
}
for (const field of ["games", "gameCount"]) {
  for (const isTestData of [false, true]) {
    test(`game deletion protects ${isTestData ? "test" : "live"} ${field} including old cached counts`, async (t) => {
      const f = await historyFixture(t);
      f.db.Evening.push({ [field]: [{ gameId: ids.game, count: 2 }], isTestData });
      f.db.Game.find((g) => g._id === ids.game).imagePublicId = "keep-game-image";
      const before = clone(f.db);
      const result = await f.request("DELETE", `/games/${ids.game}`);
      assert.equal(result.status, 409);
      assert.equal(result.data.code, "GAME_IN_USE");
      assert.deepEqual(f.db, before);
      assert.deepEqual(f.assets, []);
    });
  }
}

test("unused user deletion removes operational data atomically and cleans asset after commit", async (t) => {
  const f = await historyFixture(t);
  f.db.User.find((u) => u._id === ids.unused).profileImagePublicId = "remove-avatar";
  for (const model of ["AuthSession", "PushSubscription", "NotificationPreference", "NotificationDelivery"]) {
    f.db[model] = [{ userId: ids.unused }, { userId: ids.player }];
  }
  assert.equal((await f.request("DELETE", `/users/${ids.unused}`)).status, 200);
  assert.equal(f.db.User.some((u) => u._id === ids.unused), false);
  for (const model of ["AuthSession", "PushSubscription", "NotificationPreference", "NotificationDelivery"]) {
    assert.deepEqual(f.db[model], [{ userId: ids.player }]);
  }
  assert.ok(f.writes.every((write) => write.transaction));
  assert.deepEqual(f.assets, ["remove-avatar"]);
});

test("cleanup failure rolls back user deletion and never deletes the avatar", async (t) => {
  const f = await historyFixture(t);
  f.failure = "AuthSession.deleteMany";
  f.db.User.find((u) => u._id === ids.unused).profileImagePublicId = "keep-avatar";
  const before = clone(f.db);
  assert.equal((await f.request("DELETE", `/users/${ids.unused}`)).status, 500);
  assert.deepEqual(f.db, before);
  assert.deepEqual(f.assets, []);
});

for (const resource of ["users", "games"]) {
  test(`${resource}: unused record deletes successfully even if outside asset cleanup fails`, async (t) => {
    const f = await historyFixture(t);
    const id = resource === "users" ? ids.unused : ids.game;
    if (resource === "users") f.db.User.find((u) => u._id === id).profileImagePublicId = "asset";
    else f.db.Game.find((g) => g._id === id).imagePublicId = "asset";
    f.assetFailure = true;
    const result = await f.request("DELETE", `/${resource}/${id}`);
    assert.equal(result.status, 200);
    assert.ok(result.data.warning);
    assert.equal(f.db[resource === "users" ? "User" : "Game"].some((doc) => doc._id === id), false);
  });
}

test("deactivation preserves history and names, revokes access and allows restoration with same ID", async (t) => {
  const f = await historyFixture(t);
  f.evening({ spielleiterId: ids.player });
  f.db.AuthSession.push({ userId: ids.player });
  f.db.PushSubscription.push({ userId: ids.player });
  const history = clone(f.db.Evening);
  const leaderboard = await f.request("GET", "/stats/leaderboard?year=2026");
  assert.equal(leaderboard.status, 200);
  assert.equal((await f.request("PATCH", `/users/${ids.player}`, { active: false })).status, 200);
  assert.deepEqual(f.db.Evening, history);
  assert.deepEqual(f.db.AuthSession, []);
  assert.deepEqual(f.db.PushSubscription, []);
  assert.equal(f.db.User.find((u) => u._id === ids.player).tokenVersion, 1);
  assert.deepEqual(await f.request("GET", "/stats/leaderboard?year=2026"), leaderboard);
  assert.equal((await f.request("GET", "/games", undefined, { actor: "player" })).status, 401);
  // The editor sends the unchanged (now inactive) leader along with date/location.
  assert.equal((await f.request("PATCH", `/evenings/${ids.evening}`, {
    spielleiterId: ids.player, date: "2026-01-10T18:30:00Z", location: "Korrigierter Ort",
  })).status, 200);
  assert.equal((await f.request("PATCH", `/users/${ids.player}`, { active: true })).status, 200);
  assert.equal((await f.request("GET", "/games", undefined, { actor: "player" })).status, 401);
  assert.equal((await f.request("GET", "/games", undefined, { actor: "player", version: 1 })).status, 200);
  assert.equal((await f.request("DELETE", `/users/${ids.player}`)).status, 409);
});

for (const status of ["offen", "fixiert"]) {
  for (const isTestData of [false, true]) {
    test(`deactivation prevents stranding a leader of ${status} ${isTestData ? "test" : "live"} evening`, async (t) => {
      const f = await historyFixture(t);
      f.evening({ status, isTestData, spielleiterId: ids.player });
      const before = clone(f.db);
      const result = await f.request("PATCH", `/users/${ids.player}`, { active: false });
      assert.equal(result.status, 409);
      assert.equal(result.data.code, "USER_HAS_PENDING_EVENINGS");
      assert.deepEqual(f.db, before);
    });
  }
}

test("a pending participant can be deactivated without removing participation or results", async (t) => {
  const f = await historyFixture(t);
  f.evening({ status: "fixiert" });
  const before = clone(f.db.Evening);
  assert.equal((await f.request("PATCH", `/users/${ids.player}`, { active: false })).status, 200);
  assert.deepEqual(f.db.Evening, before);
});

test("archive hides a legacy game from new selections, preserves historical views and permits score corrections", async (t) => {
  const f = await historyFixture(t);
  f.evening();
  const before = clone(f.db.Evening);
  const games = await f.request("GET", `/evenings/${ids.evening}/games`);
  const statistics = await f.request("GET", "/stats/games?year=2026");
  assert.equal(games.status, 200);
  assert.equal(games.data[0].gameId.name, "Live game");
  assert.equal((await f.request("GET", "/games")).data.some((g) => g._id === ids.game), true);
  assert.equal((await f.request("PATCH", `/games/${ids.game}`, { archived: true })).status, 200);
  assert.deepEqual(f.db.Evening, before);
  assert.equal((await f.request("GET", "/games")).data.some((g) => g._id === ids.game), false);
  const archivedHistory = await f.request("GET", `/evenings/${ids.evening}/games`);
  assert.equal(archivedHistory.status, 200);
  assert.equal(archivedHistory.data[0].gameId.name, games.data[0].gameId.name);
  assert.deepEqual(archivedHistory.data[0].scores, games.data[0].scores);
  assert.deepEqual(await f.request("GET", "/stats/games?year=2026"), statistics);
  const adminCatalog = await f.request("GET", "/games?includeArchived=true");
  assert.equal(adminCatalog.data.find((g) => g._id === ids.game).canDelete, false);
  assert.equal((await f.request("GET", "/games?includeArchived=true", undefined, { actor: "player" })).status, 403);
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.game, requestId: "history-save-0001" })).status, 400);
  const correction = await f.request("PATCH", `/evenings/${ids.evening}/games/${ids.entry}`, {
    scores: [{ userId: ids.admin, points: 8 }, { userId: ids.player, points: 11 }],
  });
  assert.equal(correction.status, 200);
  assert.equal(f.db.Evening[0].games[0].scores[1].points, 11);
  assert.equal((await f.request("POST", "/games", { name: "Live game" })).data.code, "GAME_ARCHIVED");
  assert.equal((await f.request("PATCH", `/games/${ids.game}`, { archived: false })).status, 200);
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.game, requestId: "history-save-0001" })).status, 201);
  assert.equal(f.db.Evening[0].games.length, 2);
});

test("scoped administration, self protection, archive validation and field whitelist", async (t) => {
  const f = await historyFixture(t);
  for (const [method, path, body, options, expected] of [
    ["DELETE", `/users/${ids.admin}`, undefined, {}, 400],
    ["DELETE", `/users/${ids.admin.toUpperCase()}`, undefined, {}, 400],
    ["PATCH", `/users/${ids.admin}`, { active: false }, {}, 400],
    ["PATCH", `/users/${ids.admin.toUpperCase()}`, { active: false }, {}, 400],
    ["DELETE", `/users/${ids.unused}`, undefined, { actor: "player" }, 403],
    ["PATCH", `/games/${ids.game}`, { archived: true }, { actor: "player" }, 403],
    ["DELETE", `/games/${ids.game}`, undefined, { actor: "player" }, 403],
    ["DELETE", `/games/${ids.game}`, undefined, { testMode: true }, 404],
    ["PATCH", `/games/${ids.game}`, { archived: true }, { testMode: true }, 404],
    ["DELETE", `/users/${ids.unused}`, undefined, { testMode: true }, 404],
    ["DELETE", `/games/${ids.testGame}`, undefined, {}, 404],
    ["DELETE", "/users/invalid", undefined, {}, 400],
    ["DELETE", "/games/invalid", undefined, {}, 400],
    ["PATCH", `/games/${ids.game}`, { archived: "true" }, {}, 400],
    ["PATCH", `/games/${ids.game}`, { name: " " }, {}, 400],
  ]) {
    const before = clone(f.db);
    const result = await f.request(method, path, body, options);
    assert.equal(result.status, expected, `${method} ${path}: ${JSON.stringify(result.data)}`);
    assert.deepEqual(f.db, before);
  }
  assert.equal((await f.request("PATCH", `/games/${ids.game}`, { archived: true, isTestData: true, createdBy: ids.unused })).status, 400);
  const game = f.db.Game.find((g) => g._id === ids.game);
  assert.equal(game.isTestData, false);
  assert.equal(game.createdBy, ids.admin);
});

for (const unavailable of ["archived", "deleted", "wrong scope"]) {
  test(`a stale catalog cannot add a game that is ${unavailable}`, async (t) => {
    const f = await historyFixture(t);
    f.evening({ status: "fixiert", games: [] });
    f.beforeTransaction = () => {
      if (unavailable === "deleted") f.db.Game = f.db.Game.filter((g) => g._id !== ids.game);
      else f.db.Game.find((g) => g._id === ids.game)[unavailable === "archived" ? "archived" : "isTestData"] = true;
    };
    const before = clone(f.db.Evening);
    assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.game, requestId: "history-save-0001" })).status, 400);
    assert.deepEqual(f.db.Evening, before);
  });
}

test("test data reset keeps legacy live references and their game creator", async (t) => {
  const f = await historyFixture(t);
  f.evening({ games: [{ gameId: ids.testGame, scores: [] }], participantIds: [ids.admin] });
  f.evening({ _id: "64b000000000000000000099", isTestData: true });
  const live = clone(f.db.Evening[0]);
  const result = await f.request("DELETE", "/test-mode/all");
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.retained, { users: 1, games: 1 });
  assert.deepEqual(f.db.Evening, [live]);
  assert.equal(f.db.Game.some((g) => g._id === ids.testGame), true);
  assert.equal(f.db.User.some((u) => u._id === ids.testUser), true);
  assert.equal(f.db.Game.some((g) => g._id === ids.game), true);
  assert.ok(f.writes.every((w) => w.transaction));
});

test("test data reset removes unreferenced candidates and rolls back on partial failure", async (t) => {
  const f = await historyFixture(t);
  f.evening({ isTestData: true });
  const before = clone(f.db);
  f.failure = "Game.deleteMany";
  assert.equal((await f.request("DELETE", "/test-mode/all")).status, 500);
  assert.deepEqual(f.db, before);
  f.failure = null;
  const result = await f.request("DELETE", "/test-mode/all");
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.retained, { users: 0, games: 0 });
  assert.equal(f.db.User.some((u) => u.isTestData), false);
  assert.equal(f.db.Game.some((g) => g.isTestData), false);
});

test("existing missing references keep IDs, points and placeholders in historical responses without database repairs", async (t) => {
  const f = await historyFixture(t);
  f.db.Year.find((year) => year.year === 2026 && !year.isTestData).status = "closed";
  f.evening({ spielleiterId: ids.player, status: "gesperrt" });
  f.db.User = f.db.User.filter((u) => u._id !== ids.player);
  f.db.Game = f.db.Game.filter((g) => g._id !== ids.game);
  const before = clone(f.db);
  const detail = await f.request("GET", `/evenings/${ids.evening}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.participantRefs.length, 2);
  assert.equal(detail.data.spielleiterRef._id, ids.player);
  assert.equal(detail.data.spielleiterRef.displayName, "Gelöschter Spieler");
  assert.equal(detail.data.games[0].gameId._id, ids.game);
  assert.equal(detail.data.games[0].gameId.name, "Gelöschtes Spiel");
  assert.equal(detail.data.games[0].scores[1].userId, ids.player, JSON.stringify(detail.data.games[0].scores));
  assert.equal(detail.data.games[0].scores[1].userName, "Gelöschter Spieler");
  assert.equal(detail.data.games[0].scores[1].points, 10);
  assert.equal(detail.data.totalPoints, 15);
  assert.equal(detail.data.placements[0].userId, ids.player);
  for (const path of ["/evenings", "/evenings/archived"]) {
    const list = await f.request("GET", path);
    assert.equal(list.status, 200);
    assert.equal(list.data[0].totalPoints, 15);
    assert.equal(list.data[0].participantRefs.length, 2);
  }
  const year = await f.request("GET", "/years/2026");
  assert.equal(year.status, 200);
  assert.equal(year.data.evenings[0].participantRefs.length, 2);
  const leaderboard = await f.request("GET", "/stats/leaderboard?year=2026");
  assert.equal(leaderboard.status, 200);
  assert.equal(leaderboard.data[0].name, "Gelöschter Spieler");
  assert.equal(leaderboard.data[0].totalPoints, 10);
  const games = await f.request("GET", "/stats/games?year=2026");
  assert.equal(games.status, 200);
  assert.equal(games.data[0].name, "Gelöschtes Spiel");
  assert.equal(games.data[0].timesPlayed, 1);
  assert.deepEqual(f.db, before);
  assert.deepEqual(f.writes, []);
});

test("admin metadata distinguishes unused accounts, historical references and pending leadership", async (t) => {
  const f = await historyFixture(t);
  f.evening({ status: "fixiert", spielleiterId: ids.player });
  const result = await f.request("GET", "/users");
  assert.equal(result.status, 200);
  assert.equal(result.data.find((u) => u._id === ids.unused).canDelete, true);
  const player = result.data.find((u) => u._id === ids.player);
  assert.equal(player.canDelete, false);
  assert.equal(player.pendingLeaderAssignments, 1);
  assert.deepEqual(player.referenceTypes, ["Abende"]);
});

for (const createFirst of [true, false]) {
  test(`new leader assignment and deletion are safe with ${createFirst ? "assignment" : "deletion"} committed first`, async (t) => {
    const f = await historyFixture(t);
    const create = () => f.request("POST", "/evenings", { spieljahr: 2026, spielleiterId: ids.unused });
    const remove = () => f.request("DELETE", `/users/${ids.unused}`);
    const first = await (createFirst ? create() : remove());
    assert.equal(first.status, createFirst ? 201 : 200);
    const second = await (createFirst ? remove() : create());
    assert.equal(second.status, createFirst ? 409 : 400);
    assert.equal(f.db.Evening.length, createFirst ? 1 : 0);
    assert.ok(f.writes.every((w) => w.transaction));
  });
}

for (const action of ["participant", "leader", "createEvening", "vote", "createPoll", "createGame"]) {
  test(`${action} rechecks a user deactivated after authentication/prechecks and rolls back reference writes`, async (t) => {
    const f = await historyFixture(t);
    const actorActions = ["vote", "createPoll", "createGame"];
    const targetId = actorActions.includes(action) ? ids.admin : ids.unused;
    if (!["createEvening", "createGame"].includes(action)) {
      f.evening({ status: "offen", date: null, games: [], participantIds: [ids.admin] });
    }
    const [date, secondDate] = futurePollDates();
    if (action === "vote") {
      f.db.Evening[0].pollId = ids.poll;
      f.db.Poll.push({ _id: ids.poll, eveningId: ids.evening, createdBy: ids.admin,
        options: [{ date, votes: [] }], isTestData: false, __v: 0 });
    }
    const [method, path, body] = {
      participant: ["POST", `/evenings/${ids.evening}/participants`, { userId: ids.unused }],
      leader: ["PATCH", `/evenings/${ids.evening}`, { spielleiterId: ids.unused }],
      createEvening: ["POST", "/evenings", { spieljahr: 2026, spielleiterId: ids.unused }],
      vote: ["PATCH", `/polls/${ids.poll}/vote`, { optionDates: [date] }],
      createPoll: ["POST", "/polls", { eveningId: ids.evening, options: [{ date }, { date: secondDate }] }],
      createGame: ["POST", "/games", { name: "New game" }],
    }[action];
    f.beforeTransaction = () => { f.db.User.find((u) => u._id === targetId).active = false; };
    const before = clone(f.db);
    before.User.find((u) => u._id === targetId).active = false;
    const result = await f.request(method, path, body);
    assert.equal(result.status, 400, JSON.stringify(result.data));
    assert.deepEqual(f.db, before);
    assert.deepEqual(f.notifications, []);
  });
}

test("new reference writers use a transactional write fence and keep normal app flows working", async (t) => {
  const f = await historyFixture(t);
  f.evening({ status: "offen", date: null, games: [], participantIds: [ids.admin] });
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/participants`, { userId: ids.unused })).status, 200);
  assert.equal((await f.request("PATCH", `/evenings/${ids.evening}`, { spielleiterId: ids.unused })).status, 200);
  assert.equal((await f.request("POST", "/games", { name: "New game" })).status, 201);
  const [date, secondDate] = futurePollDates();
  const poll = await f.request("POST", "/polls", { eveningId: ids.evening, options: [{ date }, { date: secondDate }] });
  assert.equal(poll.status, 201);
  assert.equal((await f.request("PATCH", `/polls/${poll.data._id}/vote`, { optionDates: [date] }, { actor: "player" })).status, 200);
  assert.equal((await f.request("DELETE", `/users/${ids.player}`)).status, 409);
  assert.equal((await f.request("PATCH", `/polls/${poll.data._id}/finalize`, { finalizedDate: date })).status, 200);
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.game, requestId: "history-save-0001" })).status, 201);
  assert.ok(f.db.User.find((u) => u._id === ids.unused).__v >= 2);
  assert.ok(f.db.User.find((u) => u._id === ids.player).__v >= 1);
  assert.ok(f.db.Game.find((g) => g._id === ids.game).__v >= 1);
  assert.ok(f.writes.every((w) => w.transaction));
});

test("a failed evening save rolls back the reference write fence", async (t) => {
  const f = await historyFixture(t);
  f.evening({ status: "fixiert", games: [] });
  f.failure = "Evening.save";
  const before = clone(f.db);
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.game, requestId: "history-save-0001" })).status, 500);
  assert.deepEqual(f.db, before);
});

test("test evenings may use real available games but live evenings cannot use test games or users", async (t) => {
  const f = await historyFixture(t);
  f.evening({ status: "fixiert", isTestData: true, games: [], participantIds: [ids.admin, ids.testUser] });
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.game, requestId: "history-save-0001" }, { testMode: true })).status, 201);
  assert.equal((await f.request("DELETE", `/games/${ids.game}`)).status, 409);
  f.db.Evening = [];
  f.evening({ status: "fixiert", games: [] });
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/games`, { gameId: ids.testGame, requestId: "history-save-0001" })).status, 400);
  assert.equal((await f.request("POST", `/evenings/${ids.evening}/participants`, { userId: ids.testUser })).status, 400);
});

test("missing references preserve the correct IDs and score order across multiple nested game arrays", async (t) => {
  const f = await historyFixture(t);
  f.evening({
    games: [
      { gameId: ids.game, scores: [{ userId: ids.player, points: 11 }, { userId: ids.admin, points: 5 }] },
      { gameId: ids.testGame, scores: [{ userId: ids.admin, points: 7 }, { userId: ids.player, points: 13 }] },
      { gameId: ids.game, scores: [{ userId: ids.player, points: 17 }, { userId: ids.admin, points: 19 }] },
    ],
  });
  f.db.User = f.db.User.filter((u) => u._id !== ids.player);
  f.db.Game = [];
  const before = clone(f.db);
  const result = await f.request("GET", `/evenings/${ids.evening}`);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.games.map((g) => g.gameId._id), [ids.game, ids.testGame, ids.game]);
  assert.deepEqual(result.data.games.map((g) => g.scores.map((s) => s.userId)), [
    [ids.player, ids.admin], [ids.admin, ids.player], [ids.player, ids.admin],
  ]);
  assert.equal(result.data.totalPoints, 72);
  assert.deepEqual(f.db, before);
});
