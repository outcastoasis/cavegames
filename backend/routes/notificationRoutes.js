const checkAuth = require("../middleware/checkAuth");
const {
  getPublicKey,
  getSubscriptionStatus,
  testNotification,
  getPreferences,
  removeSubscription,
  saveSubscription,
  updatePreferences,
} = require("../controllers/notificationController");

const router = require("../utils/appRouter")();

router.use(checkAuth);
router.get("/vapid-public-key", getPublicKey);
router.get("/preferences", getPreferences);
router.patch("/preferences", updatePreferences);
router.post("/subscriptions", saveSubscription);
router.post("/subscriptions/status", getSubscriptionStatus);
router.post("/test", require("express-rate-limit").rateLimit({
  windowMs: 60_000,
  limit: 3,
  keyGenerator: (req) => req.user._id.toString(),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Bitte warte eine Minute vor weiteren Testbenachrichtigungen." },
}), testNotification);
router.delete("/subscriptions", removeSubscription);

module.exports = router;
