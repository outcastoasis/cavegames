const mongoose = require("mongoose");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const Year = require("../models/Year");
const { scopedFilter } = require("../utils/testMode");
const { allowsPlanning, allowsGameplay } = require("../utils/yearLifecycle");
const { referenceUser, referenceGame, sendHistoryError } = require("./historyProtectionService");
const { lockYear, lockYears, transactionOptions, YearWriteError, sendYearWriteError } = require("./yearWriteService");
const { calculateEveningStats, calculateRecordedEveningStats, hasGeneratedEveningStats, rebuildUserStatsForYear } = require("../utils/stats");
const { validateEveningClosing } = require("../utils/eveningClosing");

class PlanningError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const { parsePlanningDate } = require("../utils/planningDate");

function assertCanManage(req, evening) {
  if (
    req.user.role !== "admin" &&
    String(evening.spielleiterId) !== String(req.user._id)
  ) {
    throw new PlanningError(403, "Keine Berechtigung für diese Aktion");
  }
}

function isPollOpen(evening, poll) {
  return evening.status === "offen" && !evening.date && evening.games.length === 0 && !poll?.finalizedOption;
}

function assertOpenPoll(evening, poll) {
  if (!isPollOpen(evening, poll)) {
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
    const year = await lockYear(evening.spieljahr, { session, isTestData: req.isTestMode });
    if (!year || !allowsPlanning(year) || evening.status === "gesperrt") {
      throw new PlanningError(409, "Das Spieljahr oder der Abend ist gesperrt.");
    }
    if (manage) assertCanManage(req, evening);

    const result = await operation({ evening, poll, session });
    evening.increment();
    await evening.save({ session });
    return result;
  }, transactionOptions);
}

// Manual corrections preserve the evening status. The displayed fixed poll
// date follows the actual event date; options and existing votes stay intact.
async function saveEveningPlanning(req, evening) {
  // Each driver retry receives the same original edit, never a document that
  // was already saved by an aborted attempt.
  const original = evening.$clone();
  const saved = await mongoose.connection.transaction(async (session) => {
    const evening = original.$clone();
    const current = await Evening.findOne(
      scopedFilter(req, { _id: evening._id }),
    ).session(session);
    if (!current) throw new PlanningError(404, "Abend nicht gefunden");
    assertCanManage(req, current);
    if (current.status === "gesperrt" || current.__v !== evening.__v) {
      throw new PlanningError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.");
    }
    await lockYears([current.spieljahr, evening.spieljahr], { session, isTestData: req.isTestMode });
    const year = await Year.findOne(
      scopedFilter(req, { year: evening.spieljahr }),
    ).session(session);
    if (!year || !allowsPlanning(year) || evening.status === "gesperrt") {
      throw new PlanningError(409, "Das Spieljahr oder der Abend ist gesperrt.");
    }
    if (evening.status === "abgeschlossen" && !allowsGameplay(year)) {
      throw new PlanningError(409, "Abende mit Resultaten benötigen ein aktives Spieljahr.");
    }
    assertEveningTransition(current, evening.status);
    if (current.status === "fixiert" && evening.status === "abgeschlossen") {
      const { blockers } = validateEveningClosing(current);
      if (blockers.length) {
        throw new YearWriteError(409, "Der Abend ist noch nicht vollständig.", {
          code: "EVENING_CLOSE_BLOCKED", blockers,
        });
      }
      Object.assign(evening, calculateEveningStats(current));
    }
    if (String(current.spielleiterId) !== String(evening.spielleiterId)) {
      await referenceUser(req, evening.spielleiterId, session);
    }
    // increment() enables Mongoose's version condition for this save, including
    // date-only changes, without changing unrelated upload/game save behavior.
    evening.increment();
    await evening.save({ session });
    if (evening.pollId) await Poll.updateOne(
      scopedFilter(req, { _id: evening.pollId, eveningId: evening._id }),
      evening.status === "offen" && !evening.date
        ? { $unset: { finalizedOption: "" } }
        : { $set: { finalizedOption: evening.date } },
      { session, runValidators: true },
    );
    if (hasGeneratedEveningStats(current) || hasGeneratedEveningStats(evening)) {
      for (const year of [...new Set([current.spieljahr, evening.spieljahr])].sort()) {
        await rebuildUserStatsForYear(year, { session, isTestData: req.isTestMode });
      }
    }
    return evening;
  }, transactionOptions);
  evening.set(saved.toObject());
}

