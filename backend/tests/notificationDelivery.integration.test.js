const test = require("node:test");
const assert = require("node:assert/strict");
const webPush = require("web-push");
const { integrationDatabase, seed, routeServer } = require("./helpers/backupIntegrationFixture");
const PushSubscription = require("../models/PushSubscription");
const NotificationPreference = require("../models/NotificationPreference");
const NotificationDelivery = require("../models/NotificationDelivery");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const Year = require("../models/Year");
const { getNotificationPlan, notifyPollOnce } = require("../scripts/notifyPoll");
const push = require("../services/pushNotificationService");
const scheduler = require("../services/notificationScheduler");

test("push delivery and diagnostics with isolated MongoDB and no external push traffic", async (t) => {
  await integrationDatabase(t);
  const request = await routeServer(t);
  const { admin, player } = await seed();
  const original = Object.fromEntries(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "NOTIFICATION_TIMEZONE"].map((key) => [key, process.env[key]]));
  const keys = webPush.generateVAPIDKeys();
  Object.assign(process.env, { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: "mailto:push@example.test", NOTIFICATION_TIMEZONE: "Europe/Zurich" });
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const calls = [];
  let failure = null;
  t.mock.method(webPush, "sendNotification", async (subscription, payload, options) => {
    calls.push({ subscription, payload: JSON.parse(payload), options });
    if (failure) throw Object.assign(new Error("simulated provider failure"), { statusCode: failure });
    return { statusCode: 201 };
  });
  const endpoint = (name) => `https://push.example.test/${name}`;
  const subscribe = (user, name) => PushSubscription.create({ userId: user._id, endpoint: endpoint(name),
    keys: { p256dh: "fake-public", auth: "fake-auth" } });
  const reset = async () => {
    calls.length = 0;
    failure = null;
    await Promise.all([PushSubscription, NotificationPreference, NotificationDelivery, Evening, Poll].map((Model) => Model.deleteMany({})));
  };

  await t.test("validates VAPID settings including whether public and private keys belong together", () => {
    assert.equal(push.getPushConfiguration().configured, true);
    process.env.VAPID_PRIVATE_KEY = webPush.generateVAPIDKeys().privateKey;
    assert.equal(push.getPushConfiguration().configurationError, "invalid-vapid-settings");
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    delete process.env.VAPID_SUBJECT;
    assert.equal(push.getPushConfiguration().configurationError, "missing-vapid-settings");
    process.env.VAPID_SUBJECT = "mailto:push@example.test";
    assert.equal(push.configureWebPush(), true);
  });

  await t.test("status is authenticated, validates input and checks the current account's registration", async () => {
    await reset();
    assert.equal((await request("/notifications/subscriptions/status", { method: "POST", body: { endpoint: endpoint("admin") } })).status, 401);
    assert.equal((await request("/notifications/subscriptions/status", { user: admin, method: "POST", body: {} })).status, 400);
    await subscribe(admin, "admin");
    const status = await request("/notifications/subscriptions/status", { user: admin, method: "POST", body: { endpoint: endpoint("admin") } });
    assert.equal(status.status, 200);
    assert.equal(status.data.registered, true);
    assert.equal(status.data.configured, true);
    assert.equal(status.data.publicKey, keys.publicKey);
    assert.equal(JSON.stringify(status.data).includes(keys.privateKey), false);
    const other = await request("/notifications/subscriptions/status", { user: player, method: "POST", body: { endpoint: endpoint("admin") } });
    assert.equal(other.data.registered, false);
  });

  await t.test("test push only sends to the requested own device, handles expiry and limits repeated requests", async () => {
    await reset();
    await subscribe(admin, "admin");
    await subscribe(admin, "admin-other-device");
    await subscribe(player, "player");
    await NotificationPreference.create({ userId: admin._id, pollCreated: false });
    const send = (name) => request("/notifications/test", { user: admin, method: "POST", body: { endpoint: endpoint(name) } });
    assert.equal((await send("player")).status, 404);
    assert.equal(calls.length, 0);
    assert.equal((await send("admin")).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].subscription.endpoint, endpoint("admin"));
    assert.equal(calls[0].options.timeout, 10_000);
    assert.equal(calls[0].options.TTL, 300);
    failure = 410;
    assert.equal((await send("admin")).status, 410);
    assert.equal(await PushSubscription.exists({ userId: admin._id, endpoint: endpoint("admin") }), null);
    assert.equal((await send("admin-other-device")).status, 429);
    assert.equal(calls.length, 2);
  });

  await t.test("provider rejection is reported without deleting a usable subscription", async () => {
    await reset();
    await subscribe(player, "player");
    failure = 403;
    const result = await request("/notifications/test", { user: player, method: "POST", body: { endpoint: endpoint("player") } });
    assert.equal(result.status, 502);
    assert.equal(result.data.statusCode, 403);
    assert.equal(result.data.reason, "push-service-error");
    assert.ok(await PushSubscription.exists({ userId: player._id }));
  });

  await t.test("poll creation excludes its creator, respects preferences and never sends for test data", async () => {
    await reset();
    await subscribe(admin, "admin");
    await subscribe(player, "player");
    const message = { pollId: "poll-1", creatorId: admin._id, spieljahr: 2026 };
    const result = await push.sendPollCreatedNotification(message);
    assert.equal(result.sent, 1);
    assert.equal(calls[0].subscription.endpoint, endpoint("player"));
    await NotificationPreference.create({ userId: player._id, pollCreated: false });
    assert.equal((await push.sendPollCreatedNotification(message)).sent, 0);
    assert.equal((await push.sendPollCreatedNotification({ ...message, isTestData: true })).skipped, true);
    assert.equal(calls.length, 1);
  });

  await t.test("new poll options notify existing voters too, respecting preferences and test mode", async () => {
    await reset();
    await subscribe(admin, "admin");
    await subscribe(player, "player");
    const message = { pollId: "poll-1", actorId: admin._id, spieljahr: 2090 };
    assert.equal((await push.sendPollUpdatedNotification(message)).sent, 1);
    assert.equal(calls[0].subscription.endpoint, endpoint("player"));
    assert.equal(calls[0].payload.title, "Termin-Umfrage geändert");
    assert.match(calls[0].payload.body, /2090.*neue Terminvorschläge/);
    assert.equal(calls[0].payload.url, "/umfragen?poll=poll-1");
    assert.equal(calls[0].payload.tag, "poll-updated-poll-1");
    assert.equal(calls[0].payload.badge, "/icons/notification-badge.png");
    await NotificationPreference.create({ userId: player._id, pollCreated: false });
    assert.equal((await push.sendPollUpdatedNotification(message)).sent, 0);
    assert.equal((await push.sendPollUpdatedNotification({ ...message, isTestData: true })).skipped, true);
    assert.equal(calls.length, 1);
  });

  await t.test("week-ahead reminders only send for fixed real evenings on the target day and deduplicate", async () => {
    await reset();
    await subscribe(admin, "admin");
    await subscribe(player, "player");
    await NotificationPreference.create({ userId: admin._id, eveningUpcoming: false });
    const date = new Date("2026-12-16T18:00:00Z");
    await Evening.create([
      { spieljahr: 2026, status: "fixiert", date, participantIds: [player._id] },
      { spieljahr: 2026, status: "offen", date },
      { spieljahr: 2026, status: "fixiert", date, isTestData: true },
      { spieljahr: 2026, status: "fixiert", date: new Date("2026-12-15T18:00:00Z") },
    ]);
    const now = new Date("2026-12-09T17:30:00Z");
    const first = await scheduler.runNotificationScheduler(now);
    assert.equal(first.upcomingEvenings, 1);
    assert.equal(first.pollReminders, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].subscription.endpoint, endpoint("player"));
    assert.match(calls[0].payload.body, /als dabei/);
    assert.equal((await scheduler.runNotificationScheduler(now)).upcomingEvenings, 0);
    assert.equal(calls.length, 1);
    assert.equal(await NotificationDelivery.countDocuments({ sentAt: { $exists: true } }), 1);
  });

  await t.test("weekly poll reminders exclude declines and legacy voters, then include withdrawn answers", async () => {
    await reset();
    await subscribe(admin, "admin");
    await subscribe(player, "player");
    const poll = await Poll.create({ eveningId: new (require("mongoose").Types.ObjectId)(), createdBy: admin._id,
      options: [{ date: "2026-12-10T18:00:00Z", votes: [admin._id] }],
      responses: [{ userId: player._id, status: "unavailable" }] });
    const now = new Date("2026-12-14T18:00:00Z");
    assert.equal(await scheduler.sendOpenPollReminders(now), 0);
    assert.equal(calls.length, 0);
    poll.responses = [];
    await poll.save();
    assert.equal(await scheduler.sendOpenPollReminders(now), 1);
    assert.equal(calls[0].subscription.endpoint, endpoint("player"));
    assert.equal(await scheduler.sendOpenPollReminders(now), 0);
    assert.equal(calls.length, 1);
  });

  await t.test("failed scheduled delivery can retry and is only recorded after acceptance", async () => {
    await reset();
    await subscribe(player, "player");
    const job = { userId: player._id, category: "eveningUpcoming", entityId: "evening-1", periodKey: "2026-12-16",
      payload: { title: "Test" } };
    failure = 503;
    assert.equal((await scheduler.deliverScheduledNotification(job)).delivered, false);
    assert.equal(await NotificationDelivery.countDocuments(), 0);
    failure = null;
    assert.equal((await scheduler.deliverScheduledNotification(job)).delivered, true);
    assert.equal((await scheduler.deliverScheduledNotification(job)).reason, "already-delivered");
    assert.equal(calls.length, 2);
  });

  await t.test("manual poll recovery previews without sending, includes the creator and deduplicates concurrent runs", async () => {
    await reset();
    await Year.create({ year: 2026, status: "active" });
    await subscribe(admin, "admin");
    await subscribe(player, "player");
    const evening = await Evening.create({ spieljahr: 2026, status: "offen" });
    const poll = await Poll.create({ eveningId: evening._id, createdBy: admin._id, options: [] });
    evening.pollId = poll._id;
    await evening.save();
    const plan = await getNotificationPlan(poll._id);
    assert.equal(plan.pendingUserIds.length, 2);
    assert.equal(plan.devices, 2);
    assert.equal(calls.length, 0);
    assert.equal(await NotificationDelivery.countDocuments(), 0);
    const results = await Promise.all([notifyPollOnce(poll._id), notifyPollOnce(poll._id)]);
    assert.equal(results.reduce((sum, result) => sum + result.sentUsers, 0), 2);
    assert.deepEqual(calls.map((call) => call.subscription.endpoint).sort(), [endpoint("admin"), endpoint("player")].sort());
    assert.equal((await notifyPollOnce(poll._id)).sentUsers, 0);
    assert.equal((await getNotificationPlan(poll._id)).alreadySentUsers, 2);
    assert.equal(calls.length, 2);
  });

  await t.test("manual poll recovery respects preferences, rejects test/finalized/archived polls and retries failures", async () => {
    await reset();
    await subscribe(admin, "admin");
    await subscribe(player, "player");
    await NotificationPreference.create({ userId: admin._id, pollCreated: false });
    const evening = await Evening.create({ spieljahr: 2026, status: "offen" });
    const poll = await Poll.create({ eveningId: evening._id, createdBy: admin._id, options: [] });
    evening.pollId = poll._id;
    await evening.save();
    assert.equal((await getNotificationPlan(poll._id)).pendingUserIds.length, 1);
    failure = 503;
    assert.equal((await notifyPollOnce(poll._id)).notSentUsers, 1);
    assert.equal(await NotificationDelivery.countDocuments(), 0);
    failure = null;
    assert.equal((await notifyPollOnce(poll._id)).sentUsers, 1);
    assert.ok(calls.every((call) => call.subscription.endpoint === endpoint("player")));
    await Poll.updateOne({ _id: poll._id }, { $set: { isTestData: true } });
    await assert.rejects(getNotificationPlan(poll._id), /Keine offene echte Umfrage/);
    await Poll.updateOne({ _id: poll._id }, { $set: { isTestData: false, finalizedOption: new Date() } });
    await assert.rejects(getNotificationPlan(poll._id), /Keine offene echte Umfrage/);
    await Poll.updateOne({ _id: poll._id }, { $unset: { finalizedOption: "" } });
    await Year.updateOne({ year: 2026 }, { $set: { status: "closed" } });
    await assert.rejects(getNotificationPlan(poll._id), /aktiven oder geplanten/);
  });
});
