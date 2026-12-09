const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const format = require("../services/backupFormatService");
const backup = require("../services/backupService");
const stats = require("../utils/stats");
const cleanup = require("../services/photoCleanupService");
const operations = require("../services/appOperationService");
const cloudinary = require("../config/cloudinary");
const Year = require("../models/Year");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const Game = require("../models/Game");
const UserStat = require("../models/UserStat");
const PhotoCleanup = require("../models/PhotoCleanup");

async function snapshot() {
  const records = {};
  for (const Model of format.MODELS) {
    records[Model.modelName] = await Model.collection.find({}).sort({ _id: 1 }).toArray();
  }
  records.cleanup = await PhotoCleanup.collection.find({ kind: cleanup.KIND }).sort({ _id: 1 }).toArray();
  return format.EJSON.stringify(records, { relaxed: false });
}

async function scenario({ isTestData = false, status = "abgeschlossen", photo = false } = {}) {
  const people = await seed();
  await Year.create([
    { year: 2026, status: "active", isTestData },
    { year: 2027, status: "planned", isTestData },
  ]);
  const game = await Game.create({ name: "Integration game", createdBy: people.admin._id });
  const evening = await Evening.create({
    spieljahr: 2026, status, isTestData, date: new Date("2026-11-01T18:00:00Z"),
    spielleiterId: people.admin._id, participantIds: [people.admin._id, people.player._id],
    games: [{ gameId: game._id, scores: [
      { userId: people.admin._id, points: 12 }, { userId: people.player._id, points: 8 },
    ] }],
    ...(photo ? {
      groupPhotoPublicId: "spielabend/evenings/integration/group-photo-unique",
      groupPhotoUrl: "https://res.cloudinary.com/isolated/image/upload/v1/spielabend/evenings/integration/group-photo-unique.jpg",
    } : {}),
  });
  const poll = await Poll.create({
    eveningId: evening._id, createdBy: people.admin._id, isTestData,
    finalizedOption: evening.date,
    options: [{ date: evening.date, votes: [people.admin._id] }],
  });
  evening.pollId = poll._id;
  await evening.save();
  await stats.rebuildUserStatsForYear(2026, { isTestData });
  return { ...people, evening, poll, game, isTestData };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// Synchronize at the real year write, not with timing sleeps or mocked
// transactions. Both API requests run against the actual replica set.
function holdYearWrite(t) {
  const acquired = deferred();
  const contender = deferred();
  const release = deferred();
  const original = Year.collection.updateOne.bind(Year.collection);
  let first = true;
  t.mock.method(Year.collection, "updateOne", async (...args) => {
    const [filter, update] = args;
    if (filter.year === 2026 && update.$inc?.__v === 1) {
      if (first) {
        first = false;
        const result = await original(...args);
        acquired.resolve();
        await release.promise;
        return result;
      }
      contender.resolve();
    }
    return original(...args);
  });
  return { acquired, contender, release };
}

async function raceAtYear(t, first, second) {
  const gate = holdYearWrite(t);
  let a, b;
  const wait = (promise) => Promise.race([promise, new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error("Concurrent request did not reach the year fence")), 10_000);
    timer.unref();
  })]);
  try {
    a = first();
    await wait(gate.acquired.promise);
    b = second();
    await wait(gate.contender.promise);
  } finally {
    gate.release.resolve();
  }
  return Promise.all([a, b]);
}

