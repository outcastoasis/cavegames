// backend/models/Evening.js

const mongoose = require("mongoose");

const gameSchema = new mongoose.Schema({
  gameId: { type: mongoose.Schema.Types.ObjectId, ref: "Game" },
  scores: [
    {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      points: { type: Number, required: true },
      awaitingPoints: Boolean,
    },
  ],
  notes: String,
});

const eveningSchema = new mongoose.Schema(
  {
    date: { type: Date },
    spieljahr: { type: Number, required: true },
    organizerId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    spielleiterId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    location: { type: String, trim: true, maxlength: 120, default: null },
    participantIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    declinedParticipantIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: undefined,
      validate: {
        validator(ids) {
          const idOf = (value) => String(value?._id ?? value);
          const participants = new Set((this.participantIds || []).map(idOf));
          return new Set((ids || []).map(idOf)).size === (ids || []).length &&
            (ids || []).every((id) => !participants.has(idOf(id)));
        },
        message: "Teilnahme und Absage müssen eindeutig sein und dürfen sich nicht überschneiden.",
      },
    },
    pollId: { type: mongoose.Schema.Types.ObjectId, ref: "Poll" },
    status: {
      type: String,
      enum: ["offen", "fixiert", "abgeschlossen", "gesperrt"],
      default: "offen",
    },
    games: [gameSchema],
    // Transactional receipts also survive deletion of a game entry. Repeating
    // an acknowledged/lost request must never recreate that deleted entry.
    gameAddRequests: { type: [new mongoose.Schema({
      key: String,
      actorId: mongoose.Schema.Types.ObjectId,
      fingerprint: String,
    }, { _id: false })], default: undefined },
    groupPhotoUrl: String,
    groupPhotoPublicId: String,
    groupPhotoVersion: Number,
    groupPhotoFormat: String,
    groupPhotoWidth: Number,
    groupPhotoHeight: Number,
    groupPhotoBytes: Number,
    groupPhotoOriginalFilename: String,
    groupPhotoUploadedAt: Date,

    // NEU (optional, später per Aggregation setzbar):
    winnerIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    maxPoints: { type: Number },
    totalPoints: { type: Number }, // für Schnittvergleiche
    placements: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        place: Number,
      },
    ],
    playerPoints: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        points: Number,
      },
    ],
    gameCount: [
      {
        gameId: { type: mongoose.Schema.Types.ObjectId, ref: "Game" },
        count: Number,
      },
    ],
    participantCount: Number,
    gamesPlayedCount: Number,
    isTestData: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
);

eveningSchema.index({ date: -1, _id: -1 });
eveningSchema.index({ participantIds: 1 });
eveningSchema.index({ spielleiterId: 1 });

module.exports = mongoose.model("Evening", eveningSchema);
