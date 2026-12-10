const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const UserStat = require("../models/UserStat");
const User = require("../models/User");
const Game = require("../models/Game");

class HistoryError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const idOf = (value) => String(value?._id ?? value ?? "");
function requireId(value) {
  if (!mongoose.isObjectIdOrHexString(value)) {
    throw new HistoryError(400, "Ungültige ID");
  }
}

function valuesAtPath(value, path) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((item) => valuesAtPath(item, path));
  if (!path.length) return [idOf(value)];
  return valuesAtPath(value[path[0]], path.slice(1));
}

const userReferences = [
  [Evening, "Abende", ["organizerId", "spielleiterId", "participantIds", "declinedParticipantIds", "games.scores.userId", "winnerIds", "placements.userId", "playerPoints.userId"]],
  [Poll, "Umfragen", ["createdBy", "options.votes", "responses.userId"]],
  [UserStat, "Statistiken", ["userId"]],
  [Game, "Erstellte Spiele", ["createdBy"]],
];
const gameReferences = [[Evening, "Abende", ["games.gameId", "gameCount.gameId"]]];

// Intentionally searches all data scopes: a test evening may refer to a real
// game or administrator. Only identifiers and evening states are loaded.
async function referenceInfo(ids, definitions, session) {
  const info = new Map(ids.map((value) => [idOf(value), {
    canDelete: true, referenceTypes: [], pendingLeaderAssignments: 0,
  }]));
  if (!ids.length) return info;
  const read = async ([Model, label, paths]) => {
    let query = Model.find({ $or: paths.map((path) => ({ [path]: { $in: ids } })) })
      .select([...paths, ...(Model === Evening ? ["status"] : [])].join(" "));
    if (session) query = query.session(session);
    return { Model, label, paths, records: await query };
  };
  const results = [];
  // MongoDB transactions must not run parallel operations on one session.
  if (session) {
    for (const definition of definitions) results.push(await read(definition));
  } else {
    results.push(...await Promise.all(definitions.map(read)));
  }
  for (const { Model, label, paths, records } of results) {
    for (const record of records) {
      const referenced = new Set(paths.flatMap((path) => valuesAtPath(record, path.split("."))));
      for (const id of referenced) {
        const entry = info.get(id);
        if (!entry) continue;
        entry.canDelete = false;
        if (!entry.referenceTypes.includes(label)) entry.referenceTypes.push(label);
      }
      if (Model === Evening && ["offen", "fixiert"].includes(record.status)) {
        const entry = info.get(idOf(record.spielleiterId));
        if (entry) entry.pendingLeaderAssignments += 1;
      }
    }
  }
  return info;
}

const userReferenceInfo = (ids, session) => referenceInfo(ids, userReferences, session);
const gameReferenceInfo = (ids, session) => referenceInfo(ids, gameReferences, session);

async function touchReference(Model, filter, session, message, status = 409) {
  const result = await Model.updateOne(filter, { $inc: { __v: 1 } }, { session, timestamps: false });
  if (result.matchedCount !== 1) throw new HistoryError(status, message);
}

// A write on the referenced document serializes reference creation against
// deletion/archive/deactivation. A read-only existence check is insufficient.
async function referenceUser(req, userId, session, { account = false } = {}) {
  requireId(userId);
  const scope = account || !req.isTestMode
    ? { isTestData: { $ne: true } }
    : { $or: [{ isTestData: true }, { _id: req.user._id }] };
  await touchReference(User, { _id: userId, active: true, ...scope }, session,
    "Der Benutzer ist nicht mehr aktiv oder kann hier nicht zugeteilt werden.", 400);
}

async function referenceGame(req, gameId, session) {
  requireId(gameId);
  await touchReference(Game, {
    _id: gameId, archived: { $ne: true },
    ...(!req.isTestMode ? { isTestData: { $ne: true } } : {}),
  }, session, "Das Spiel ist archiviert, nicht mehr vorhanden oder in diesem Bereich nicht verfügbar.", 400);
}

async function lockForDeletion(Model, filter, session) {
  await touchReference(Model, filter, session, "Der Eintrag wurde inzwischen verändert. Bitte neu laden.");
}

function sendHistoryError(res, error) {
  if (!(error instanceof HistoryError)) return false;
  res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  return true;
}

module.exports = {
  HistoryError, idOf, requireId, userReferenceInfo, gameReferenceInfo,
  referenceUser, referenceGame, lockForDeletion, sendHistoryError,
};
