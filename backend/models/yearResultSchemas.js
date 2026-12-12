const { Schema } = require("mongoose");
const UserStat = require("./UserStat");

const id = { type: Schema.Types.ObjectId, required: true };
const number = { type: Number, required: true, min: 0 };
const date = { type: Date, required: true };
const embedded = (fields) => new Schema(fields, { _id: false, excludeIndexes: true });

const award = embedded({
  kind: { type: String, enum: ["champion", "attendance", "record", "wins", "host", "close"], required: true },
  userIds: [Schema.Types.ObjectId],
  value: number,
  eveningId: Schema.Types.ObjectId,
  date: Date,
});

const result = embedded({
  ruleVersion: { ...number, min: 1 },
  players: [embedded({ rank: { ...number, min: 1 }, stat: { type: embedded(UserStat.schema.obj), required: true } })],
  awards: [award],
  counts: {
    evenings: number,
    players: number,
    games: { type: Number, min: 0 },
  },
  photoEveningId: Schema.Types.ObjectId,
});

const correction = embedded({
  revision: { ...number, min: 1 },
  at: date,
  actorId: id,
  eveningId: id,
  gameEntryId: id,
  reason: { type: String, required: true, maxlength: 500 },
  scores: [embedded({ userId: id, before: number, after: number })],
  previousAwards: [award],
});

module.exports = { result, correction };