test("atomic statistics, closing and retryable photo cleanup on isolated MongoDB", { timeout: 300_000 }, async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  t.mock.method(console, "error", () => {});
  cloudinary.config({ cloud_name: "isolated", api_key: "isolated", api_secret: "isolated" });
  const call = (s, method, path, body, user = s.admin) => request(path, {
    method, body, user, testMode: s.isTestData,
  });
  const close = (s) => call(s, "POST", "/years/2026/close");
  const edit = (s, points = 40, evening = s.evening) => call(s, "PATCH",
    `/evenings/${evening._id}/games/${evening.games[0]._id}`, { scores: [
      { userId: s.admin._id, points }, { userId: s.player._id, points: 8 },
    ] });
  const create = (s) => call(s, "POST", "/evenings", { spieljahr: 2026, spielleiterId: s.admin._id });
  const upload = (s) => {
    const body = new FormData();
    body.append("file", new Blob(["isolated test image"], { type: "image/jpeg" }), "test.jpg");
    body.append("confirmReplacement", "true");
    return call(s, "PATCH", `/evenings/${s.evening._id}/group-photo`, body);
  };
  const uploadedPhoto = {
    public_id: "spielabend/evenings/integration/group-photo-new-upload",
    version: 2, format: "jpg", width: 100, height: 100, bytes: 123,
  };

  await t.test("standalone rebuild rolls back deleted old statistics on a write failure", async (sub) => {
    await scenario();
    const before = await snapshot();
    sub.mock.method(UserStat, "bulkWrite", async (operations, options) => {
      assert.equal(options.session.inTransaction(), true);
      throw new Error("Simulated statistics failure");
    });
    await assert.rejects(stats.rebuildUserStatsForYear(2026), /Simulated/);
    assert.equal(await snapshot(), before);
  });

  for (const step of ["partial-evening-bulk", "partial-statistics-bulk", "year-save"]) {
    await t.test(`closing rolls back all documents after ${step} failure`, async (sub) => {
      const s = await scenario();
      const before = await snapshot();
      if (step === "year-save") {
        sub.mock.method(Year.prototype, "save", async () => { throw new Error("Simulated year save failure"); });
      } else {
        const Model = step === "partial-evening-bulk" ? Evening : UserStat;
        const original = Model.bulkWrite.bind(Model);
        sub.mock.method(Model, "bulkWrite", async (operations, options) => {
          await original(operations.slice(0, 1), options);
          throw new Error("Simulated partial bulk failure");
        });
      }
      assert.equal((await close(s)).status, 500);
      assert.equal(await snapshot(), before);
    });
  }

  await t.test("successful closing locks evenings, preserves polls and rejects another close", async () => {
    const s = await scenario();
    assert.equal((await close(s)).status, 200);
    assert.equal((await Year.findOne({ year: 2026 })).status, "closed");
    const evening = await Evening.findById(s.evening._id);
    assert.equal(evening.status, "gesperrt");
    assert.equal(evening.totalPoints, 20);
    assert.equal(evening.placements.length, 2);
    assert.ok(await Poll.exists({ _id: s.poll._id }));
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).totalPoints, 12);
    const before = await snapshot();
    assert.equal((await close(s)).status, 409);
    assert.equal(await snapshot(), before);
  });

  await t.test("closing validation returns an updated preview without partial changes", async () => {
    const s = await scenario({ status: "fixiert" });
    const before = await snapshot();
    const result = await close(s);
    assert.equal(result.status, 400);
    assert.equal(result.data.preview.canClose, false);
    assert.equal(await snapshot(), before);
  });

  await t.test("closing a test year leaves the live year and statistics untouched", async () => {
    const s = await scenario({ isTestData: true });
    await Year.create({ year: 2026, status: "active", isTestData: false });
    await UserStat.create({ userId: s.admin._id, spieljahr: 2026, totalPoints: 777, isTestData: false });
    const liveYear = format.EJSON.stringify(await Year.collection.findOne({ isTestData: false }));
    const liveStat = format.EJSON.stringify(await UserStat.collection.findOne({ isTestData: false }));
    assert.equal((await close(s)).status, 200);
    assert.equal(format.EJSON.stringify(await Year.collection.findOne({ isTestData: false })), liveYear);
    assert.equal(format.EJSON.stringify(await UserStat.collection.findOne({ isTestData: false })), liveStat);
  });

  for (const action of ["scores", "participants", "date", "status", "recalculate", "add-game", "delete-game"]) {
    await t.test(`${action} and statistics roll back together when rebuilding fails`, async (sub) => {
      const s = await scenario({ status: action === "status" ? "fixiert" : "abgeschlossen" });
      if (action === "participants") {
        await Evening.updateOne({ _id: s.evening._id }, { $set: { "games.0.scores.1.points": 0 } });
        await stats.rebuildUserStatsForYear(2026);
      }
      const before = await snapshot();
      const original = UserStat.deleteMany.bind(UserStat);
      sub.mock.method(UserStat, "deleteMany", async (...args) => {
        await original(...args);
        throw new Error("Simulated failure after deleting cached statistics");
      });
      let result;
      if (action === "scores") result = await edit(s);
      if (action === "participants") result = await call(s, "DELETE", `/evenings/${s.evening._id}/participants/${s.player._id}`, { confirmScoreDeletion: true });
      if (action === "date") result = await call(s, "PATCH", `/evenings/${s.evening._id}`, { date: "2026-11-02T18:00:00Z" });
      if (action === "status") result = await call(s, "PATCH", `/evenings/${s.evening._id}/status`, { status: "abgeschlossen" });
      if (action === "recalculate") result = await call(s, "PATCH", `/evenings/${s.evening._id}/recalculate`, {});
      if (action === "add-game") result = await call(s, "POST", `/evenings/${s.evening._id}/games`, { gameId: s.game._id, requestId: "atomic-save-0001" });
      if (action === "delete-game") result = await call(s, "DELETE", `/evenings/${s.evening._id}/games/${s.evening.games[0]._id}`);
      assert.equal(result.status, 500, JSON.stringify(result.data));
      assert.equal(await snapshot(), before);
    });
  }

  await t.test("completed score corrections, game additions and leader changes immediately refresh caches", async () => {
    const s = await scenario();
    assert.equal((await edit(s)).status, 200);
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).totalPoints, 40);
    assert.equal((await call(s, "POST", `/evenings/${s.evening._id}/games`, { gameId: s.game._id, requestId: "atomic-save-0001" })).status, 201);
    assert.equal((await Evening.findById(s.evening._id)).gamesPlayedCount, 2);
    assert.equal((await call(s, "PATCH", `/evenings/${s.evening._id}`, { spielleiterId: s.player._id })).status, 200);
    assert.equal((await UserStat.findOne({ userId: s.player._id })).spielleiterCount, 1);
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).spielleiterCount, 0);
  });

  await t.test("the assigned leader retains permission to recalculate a completed evening without editing scores", async () => {
    const s = await scenario();
    await Evening.updateOne({ _id: s.evening._id }, { $set: { spielleiterId: s.player._id } });
    const result = await call(s, "PATCH", `/evenings/${s.evening._id}/recalculate`, {}, s.player);
    assert.equal(result.status, 200, JSON.stringify(result.data));
    assert.equal((await UserStat.findOne({ userId: s.player._id })).spielleiterCount, 1);
    assert.equal((await edit({ ...s, admin: s.player })).status, 400);
  });

  await t.test("moving an evening rebuilds both years and rolls back both on failure", async (sub) => {
    const s = await scenario({ status: "fixiert" });
    await Evening.updateOne({ _id: s.evening._id }, { $set: { games: [], totalPoints: 0 } });
    await UserStat.create({ userId: s.admin._id, spieljahr: 2026, totalPoints: 99 });
    const before = await snapshot();
    const original = UserStat.deleteMany.bind(UserStat);
    const mock = sub.mock.method(UserStat, "deleteMany", async (filter, options) => {
      await original(filter, options);
      if (filter.spieljahr === 2027) throw new Error("Second year rebuild failed");
    });
    assert.equal((await call(s, "PATCH", `/evenings/${s.evening._id}`, { spieljahr: 2027 })).status, 500);
    assert.equal(await snapshot(), before);
    mock.mock.restore();
    assert.equal((await call(s, "PATCH", `/evenings/${s.evening._id}`, { spieljahr: 2027 })).status, 200);
    assert.equal((await Evening.findById(s.evening._id)).spieljahr, 2027);
    assert.equal(await UserStat.countDocuments({}), 0);
  });

  for (const first of ["close", "create"]) {
    await t.test(`new evening versus close: ${first} obtains the year fence first`, async (sub) => {
      const s = await scenario();
      const operations = first === "close" ? [() => close(s), () => create(s)] : [() => create(s), () => close(s)];
      const results = await raceAtYear(sub, ...operations);
      assert.deepEqual(results.map((r) => r.status), first === "close" ? [200, 409] : [201, 400]);
      const year = await Year.findOne({ year: 2026 });
      if (year.status === "closed") assert.equal(await Evening.countDocuments({ status: { $ne: "gesperrt" } }), 0);
      else assert.equal(await Evening.countDocuments({ status: "offen" }), 1);
    });
  }

  for (const first of ["close", "edit"]) {
    await t.test(`score correction versus close: ${first} obtains the year fence first`, async (sub) => {
      const s = await scenario();
      const operations = first === "close" ? [() => close(s), () => edit(s)] : [() => edit(s), () => close(s)];
      const results = await raceAtYear(sub, ...operations);
      assert.deepEqual(results.map((r) => r.status), first === "close" ? [200, 409] : [200, 200]);
      const points = first === "close" ? 12 : 40;
      assert.equal((await UserStat.findOne({ userId: s.admin._id })).totalPoints, points);
      assert.equal((await Evening.findById(s.evening._id)).totalPoints, points + 8);
      assert.equal((await Year.findOne({ year: 2026 })).status, "closed");
    });
  }

  await t.test("concurrent edits of different evenings retry with fresh aggregate data", async (sub) => {
    const s = await scenario();
    const second = await Evening.create({ ...s.evening.toObject(), _id: new mongoose.Types.ObjectId(), pollId: null });
    const results = await raceAtYear(sub, () => edit(s, 40), () => edit(s, 60, second));
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).totalPoints, 100);
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).eveningsAttended, 2);
  });

  await t.test("concurrent edits of the same evening reject the stale edit", async (sub) => {
    const s = await scenario();
    const results = await raceAtYear(sub, () => edit(s, 40), () => edit(s, 60));
    assert.deepEqual(results.map((r) => r.status), [200, 409]);
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).totalPoints, 40);
  });

  await t.test("two concurrent creations still allow only one open evening per year", async (sub) => {
    const s = await scenario();
    const results = await raceAtYear(sub, () => create(s), () => create(s));
    assert.deepEqual(results.map((r) => r.status), [201, 409]);
    assert.equal(await Evening.countDocuments({ status: "offen" }), 1);
  });

  await t.test("deleting a year concurrently with evening creation never leaves an orphan", async (sub) => {
    const s = await scenario();
    const results = await raceAtYear(sub, () => call(s, "DELETE", "/years/2026"), () => create(s));
    assert.deepEqual(results.map((r) => r.status), [200, 404]);
    assert.equal(await Evening.countDocuments({ spieljahr: 2026 }), 0);
    assert.equal(await Year.countDocuments({ year: 2026 }), 0);
  });

  await t.test("a standalone rebuild racing a correction cannot overwrite the new aggregate", async (sub) => {
    const s = await scenario();
    const results = await raceAtYear(sub,
      () => stats.rebuildUserStatsForYear(2026), () => edit(s, 65));
    assert.equal(results[1].status, 200);
    assert.equal((await UserStat.findOne({ userId: s.admin._id })).totalPoints, 65);
  });

  for (const target of ["evening", "year"]) {
    await t.test(`${target} deletion rolls back references and cleanup jobs before any external deletion`, async (sub) => {
      const s = await scenario({ photo: true });
      const before = await snapshot();
      const Model = target === "year" ? Year : UserStat;
      const method = target === "year" ? "deleteOne" : "deleteMany";
      const original = Model[method].bind(Model);
      sub.mock.method(Model, method, async (...args) => {
        await original(...args);
        throw new Error("Simulated deletion failure");
      });
      let deleted = 0;
      sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
      const result = await call(s, "DELETE", target === "year" ? "/years/2026" : `/evenings/${s.evening._id}`);
      assert.equal(result.status, 500);
      assert.equal(await snapshot(), before);
      assert.equal(deleted, 0);
    });

    await t.test(`${target} deletion succeeds despite Cloudinary failure and can be retried later`, async (sub) => {
      const s = await scenario({ photo: true });
      const result = await call(s, "DELETE", target === "year" ? "/years/2026" : `/evenings/${s.evening._id}`);
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.equal(await Evening.countDocuments({}), 0);
      assert.equal(await Poll.countDocuments({}), 0);
      assert.equal(await UserStat.countDocuments({}), 0);
      const job = await PhotoCleanup.findOne({ kind: cleanup.KIND });
      assert.equal(job.attempts, 1);
      let deleted;
      sub.mock.method(cloudinary.uploader, "destroy", async (publicId) => { deleted = publicId; return { result: "not found" }; });
      const retried = await call(s, "POST", "/photo-cleanup/retry");
      assert.equal(retried.status, 200);
      assert.equal(retried.data.pending, 0);
      assert.equal(deleted, s.evening.groupPhotoPublicId);
    });
  }

  await t.test("photo removal commits association and cleanup job together and reports deferred cleanup", async () => {
    const s = await scenario({ photo: true });
    const result = await call(s, "DELETE", `/evenings/${s.evening._id}/group-photo`, { confirmDeletion: true });
    assert.equal(result.status, 200);
    assert.equal((await Evening.findById(s.evening._id)).groupPhotoPublicId, undefined);
    assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 1);
  });

  await t.test("photo removal failure preserves its association and never deletes the image", async (sub) => {
    const s = await scenario({ photo: true });
    const before = await snapshot();
    sub.mock.method(Evening.prototype, "save", async () => { throw new Error("Simulated photo save failure"); });
    let deleted = 0;
    sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
    assert.equal((await call(s, "DELETE", `/evenings/${s.evening._id}/group-photo`, { confirmDeletion: true })).status, 500);
    assert.equal(await snapshot(), before);
    assert.equal(deleted, 0);
  });

  await t.test("photo replacement commits the new reference and durably retains failed old-photo cleanup", async (sub) => {
    const s = await scenario({ photo: true });
    sub.mock.method(cloudinary.uploader, "upload", async () => uploadedPhoto);
    assert.equal((await upload(s)).status, 200);
    assert.equal((await Evening.findById(s.evening._id)).groupPhotoPublicId, uploadedPhoto.public_id);
    const job = await PhotoCleanup.findOne({ kind: cleanup.KIND });
    assert.equal(job.publicId, s.evening.groupPhotoPublicId);
    assert.equal(job.attempts, 1);
  });

  await t.test("failed photo replacement preserves the old photo and queues only the orphan upload", async (sub) => {
    const s = await scenario({ photo: true });
    const before = format.EJSON.stringify(await Evening.collection.findOne({ _id: s.evening._id }));
    sub.mock.method(cloudinary.uploader, "upload", async () => uploadedPhoto);
    sub.mock.method(Evening.prototype, "save", async () => { throw new Error("Simulated photo save failure"); });
    assert.equal((await upload(s)).status, 500);
    assert.equal(format.EJSON.stringify(await Evening.collection.findOne({ _id: s.evening._id })), before);
    const jobs = await PhotoCleanup.find({ kind: cleanup.KIND });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].publicId, uploadedPhoto.public_id);
  });

  await t.test("an upload finishing after year closing cannot change the locked evening", async (sub) => {
    const s = await scenario({ photo: true });
    const started = deferred();
    const resume = deferred();
    sub.mock.method(cloudinary.uploader, "upload", async () => {
      started.resolve();
      await resume.promise;
      return uploadedPhoto;
    });
    const deleted = [];
    sub.mock.method(cloudinary.uploader, "destroy", async (id) => { deleted.push(id); return { result: "ok" }; });
    const uploading = upload(s);
    try {
      await started.promise;
      assert.equal((await close(s)).status, 200);
    } finally { resume.resolve(); }
    assert.equal((await uploading).status, 409);
    const evening = await Evening.findById(s.evening._id);
    assert.equal(evening.status, "gesperrt");
    assert.equal(evening.groupPhotoPublicId, s.evening.groupPhotoPublicId);
    assert.deepEqual(deleted, [uploadedPhoto.public_id]);
  });

  await t.test("referenced photos are retained and Cloudinary accounts never cross", async (sub) => {
    const s = await scenario({ photo: true });
    await mongoose.connection.transaction((session) => cleanup.enqueue(s.evening, session));
    let deleted = 0;
    sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
    assert.equal((await cleanup.retry(false)).retained, 1);
    assert.equal(deleted, 0);
    cloudinary.config({ cloud_name: "different-test-account" });
    try {
      assert.equal((await call(s, "DELETE", `/evenings/${s.evening._id}`)).status, 200);
      assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 1);
      assert.equal(deleted, 0);
      assert.match((await PhotoCleanup.findOne({ kind: cleanup.KIND })).lastError, /anderen/);
    } finally { cloudinary.config({ cloud_name: "isolated" }); }
  });

  await t.test("a reference in the other data scope prevents cleanup of a shared image", async (sub) => {
    const s = await scenario({ photo: true });
    await Evening.create({ ...s.evening.toObject(), _id: new mongoose.Types.ObjectId(), isTestData: true, pollId: null });
    let deleted = 0;
    sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
    assert.equal((await call(s, "DELETE", `/evenings/${s.evening._id}`)).status, 200);
    assert.equal(deleted, 0);
    assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 0);
    assert.equal(await Evening.countDocuments({ isTestData: true }), 1);
  });

  await t.test("an unsuccessful Cloudinary result keeps the job for another attempt", async (sub) => {
    const s = await scenario({ photo: true });
    sub.mock.method(cloudinary.uploader, "destroy", async () => ({ result: "error" }));
    assert.equal((await call(s, "DELETE", `/evenings/${s.evening._id}`)).status, 200);
    const job = await PhotoCleanup.findOne({ kind: cleanup.KIND });
    assert.equal(job.attempts, 1);
    assert.match(job.lastError, /nicht entfernt/);
  });

  await t.test("cleanup retries require admin access and respect live/test scope", async (sub) => {
    const s = await scenario({ photo: true });
    await call(s, "DELETE", `/evenings/${s.evening._id}`);
    assert.equal((await call(s, "POST", "/photo-cleanup/retry", undefined, s.player)).status, 403);
    assert.equal((await request("/photo-cleanup/retry", { method: "POST" })).status, 401);
    let deleted = 0;
    sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
    const result = await request("/photo-cleanup/retry", { method: "POST", user: s.admin, testMode: true });
    assert.equal(result.data.pending, 0);
    assert.equal(deleted, 0);
    assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 1);
  });

  await t.test("maintenance blocks cleanup so it cannot delete assets during a restore", async (sub) => {
    const s = await scenario({ photo: true });
    await call(s, "DELETE", `/evenings/${s.evening._id}`);
    const owner = await operations.acquire(s.admin._id, "isolated-maintenance-test");
    let deleted = 0;
    sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
    try {
      assert.equal((await call(s, "POST", "/photo-cleanup/retry")).status, 423);
      await assert.rejects(cleanup.retry(false), { status: 423 });
      assert.equal(deleted, 0);
      assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 1);
    } finally { await operations.release(owner); }
  });

  await t.test("restore cancels old cleanup intentions without changing backup format or deleting restored assets", async (sub) => {
    const s = await scenario({ photo: true });
    const source = await backup.exportBackup(s.actor);
    assert.equal(format.decode(source.buffer).payload.version.valueOf(), 1);
    await call(s, "DELETE", `/evenings/${s.evening._id}`);
    assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 1);
    const safety = await backup.prepare(s.actor, source.buffer);
    await backup.restore(safety.ticket, source.buffer, true);
    assert.ok(await Evening.exists({ groupPhotoPublicId: s.evening.groupPhotoPublicId }));
    assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND }), 0);
    let deleted = 0;
    sub.mock.method(cloudinary.uploader, "destroy", async () => { deleted++; return { result: "ok" }; });
    await cleanup.retry(false);
    assert.equal(deleted, 0);
  });

  await t.test("failed restore also rolls back cleanup cancellation", async (sub) => {
    const s = await scenario({ photo: true });
    const source = await backup.exportBackup(s.actor);
    await call(s, "DELETE", `/evenings/${s.evening._id}`);
    const before = await snapshot();
    const safety = await backup.prepare(s.actor, source.buffer);
    const original = PhotoCleanup.collection.deleteMany.bind(PhotoCleanup.collection);
    sub.mock.method(PhotoCleanup.collection, "deleteMany", async (...args) => {
      await original(...args);
      throw new Error("Simulated cleanup cancellation failure");
    });
    await assert.rejects(backup.restore(safety.ticket, source.buffer, true), /Simulated/);
    assert.equal(await snapshot(), before);
  });

  await t.test("test-data evening reset rolls back entirely on failure and preserves the live scope", async (sub) => {
    const s = await scenario({ isTestData: true, photo: true });
    await Year.create({ year: 2026, status: "active", isTestData: false });
    const before = await snapshot();
    const original = Year.updateMany.bind(Year);
    sub.mock.method(Year, "updateMany", async (...args) => {
      await original(...args);
      throw new Error("Simulated test reset failure");
    });
    assert.equal((await call(s, "DELETE", "/test-mode/evenings")).status, 500);
    assert.equal(await snapshot(), before);
  });

  await t.test("test-data reset and closing serialize without leaving locked evenings in an active year", async (sub) => {
    const s = await scenario({ isTestData: true, photo: true });
    const results = await raceAtYear(sub, () => close(s), () => call(s, "DELETE", "/test-mode/evenings"));
    assert.deepEqual(results.map((result) => result.status), [200, 200]);
    assert.equal(await Evening.countDocuments({ isTestData: true }), 0);
    assert.equal(await UserStat.countDocuments({ isTestData: true }), 0);
    assert.equal((await Year.findOne({ year: 2026, isTestData: true })).status, "planned");
    assert.equal((await Year.findOne({ year: 2027, isTestData: true })).status, "active");
    assert.equal(await PhotoCleanup.countDocuments({ kind: cleanup.KIND, isTestData: true }), 1);
  });
});
