const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const Year = require("../models/Year");
const { scopedFilter } = require("../utils/testMode");
const { allowsPlanning, allowsGameplay } = require("../utils/yearLifecycle");
const { referenceUser, referenceGame, sendHistoryError } = require("./historyProtectionService");

class PlanningError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parsePlanningDate(value) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;
  const [year, month, day, hour, minute, second] = parts.slice(1).map((part) => Number(part ?? 0));
  if (month < 1 || month > 12 || day < 1 ||
      day > new Date(Date.UTC(year, month, 0)).getUTCDate() ||
      hour > 23 || minute > 59 || second > 59) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function assertCanManage(req, evening) {
  if (
    req.user.role !== "admin" &&
    String(evening.spielleiterId) !== String(req.user._id)
  ) {
    throw new PlanningError(403, "Keine Berechtigung für diese Aktion");
  }
}

function assertOpenPoll(evening, poll) {
  if (
    evening.status !== "offen" ||
    evening.date ||
    evening.games.length > 0 ||
    poll?.finalizedOption
  ) {
    throw new PlanningError(409, "Die Umfrage ist nicht mehr offen. Bitte neu laden.");
  }
}

function assertEveningTransition(evening, nextStatus) {
  const transitions = {
    offen: ["offen", "fixiert"],
    fixiert: ["offen", "fixiert", "abgeschlossen"],
    abgeschlossen: ["abgeschlossen"],
    gesperrt: [],
  };
  if (!transitions[evening.status]?.includes(nextStatus)) {
    throw new PlanningError(409,
      "Dieser Statuswechsel ist nicht erlaubt. Für eine reine Terminkorrektur bitte den Abend bearbeiten.");
  }
}

// All poll writes also write their evening. Transactions therefore serialize
// voting against finalization, reopening and manual date/status changes.
async function withPlanning(req, { eveningId, pollId, manage = false }, operation) {
  return mongoose.connection.transaction(async (session) => {
    let poll = null;
    if (pollId) {
      if (!mongoose.isObjectIdOrHexString(pollId)) {
        throw new PlanningError(400, "Ungültige Umfrage-ID");
      }
      poll = await Poll.findOne(scopedFilter(req, { _id: pollId })).session(session);
      if (!poll) throw new PlanningError(404, "Umfrage nicht gefunden");
      eveningId = poll.eveningId;
    }
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: eveningId }),
    ).session(session);
    if (!evening) throw new PlanningError(404, "Abend nicht gefunden");
    if (poll && String(evening.pollId) !== String(poll._id)) {
      throw new PlanningError(409, "Die Umfrage gehört nicht mehr zu diesem Abend.");
    }
    const year = await Year.findOne(
      scopedFilter(req, { year: evening.spieljahr }),
    ).session(session);
    if (!year || !allowsPlanning(year) || evening.status === "gesperrt") {
      throw new PlanningError(409, "Das Spieljahr oder der Abend ist gesperrt.");
    }
    if (manage) assertCanManage(req, evening);

    const result = await operation({ evening, poll, session });
    evening.increment();
    await evening.save({ session });
    return result;
  });
}

// Manual corrections preserve the evening status. The displayed fixed poll
// date follows the actual event date; options and existing votes stay intact.
async function saveEveningPlanning(req, evening) {
  await mongoose.connection.transaction(async (session) => {
    const current = await Evening.findOne(
      scopedFilter(req, { _id: evening._id }),
    ).session(session);
    if (!current) throw new PlanningError(404, "Abend nicht gefunden");
    assertCanManage(req, current);
    if (current.status === "gesperrt" || current.__v !== evening.__v) {
      throw new PlanningError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.");
    }
    // Recheck the source year as well when an admin moves the evening.
    if (current.spieljahr !== evening.spieljahr) {
      const sourceYear = await Year.findOne(
        scopedFilter(req, { year: current.spieljahr }),
      ).session(session);
      if (!sourceYear || !allowsPlanning(sourceYear)) {
        throw new PlanningError(409, "Das ursprüngliche Spieljahr ist gesperrt.");
      }
    }
    const year = await Year.findOne(
      scopedFilter(req, { year: evening.spieljahr }),
    ).session(session);
    if (!year || !allowsPlanning(year) || evening.status === "gesperrt") {
      throw new PlanningError(409, "Das Spieljahr oder der Abend ist gesperrt.");
    }
    if (String(current.spielleiterId) !== String(evening.spielleiterId)) {
      await referenceUser(req, evening.spielleiterId, session);
    }
    // increment() enables Mongoose's version condition for this save, including
    // date-only changes, without changing unrelated upload/game save behavior.
    evening.increment();
    await evening.save({ session });
    if (!evening.pollId) return;
    await Poll.updateOne(
      scopedFilter(req, { _id: evening.pollId, eveningId: evening._id }),
      evening.status === "offen" && !evening.date
        ? { $unset: { finalizedOption: "" } }
        : { $set: { finalizedOption: evening.date } },
      { session, runValidators: true },
    );
  });
}

async function saveEveningWithReferences(req, evening, {
  userIds = [], gameId, creating = false, gameplay = false, manage = false,
} = {}) {
  await mongoose.connection.transaction(async (session) => {
    if (!creating) {
      const current = await Evening.findOne(scopedFilter(req, { _id: evening._id })).session(session);
      if (!current) throw new PlanningError(404, "Abend nicht gefunden");
      if (current.__v !== evening.__v || current.status === "gesperrt") {
        throw new PlanningError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.");
      }
      if (manage) assertCanManage(req, current);
      if (gameplay) {
        if (current.status !== "fixiert" && !(current.status === "abgeschlossen" && req.user.role === "admin")) {
          throw new PlanningError(409, "In diesem Abend können keine neuen Spiele erfasst werden.");
        }
      } else if (!["offen", "fixiert"].includes(current.status)) {
        throw new PlanningError(409, "Die Teilnehmer dieses Abends können nicht mehr ergänzt werden.");
      }
    }
    const year = await Year.findOne(scopedFilter(req, { year: evening.spieljahr })).session(session);
    if (!year || !(gameplay ? allowsGameplay(year) : allowsPlanning(year))) {
      throw new PlanningError(409, "Das Spieljahr erlaubt diese Änderung nicht mehr.");
    }
    for (const userId of [...new Set(userIds.map(String))].sort()) {
      await referenceUser(req, userId, session);
    }
    if (gameId) await referenceGame(req, gameId, session);
    if (!creating) evening.increment();
    await evening.save({ session });
  });
}

function sendPlanningError(res, error) {
  if (sendHistoryError(res, error)) return true;
  if (error instanceof PlanningError) {
    res.status(error.status).json({ error: error.message });
    return true;
  }
  if (error?.name === "VersionError") {
    res.status(409).json({ error: "Der Abend wurde inzwischen geändert. Bitte neu laden." });
    return true;
  }
  return false;
}

module.exports = {
  PlanningError,
  parsePlanningDate,
  assertOpenPoll,
  assertEveningTransition,
  withPlanning,
  saveEveningPlanning,
  saveEveningWithReferences,
  sendPlanningError,
};
