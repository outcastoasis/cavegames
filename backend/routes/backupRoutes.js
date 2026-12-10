const multer = require("multer");
const checkAuth = require("../middleware/checkAuth");
const checkRole = require("../middleware/checkRole");
const { OperationError } = require("../services/appOperationService");
const service = require("../services/backupService");
const { MAX_FILE_BYTES } = require("../services/backupFormatService");
const router = require("../utils/appRouter")();
const { validatePayload } = require("../middleware/validateInput");
const { choice, sendInputError } = require("../utils/inputValidation");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 3, fieldSize: 2000 },
}).single("backup");
const admin = [checkAuth, checkRole("admin")];
const ticketGuard = (req, res, next) => {
  try {
    service.readTicket(req.get("X-Backup-Ticket"));
    next();
  } catch (error) {
    res.status(error.status || 401).json({ error: error.message });
  }
};
const actor = (req) => ({
  id: req.user._id,
  version: req.auth.tokenVersion,
  epoch: req.auth.authEpoch,
});
const wrap = (handler) => async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    validatePayload(req, { body: req.route.path === "/restore" ? { confirmSafety: choice("true", "false") } : {} });
    await handler(req, res);
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (error instanceof OperationError)
      return res.status(error.status).json({ error: error.message });
    console.error("Backup-Aktion fehlgeschlagen:", error.message);
    res
      .status(500)
      .json({ error: "Backup-Aktion fehlgeschlagen. Bitte Status prüfen." });
  }
};
function download(res, archive, prefix = "cavegames") {
  res.set("Content-Type", "application/gzip");
  res.set(
    "Content-Disposition",
    `attachment; filename="${prefix}-${new Date().toISOString().replaceAll(":", "-")}.json.gz"`,
  );
  if (archive.ticket) res.set("X-Backup-Ticket", archive.ticket);
  res.send(archive.buffer);
}
router.get(
  "/status",
  ...admin,
  wrap(async (req, res) => res.json(await service.status(actor(req)))),
);
router.post(
  "/export",
  ...admin,
  wrap(async (req, res) =>
    download(res, await service.exportBackup(actor(req))),
  ),
);
router.post(
  "/inspect",
  ...admin,
  upload,
  wrap(async (req, res) => res.json(await service.inspect(req.file?.buffer))),
);
router.post(
  "/prepare",
  ...admin,
  upload,
  wrap(async (req, res) =>
    download(
      res,
      await service.prepare(actor(req), req.file?.buffer),
      "cavegames-sicherheit",
    ),
  ),
);
// Short-lived, purpose-bound tickets keep cancellation/retry possible even if
// the access JWT expires while the maintenance confirmation dialog is open.
router.post(
  "/cancel",
  wrap(async (req, res) => {
    await service.cancel(req.get("X-Backup-Ticket"));
    res.json({ cancelled: true });
  }),
);
router.post(
  "/result",
  wrap(async (req, res) => {
    res.json(await service.result(req.get("X-Backup-Ticket")));
  }),
);
router.post(
  "/restore",
  ticketGuard,
  upload,
  wrap(async (req, res) => {
    res.json(
      await service.restore(
        req.get("X-Backup-Ticket"),
        req.file?.buffer,
        req.body.confirmSafety === "true",
      ),
    );
  }),
);
router.use((error, req, res, next) => {
  if (!(error instanceof multer.MulterError)) return next(error);
  res
    .status(400)
    .json({ error: "Eine Backup-Datei mit höchstens 5 MB auswählen." });
});
module.exports = router;
