const { randomUUID, createHash } = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const cloudinary = require("../config/cloudinary");
const uploadService = require("../utils/uploadService");
const { scopedFilter } = require("../utils/testMode");
const {
  HistoryError,
  requireId,
  lockForDeletion,
} = require("./historyProtectionService");
const operations = require("./appOperationService");

const PREFIX = "spielabend/users/";
const validPublicId = (value) =>
  typeof value === "string" &&
  /^spielabend\/users\/[a-f\d]{24}\/[a-zA-Z0-9_-]+$/.test(value);
const imageKey = (user) =>
  createHash("sha256")
    .update(`${user.profileImagePublicId || ""}|${user.profileImageUrl || ""}`)
    .digest("hex");

function idFromUrl(url) {
  if (typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    const cloud = cloudinary.config().cloud_name;
    if (
      parsed.hostname !== "res.cloudinary.com" ||
      !cloud ||
      !parsed.pathname.startsWith(`/${cloud}/image/upload/`)
    )
      return null;
    const path = decodeURIComponent(parsed.pathname);
    const offset = path.indexOf(PREFIX);
    if (offset === -1) return null;
    const publicId = path.slice(offset).replace(/\.[a-zA-Z0-9]+$/, "");
    return validPublicId(publicId) ? publicId : null;
  } catch {
    return null;
  }
}

function usedIds(users) {
  return new Set(
    users
      .flatMap((user) => [
        user.profileImagePublicId,
        idFromUrl(user.profileImageUrl),
      ])
      .filter(Boolean),
  );
}

async function allImageUsers(session) {
  let query = User.find({
    $or: [
      { profileImagePublicId: { $exists: true } },
      { profileImageUrl: { $exists: true } },
    ],
  }).select("profileImagePublicId profileImageUrl");
  if (session) query = query.session(session);
  return query;
}

function requirePicker() {
  if (!operations.enabled())
    throw new operations.OperationError(
      503,
      "Bildauswahl ist noch nicht freigeschaltet.",
    );
}

async function verifyActor(req, session, adminOnly = false) {
  if (!req.user?._id) throw new HistoryError(401, "Bitte erneut anmelden.");
  const filter = {
    _id: req.user._id,
    active: true,
    isTestData: { $ne: true },
    ...(adminOnly ||
    req.user.role === "admin" ||
    String(req.user._id) !== String(req.params.id)
      ? { role: "admin" }
      : {}),
  };
  const actor = await User.findOne(filter).session(session);
  if (!actor)
    throw new HistoryError(403, "Keine Berechtigung für dieses Profilbild.");
  if (
    req.auth &&
    ((actor.tokenVersion ?? 0) !== req.auth.tokenVersion ||
      (actor.authEpoch ?? "") !== req.auth.authEpoch)
  ) {
    throw new HistoryError(
      401,
      "Sitzung nicht mehr gültig. Bitte erneut anmelden.",
    );
  }
  await lockForDeletion(User, filter, session);
}

async function listFree(cursor) {
  requirePicker();
  if (cursor != null && (typeof cursor !== "string" || cursor.length > 1000))
    throw new HistoryError(400, "Ungültige Bildseite.");
  const page = await cloudinary.api.resources({
    resource_type: "image",
    type: "upload",
    prefix: PREFIX,
    max_results: 100,
    ...(cursor ? { next_cursor: cursor } : {}),
  });
  const occupied = usedIds(await allImageUsers());
  return {
    images: (page.resources || [])
      .filter(
        (asset) =>
          validPublicId(asset.public_id) && !occupied.has(asset.public_id),
      )
      .map((asset) => ({
        publicId: asset.public_id,
        url: asset.secure_url,
        thumbnail: cloudinary.url(asset.public_id, {
          secure: true,
          version: asset.version,
          transformation: [
            { width: 160, height: 160, crop: "fill" },
            { quality: "auto", fetch_format: "auto" },
          ],
        }),
      })),
    nextCursor: page.next_cursor || null,
  };
}

async function cleanup(publicId) {
  if (!publicId) return;
  await mongoose.connection.transaction(async (session) => {
    await operations.avatarFence(session);
    if (usedIds(await allImageUsers(session)).has(publicId)) return;
    // The fence stays held until deletion finishes. A concurrent selection must
    // retry, recheck Cloudinary, and reject an asset deleted in the meantime.
    await uploadService.deleteFromCloudinary(publicId);
  });
}

