// routes/pollRoutes.js
const router = require("../utils/appRouter")();
const checkAuth = require("../middleware/checkAuth");
const checkRole = require("../middleware/checkRole");

const {
  createPoll,
  updatePoll,
  getPoll,
  getAllPolls,
  getPlayerPolls,
  getPollResponses,
  votePoll,
  finalizePoll,
  deletePoll,
  reopenPoll,
} = require("../controllers/pollController");
const {
  checkEveningRole,
  checkPollRole,
} = require("../middleware/checkEveningRole");

// 🔒 Auth gilt für alle Poll-Routen
router.use(checkAuth);

// Routen
router.post("/", checkEveningRole(["spielleiter", "admin"], { fromBody: true }), createPoll); // Umfrage anlegen
router.get("/player", getPlayerPolls);
router.get("/:id/responses", checkPollRole("spielleiter"), getPollResponses);
router.get("/:id", getPoll); // Umfrage anzeigen
router.patch("/:id", checkRole("admin"), updatePoll);
router.patch("/:id/vote", votePoll); // Stimme abgeben
router.patch("/:id/finalize", checkPollRole("spielleiter"), finalizePoll);
router.patch("/:id/reopen", checkRole("admin"), reopenPoll);
router.delete("/:id", checkRole("admin"), deletePoll); // Löschen (Admin-only)
router.get("/", getAllPolls);

module.exports = router;
