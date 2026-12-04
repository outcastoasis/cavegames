const mongoose = require("mongoose");

// Operational jobs live beside the backup control document. They are never
// exported as application data or replayed from an old backup.
const schema = new mongoose.Schema({
  _id: String,
  kind: { type: String, required: true },
  publicId: { type: String, required: true },
  cloudName: { type: String, default: null },
  sourceUrl: String,
  isTestData: { type: Boolean, default: false },
  attempts: { type: Number, default: 0 },
  lastError: String,
}, { collection: "app_operations", timestamps: true });

module.exports = mongoose.model("PhotoCleanup", schema);
