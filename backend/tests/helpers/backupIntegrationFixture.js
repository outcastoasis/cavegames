const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");
const os = require("os");
const path = require("path");
const express = require("express");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const format = require("../../services/backupFormatService");
const ops = require("../../services/appOperationService");
const User = require("../../models/User");
const AuthSession = require("../../models/AuthSession");
const PhotoCleanup = require("../../models/PhotoCleanup");
const { testModeMiddleware } = require("../../utils/testMode");

async function integrationDatabase(t) {
  const cloudinary = require("../../config/cloudinary");
  for (const method of ["resource", "resources", "resources_by_ids"]) {
    t.mock.method(cloudinary.api, method, async () => {
      throw new Error("External Cloudinary access forbidden in tests");
    });
  }
  for (const method of ["upload", "destroy"]) {
    t.mock.method(cloudinary.uploader, method, async () => {
      throw new Error("External Cloudinary writes forbidden in tests");
    });
  }
  // Never load .env, use MONGODB_URI, or connect to an existing database.
  const replica = await MongoMemoryReplSet.create({
    binary: {
      version: "8.0.17",
      downloadDir: path.join(os.tmpdir(), "cavegames-mongodb-tests"),
    },
    replSet: { count: 1, storageEngine: "wiredTiger", ip: "127.0.0.1" },
  });
  const uri = replica.getUri("cavegames_isolated_test");
  if (!uri.startsWith("mongodb://127.0.0.1:"))
    throw new Error("Only isolated loopback MongoDB allowed");
  await mongoose.connect(uri, { autoCreate: false, autoIndex: false });
  for (const Model of [...format.MODELS, AuthSession]) {
    await Model.createCollection();
    await Model.syncIndexes();
  }
  await mongoose.connection.db.collection(ops.COLLECTION).insertOne({
    _id: ops.CONTROL_ID,
    mode: "ready",
    phase: null,
    owner: null,
    operations: [],
    avatarRevision: 0,
  });
  process.env.ADMIN_BACKUPS_ENABLED = "true";
  process.env.JWT_SECRET = "isolated-backup-test-key";
  t.after(async () => {
    delete process.env.ADMIN_BACKUPS_ENABLED;
    await mongoose.disconnect();
    await replica.stop();
  });
  return replica;
}

async function seed() {
  await PhotoCleanup.deleteMany({ kind: "evening-photo-cleanup" });
  for (const Model of [...format.MODELS, AuthSession])
    await Model.deleteMany({});
  await ops.control().updateOne(
    { _id: ops.CONTROL_ID },
    {
      $set: {
        mode: "ready",
        phase: null,
        owner: null,
        operations: [],
        avatarRevision: 0,
      },
      $unset: { pending: "", lastRestore: "" },
    },
  );
  const admin = await User.create({
    username: "admin",
    displayName: "Admin",
    role: "admin",
    passwordHash: await bcrypt.hash("backup-test-password", 4),
  });
  const player = await User.create({
    username: "player",
    displayName: "Player",
    passwordHash: "test-hash",
  });
  return { admin, player, actor: { id: admin._id, version: 0, epoch: "" } };
}

async function routeServer(t) {
  const app = express();
  app.use(express.json());
  app.use(testModeMiddleware);
  app.use("/api", ops.operationMiddleware);
  app.use("/api/users", require("../../routes/userRoutes"));
  app.use("/api/games", require("../../routes/gameRoutes"));
  app.use("/api/stats", require("../../routes/statsRoutes"));
  app.use("/api/auth", require("../../routes/auth"));
  app.use("/api/backups", require("../../routes/backupRoutes"));
  app.use("/api/years", require("../../routes/yearRoutes"));
  app.use("/api/evenings", require("../../routes/eveningRoutes"));
  app.use("/api/polls", require("../../routes/pollRoutes"));
  app.use("/api/notifications", require("../../routes/notificationRoutes"));
  app.use("/api/test-mode", require("../../routes/testModeRoutes"));
  app.use("/api/photo-cleanup", require("../../routes/photoCleanupRoutes"));
  let slowStarts = 0;
  const tracked = require("../../utils/appRouter")();
  tracked.get("/slow", async (req, res) => {
    slowStarts += 1;
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (mongoose.isObjectIdOrHexString(req.query.touch))
      await User.updateOne(
        { _id: req.query.touch },
        { $set: { displayName: "Completed request" } },
      );
    res.json({ ok: true });
  });
  tracked.get("/after-response", async (req, res) => {
    res.json({ ok: true });
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (mongoose.isObjectIdOrHexString(req.query.touch))
      await User.updateOne(
        { _id: req.query.touch },
        { $set: { displayName: "Completed after response" } },
      );
  });
  app.use("/api", tracked);
  app.use(require("../../middleware/apiError"));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const request = async (
    path,
    { user, token, method = "GET", body, rawBody, contentType = "application/json", ticket, signal, testMode = false } = {},
  ) => {
    const access =
      token ||
      (user
        ? jwt.sign(
            {
              userId: user._id,
              tokenVersion: user.tokenVersion ?? 0,
              ...(user.authEpoch ? { authEpoch: user.authEpoch } : {}),
            },
            process.env.JWT_SECRET,
          )
        : null);
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api${path}`,
      {
        method,
        signal,
        headers: {
          ...(access ? { Authorization: `Bearer ${access}` } : {}),
          ...(ticket ? { "X-Backup-Ticket": ticket } : {}),
          ...(testMode ? { "X-Test-Mode": "true" } : {}),
          ...(rawBody !== undefined || body && !(body instanceof FormData)
            ? { "Content-Type": contentType }
            : {}),
        },
        ...(rawBody !== undefined ? { body: rawBody } : body
          ? { body: body instanceof FormData ? body : JSON.stringify(body) }
          : {}),
      },
    );
    const data = response.headers
      .get("content-type")
      ?.includes("application/gzip")
      ? Buffer.from(await response.arrayBuffer())
      : await response.json();
    return {
      status: response.status,
      data,
      ticket: response.headers.get("x-backup-ticket"),
    };
  };
  request.slowStarts = () => slowStarts;
  return request;
}
const form = (buffer, confirm = false) => {
  const body = new FormData();
  body.append("backup", new Blob([buffer]), "backup.json.gz");
  if (confirm) body.append("confirmSafety", "true");
  return body;
};
module.exports = { integrationDatabase, seed, routeServer, form };
