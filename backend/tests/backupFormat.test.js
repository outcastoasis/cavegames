const test = require("node:test");
const assert = require("node:assert/strict");
const { gzipSync } = require("zlib");
const mongoose = require("mongoose");
const format = require("../services/backupFormatService");

function payload() {
  const data = Object.fromEntries(
    format.MODELS.map((Model) => [Model.collection.collectionName, []]),
  );
  data.users.push({
    _id: new mongoose.Types.ObjectId(),
    username: "admin",
    displayName: "Admin",
    role: "admin",
    active: true,
    passwordHash: `$2b$04$${"a".repeat(53)}`,
  });
  return {
    format: "cavegames-backup",
    version: 2,
    scope: "all",
    media: "links",
    createdAt: "2026-12-03T12:00:00Z",
    data,
  };
}

test("legacy v1 backups classify known categories while preserving unknown text and scores", async () => {
  const source = payload();
  source.version = 1;
  delete source.data.gamecategories;
  const known = { _id: new mongoose.Types.ObjectId(), name: "Cards", category: "Krtenspiel" };
  const unknown = { _id: new mongoose.Types.ObjectId(), name: "Unknown", category: "Unklar" };
  source.data.games.push(known, unknown);
  source.data.evenings.push({ _id: new mongoose.Types.ObjectId(), spieljahr: 2026, games: [{ gameId: known._id, scores: [{ userId: source.data.users[0]._id, points: 7 }] }] });
  const archive = format.encode(source);
  const restored = format.decode(archive.buffer).payload;
  await format.validate(restored);
  assert.equal(String(restored.data.games[0]._id), String(known._id));
  assert.equal(restored.data.games[0].category, "Krtenspiel");
  assert.equal(restored.data.games[0].categoryIds.length, 1);
  assert.equal(restored.data.games[1].category, "Unklar");
  assert.equal(restored.data.games[1].categoryIds, undefined);
  assert.equal(restored.data.evenings[0].games[0].scores[0].points.valueOf(), 7);
  assert.equal(format.decode(archive.buffer).sha256, archive.sha256);
});

test("canonical backup preserves large integers, ObjectIds, dates and decimal BSON types", async () => {
  const source = payload();
  source.data.users[0].legacy = {
    counter: mongoose.mongo.Long.fromString("9007199254740993"),
    date: new Date("2026-12-03T12:00:00.123Z"),
    decimal: mongoose.mongo.Decimal128.fromString("42.125"),
  };
  const archive = format.encode(source);
  const restored = format.decode(archive.buffer).payload;
  await format.validate(restored);
  assert.equal(
    restored.data.users[0].legacy.counter.toString(),
    "9007199254740993",
  );
  assert.equal(
    restored.data.users[0].legacy.date.toISOString(),
    "2026-12-03T12:00:00.123Z",
  );
  assert.equal(restored.data.users[0].legacy.decimal.toString(), "42.125");
  assert.equal(
    String(restored.data.users[0]._id),
    String(source.data.users[0]._id),
  );
});

test("oversized uploads and compressed decompression bombs are rejected", () => {
  assert.throws(() => format.decode(Buffer.alloc(format.MAX_FILE_BYTES + 1)), {
    status: 400,
  });
  assert.throws(
    () => format.decode(gzipSync(Buffer.alloc(format.MAX_RAW_BYTES + 1))),
    { status: 400 },
  );
});

for (const change of ["version", "scope", "media"]) {
  test(`unsupported ${change} cannot enter the restore workflow`, () => {
    const source = payload();
    source[change] = change === "version" ? 3 : "unsupported";
    assert.throws(() => format.decode(format.encode(source).buffer), {
      status: 400,
    });
  });
}

test("protected or missing collections and duplicate document IDs are rejected", async () => {
  const missing = payload();
  delete missing.data.games;
  await assert.rejects(format.validate(missing), { status: 400 });
  const injected = payload();
  injected.data.app_operations = [];
  await assert.rejects(format.validate(injected), { status: 400 });
  const duplicate = payload();
  duplicate.data.users.push({ ...duplicate.data.users[0], username: "second" });
  await assert.rejects(format.validate(duplicate), { status: 400 });
});

test("prototype keys, executable BSON and excessive nesting are refused even with a recomputed checksum", async () => {
  const injected = payload();
  injected.data.users[0].legacy = JSON.parse('{"__proto__":{"role":"admin"}}');
  await assert.rejects(
    format.validate(format.decode(format.encode(injected).buffer).payload),
    { status: 400 },
  );
  const executable = payload();
  executable.data.users[0].legacy = new mongoose.mongo.Code("return 1");
  await assert.rejects(format.validate(executable), { status: 400 });
  const nested = payload();
  let cursor = nested.data.users[0];
  for (let index = 0; index < 50; index += 1) {
    cursor.legacy = {};
    cursor = cursor.legacy;
  }
  await assert.rejects(format.validate(nested), { status: 400 });
});

test("two active years in one scope and an unusable admin account prevent restoration", async () => {
  const source = payload();
  source.data.years = [2026, 2027].map((year) => ({
    _id: new mongoose.Types.ObjectId(),
    year,
    status: "active",
    isTestData: false,
  }));
  await assert.rejects(format.validate(source), { status: 400 });
  const inactive = payload();
  inactive.data.users[0].active = false;
  await assert.rejects(format.validate(inactive), { status: 400 });
  const badPassword = payload();
  badPassword.data.users[0].passwordHash = "unusable";
  await assert.rejects(format.validate(badPassword), { status: 400 });
});

test("historical reference gaps are reported without repairing or removing original points", async () => {
  const source = payload();
  const missingId = new mongoose.Types.ObjectId();
  source.data.evenings.push({
    _id: new mongoose.Types.ObjectId(),
    spieljahr: 2026,
    status: "abgeschlossen",
    participantIds: [missingId],
    games: [
      {
        gameId: new mongoose.Types.ObjectId(),
        scores: [{ userId: missingId, points: 123 }],
      },
    ],
  });
  const before = format.EJSON.stringify(source, { relaxed: false });
  const summary = await format.validate(source);
  assert.ok(summary.warnings.length);
  assert.equal(format.EJSON.stringify(source, { relaxed: false }), before);
  assert.equal(source.data.evenings[0].games[0].scores[0].points, 123);
});
