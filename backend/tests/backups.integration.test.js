const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  integrationDatabase,
  seed,
  routeServer,
  form,
} = require("./helpers/backupIntegrationFixture");
const backup = require("../services/backupService");
const format = require("../services/backupFormatService");
const ops = require("../services/appOperationService");
const User = require("../models/User");
const Year = require("../models/Year");
const Game = require("../models/Game");
const GameCategory = require("../models/GameCategory");
const Evening = require("../models/Evening");
const AuthSession = require("../models/AuthSession");
const cloudinary = require("../config/cloudinary");
const images = require("../services/profileImageService");
const uploadService = require("../utils/uploadService");
const { gzipSync, gunzipSync } = require("zlib");
const UserStat = require("../models/UserStat");
const Poll = require("../models/Poll");
const PushSubscription = require("../models/PushSubscription");
const NotificationPreference = require("../models/NotificationPreference");
const NotificationDelivery = require("../models/NotificationDelivery");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const execFile = require("util").promisify(require("child_process").execFile);

test(
  "real isolated MongoDB backup and restore",
  { timeout: 300_000 },
  async (t) => {
    const replica = await integrationDatabase(t);
    const request = await routeServer(t);
    await t.test(
      "roundtrip preserves IDs, BSON values, both scopes, scores, legacy fields and invalidates all sessions",
      async () => {
        const { admin, player, actor } = await seed();
        await Year.create([
          { year: 2025, status: "closed" },
          { year: 2026, status: "active" },
          { year: 2027, status: "planned" },
          { year: 2026, status: "active", isTestData: true },
        ]);
        const category = await GameCategory.create({ name: "Brettspiel", normalizedName: "brettspiel", group: "format" });
        const game = await Game.create({
          name: "Archived game",
          createdBy: admin._id,
          archived: true,
          categoryIds: [category._id],
        });
        const evening = await Evening.create({
          spieljahr: 2026,
          status: "abgeschlossen",
          date: new Date("2026-12-01T18:00:00Z"),
          spielleiterId: admin._id,
          participantIds: [admin._id, player._id],
          games: [
            { gameId: game._id, scores: [{ userId: player._id, points: 42 }] },
          ],
        });
        await Evening.collection.updateOne(
          { _id: evening._id },
          { $set: { importedLegacyValue: new mongoose.mongo.Long(42, 0) } },
        );
        await UserStat.create({
          userId: player._id,
          spieljahr: 2025,
          totalPoints: 123,
          eveningsAttended: 3,
        });
        const poll = await Poll.create({
          eveningId: evening._id,
          createdBy: admin._id,
          options: [
            { date: new Date("2026-12-01T18:00:00Z"), votes: [player._id] },
            { date: new Date("2026-12-02T18:00:00Z"), votes: [] },
          ],
        });
        await Evening.updateOne(
          { _id: evening._id },
          { $set: { pollId: poll._id } },
        );
        await NotificationPreference.create({ userId: player._id });
        await NotificationDelivery.create({
          userId: player._id,
          category: "pollReminder",
          entityId: String(poll._id),
          periodKey: "2026-W49",
        });
        await PushSubscription.create({
          userId: player._id,
          endpoint: "https://example.invalid/isolated-push",
          keys: { p256dh: "isolated-key", auth: "isolated-auth" },
        });
        const original = await backup.exportBackup(actor);
        const decoded = format.decode(original.buffer);
        assert.equal(
          decoded.payload.data.evenings[0].importedLegacyValue._bsontype,
          "Long",
        );
        assert.equal((await backup.inspect(original.buffer)).total, 14);
        await GameCategory.updateOne({ _id: category._id }, { $set: { name: "Changed", normalizedName: "changed" } });
        await User.updateOne(
          { _id: player._id },
          { $set: { displayName: "Changed since backup" } },
        );
        await Year.updateOne(
          { year: 2026, isTestData: false },
          { $set: { status: "closed" } },
        );
        await Year.updateOne(
          { year: 2027, isTestData: false },
          { $set: { status: "active" } },
        );
        const prepared = await backup.prepare(actor, original.buffer);
        assert.equal((await ops.state()).phase, "waiting");
        assert.equal(
          format
            .decode(prepared.buffer)
            .payload.data.users.find(
              (u) => String(u._id) === String(player._id),
            ).displayName,
          "Changed since backup",
        );
        const denied = await request(`/users/${player._id}`, {
          user: admin,
          method: "PATCH",
          body: { displayName: "Not allowed" },
        });
        assert.equal(denied.status, 423);
        assert.equal(
          (
            await request("/auth/login", {
              method: "POST",
              body: { username: "admin", password: "backup-test-password" },
            })
          ).status,
          200,
        );
        assert.ok(await AuthSession.countDocuments());
        await backup.restore(prepared.ticket, original.buffer, true);
        assert.equal((await ops.state()).mode, "ready");
        assert.equal((await User.findById(player._id)).displayName, "Player");
        assert.equal(
          (await Year.findOne({ year: 2026, isTestData: false })).status,
          "active",
        );
        assert.equal(
          (await Year.findOne({ year: 2027, isTestData: false })).status,
          "planned",
        );
        assert.equal(await AuthSession.countDocuments(), 0);
        assert.equal((await GameCategory.findById(category._id)).name, "Brettspiel");
        assert.deepEqual((await Game.findById(game._id)).categoryIds.map(String), [String(category._id)]);
        assert.equal(
          (await Evening.findById(evening._id)).games[0].scores[0].points,
          42,
        );
        const raw = await Evening.collection.findOne(
          { _id: evening._id },
          { promoteValues: false },
        );
        assert.equal(raw.importedLegacyValue._bsontype, "Long");
        const roundtrip = format.decode((await backup.capture()).buffer).payload
          .data;
        for (const user of roundtrip.users) delete user.authEpoch;
        assert.equal(
          format.EJSON.stringify(roundtrip, { relaxed: false }),
          format.EJSON.stringify(decoded.payload.data, { relaxed: false }),
        );
        assert.equal(
          (await request("/backups/status", { user: admin })).status,
          401,
        );
        assert.equal(
          (
            await request("/backups/status", {
              user: await User.findById(admin._id),
            })
          ).status,
          200,
        );
        assert.deepEqual(
          await backup.restore(prepared.ticket, original.buffer, true),
          { restored: true },
        );
      },
    );

    await t.test(
      "invalid files, missing admins, checksums and duplicate unique keys are rejected without mutations",
      async () => {
        const { actor } = await seed();
        const original = await backup.exportBackup(actor);
        const before = await User.collection.find({}).toArray();
        await assert.rejects(backup.inspect(Buffer.from("not gzip")), {
          status: 400,
        });
        const tampered = JSON.parse(gunzipSync(original.buffer).toString());
        tampered.payload.scope = "live";
        await assert.rejects(
          backup.inspect(gzipSync(JSON.stringify(tampered))),
          { status: 400 },
        );
        const { payload } = format.decode(original.buffer);
        payload.data.users = payload.data.users.filter(
          (user) => user.role !== "admin",
        );
        await assert.rejects(backup.inspect(format.encode(payload).buffer), {
          status: 400,
        });
        const duplicate = format.decode(original.buffer).payload;
        duplicate.data.users[1].username = duplicate.data.users[0].username;
        await assert.rejects(backup.inspect(format.encode(duplicate).buffer), {
          status: 400,
        });
        assert.equal(await User.countDocuments(), 2);
        assert.deepEqual(await User.collection.find({}).toArray(), before);
        assert.equal((await ops.state()).mode, "ready");
      },
    );

    await t.test(
      "HTTP endpoints enforce admin permissions, validate uploads and keep prepare/cancel resumable",
      async () => {
        const { admin, player } = await seed();
        assert.equal((await request("/backups/status")).status, 401);
        assert.equal(
          (await request("/backups/status", { user: player })).status,
          403,
        );
        assert.equal(
          (await request("/backups/export", { user: player, method: "POST" }))
            .status,
          403,
        );
        assert.equal(
          (
            await request("/backups/inspect", {
              user: admin,
              method: "POST",
              body: form(Buffer.from("bad")),
            })
          ).status,
          400,
        );
        const exported = await request("/backups/export", {
          user: admin,
          method: "POST",
        });
        assert.equal(exported.status, 200);
        assert.equal(
          (
            await request("/backups/inspect", {
              user: admin,
              method: "POST",
              body: form(exported.data),
            })
          ).status,
          200,
        );
        const prepared = await request("/backups/prepare", {
          user: admin,
          method: "POST",
          body: form(exported.data),
        });
        assert.equal(prepared.status, 200);
        assert.ok(prepared.ticket);
        assert.equal(
          (
            await request("/backups/restore", {
              method: "POST",
              body: form(exported.data, true),
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await request("/backups/restore", {
              method: "POST",
              ticket: prepared.ticket,
              body: form(exported.data),
            })
          ).status,
          400,
        );
        const status = await request("/backups/status", { user: admin });
        assert.ok(status.data.pending.ticket);
        const resumed = await request("/backups/prepare", {
          user: admin,
          method: "POST",
          body: form(exported.data),
        });
        assert.deepEqual(resumed.data, prepared.data);
        assert.equal(
          (
            await request("/backups/cancel", {
              method: "POST",
              ticket: status.data.pending.ticket,
            })
          ).status,
          200,
        );
        assert.equal((await ops.state()).mode, "ready");
      },
    );

    await t.test(
      "failed insertion rolls back all deletions and leaves current data intact",
      async (sub) => {
        const { admin, actor } = await seed();
        const original = await backup.exportBackup(actor);
        await User.updateOne(
          { _id: admin._id },
          { $set: { displayName: "Newer admin name" } },
        );
        const prepared = await backup.prepare(actor, original.buffer);
        const originalInsert = Game.collection.insertMany;
        // Force a genuine MongoDB duplicate-key error after users were inserted.
        sub.mock.method(Game.collection, "insertMany", async (docs, options) =>
          originalInsert.call(
            Game.collection,
            [
              { _id: docs[0]._id, name: "duplicate" },
              { _id: docs[0]._id, name: "duplicate" },
            ],
            options,
          ),
        );
        const archive = format.decode(original.buffer).payload;
        archive.data.games = [
          { _id: new mongoose.Types.ObjectId(), name: "A game" },
        ];
        // Reprepare with the exact archive that will fail, keeping safety separate.
        await backup.cancel(prepared.ticket);
        const failing = format.encode(archive);
        const retry = await backup.prepare(actor, failing.buffer);
        await assert.rejects(
          backup.restore(retry.ticket, failing.buffer, true),
          { code: 11000 },
        );
        assert.equal(
          (await User.findById(admin._id)).displayName,
          "Newer admin name",
        );
        assert.equal(await Game.countDocuments(), 0);
        assert.equal((await ops.state()).mode, "ready");
      },
    );

    await t.test(
      "pending requests drain before maintenance and new writes stay blocked",
      async () => {
        const { admin, actor } = await seed();
        const slow = request("/slow", { user: admin });
        while (!(await ops.state()).operations.length)
          await new Promise((resolve) => setTimeout(resolve, 5));
        const exporting = backup.exportBackup(actor);
        while ((await ops.state()).mode !== "maintenance")
          await new Promise((resolve) => setTimeout(resolve, 5));
        assert.equal(
          (
            await request(`/users/${admin._id}`, {
              method: "PATCH",
              user: admin,
              body: { displayName: "No" },
            })
          ).status,
          423,
        );
        assert.equal((await slow).status, 200);
        assert.ok((await exporting).buffer.length);
        assert.equal((await ops.state()).operations.length, 0);
        assert.equal((await ops.state()).mode, "ready");
      },
    );

    await t.test(
      "out-of-app changes after safety capture block restore, and feature disabled performs no setup",
      async () => {
        const { actor, player } = await seed();
        const original = await backup.exportBackup(actor);
        const prepared = await backup.prepare(actor, original.buffer);
        await User.updateOne(
          { _id: player._id },
          { $set: { displayName: "External change" } },
        );
        await assert.rejects(
          backup.restore(prepared.ticket, original.buffer, true),
          { status: 409 },
        );
        assert.equal(
          (await User.findById(player._id)).displayName,
          "External change",
        );
        process.env.ADMIN_BACKUPS_ENABLED = "false";
        const before = await ops.state();
        assert.deepEqual(await backup.status(actor), {
          enabled: false,
          mode: "disabled",
        });
        await assert.rejects(backup.exportBackup(actor), { status: 503 });
        assert.deepEqual(await ops.state(), before);
        process.env.ADMIN_BACKUPS_ENABLED = "true";
      },
    );

    await t.test(
      "profile gallery excludes occupied images in every scope and respects pagination",
      async (sub) => {
        const { admin, player } = await seed();
        const prefix = `spielabend/users/${admin._id}/`;
        const assets = ["used", "inactive", "test", "urlonly", "free"].map(
          (name) => ({
            public_id: prefix + name,
            secure_url: `https://res.cloudinary.com/isolated/image/upload/v1/${prefix}${name}.jpg`,
            version: 2,
          }),
        );
        cloudinary.config({ cloud_name: "isolated" });
        await User.updateOne(
          { _id: admin._id },
          { $set: { profileImagePublicId: assets[0].public_id } },
        );
        await User.updateOne(
          { _id: player._id },
          {
            $set: { profileImagePublicId: assets[1].public_id, active: false },
          },
        );
        await User.create({
          username: "test_user",
          displayName: "Test User",
          passwordHash: "hash",
          isTestData: true,
          profileImagePublicId: assets[2].public_id,
        });
        await User.create({
          username: "url_user",
          displayName: "URL User",
          passwordHash: "hash",
          profileImageUrl: assets[3].secure_url,
        });
        sub.mock.method(cloudinary.api, "resources", async (options) => {
          assert.equal(options.prefix, "spielabend/users/");
          assert.equal(options.next_cursor, "page-two");
          return { resources: assets, next_cursor: "page-three" };
        });
        const result = await images.listFree("page-two");
        assert.deepEqual(
          result.images.map((image) => image.publicId),
          [assets[4].public_id],
        );
        assert.equal(result.nextCursor, "page-three");
      },
    );

    await t.test(
      "concurrent profile assignment only lets one profile claim a free image",
      async (sub) => {
        const { admin, player } = await seed();
        const publicId = `spielabend/users/${admin._id}/free`;
        sub.mock.method(cloudinary.api, "resource", async () => ({
          public_id: publicId,
          secure_url: `https://res.cloudinary.com/isolated/image/upload/v1/${publicId}.jpg`,
        }));
        const choose = (user) =>
          images.select({
            user: admin,
            params: { id: String(user._id) },
            isTestMode: false,
            body: { publicId, expectedImage: images.imageKey(user) },
          });
        const result = await Promise.allSettled([
          choose(admin),
          choose(player),
        ]);
        assert.equal(
          result.filter((entry) => entry.status === "fulfilled").length,
          1,
        );
        assert.equal(
          result.find((entry) => entry.status === "rejected").reason.status,
          409,
        );
        assert.equal(
          await User.countDocuments({ profileImagePublicId: publicId }),
          1,
        );
      },
    );

    await t.test(
      "removal changes the association before cleanup and never deletes an image used elsewhere",
      async (sub) => {
        const { admin, player } = await seed();
        const publicId = `spielabend/users/${admin._id}/shared-legacy`;
        await User.updateMany(
          {},
          {
            $set: {
              profileImagePublicId: publicId,
              profileImageUrl: "https://example.invalid/shared.jpg",
            },
          },
        );
        let deletes = 0;
        sub.mock.method(uploadService, "deleteFromCloudinary", async () => {
          deletes += 1;
        });
        const current = await User.findById(admin._id);
        const changed = await images.setImage(
          { user: admin, params: { id: String(admin._id) }, isTestMode: false },
          {
            publicId: null,
            url: null,
            expectedImage: images.imageKey(current),
          },
        );
        await images.afterChange(changed);
        assert.equal(deletes, 0);
        assert.equal(
          (await User.findById(player._id)).profileImagePublicId,
          publicId,
        );
        assert.equal(
          (await User.findById(admin._id)).profileImagePublicId,
          undefined,
        );
      },
    );

    await t.test(
      "stale avatar dialogs cannot overwrite newer profile images and a deleted image cannot be selected",
      async (sub) => {
        const { admin } = await seed();
        const oldKey = images.imageKey(admin);
        await User.updateOne(
          { _id: admin._id },
          {
            $set: {
              profileImagePublicId: `spielabend/users/${admin._id}/newer`,
            },
          },
        );
        await assert.rejects(
          images.setImage(
            {
              user: admin,
              params: { id: String(admin._id) },
              isTestMode: false,
            },
            { publicId: null, url: null, expectedImage: oldKey },
          ),
          { status: 409 },
        );
        sub.mock.method(cloudinary.api, "resource", async () => {
          throw { http_code: 404 };
        });
        const current = await User.findById(admin._id);
        await assert.rejects(
          images.select({
            user: admin,
            params: { id: String(admin._id) },
            isTestMode: false,
            body: {
              publicId: `spielabend/users/${admin._id}/gone`,
              expectedImage: images.imageKey(current),
            },
          }),
          { status: 409 },
        );
        assert.equal(
          (await User.findById(admin._id)).profileImagePublicId,
          `spielabend/users/${admin._id}/newer`,
        );
      },
    );

    await t.test(
      "failed avatar persistence retains the previous image and only cleans the unassigned upload",
      async (sub) => {
        const { admin } = await seed();
        const oldId = `spielabend/users/${admin._id}/old`;
        await User.updateOne(
          { _id: admin._id },
          {
            $set: {
              profileImagePublicId: oldId,
              profileImageUrl: "https://example.invalid/old.jpg",
            },
          },
        );
        let newId;
        const removed = [];
        sub.mock.method(
          uploadService,
          "uploadToCloudinary",
          async (file, folder, name) => {
            assert.equal(folder, `spielabend/users/${admin._id}`);
            assert.match(name, /^avatar-[a-f0-9]{32}$/);
            newId = `${folder}/${name}`;
            return {
              public_id: newId,
              secure_url: "https://example.invalid/new.jpg",
            };
          },
        );
        sub.mock.method(
          uploadService,
          "deleteFromCloudinary",
          async (publicId) => removed.push(publicId),
        );
        sub.mock.method(User.prototype, "save", async () => {
          throw new Error("Simulated save failure");
        });
        await assert.rejects(
          images.upload({
            user: admin,
            params: { id: String(admin._id) },
            body: {},
            file: { path: "isolated-file" },
            isTestMode: false,
          }),
          /Simulated save failure/,
        );
        assert.equal(
          (await User.findById(admin._id)).profileImagePublicId,
          oldId,
        );
        assert.deepEqual(removed, [newId]);
      },
    );

    await t.test(
      "selection and file cleanup cannot create a dangling profile reference",
      async (sub) => {
        const { admin } = await seed();
        const publicId = `spielabend/users/${admin._id}/free-race`;
        let exists = true;
        sub.mock.method(uploadService, "deleteFromCloudinary", async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
          exists = false;
        });
        sub.mock.method(cloudinary.api, "resource", async () => {
          if (!exists) throw { http_code: 404 };
          return {
            public_id: publicId,
            secure_url: "https://example.invalid/free.jpg",
          };
        });
        await Promise.allSettled([
          images.cleanup(publicId),
          images.select({
            user: admin,
            params: { id: String(admin._id) },
            isTestMode: false,
            body: { publicId, expectedImage: images.imageKey(admin) },
          }),
        ]);
        const current = await User.findById(admin._id);
        if (current.profileImagePublicId) assert.equal(exists, true);
        else assert.equal(exists, false);
      },
    );

    await t.test(
      "profile endpoints reject players, out-of-scope targets and roles changed since authentication",
      async (sub) => {
        const { admin, player } = await seed();
        const publicId = `spielabend/users/${admin._id}/free`;
        assert.equal(
          (await request("/users/profile-images", { user: player })).status,
          403,
        );
        assert.equal(
          (
            await request(`/users/${admin._id}/avatar/selection`, {
              user: player,
              method: "PATCH",
              body: { publicId, expectedImage: images.imageKey(admin) },
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await request(`/users/${player._id}/avatar/selection`, {
              user: admin,
              method: "PATCH",
              body: {
                publicId: "https://invalid.example/image",
                expectedImage: images.imageKey(player),
              },
            })
          ).status,
          400,
        );
        sub.mock.method(cloudinary.api, "resource", async () => ({
          public_id: publicId,
          secure_url: "https://example.invalid/free.jpg",
        }));
        await assert.rejects(
          images.select({
            user: admin,
            params: { id: String(player._id) },
            isTestMode: true,
            body: { publicId, expectedImage: images.imageKey(player) },
          }),
          { status: 404 },
        );
        await User.updateOne({ _id: admin._id }, { $set: { role: "spieler" } });
        await assert.rejects(
          images.select({
            user: admin,
            params: { id: String(player._id) },
            isTestMode: false,
            body: { publicId, expectedImage: images.imageKey(player) },
          }),
          { status: 403 },
        );
      },
    );

    await t.test(
      "missing images are reported as warnings and do not remove existing backup associations",
      async (sub) => {
        const { admin, actor } = await seed();
        const publicId = `spielabend/users/${admin._id}/missing`;
        await User.updateOne(
          { _id: admin._id },
          { $set: { profileImagePublicId: publicId } },
        );
        cloudinary.config({
          cloud_name: "isolated",
          api_key: "isolated-never-sent",
        });
        sub.mock.method(cloudinary.api, "resources_by_ids", async () => ({
          resources: [],
        }));
        const archive = await backup.exportBackup(actor);
        const preview = await backup.inspect(archive.buffer);
        assert.ok(
          preview.warnings.some((warning) =>
            warning.includes("1 Profilbilder fehlen"),
          ),
        );
        assert.equal(
          (await User.findById(admin._id)).profileImagePublicId,
          publicId,
        );
        cloudinary.config({ api_key: undefined });
      },
    );

    await t.test(
      "offline recovery only populates a new empty database and refuses an existing target",
      async () => {
        const { actor } = await seed();
        const archive = await backup.exportBackup(actor);
        const directory = await fs.mkdtemp(
          path.join(os.tmpdir(), "cavegames-offline-test-"),
        );
        const filename = path.join(directory, "backup.json.gz");
        const targetName = "cavegames_offline_recovery_test";
        await fs.writeFile(filename, archive.buffer);
        const options = {
          cwd: path.resolve(__dirname, ".."),
          timeout: 30_000,
          env: {
            ...process.env,
            MONGODB_URI: replica.getUri(targetName),
            CONFIRM_BACKUP_NEW_DATABASE: "yes",
            CONFIRM_ALL_APP_INSTANCES_STOPPED: "yes",
          },
        };
        try {
          await execFile(
            process.execPath,
            ["scripts/restoreBackup.js", filename],
            options,
          );
          const target = mongoose.connection.getClient().db(targetName);
          assert.equal(await target.collection("users").countDocuments(), 2);
          assert.equal(
            await target
              .collection(AuthSession.collection.collectionName)
              .countDocuments(),
            0,
          );
          assert.equal(
            (
              await target
                .collection(ops.COLLECTION)
                .findOne({ _id: ops.CONTROL_ID })
            ).mode,
            "ready",
          );
          await assert.rejects(
            execFile(
              process.execPath,
              ["scripts/restoreBackup.js", filename],
              options,
            ),
            /Zieldatenbank ist nicht leer/,
          );
          assert.equal(await target.collection("users").countDocuments(), 2);
        } finally {
          await fs.unlink(filename);
          await fs.rmdir(directory);
        }
      },
    );

    await t.test(
      "an uncertain commit retains maintenance even when its atomic success marker is present",
      async (sub) => {
        const { actor, player } = await seed();
        const archive = await backup.exportBackup(actor);
        await User.updateOne(
          { _id: player._id },
          { $set: { displayName: "Newer name" } },
        );
        const prepared = await backup.prepare(actor, archive.buffer);
        const client = mongoose.connection.getClient();
        const originalStart = client.startSession.bind(client);
        sub.mock.method(client, "startSession", (...args) => {
          const session = originalStart(...args);
          const transact = session.withTransaction.bind(session);
          session.withTransaction = async (...transactionArgs) => {
            const result = await transact(...transactionArgs);
            if ((await ops.state()).phase === "restore") {
              const error = new Error("Simulated lost commit acknowledgement");
              error.hasErrorLabel = (label) =>
                label === "UnknownTransactionCommitResult";
              throw error;
            }
            return result;
          };
          return session;
        });
        await assert.rejects(
          backup.restore(prepared.ticket, archive.buffer, true),
          /lost commit acknowledgement/,
        );
        assert.equal((await User.findById(player._id)).displayName, "Player");
        assert.equal((await ops.state()).phase, "restore");
        assert.deepEqual(await backup.result(prepared.ticket), {
          restored: true,
          requiresRecovery: true,
        });
        await assert.rejects(
          backup.restore(prepared.ticket, archive.buffer, true),
          { status: 423 },
        );
        await assert.rejects(backup.cancel(prepared.ticket));
      },
    );
    await t.test(
      "an aborted connection stays admitted until its controller finishes, then releases cleanly",
      async () => {
        const { actor, admin, player } = await seed();
        const controller = new AbortController();
        const starts = request.slowStarts();
        const pending = request(`/slow?touch=${player._id}`, {
          user: admin,
          signal: controller.signal,
        }).catch((error) => error);
        while (request.slowStarts() === starts)
          await new Promise((resolve) => setTimeout(resolve, 5));
        controller.abort();
        assert.equal((await pending).name, "AbortError");
        const archive = await backup.exportBackup(actor);
        const restored = format
          .decode(archive.buffer)
          .payload.data.users.find(
            (user) => String(user._id) === String(player._id),
          );
        assert.equal(restored.displayName, "Completed request");
        assert.equal((await ops.state()).operations.length, 0);
        assert.equal((await ops.state()).mode, "ready");
      },
    );
    await t.test(
      "work after sending a response still drains before a backup is captured",
      async () => {
        const { actor, admin, player } = await seed();
        assert.equal(
          (
            await request(`/after-response?touch=${player._id}`, {
              user: admin,
            })
          ).status,
          200,
        );
        const archive = await backup.exportBackup(actor);
        const saved = format
          .decode(archive.buffer)
          .payload.data.users.find(
            (user) => String(user._id) === String(player._id),
          );
        assert.equal(saved.displayName, "Completed after response");
        assert.equal((await ops.state()).operations.length, 0);
      },
    );
  },
);
