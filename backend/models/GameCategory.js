const mongoose = require("mongoose");

const gameCategorySchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 80 },
  normalizedName: { type: String, required: true, unique: true },
  group: { type: String, enum: ["format", "character"], required: true },
  archived: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model("GameCategory", gameCategorySchema);
