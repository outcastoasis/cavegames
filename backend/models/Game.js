// backend/models/Game.js

const mongoose = require("mongoose");

const gameSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    category: { type: String },
    // An absent array identifies old free-text records awaiting classification.
    categoryIds: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "GameCategory" }], default: undefined, index: true },
    description: { type: String },
    imageUrl: { type: String },
    imagePublicId: { type: String },
    // Missing on existing records means available; no bulk migration needed.
    archived: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    isTestData: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Game", gameSchema);
