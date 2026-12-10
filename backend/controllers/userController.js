const { sendInputError } = require("../utils/inputValidation");
const User = require("../models/User");
const Evening = require("../models/Evening");
const bcrypt = require("bcrypt");
const fs = require("fs");
const mongoose = require("mongoose");

const profileImages = require("../services/profileImageService");
const { OperationError } = require("../services/appOperationService");
const { scopedFilter } = require("../utils/testMode");
const { ensureTestUsers } = require("../utils/testUsers");
const PushSubscription = require("../models/PushSubscription");
const NotificationPreference = require("../models/NotificationPreference");
const NotificationDelivery = require("../models/NotificationDelivery");
const AuthSession = require("../models/AuthSession");
const { preserveActiveAdmin } = require("../services/adminProtectionService");
const {
  HistoryError, requireId, userReferenceInfo,
  lockForDeletion, sendHistoryError,
} = require("../services/historyProtectionService");

async function withUserReferenceInfo(users) {
  const references = await userReferenceInfo(users.map((user) => user._id));
  return users.map((user) => ({ ...user.toObject(), imageKey: profileImages.imageKey(user), ...references.get(String(user._id)) }));
}

exports.changeOwnPassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (
    typeof currentPassword !== "string" ||
    currentPassword.length === 0 ||
    typeof newPassword !== "string" ||
    newPassword.length === 0
  ) {
    return res.status(400).json({
      error: "Aktuelles und neues Passwort sind erforderlich",
    });
  }
  if (Buffer.byteLength(newPassword, "utf8") > 72) {
    return res.status(400).json({
      error: "Das neue Passwort ist technisch zu lang",
    });
  }

  try {
    const user = await User.findOne({
      _id: req.user._id,
      active: true,
      isTestData: { $ne: true },
    });
    if (!user) {
      return res.status(404).json({ error: "Benutzer nicht gefunden" });
    }

    const currentPasswordMatches = await bcrypt.compare(
      currentPassword,
      user.passwordHash,
    );
    if (!currentPasswordMatches) {
      return res.status(400).json({
        error: "Das aktuelle Passwort ist nicht korrekt",
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();
    await AuthSession.deleteMany({ userId: user._id });

    return res.json({
      message: "Passwort geändert. Bitte melde dich erneut an.",
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Eigenes Passwort konnte nicht geändert werden:", err.message);
    return res.status(500).json({ error: "Passwort konnte nicht geändert werden" });
  }
};

exports.getAllUsers = async (req, res) => {
  try {
    if (req.isTestMode) {
      await ensureTestUsers();

      const [currentUser, testUsers] = await Promise.all([
        User.findById(req.user._id, "-passwordHash"),
        User.find({ isTestData: true }, "-passwordHash").sort({
          displayName: 1,
        }),
      ]);

      return res.json(await withUserReferenceInfo(currentUser ? [currentUser, ...testUsers] : testUsers));
    }

    const users = await User.find(scopedFilter(req), "-passwordHash").sort({
      displayName: 1,
    });
    res.json(await withUserReferenceInfo(users));
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({ error: "Benutzer konnten nicht geladen werden" });
  }
};

exports.getUserById = async (req, res) => {
  try {
    const user = await User.findOne(
      scopedFilter(req, { _id: req.params.id }),
      "-passwordHash",
    );
    if (!user)
      return res.status(404).json({ error: "Benutzer nicht gefunden" });
    res.json({ ...user.toObject(), imageKey: profileImages.imageKey(user) });
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({ error: "Fehler beim Laden des Benutzers" });
  }
};

exports.createUser = async (req, res) => {
  const { username, displayName, password, role } = req.body;
  if (!username || !displayName || !password || !role) {
    return res.status(400).json({ error: "Alle Felder sind erforderlich" });
  }

  try {
    const existing = await User.findOne({ username });
    if (existing)
      return res.status(409).json({ error: "Benutzername bereits vergeben" });

    const passwordHash = await bcrypt.hash(password, 10);
    const newUser = new User({
      username,
      displayName,
      passwordHash,
      role,
      active: true,
      isTestData: req.isTestMode,
    });

    await newUser.save();
    res.status(201).json({ message: "Benutzer erstellt" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({ error: "Fehler beim Erstellen des Benutzers" });
  }
};

exports.updateUser = async (req, res) => {
  const { displayName, role, active, password } = req.body;

  try {
    requireId(req.params.id);
    if ((role !== undefined && !["admin", "spieler"].includes(role)) ||
        (active !== undefined && typeof active !== "boolean")) {
      throw new HistoryError(400, "Ungültige Rolle oder ungültiger Aktivstatus.");
    }
    if (
      typeof active === "boolean" &&
      active === false &&
      new mongoose.Types.ObjectId(req.params.id).equals(req.user._id)
    ) {
      return res
        .status(400)
        .json({ error: "Du kannst dich nicht selbst deaktivieren" });
    }

    const passwordHash = password ? await bcrypt.hash(password, 10) : null;
    await mongoose.connection.transaction(async (session) => {
      const filter = scopedFilter(req, { _id: req.params.id });
      const user = await User.findOne(filter).session(session);
      if (!user) throw new HistoryError(404, "Benutzer nicht gefunden");
      await preserveActiveAdmin(user, { role: role ?? user.role, active: active ?? user.active }, session);
      await lockForDeletion(User, filter, session);
      if (active === false && user.active !== false) {
        const pending = await Evening.exists({
          spielleiterId: user._id, status: { $in: ["offen", "fixiert"] },
        }).session(session);
        if (pending) {
          throw new HistoryError(409,
            "Der Benutzer leitet noch offene oder fixierte Abende. Bitte diese zuerst neu zuteilen oder abschliessen.",
            "USER_HAS_PENDING_EVENINGS");
        }
      }
      if (displayName) user.displayName = displayName;
      if (role) user.role = role;
      if (typeof active === "boolean") user.active = active;
      if (passwordHash) user.passwordHash = passwordHash;
      if (passwordHash || active === false) {
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      }
      await user.save({ session });
      if (passwordHash || active === false) {
        await AuthSession.deleteMany({ userId: user._id }, { session });
      }
      if (active === false) {
        await PushSubscription.deleteMany({ userId: user._id }, { session });
      }
    });
    res.json({ message: "Benutzer aktualisiert" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    res.status(500).json({ error: "Fehler beim Aktualisieren" });
  }
};

exports.deleteUser = async (req, res) => {
  try {
    requireId(req.params.id);
    if (new mongoose.Types.ObjectId(req.params.id).equals(req.user._id)) {
      return res
        .status(400)
        .json({ error: "Du kannst dich nicht selbst löschen" });
    }

    const user = await mongoose.connection.transaction(async (session) => {
      const filter = scopedFilter(req, { _id: req.params.id });
      const user = await User.findOne(filter).session(session);
      if (!user) throw new HistoryError(404, "Benutzer nicht gefunden");
      await preserveActiveAdmin(user, null, session);
      await lockForDeletion(User, filter, session);
      const references = await userReferenceInfo([user._id], session);
      if (!references.get(String(user._id)).canDelete) {
        throw new HistoryError(409,
          "Dieser Benutzer ist mit Abenden, Umfragen, Spielen oder Statistiken verknüpft. Bitte stattdessen deaktivieren.",
          "USER_IN_USE");
      }
      await User.deleteOne(filter, { session });
      await PushSubscription.deleteMany({ userId: user._id }, { session });
      await NotificationPreference.deleteMany({ userId: user._id }, { session });
      await NotificationDelivery.deleteMany({ userId: user._id }, { session });
      await AuthSession.deleteMany({ userId: user._id }, { session });
      return user;
    });

    if (user.profileImagePublicId) {
      try { await profileImages.cleanup(user.profileImagePublicId); }
      catch (error) {
        console.error("Profilbilddatei eines gelöschten Benutzers konnte nicht entfernt werden:", error.message);
        return res.json({ message: "Benutzer gelöscht", warning: "Die zugehörige Profilbilddatei konnte nicht entfernt werden." });
      }
    }

    res.json({ message: "Benutzer gelöscht" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    res.status(500).json({ error: "Fehler beim Löschen" });
  }
};

exports.removeUserAvatar = async (req, res) => {
  try {
    const changed = await profileImages.setImage(req, { publicId: null, url: null, expectedImage: req.body?.expectedImage });
    res.json({ message: "Profilbild entfernt", ...await profileImages.afterChange(changed) });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    if (err instanceof OperationError) return res.status(err.status).json({ error: err.message });
    res.status(500).json({ error: "Profilbild konnte nicht entfernt werden" });
  }
};

exports.uploadUserAvatar = async (req, res) => {
  const file = req.file;

  if (!file) return res.status(400).json({ error: "No file uploaded" });

  try {
    const changed = await profileImages.upload(req);
    res.json({ message: "Profilbild aktualisiert", ...await profileImages.afterChange(changed) });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendHistoryError(res, err)) return;
    if (err instanceof OperationError) return res.status(err.status).json({ error: err.message });
    const msg = err?.message?.toLowerCase() || "";

    if (msg.includes("file too large")) {
      return res.status(413).json({ error: "Bild ist zu gross" });
    }

    if (msg.includes("unsupported image type")) {
      return res.status(415).json({ error: "Bildformat nicht unterstützt" });
    }

    console.error("uploadUserAvatar error:", err);
    res.status(500).json({ error: "Fehler beim Hochladen" });
  } finally {
    // temporäre Datei entfernen
    if (file?.path) {
      fs.unlink(file.path, () => {});
    }
  }
};

exports.getAvailableProfileImages = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try { res.json(await profileImages.listFree(req.query.cursor)); }
  catch (error) {
    if (sendHistoryError(res, error)) return;
    if (error instanceof OperationError) return res.status(error.status).json({ error: error.message });
    console.error("Profilbild-Auswahl fehlgeschlagen:", error.message);
    res.status(503).json({ error: "Bildauswahl derzeit nicht verfügbar. Ein neues Bild kann weiterhin hochgeladen werden." });
  }
};

exports.selectUserAvatar = async (req, res) => {
  try {
    const changed = await profileImages.select(req);
    res.json({ message: "Profilbild aktualisiert", ...await profileImages.afterChange(changed) });
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (sendHistoryError(res, error)) return;
    if (error instanceof OperationError) return res.status(error.status).json({ error: error.message });
    res.status(503).json({ error: "Profilbild konnte nicht zugeordnet werden." });
  }
};

require("../middleware/validateInput").validatedControllers("user", module.exports);