async function saveEveningWithReferences(req, evening, {
  userIds = [], gameId, creating = false, gameplay = false, manage = false,
} = {}) {
  const original = evening.$clone();
  const saved = await mongoose.connection.transaction(async (session) => {
    const evening = original.$clone();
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
    const year = await lockYear(evening.spieljahr, { session, isTestData: req.isTestMode,
      allowedStatuses: gameplay ? ["active"] : ["planned", "active"] });
    if (!year || !(gameplay ? allowsGameplay(year) : allowsPlanning(year))) {
      throw new PlanningError(409, "Das Spieljahr erlaubt diese Änderung nicht mehr.");
    }
    if (creating && await Evening.exists(scopedFilter(req, {
      spieljahr: evening.spieljahr, status: "offen",
    })).session(session)) {
      throw new PlanningError(409, "Es existiert bereits ein offener Abend in diesem Jahr.");
    }
    for (const userId of [...new Set(userIds.map(String))].sort()) {
      await referenceUser(req, userId, session);
    }
    if (gameId) await referenceGame(req, gameId, session);
    const refresh = hasGeneratedEveningStats(evening);
    if (refresh) Object.assign(evening, calculateEveningStats(evening));
    if (!creating) evening.increment();
    await evening.save({ session });
    if (refresh) await rebuildUserStatsForYear(evening.spieljahr, { session, isTestData: req.isTestMode });
    return evening;
  }, transactionOptions);
  evening.set(saved.toObject());
}

// Corrections/removals and explicit recalculation use the same version and
// year fence as additions. Recheck permission inside the transaction.
async function saveEveningResults(req, evening, { gameplay = false, manage = true, forceStats = false } = {}) {
  const original = evening.$clone();
  const result = await mongoose.connection.transaction(async (session) => {
    const draft = original.$clone();
    const current = await Evening.findOne(scopedFilter(req, { _id: draft._id })).session(session);
    if (!current) throw new PlanningError(404, "Abend nicht gefunden");
    if (current.__v !== draft.__v || current.status === "gesperrt") {
      throw new PlanningError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.");
    }
    if (manage) assertCanManage(req, current);
    if (current.status === "abgeschlossen" && req.user.role !== "admin" && !forceStats) {
      throw new PlanningError(409, "Abend ist abgeschlossen – Änderungen nicht erlaubt.");
    }
    if (gameplay && !["fixiert", "abgeschlossen"].includes(current.status)) {
      throw new PlanningError(409, "In diesem Abend können keine Spiele geändert werden.");
    }
    await lockYear(current.spieljahr, { session, isTestData: req.isTestMode,
      allowedStatuses: gameplay ? ["active"] : ["planned", "active"] });
    const refreshed = forceStats || hasGeneratedEveningStats(draft);
    if (refreshed) {
      // Deleting the last original game invalidates its derived totals. A legacy
      // evening that never had game entries keeps its recorded evening totals.
      const removedResults = !draft.games.length && (current.games.length ||
        (current.participantIds.length > 0 && !draft.participantIds.length));
      Object.assign(draft, removedResults ? calculateEveningStats(draft) : calculateRecordedEveningStats(draft));
    }
    draft.increment();
    await draft.save({ session });
    if (refreshed) await rebuildUserStatsForYear(draft.spieljahr, { session, isTestData: req.isTestMode });
    return { draft, refreshed };
  }, transactionOptions);
  evening.set(result.draft.toObject());
  return result.refreshed;
}

function sendPlanningError(res, error) {
  if (sendYearWriteError(res, error)) return true;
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
  isPollOpen,
  assertOpenPoll,
  assertEveningTransition,
  withPlanning,
  saveEveningPlanning,
  saveEveningWithReferences,
  saveEveningResults,
  sendPlanningError,
};
