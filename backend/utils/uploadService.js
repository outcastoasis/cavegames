const cloudinary = require("../config/cloudinary");

async function uploadToCloudinary(filePath, folder, publicId = null) {
  return cloudinary.uploader.upload(filePath, {
    folder,
    public_id: publicId ?? undefined,
    overwrite: false,
    resource_type: "image",

    // Einheitliches, UI-taugliches Profilbild
    transformation: [
      { width: 1024, height: 1024, crop: "limit" }, // nur verkleinern, kein Upscale
      { quality: "auto:good" },
      { fetch_format: "auto" },
    ],
  });
}

async function deleteFromCloudinary(publicId) {
  if (!publicId) return;
  const result = await cloudinary.uploader.destroy(publicId);
  if (result?.result !== "ok" && result?.result !== "not found") throw new Error("Cloudinary-Datei konnte nicht entfernt werden.");
}

module.exports = { uploadToCloudinary, deleteFromCloudinary };
