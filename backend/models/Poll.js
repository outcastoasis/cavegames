// models/Poll.js
const mongoose = require("mongoose");

const optionSchema = new mongoose.Schema({
  date: { type: Date, required: true },
  votes: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
});

const responseSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  status: { type: String, enum: ["available", "unavailable"], required: true },
}, { _id: false });

const pollSchema = new mongoose.Schema(
  {
    eveningId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Evening",
      required: true,
      unique: true, // nur 1 Umfrage pro Abend erlaubt
    },
    options: [optionSchema],
    // Only option edits advance this version; votes may arrive while an admin edits.
    optionsVersion: { type: Number, default: 0, min: 0 },
    responses: {
      type: [responseSchema],
      default: undefined,
      validate: {
        validator(responses) {
          const idOf = (value) => String(value?._id ?? value);
          const ids = (responses || []).map((response) => idOf(response.userId));
          return new Set(ids).size === ids.length && (responses || []).every((response) => {
            const hasVote = this.options.some((option) => option.votes.some((id) =>
              idOf(id) === idOf(response.userId)));
            return response.status === "available" ? hasVote : !hasVote;
          });
        },
        message: "Antwortstatus und Terminauswahl müssen übereinstimmen; pro Benutzer ist nur eine Antwort erlaubt.",
      },
    },
    finalizedOption: { type: Date },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    isTestData: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Poll", pollSchema);
