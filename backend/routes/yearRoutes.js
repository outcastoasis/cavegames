const router = require("../utils/appRouter")();
const {
  getYears,
  getCurrentYear,
  createYear,
  activateYear,
  getYearDetails,
  getYearClosePreview,
  closeYear,
  deleteYear,
} = require("../controllers/yearController");
const recap = require("../controllers/yearRecapController");

const checkAuth = require("../middleware/checkAuth");
const checkRole = require("../middleware/checkRole");

router.use(checkAuth);

// 🔓 Für alle Spieler sichtbar
router.get("/", getYears);
router.get("/current", getCurrentYear);
router.get("/recaps", recap.getRecapYears);
router.get("/awards", recap.getMyAwards);
router.get("/:year/recap", recap.getRecap);
router.get("/:year/recap/players/:userId", recap.getRecapLedger);
router.get("/:year", getYearDetails);

// 🔒 Nur Admin
router.post("/", checkRole("admin"), createYear);
router.post("/:year/activate", checkRole("admin"), activateYear);
router.get("/:year/close-preview", checkRole("admin"), getYearClosePreview);
router.post("/:year/close", checkRole("admin"), closeYear);
router.get("/:year/recap/presentation", checkRole("admin"), recap.getPresentation);
router.get("/:year/recap/corrections", checkRole("admin"), recap.getRecapCorrections);
router.post("/:year/recap/reveal", checkRole("admin"), recap.completePresentation);
router.post("/:year/recap/publish", checkRole("admin"), recap.publishRecap);
router.patch("/:year/recap/evenings/:eveningId", checkRole("admin"), recap.correctEvening);
router.delete("/:year", checkRole("admin"), deleteYear);

module.exports = router;