async function setImage(
  req,
  { publicId, url, expectedImage, existing = false },
) {
  requireId(req.params.id);
  return mongoose.connection.transaction(async (session) => {
    await operations.avatarFence(session);
    await verifyActor(req, session, existing);
    const filter = scopedFilter(req, { _id: req.params.id });
    const user = await User.findOne(filter).session(session);
    if (!user) throw new HistoryError(404, "Benutzer nicht gefunden.");
    await lockForDeletion(User, filter, session);
    if (expectedImage != null && expectedImage !== imageKey(user))
      throw new HistoryError(
        409,
        "Profilbild wurde inzwischen geändert. Bitte neu laden.",
      );
    if (publicId) {
      const others = (await allImageUsers(session)).filter(
        (entry) => String(entry._id) !== String(user._id),
      );
      if (usedIds(others).has(publicId))
        throw new HistoryError(
          409,
          "Dieses Bild ist bereits einem anderen Profil zugeordnet.",
        );
    }
    if (existing && publicId) {
      try {
        const asset = await cloudinary.api.resource(publicId, {
          resource_type: "image",
          type: "upload",
        });
        url = asset.secure_url;
      } catch (error) {
        if (error.http_code === 404 || error.error?.http_code === 404)
          throw new HistoryError(409, "Dieses Bild ist nicht mehr vorhanden.");
        throw error;
      }
    }
    const previous = user.profileImagePublicId;
    user.profileImagePublicId = publicId || undefined;
    user.profileImageUrl = url || undefined;
    await user.save({ session });
    return { previous, user };
  });
}

async function select(req) {
  requirePicker();
  requireId(req.params.id);
  const { publicId, expectedImage } = req.body;
  if (
    !Object.hasOwn(req.body, "publicId") ||
    (publicId !== null && !validPublicId(publicId)) ||
    typeof expectedImage !== "string"
  ) {
    throw new HistoryError(
      400,
      "Bitte ein vorhandenes Profilbild oder das Standardbild wählen.",
    );
  }
  // Validate existence inside the same serialized transaction as assignment.
  // A resource ID from the client never supplies an arbitrary download URL.
  return setImage(req, { publicId, url: null, expectedImage, existing: true });
}

async function upload(req) {
  const publicId = `avatar-${randomUUID().replaceAll("-", "")}`;
  requireId(req.params.id);
  if (!(await User.exists(scopedFilter(req, { _id: req.params.id }))))
    throw new HistoryError(404, "Benutzer nicht gefunden.");
  const targetId = new mongoose.Types.ObjectId(req.params.id).toHexString();
  const result = await uploadService.uploadToCloudinary(
    req.file.path,
    `${PREFIX}${targetId}`,
    publicId,
  );
  try {
    return await setImage(req, {
      publicId: result.public_id,
      url: result.secure_url,
      expectedImage: req.body?.expectedImage,
    });
  } catch (error) {
    try {
      await cleanup(result.public_id);
    } catch (cleanupError) {
      console.error(
        "Nicht zugeordnetes Profilbild konnte nicht entfernt werden:",
        cleanupError.message,
      );
    }
    throw error;
  }
}

async function afterChange(result) {
  let warning;
  if (result.previous && result.previous !== result.user.profileImagePublicId) {
    try {
      await cleanup(result.previous);
    } catch (error) {
      console.error(
        "Bisheriges Profilbild konnte nicht entfernt werden:",
        error.message,
      );
      warning =
        "Profilbild gespeichert. Die bisherige Datei konnte nicht entfernt werden.";
    }
  }
  return {
    url: result.user.profileImageUrl || null,
    imageKey: imageKey(result.user),
    ...(warning ? { warning } : {}),
  };
}

async function checkBackupImages(users) {
  const ids = [...usedIds(users)].filter(validPublicId);
  if (!ids.length) return [];
  if (ids.length > 250)
    return ["Profilbildprüfung wegen der Anzahl übersprungen."];
  if (!cloudinary.config().api_key)
    return ["Profilbild-Verfügbarkeit konnte nicht geprüft werden."];
  try {
    const found = new Set();
    for (let offset = 0; offset < ids.length; offset += 100) {
      const page = await cloudinary.api.resources_by_ids(
        ids.slice(offset, offset + 100),
        { resource_type: "image", type: "upload" },
      );
      for (const asset of page.resources || []) found.add(asset.public_id);
    }
    const missing = ids.filter((id) => !found.has(id)).length;
    return missing ? [`${missing} Profilbilder fehlen im Bildspeicher.`] : [];
  } catch {
    return ["Profilbild-Verfügbarkeit konnte nicht geprüft werden."];
  }
}

module.exports = {
  listFree,
  select,
  upload,
  setImage,
  cleanup,
  afterChange,
  imageKey,
  validPublicId,
  idFromUrl,
  usedIds,
  checkBackupImages,
};
