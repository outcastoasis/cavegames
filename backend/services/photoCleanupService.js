const { createHash } = require("crypto");
const PhotoCleanup = require("../models/PhotoCleanup");
const Evening = require("../models/Evening");
const User = require("../models/User");
const Game = require("../models/Game");
const cloudinary = require("../config/cloudinary");
const photos = require("./eveningPhotoService");
const operations = require("./appOperationService");
const { modeFilter } = require("../utils/testMode");

const KIND = "evening-photo-cleanup";
const jobFilter = (isTestData) => modeFilter(isTestData, { kind: KIND });

function sourceCloud(photo) {
  if (photo.groupPhotoUrl) {
    try {
      const url = new URL(photo.groupPhotoUrl);
      if (url.hostname === "res.cloudinary.com") return url.pathname.split("/")[1] || null;
    } catch { /* Legacy records may not have a parseable URL. */ }
  }
  return cloudinary.config().cloud_name || null;
}

async function enqueue(photo, session) {
  if (!photo.groupPhotoPublicId) return null;
  if (!session) throw new Error("Bildbereinigung muss mit der Datenänderung gespeichert werden.");
  const cloudName = sourceCloud(photo);
  const isTestData = photo.isTestData === true;
  const hash = createHash("sha256").update(JSON.stringify([
    cloudName, photo.groupPhotoPublicId, isTestData,
  ])).digest("hex");
  const id = `${KIND}:${hash}`;
  await PhotoCleanup.updateOne({ _id: id, kind: KIND }, { $setOnInsert: {
    kind: KIND, publicId: photo.groupPhotoPublicId, cloudName, isTestData,
    sourceUrl: photo.groupPhotoUrl || null, attempts: 0,
  } }, { session, upsert: true });
  return id;
}

async function referenced(job) {
  const photoReferences = [{ groupPhotoPublicId: job.publicId }];
  const profileReferences = [{ profileImagePublicId: job.publicId }];
  const gameReferences = [{ imagePublicId: job.publicId }];
  if (job.sourceUrl) {
    photoReferences.push({ groupPhotoUrl: job.sourceUrl });
    profileReferences.push({ profileImageUrl: job.sourceUrl });
    gameReferences.push({ imageUrl: job.sourceUrl });
  }
  // Check both data scopes. A restore can make a former asset live again.
  if (await Evening.exists({ $or: photoReferences })) return true;
  if (await User.exists({ $or: profileReferences })) return true;
  return Boolean(await Game.exists({ $or: gameReferences }));
}

async function summary(isTestData = false) {
  const filter = jobFilter(isTestData);
  const pending = await PhotoCleanup.countDocuments(filter);
  const recent = await PhotoCleanup.find(filter).sort({ updatedAt: -1 }).limit(5)
    .select("attempts lastError updatedAt").lean();
  return { pending, recent };
}

async function retry(isTestData = false, ids) {
  return operations.withAppOperation("evening-photo-cleanup", async () => {
    const filter = jobFilter(isTestData);
    if (ids) filter._id = { $in: ids };
    const jobs = await PhotoCleanup.find(filter).sort({ createdAt: 1 }).limit(50);
    const result = { completed: 0, retained: 0, failed: 0 };
    for (const job of jobs) {
      try {
        if (await referenced(job)) {
          await PhotoCleanup.deleteOne({ _id: job._id, kind: KIND });
          result.retained += 1;
          continue;
        }
        const config = cloudinary.config();
        if (!config.cloud_name || !config.api_key || !config.api_secret) {
          throw new Error("Bildspeicher ist nicht konfiguriert. Bereinigung bleibt vorgemerkt.");
        }
        if (!job.cloudName || job.cloudName !== config.cloud_name) {
          throw new Error("Bild gehört zu einem anderen oder unbekannten Bildspeicher. Bereinigung bleibt vorgemerkt.");
        }
        // Repeated concurrent delivery is safe: 'not found' also completes a
        // job. A crash after deletion simply leaves a retryable pending job.
        await photos.deleteEveningPhoto(job.publicId);
        await PhotoCleanup.deleteOne({ _id: job._id, kind: KIND });
        result.completed += 1;
      } catch (error) {
        await PhotoCleanup.updateOne({ _id: job._id, kind: KIND }, {
          $inc: { attempts: 1 }, $set: { lastError: String(error.message).slice(0, 500) },
        });
        result.failed += 1;
      }
    }
    return { ...result, ...(await summary(isTestData)) };
  });
}

// Cleanup failure must never turn a successfully committed DB operation into
// an apparent rollback. The durable job remains available to the admin.
async function afterCommit(ids, isTestData = false) {
  if (!ids.length) return { completed: 0, retained: 0, failed: 0 };
  try { return await retry(isTestData, ids); }
  catch (error) {
    console.error("Bildbereinigung bleibt vorgemerkt:", error.message);
    return { completed: 0, failed: ids.length, deferred: true };
  }
}

module.exports = { KIND, enqueue, retry, summary, afterCommit };
