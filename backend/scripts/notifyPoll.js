// Manual recovery only. Never imported by the server and never loads .env.
const mongoose = require("mongoose");
const Poll = require("../models/Poll");
const Evening = require("../models/Evening");
const Year = require("../models/Year");
const PushSubscription = require("../models/PushSubscription");
const NotificationDelivery = require("../models/NotificationDelivery");
const { buildPollCreatedPayload, getEligibleUsersForCategory, getPushConfiguration } = require("../services/pushNotificationService");
const { deliverScheduledNotification } = require("../services/notificationScheduler");
const { withAppOperation } = require("../services/appOperationService");

const PERIOD_KEY = "manual-poll-created-once-v1";
const realData = { isTestData: { $ne: true } };

async function getNotificationPlan(pollId) {
  if (!mongoose.isObjectIdOrHexString(pollId)) throw new Error("Eine gültige --poll-id ist erforderlich.");
  const poll = await Poll.findOne({ _id: pollId, finalizedOption: null, ...realData }).lean();
  if (!poll) throw new Error("Keine offene echte Umfrage mit dieser ID gefunden.");
  const evening = await Evening.findOne({ _id: poll.eveningId, pollId: poll._id, status: "offen", ...realData }).lean();
  if (!evening || !await Year.exists({ year: evening.spieljahr, status: { $in: ["active", "planned"] }, ...realData })) {
    throw new Error("Die Umfrage gehört zu keinem offenen Abend in einem aktiven oder geplanten Spieljahr.");
  }
  // Intentionally includes the creator for this explicitly requested recovery.
  const users = await getEligibleUsersForCategory({ category: "pollCreated" });
  const userIds = users.map((user) => user._id);
  const [subscriptions, deliveries] = await Promise.all([
    PushSubscription.find({ userId: { $in: userIds } }).select("userId").lean(),
    NotificationDelivery.find({ category: "pollCreated", entityId: String(poll._id), periodKey: PERIOD_KEY }).select("userId sentAt").lean(),
  ]);
  const subscribed = new Set(subscriptions.map((subscription) => String(subscription.userId)));
  const claimed = new Set(deliveries.map((delivery) => String(delivery.userId)));
  const pendingUserIds = userIds.filter((id) => subscribed.has(String(id)) && !claimed.has(String(id)));
  return {
    pollId: String(poll._id),
    spieljahr: evening.spieljahr,
    payload: buildPollCreatedPayload({ pollId: poll._id, spieljahr: evening.spieljahr }),
    eligibleUsers: users.length,
    subscribedUsers: subscribed.size,
    devices: subscriptions.length,
    alreadySentUsers: deliveries.filter((delivery) => delivery.sentAt).length,
    inProgressUsers: deliveries.filter((delivery) => !delivery.sentAt).length,
    pendingUserIds,
  };
}

async function notifyPollOnce(pollId) {
  return withAppOperation("manual-poll-notification", async () => {
    if (!getPushConfiguration().configured) throw new Error("VAPID-Konfiguration fehlt oder ist ungültig. Auf Railway mit den Live-Variablen ausführen.");
    const indexes = await NotificationDelivery.collection.indexes();
    const receiptFields = ["userId", "category", "entityId", "periodKey"];
    if (!indexes.some((index) => index.unique && Object.keys(index.key).length === 4 && receiptFields.every((field) => index.key[field] === 1))) {
      throw new Error("Der eindeutige Zustellungsindex fehlt. Kein Versand gestartet.");
    }
    const plan = await getNotificationPlan(pollId);
    const summary = { sentUsers: 0, notSentUsers: 0, alreadySentUsers: plan.alreadySentUsers, inProgressUsers: plan.inProgressUsers };
    for (const userId of plan.pendingUserIds) {
      const result = await deliverScheduledNotification({ userId, category: "pollCreated", entityId: plan.pollId,
        periodKey: PERIOD_KEY, payload: plan.payload });
      if (result.delivered) summary.sentUsers++;
      else if (result.reason === "already-delivered") summary.inProgressUsers++;
      else summary.notSentUsers++;
    }
    return summary;
  });
}

async function main(args = process.argv.slice(2)) {
  if (args.includes("--help")) {
    console.log("Vorschau: node scripts/notifyPoll.js --poll-id UMFRAGE_ID\nVersand:  node scripts/notifyPoll.js --poll-id UMFRAGE_ID --send\nOffene Umfragen anzeigen: node scripts/notifyPoll.js --list");
    return;
  }
  const list = args.length === 1 && args[0] === "--list";
  const pollArgs = args[0] === "--poll-id" && mongoose.isObjectIdOrHexString(args[1]) &&
    (args.length === 2 || (args.length === 3 && args[2] === "--send"));
  if (!list && !pollArgs) throw new Error("Aufruf ungültig. Mit --help die verfügbaren Befehle anzeigen.");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI fehlt. Mit den Railway-Service-Variablen ausführen.");
  try {
    await mongoose.connect(process.env.MONGODB_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10_000 });
    if (list) {
      const polls = await Poll.find({ finalizedOption: null, ...realData }).select("_id createdAt").sort({ createdAt: -1 }).lean();
      console.log(JSON.stringify(polls, null, 2));
      return;
    }
    const plan = await getNotificationPlan(args[1]);
    const { pendingUserIds, ...preview } = plan;
    console.log(JSON.stringify({ ...preview, pendingUsers: pendingUserIds.length, pushConfigured: getPushConfiguration().configured }, null, 2));
    if (!args.includes("--send")) {
      console.log("Nur Vorschau. Für den einmaligen Versand --send ergänzen.");
      return;
    }
    const summary = await notifyPollOnce(args[1]);
    console.log(JSON.stringify(summary, null, 2));
    if (summary.notSentUsers || summary.inProgressUsers) process.exitCode = 2;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) main().catch((error) => {
  // Connection errors may contain credentials; only print our explicit operator messages.
  console.error(error.name === "Error" ? error.message : "Nachversand fehlgeschlagen. Datenbankverbindung und Railway-Logs prüfen.");
  process.exitCode = 1;
});

module.exports = { getNotificationPlan, notifyPollOnce, main, PERIOD_KEY };
