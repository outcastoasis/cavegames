const User = require("../models/User");
const { HistoryError } = require("./historyProtectionService");

// Test accounts cannot authenticate and therefore cannot preserve admin access.
const activeAdmins = { role: "admin", active: true, isTestData: { $ne: true } };

async function preserveActiveAdmin(user, next, session) {
  if (user.isTestData || user.role !== "admin" || user.active !== true ||
      (next && next.role === "admin" && next.active === true)) return;

  // Touch EVERY active admin in a stable order. Concurrent removals of different
  // admins must conflict too; locking only the target allows snapshot write skew.
  // No new singleton, index, lease or startup migration is required.
  const admins = await User.find(activeAdmins).select("_id").sort({ _id: 1 }).session(session);
  for (const admin of admins) {
    await User.updateOne({ ...activeAdmins, _id: admin._id },
      { $inc: { __v: 1 } }, { session, timestamps: false });
  }
  if (!admins.some((admin) => String(admin._id) !== String(user._id))) {
    throw new HistoryError(409,
      "Mindestens ein aktiver Admin muss erhalten bleiben. Bitte zuerst einen anderen aktiven Benutzer zum Admin ernennen.",
      "LAST_ACTIVE_ADMIN");
  }
}

module.exports = { preserveActiveAdmin };
