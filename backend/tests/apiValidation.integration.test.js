const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const format = require("../services/backupFormatService");
const Year = require("../models/Year");
const Game = require("../models/Game");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const User = require("../models/User");
const AuthSession = require("../models/AuthSession");

test("API input contracts preserve data through real routes and isolated MongoDB transactions", { timeout: 180_000 }, async (t) => {
  await integrationDatabase(t);
  t.mock.method(require("web-push"), "sendNotification", async () => { throw new Error("External push forbidden"); });
  const request = await routeServer(t);
  const s = await seed();
  await Year.create([{ year: 2026, status: "active" }, { year: 2026, status: "active", isTestData: true }]);
  const game = await Game.create({ name: "Existing game", createdBy: s.admin._id });
  const testGame = await Game.create({ name: "Test game", isTestData: true, createdBy: s.admin._id });
  const evening = await Evening.create({ spieljahr: 2026, status: "fixiert", date: "2026-12-10T18:00:00Z",
    spielleiterId: s.admin._id, participantIds: [s.admin._id, s.player._id], games: [{ gameId: game._id,
      scores: [{ userId: s.admin._id, points: 3 }, { userId: s.player._id, points: 4 }] }] });
  const eid = String(evening._id);
  const entry = String(evening.games[0]._id);
  const uid = String(s.admin._id);
  const pid = String(s.player._id);
  const call = (method, path, body, extras = {}) => request(path, { method, body, user: s.admin, ...extras });
  const snapshot = async () => format.EJSON.stringify(await Promise.all([...format.MODELS, AuthSession].map((Model) => Model.find({}).sort({ _id: 1 }).lean())));
  const reject = async (method, path, body, status = 400) => {
    const before = await snapshot();
    const result = await call(method, path, body);
    assert.equal(result.status, status, JSON.stringify(result.data));
    assert.equal(typeof result.data.error, "string");
    assert.equal(await snapshot(), before, "rejected request must preserve all collections and revisions");
    return result;
  };
  await t.test("malformed JSON and non-object bodies return JSON errors before any mutation", async () => {
    const before = await snapshot();
    for (const rawBody of ["{", "null", "42", "[]", '"text"']) {
      const result = await call("POST", "/years", undefined, { rawBody });
      assert.equal(result.status, 400);
      assert.equal(result.data.code, "INVALID_INPUT");
    }
    assert.equal(await snapshot(), before);
  });
  await t.test("unparsed text cannot bypass validation on destructive requests", async () => {
    const before = await snapshot();
    const result = await call("DELETE", `/evenings/${eid}`, undefined, { rawBody: "invalid", contentType: "text/plain" });
    assert.equal(result.status, 400);
    assert.equal(await snapshot(), before);
  });
  await t.test("invalid multipart metadata cleans its temporary file before any external upload", async (sub) => {
    const filesystem = require("fs/promises");
    const originalUnlink = filesystem.unlink;
    const removed = [];
    let cleanup;
    sub.mock.method(filesystem, "unlink", (path) => { removed.push(path); cleanup = originalUnlink(path); return cleanup; });
    const before = await snapshot();
    const body = new FormData();
    body.append("file", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=", "base64")], { type: "image/png" }), "test.png");
    body.append("forbiddenField", "must not upload");
    const result = await call("PATCH", `/users/${uid}/avatar`, body);
    assert.equal(result.status, 400);
    await new Promise(setImmediate);
    assert.equal(removed.length, 1);
    await cleanup;
    await assert.rejects(filesystem.access(removed[0]), { code: "ENOENT" });
    assert.equal(await snapshot(), before);
  });
  for (const resource of ["users", "games", "evenings", "polls"]) {
    await t.test(`malformed ${resource} IDs return 400; missing resources return 404`, async () => {
      await reject("GET", `/${resource}/bad-id`);
      await reject("GET", `/${resource}/${new mongoose.Types.ObjectId()}`, undefined, 404);
    });
  }
  for (const value of [true, null, "12", {}, [], [12], -1, 0.5, 1_000_001, 1e100]) {
    await t.test(`invalid score ${JSON.stringify(value)} cannot change notes, results or revisions`, async () => {
      await reject("PATCH", `/evenings/${eid}/games/${entry}`, {
        scores: [{ userId: uid, points: value }, { userId: pid, points: 5 }], notes: "must not persist",
      });
    });
  }
  await t.test("empty and omitted fields stay pending; both explicit numeric limits are accepted", async () => {
    for (const scores of [[{ userId: uid, points: "" }, { userId: pid }], [{ userId: uid, points: 0 }, { userId: pid, points: 1_000_000 }]]) {
      assert.equal((await call("PATCH", `/evenings/${eid}/games/${entry}`, { scores })).status, 200);
      const stored = (await Evening.findById(eid)).games[0].scores;
      const pending = scores[1].points === undefined;
      assert.deepEqual(stored.map((score) => score.points), pending ? [0, 0] : [0, 1_000_000]);
      assert.ok(stored.every((score) => Boolean(score.awaitingPoints) === pending));
    }
  });
  const normalScores = () => [{ userId: uid, points: 1 }, { userId: pid, points: 2 }];
  const cases = [
    ["PATCH", `/games/${game._id}`, { name: "Valid change", isTestData: true }],
    ["PATCH", `/users/${pid}`, { displayName: "Valid change", passwordHash: "forbidden" }],
    ["PATCH", `/evenings/${eid}`, { location: "Valid change", participantIds: [uid] }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { scores: [{ userId: uid, points: 2, extra: 1 }, { userId: pid, points: 3 }] }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { scores: [{ userId: { _id: uid }, points: 2 }, { userId: pid, points: 3 }] }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { scores: [normalScores()[0], normalScores()[0]] }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { scores: [normalScores()[0]] }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { scores: normalScores(), expectedVersion: "1" }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { expectedVersion: 1 }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { notes: {} }],
    ["PATCH", `/evenings/${eid}/games/${entry}`, { notes: "n".repeat(5001) }],
    ["POST", `/evenings/${eid}/games`, { requestId: "validation-new-game-1", newGame: { name: "New", createdBy: uid } }],
    ["POST", `/evenings/${eid}/games`, { requestId: "validation-new-game-1", newGame: { name: "n".repeat(121) } }],
    ["POST", "/games", { name: 42 }],
    ["POST", "/games", { name: "Valid", category: true }],
    ["POST", "/games", { name: "Valid", category: "c".repeat(81) }],
    ["POST", "/games", { name: "Valid", description: "d".repeat(5001) }],
    ["POST", "/games", { name: "Valid", imageUrl: "javascript:alert(1)" }],
    ["PATCH", `/games/${game._id}`, { name: null }],
    ["PATCH", `/games/${game._id}`, { archived: "true" }],
    ["PATCH", `/games/${game._id}`, {}],
    ["PATCH", `/users/${pid}`, { active: "false" }],
    ["PATCH", `/users/${pid}`, { displayName: "x" }],
    ["PATCH", `/users/${pid}`, { password: true }],
    ["PATCH", `/users/${pid}`, { password: "short" }],
    ["PATCH", `/users/${pid}`, { password: "ä".repeat(37) }],
    ["POST", "/users", { username: { $ne: null }, displayName: "Valid", password: "secret12", role: "spieler" }],
    ["POST", "/users", { username: "   ", displayName: "Valid", password: "secret12", role: "spieler" }],
    ["POST", "/auth/login", { username: { $ne: null }, password: "secret12" }],
    ["POST", "/auth/login", { username: "admin", password: {} }],
    ["POST", "/years", { year: "2027" }],
    ["POST", "/years", { year: 2027.5 }],
    ["POST", "/years", { year: 2201 }],
    ["POST", "/evenings", { spieljahr: { $ne: null }, spielleiterId: uid }],
    ["POST", "/evenings", { spieljahr: 2026, spielleiterId: new mongoose.Types.ObjectId().toString() }],
    ["PATCH", `/evenings/${eid}`, { spieljahr: 2027 }],
    ["PATCH", `/evenings/${eid}`, { location: "l".repeat(121) }],
    ["PATCH", `/evenings/${eid}`, { date: "2026-02-30T18:00:00Z" }],
    ["PATCH", `/evenings/${eid}`, { date: "2026-12-12T18:07:00Z", location: "must not persist" }],
    ["PATCH", `/evenings/${eid}/status`, { status: "fixiert", date: "2026-12-12T18:15:00.001Z" }],
    ["GET", "/stats/leaderboard?year=2026abc"],
    ["GET", "/stats/evenings?year=2026&year=2027"],
    ["GET", "/games?includeArchived=yes"],
    ["GET", "/polls/player?poll=bad-id"],
    ["POST", "/photo-cleanup/retry", { unexpected: true }],
    ["POST", "/backups/export", { unexpected: true }],
    ["GET", "/years?testMode=yes"],
    ["GET", "/years?testMode=true&testMode=false"],
    ["POST", "/notifications/subscriptions", { subscription: { endpoint: "https://push.invalid/1", keys: { auth: "secret", p256dh: "key", extra: true } } }],
    ["POST", "/notifications/subscriptions", { subscription: { endpoint: "https://push.invalid/1", keys: { auth: "secret", p256dh: "key" }, expirationTime: "1234" } }],
  ];
  for (const [index, [method, path, body]] of cases.entries()) {
    await t.test(`invalid payload ${index + 1}: ${method} ${path}`, () => reject(method, path, body));
  }
  await t.test("valid text, year and UTF-8 password boundaries still permit normal create/update flows", async () => {
    const urlPrefix = "https://example.invalid/";
    const result = await call("POST", "/games", { name: "g".repeat(120), category: "c".repeat(80),
      description: "d".repeat(5000), imageUrl: urlPrefix + "x".repeat(2048 - urlPrefix.length) });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    const user = { username: "u".repeat(30), displayName: "d".repeat(50), password: "ä".repeat(36), role: "spieler" };
    assert.equal((await call("POST", "/users", user)).status, 201);
    const stored = await User.findOne({ username: user.username });
    assert.equal(await require("bcrypt").compare(user.password, stored.passwordHash), true);
    assert.equal((await call("PATCH", `/users/${stored._id}`, { displayName: "Neuer Name", password: "secret12" })).status, 200);
    assert.equal((await call("POST", "/users", { username: "  trimmed-user  ", displayName: " Trimmed name ", password: "secret12", role: "spieler" })).status, 201);
    assert.equal((await User.findOne({ username: "trimmed-user" })).displayName, "Trimmed name");
    for (const year of [1900, 2200]) assert.equal((await call("POST", "/years", { year })).status, 201);
  });
  await t.test("missing embedded game IDs cannot perform a successful no-op write", async () => {
    await reject("DELETE", `/evenings/${eid}/games/${new mongoose.Types.ObjectId()}`, undefined, 404);
    await reject("DELETE", `/evenings/${eid}/games/bad-id`);
  });
  for (const [label, gameId] of [["missing", new mongoose.Types.ObjectId()], ["test scope", testGame._id], ["archived", game._id]]) {
    await t.test(`${label} game reference leaves no receipt, entry or reference revision`, async () => {
      if (label === "archived") await Game.updateOne({ _id: game._id }, { $set: { archived: true } });
      await reject("POST", `/evenings/${eid}/games`, { requestId: `invalid-reference-${label.replaceAll(" ", "-")}`, gameId: String(gameId) });
    });
  }
  await t.test("new polls validate Swiss quarter hours, duplicates, past days and nested fields atomically", async () => {
    const open = await Evening.create({ spieljahr: 2026, spielleiterId: s.admin._id, participantIds: [s.admin._id], status: "offen" });
    const first = "2099-01-01T18:00:00Z";
    for (const options of [
      [{ date: first }],
      [{ date: first }, { date: "2099-01-01T19:00:00+01:00" }],
      [{ date: first }, { date: "2099-01-02T18:07:00Z" }],
      [{ date: first }, { date: "2020-01-01T18:00:00Z" }],
      [{ date: first }, { date: "2099-02-30T18:00:00Z" }],
      [{ date: first, votes: [uid] }, { date: "2099-01-02T18:00:00Z" }],
    ]) await reject("POST", "/polls", { eveningId: String(open._id), options });
    const result = await call("POST", "/polls", { eveningId: String(open._id), options: [{ date: first }, { date: "2099-01-02T18:15:00Z" }] });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    assert.equal((await Evening.findById(open._id)).spieljahr, 2026, "calendar year remains independent of game year");
    await reject("PATCH", `/polls/${result.data._id}/vote`, { optionDates: [first, "2099-01-01T19:00:00+01:00"] });
  });
  await t.test("unchanged legacy values, missing references and out-of-year historical dates survive metadata edits and backup v1", async () => {
    const legacyDate = new Date("2027-01-02T18:07:13.123Z");
    await Evening.updateOne({ _id: evening._id }, { $set: { date: legacyDate, "games.0.scores.0.points": 1.5 } });
    await Game.updateOne({ _id: game._id }, { $set: { name: "n".repeat(121), description: "d".repeat(6000) } });
    await User.updateOne({ _id: s.player._id }, { $set: { active: false } });
    const result = await call("PATCH", `/evenings/${eid}`, { location: "Neuer Ort", date: legacyDate.toISOString() });
    assert.equal(result.status, 200, JSON.stringify(result.data));
    const saved = await Evening.findById(eid);
    assert.equal(saved.games[0].scores[0].points, 1.5);
    assert.equal(+saved.date, +legacyDate);
    assert.equal((await call("PATCH", `/games/${game._id}`, { archived: false })).status, 200);
    const payload = { format: "cavegames-backup", version: 1, scope: "all", media: "links", createdAt: new Date().toISOString(),
      data: Object.fromEntries(await Promise.all(format.MODELS.map(async (Model) => [Model.collection.collectionName, await Model.find({}).lean()]))) };
    const archive = format.encode(payload);
    const decoded = format.decode(archive.buffer).payload;
    await format.validate(decoded);
    assert.equal(format.EJSON.stringify(decoded.data), format.EJSON.stringify(payload.data));
  });
  await t.test("schema validation still runs for query updates and yields a controlled error", async (sub) => {
    const before = await snapshot();
    // A future persistence rule must not bypass validation on a PATCH.
    const path = Game.schema.path("category");
    const validators = [...path.validators];
    path.validate((value) => value !== "blocked-by-schema", "blocked");
    sub.after(() => { path.validators = validators; });
    await reject("PATCH", `/games/${game._id}`, { category: "blocked-by-schema" });
    assert.equal(await snapshot(), before);
  });
  await t.test("a schema failure rolls back a new catalog game, receipt and all reference/year revisions", async (sub) => {
    const path = Evening.schema.path("games");
    const validators = [...path.validators];
    path.validate(function () { return !this.gameAddRequests?.some((receipt) => receipt.key === "schema-rollback-0001"); }, "blocked");
    sub.after(() => { path.validators = validators; });
    await reject("POST", `/evenings/${eid}/games`, { requestId: "schema-rollback-0001", newGame: { name: "Must roll back" } });
  });
  await t.test("poll references and historical documents remain present", async () => {
    assert.equal(await Evening.countDocuments({}), 2);
    assert.equal(await Poll.countDocuments({}), 1);
  });
});
