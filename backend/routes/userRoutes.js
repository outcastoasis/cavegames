const router = require("../utils/appRouter")();

const upload = require("../middleware/upload");
const checkAuth = require("../middleware/checkAuth");
const checkRole = require("../middleware/checkRole");
const checkSelfOrAdmin = require("../middleware/checkSelfOrAdmin");
const {
  passwordChangeRateLimit,
} = require("../middleware/loginRateLimit");

const {
  getAllUsers,
  getUserById,
  createUser,
  updateUser,
  deleteUser,
  uploadUserAvatar,
  removeUserAvatar,
  changeOwnPassword,
  getAvailableProfileImages,
  selectUserAvatar,
} = require("../controllers/userController");

// Alle Routen benötigen Login
router.use(checkAuth);

// Eigenes Konto
router.patch("/me/password", passwordChangeRateLimit, changeOwnPassword);

// ==============================
//      ADMIN-Routen
// ==============================
router.get("/", checkRole("admin"), getAllUsers);
router.get("/profile-images", checkRole("admin"), getAvailableProfileImages);
router.get("/:id", checkRole("admin"), getUserById);
router.post("/", checkRole("admin"), createUser);
router.patch("/:id", checkRole("admin"), updateUser);
router.delete("/:id", checkRole("admin"), deleteUser);
router.delete("/:id/avatar", checkRole("admin"), removeUserAvatar);
router.patch("/:id/avatar/selection", checkRole("admin"), selectUserAvatar);

// ==============================
//      Avatar Upload (Admin + User selbst)
// ==============================
router.patch(
  "/:id/avatar",
  checkSelfOrAdmin,
  upload.single("file"),
  uploadUserAvatar
);

module.exports = router;
