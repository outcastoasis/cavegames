const router = require("../utils/appRouter")();
const checkAuth = require("../middleware/checkAuth");
const checkRole = require("../middleware/checkRole");
const cleanup = require("../services/photoCleanupService");
const { validateAction } = require("../middleware/validateInput");

router.use(checkAuth, checkRole("admin"));
for (const [method, path, action] of [["get", "/", cleanup.summary], ["post", "/retry", cleanup.retry]]) {
  router[method](path, validateAction(), async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { res.json(await action(req.isTestMode)); }
    catch (error) {
      console.error("Bildbereinigung fehlgeschlagen:", error.message);
      res.status(error.status || 500).json({ error: error.status ? error.message : "Bildbereinigung konnte nicht ausgeführt werden." });
    }
  });
}

module.exports = router;
