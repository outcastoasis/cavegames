const router = require("../utils/appRouter")();
const checkAuth = require("../middleware/checkAuth");
const checkRole = require("../middleware/checkRole");
const categories = require("../controllers/gameCategoryController");
const {
  getGames,
  createGame,
  getGameById,
  updateGame,
  deleteGame,
} = require("../controllers/gameController");

// alle benötigen Auth
router.use(checkAuth);

router.get("/", getGames);
router.post("/", createGame);
router.get("/categories", categories.getCategories);
router.post("/categories", checkRole("admin"), categories.createCategory);
router.patch("/categories/:id", checkRole("admin"), categories.updateCategory);
router.post("/categories/:id/merge", checkRole("admin"), categories.mergeCategory);
router.get("/:id", getGameById);
router.patch("/:id", checkRole("admin"), updateGame);
router.delete("/:id", checkRole("admin"), deleteGame);

module.exports = router;
