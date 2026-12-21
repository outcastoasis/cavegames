const { sendInputError } = require("../utils/inputValidation");
const { historicalUser, historicalGame, historicalEveningObject } = require("../utils/historicalPopulation");
const { withEveningGameCategories } = require("../services/gameCategoryService");
// backend/controllers/eveningController.js
const Evening = require("../models/Evening");
const {
  calculateEveningStats,
  calculateRecordedEveningStats,
  rebuildUserStatsForYear,
} = require("../utils/stats");
const Year = require("../models/Year");
const mongoose = require("mongoose");
const { quarterDate } = require("../middleware/validateInput");
const { lockYear, transactionOptions, YearWriteError } = require("../services/yearWriteService");
const photoCleanup = require("../services/photoCleanupService");
const { addGameOnce } = require("../services/gameAdditionService");
const { unlink } = require("fs/promises");
const {
  buildEveningPhotoPresentation,
  buildOriginalPhotoUrl,
  getEveningPhotoResponseFields,
  uploadEveningPhotoOriginal,
} = require("../services/eveningPhotoService");
const Poll = require("../models/Poll");
const User = require("../models/User");
const { loadEveningCards, loadDashboard, loadPollCandidates } = require("../services/eveningOverviewService");
const { scopedFilter } = require("../utils/testMode");
const { validateEveningClosing } = require("../utils/eveningClosing");
const {
  YEAR_STATUSES,
  allowsGameplay,
  allowsPlanning,
  getYearStatus,
} = require("../utils/yearLifecycle");
const {
  addParticipantAndScores,
  clearParticipantDecline,
  getParticipation,
  hasParticipantPoints,
  normalizeId,
  removeParticipantAndScores,
  validateScoresForParticipants,
} = require("../utils/eveningParticipants");
const {
  sendEveningChangedNotification,
  sendPollAssignmentNotification,
  sendResultsAvailableNotification,
} = require("../services/pushNotificationService");
const {
  canModifyEveningPhoto,
  getEveningPhotoData,
  isEveningPhotoParticipant,
} = require("../utils/eveningPhoto");

const STAT_FINAL_STATUSES = new Set(["abgeschlossen", "gesperrt"]);
function getEveningStatisticsResponseFields(evening) {
  const stats = calculateRecordedEveningStats(historicalEveningObject(evening));
  return {
    ...stats,
    winnerIds: stats.winnerIds.map(normalizeId),
    playerPoints: stats.playerPoints.map((entry) => ({
      userId: normalizeId(entry.userId), points: entry.points,
    })),
    placements: stats.placements.map((entry) => ({
      userId: normalizeId(entry.userId), place: entry.place,
    })),
    gameCount: stats.gameCount.map((entry) => ({
      gameId: normalizeId(entry.gameId), count: entry.count,
    })),
  };
}
const {
  parsePlanningDate,
  assertEveningTransition,
  saveEveningPlanning,
  saveEveningWithReferences,
  saveEveningResults,
  sendPlanningError,
} = require("../services/eveningPlanningService");

async function requireEveningYear(req, res, evening, { activeOnly = false } = {}) {
  const year = await Year.findOne(
    scopedFilter(req, { year: evening.spieljahr }),
  );
  if (!year) {
    res.status(409).json({ error: "Zugehöriges Spieljahr nicht gefunden." });
    return null;
  }

  if (activeOnly ? !allowsGameplay(year) : !allowsPlanning(year)) {
    const status = getYearStatus(year);
    res.status(409).json({
      code: activeOnly ? "YEAR_NOT_ACTIVE" : "YEAR_NOT_WRITABLE",
      error:
        status === YEAR_STATUSES.CLOSED
          ? "Das Spieljahr ist abgeschlossen und kann nicht mehr verändert werden."
          : "Diese Aktion ist erst möglich, wenn das Spieljahr aktiv ist.",
    });
    return null;
  }
  if (activeOnly && !["fixiert", "abgeschlossen"].includes(evening.status)) {
    res.status(409).json({
      error: "Diese Aktion ist nur bei einem fixierten oder abgeschlossenen Abend möglich.",
    });
    return null;
  }
  if (activeOnly && req.user.role !== "admin" &&
      normalizeId(evening.spielleiterId) !== normalizeId(req.user._id)) {
    res.status(403).json({ error: "Keine Berechtigung für diese Aktion" });
    return null;
  }

  return year;
}

function requireSelfParticipation(req, res, evening, year) {
  if (getParticipation(evening, req.user._id, getYearStatus(year)).canEdit) return true;
  res.status(409).json({
    code: "PARTICIPATION_LOCKED",
    error: "Die eigene Teilnahme kann nicht mehr geändert werden.",
  });
  return false;
}

function parseEveningLocation(value) {
  if (value == null || value === "") return { value: null };
  if (typeof value !== "string") return { error: "Ungültiger Ort" };

  const normalized = value.trim();
  if (normalized.length > 120) {
    return { error: "Der Ort darf maximal 120 Zeichen lang sein." };
  }

  return { value: normalized || null };
}

async function removeTemporaryUpload(file) {
  if (!file?.path) return;
  try {
    await unlink(file.path);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Temporäre Abendfoto-Datei konnte nicht entfernt werden:", error);
    }
  }
}

async function savePhotoChange(req, original, fields) {
  return mongoose.connection.transaction(async (session) => {
    const evening = await Evening.findOne(scopedFilter(req, { _id: original._id })).session(session);
    if (!evening) throw new YearWriteError(404, "Abend nicht gefunden");
    if (req.user.role !== "admin" && normalizeId(evening.spielleiterId) !== normalizeId(req.user._id)) {
      throw new YearWriteError(403, "Keine Berechtigung für diese Aktion");
    }
    if (evening.__v !== original.__v || !["fixiert", "abgeschlossen"].includes(evening.status)) {
      throw new YearWriteError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.");
    }
    await lockYear(evening.spieljahr, { session, isTestData: req.isTestMode, allowedStatuses: ["active"] });
    const job = await photoCleanup.enqueue(evening, session);
    evening.set(fields);
    evening.increment();
    await evening.save({ session });
    return job;
  }, transactionOptions);
}

exports.getEvenings = async (req, res) => {
  try {
    const evenings = await Evening.find(scopedFilter(req))
      // Cards need only the poll reference; load poll contents through /polls/player.
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"))
      .populate(historicalUser("declinedParticipantIds", "displayName profileImageUrl"))
      .sort({ date: -1 });

    const yearNumbers = [...new Set(evenings.map((evening) => evening.spieljahr))];
    const years = await Year.find(
      scopedFilter(req, { year: { $in: yearNumbers } }),
    ).select("year status");
    const yearStatusByNumber = new Map(
      years.map((year) => [year.year, getYearStatus(year)]),
    );

    // Einheitliches Frontend-Mapping
    const response = evenings.map((e) => ({
      ...historicalEveningObject(e),
      ...getEveningStatisticsResponseFields(e),
      ...getEveningPhotoResponseFields(e),
      yearStatus: yearStatusByNumber.get(e.spieljahr) || null,
      participation: getParticipation(e, req.user._id, yearStatusByNumber.get(e.spieljahr)),
      spielleiterRef: e.spielleiterId,
      participantRefs: e.participantIds,
      declinedParticipantRefs: e.declinedParticipantIds || [],
    }));

    res.json(response);
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler beim Laden der Abende:", err.message);
    res.status(500).json({ error: "Fehler beim Laden der Abende" });
  }
};

exports.getEveningCards = async (req, res) => res.json(await loadEveningCards(req));
exports.getDashboard = async (req, res) => res.json(await loadDashboard(req));
exports.getPollCandidates = async (req, res) => res.json(await loadPollCandidates(req));

exports.createEvening = async (req, res) => {
  try {
    const { spieljahr, spielleiterId, location } = req.body;

    if (!spieljahr || !spielleiterId) {
      return res
        .status(400)
        .json({ error: "Spieljahr und Spielleiter sind erforderlich." });
    }

    const parsedLocation = parseEveningLocation(location);
    if (parsedLocation.error) {
      return res.status(400).json({ error: parsedLocation.error });
    }

    // Jahr prüfen
    const year = await Year.findOne(scopedFilter(req, { year: spieljahr }));
    if (!year) {
      return res.status(400).json({ error: "Spieljahr nicht gefunden." });
    }

    // Geplante und aktive Jahre dürfen vorbereitet werden.
    if (!allowsPlanning(year)) {
      return res.status(409).json({
        error:
          "Das gewählte Spieljahr ist bereits abgeschlossen. Es können keine neuen Abende erstellt werden.",
      });
    }

    // Nur 1 offener Abend pro Jahr zulässig
    const existing = await Evening.findOne(
      scopedFilter(req, { spieljahr, status: "offen" }),
    );
    if (existing) {
      return res.status(400).json({
        error: "Es existiert bereits ein offener Abend in diesem Jahr.",
      });
    }

    const newEvening = new Evening({
      spieljahr,
      spielleiterId,
      location: parsedLocation.value,
      participantIds: [spielleiterId],
      status: "offen",
      date: null,
      isTestData: req.isTestMode,
    });

    await saveEveningWithReferences(req, newEvening, { creating: true, userIds: [spielleiterId] });

    // Populate für direkte Frontend-Nutzung
    const populated = await Evening.findById(newEvening._id)
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"));

    const response = {
      ...historicalEveningObject(populated),
      ...getEveningPhotoResponseFields(populated),
      yearStatus: getYearStatus(year),
      spielleiterRef: populated.spielleiterId,
      participantRefs: populated.participantIds,
    };

    res.status(201).json(response);

    setImmediate(() => {
      sendPollAssignmentNotification({
        eveningId: newEvening._id,
        assigneeId: newEvening.spielleiterId,
        actorId: req.user._id,
        spieljahr: newEvening.spieljahr,
        isTestData: req.isTestMode,
      }).catch((error) => {
        console.error(
          "Push-Versand für zugewiesenen Spielleiter fehlgeschlagen:",
          error.message,
        );
      });
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler beim Erstellen:", err);
    res.status(500).json({ error: "Fehler beim Erstellen des Abends" });
  }
};

exports.getEveningById = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"))
      .populate(historicalUser("declinedParticipantIds", "displayName profileImageUrl"))
      .populate(historicalGame("games.gameId"))
      .populate(historicalUser("games.scores.userId", "displayName"));

    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }
    const eveningYear = await Year.findOne(
      scopedFilter(req, { year: evening.spieljahr }),
    ).select("status");
    const view = historicalEveningObject(evening);
    const response = {
      ...view,
      ...getEveningStatisticsResponseFields(evening),
      ...getEveningPhotoResponseFields(evening),
      yearStatus: eveningYear ? getYearStatus(eveningYear) : null,
      participation: getParticipation(evening, req.user._id, eveningYear ? getYearStatus(eveningYear) : null),
      spielleiterRef: evening.spielleiterId,
      participantRefs: evening.participantIds.filter(Boolean),
      declinedParticipantRefs: evening.declinedParticipantIds || [],

      // Spiele korrekt aufbereitet
      games: (await withEveningGameCategories(view.games)).map((g) => ({
        _id: g._id,
        gameId: g.gameId,
        scores: g.scores.map((s) => ({
          userId: s.userId?._id,
          userName: s.userId?.displayName,
          points: s.points,
          awaitingPoints: s.awaitingPoints,
        })),
      })),
    };

    res.json(response);
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler beim Laden des Abends:", err.message);
    res.status(500).json({ error: "Fehler beim Laden des Abends" });
  }
};

exports.updateEvening = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );

    if (!evening)
      return res.status(404).json({ error: "Abend nicht gefunden" });

    if (!(await requireEveningYear(req, res, evening))) return;
    if (evening.status === "gesperrt") {
      return res.status(409).json({ error: "Gesperrte Abende können nicht verändert werden." });
    }

    const oldYear = evening.spieljahr;
    const oldDate = evening.date?.getTime?.() || null;
    const oldLocation = evening.location || null;
    const oldSpielleiterId = normalizeId(evening.spielleiterId);
    const { spieljahr, spielleiterId, date, location } = req.body;

    if (spieljahr != null) {
      const nextYear = Number(spieljahr);
      if (!Number.isInteger(nextYear)) {
        return res.status(400).json({ error: "Ungültiges Spieljahr" });
      }

      const year = await Year.findOne(scopedFilter(req, { year: nextYear }));
      if (!year) {
        return res.status(400).json({ error: "Spieljahr nicht gefunden" });
      }
      if (!allowsPlanning(year)) {
        return res.status(409).json({
          error: "Das gewählte Spieljahr ist bereits abgeschlossen.",
        });
      }
      if (
        getYearStatus(year) === YEAR_STATUSES.PLANNED &&
        (evening.games.length > 0 || STAT_FINAL_STATUSES.has(evening.status))
      ) {
        return res.status(409).json({
          error:
            "Abende mit Spielen oder Resultaten können nicht in ein geplantes Jahr verschoben werden.",
        });
      }

      evening.spieljahr = nextYear;
    }

    if (spielleiterId != null && normalizeId(spielleiterId) !== oldSpielleiterId) {
      if (!mongoose.Types.ObjectId.isValid(spielleiterId)) {
        return res.status(400).json({ error: "Ungültiger Spielleiter" });
      }

      const userFilter = req.isTestMode
        ? {
            _id: spielleiterId,
            active: true,
            $or: [{ isTestData: true }, { _id: req.user._id }],
          }
        : { _id: spielleiterId, active: true, isTestData: { $ne: true } };
      const spielleiter = await User.findOne(userFilter);
      if (!spielleiter) {
        return res.status(400).json({ error: "Spielleiter nicht gefunden" });
      }

      const isAlreadyParticipant = evening.participantIds.some(
        (id) => id.toString() === spielleiterId.toString(),
      );
      if (!isAlreadyParticipant && evening.games.length > 0) {
        return res.status(400).json({
          error:
            "Spielleiter kann bei bereits erfassten Spielen nur auf bestehende Teilnehmer geändert werden.",
        });
      }
      if (!isAlreadyParticipant) {
        evening.participantIds.push(spielleiterId);
      }
      clearParticipantDecline(evening, spielleiterId);

      evening.spielleiterId = spielleiterId;
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "date")) {
      const nextDate = date === null || date === "" ? null : parsePlanningDate(date);
      // An unchanged historical date must not block an unrelated correction.
      if (nextDate && nextDate.getTime() !== oldDate) quarterDate(date, "body.date");
      if ((!nextDate && date !== null && date !== "") ||
          (!nextDate && evening.status !== "offen")) {
        return res.status(400).json({
          error: "Ein gültiger Termin ist erforderlich. Zum Aufheben der Fixierung bitte die Zurücksetzen-Aktion verwenden.",
        });
      }
      evening.date = nextDate;
      // The admin editor can set a date without going through a poll.
      // A completed event remains completed when its date is corrected.
      if (nextDate && evening.status === "offen") evening.status = "fixiert";
    }

    if (Object.prototype.hasOwnProperty.call(req.body, "location")) {
      const parsedLocation = parseEveningLocation(location);
      if (parsedLocation.error) {
        return res.status(400).json({ error: parsedLocation.error });
      }
      evening.location = parsedLocation.value;
    }

    await saveEveningPlanning(req, evening);

    const dateChanged = oldDate !== (evening.date?.getTime?.() || null);

    const updated = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"));
    const updatedYear = await Year.findOne(
      scopedFilter(req, { year: updated.spieljahr }),
    ).select("status");

    const response = {
      ...historicalEveningObject(updated),
      ...getEveningPhotoResponseFields(updated),
      yearStatus: updatedYear ? getYearStatus(updatedYear) : null,
      spielleiterRef: updated.spielleiterId,
      participantRefs: updated.participantIds,
    };

    res.json(response);

    const locationChanged = oldLocation !== (evening.location || null);
    const spielleiterChanged =
      oldSpielleiterId !== normalizeId(evening.spielleiterId);
    const detailsChanged =
      dateChanged ||
      locationChanged ||
      oldYear !== evening.spieljahr ||
      spielleiterChanged;

    if (spielleiterChanged && evening.status === "offen" && !evening.pollId) {
      setImmediate(() => {
        sendPollAssignmentNotification({
          eveningId: evening._id,
          assigneeId: evening.spielleiterId,
          actorId: req.user._id,
          spieljahr: evening.spieljahr,
          isTestData: req.isTestMode,
        }).catch((error) => {
          console.error(
            "Push-Versand für neu zugewiesenen Spielleiter fehlgeschlagen:",
            error.message,
          );
        });
      });
    }

    if (detailsChanged && evening.status === "fixiert") {
      setImmediate(() => {
        sendEveningChangedNotification({
          eveningId: evening._id,
          actorId: req.user._id,
          date: evening.date,
          dateChanged,
          isTestData: req.isTestMode,
        }).catch((error) => {
          console.error(
            "Push-Versand für geänderten Spieleabend fehlgeschlagen:",
            error.message,
          );
        });
      });
    }
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler beim Aktualisieren:", err.message);
    res.status(500).json({ error: "Fehler beim Aktualisieren" });
  }
};

exports.deleteEvening = async (req, res) => {
  try {
    const job = await mongoose.connection.transaction(async (session) => {
      const evening = await Evening.findOne(scopedFilter(req, { _id: req.params.id })).session(session);
      if (!evening) throw new YearWriteError(404, "Abend nicht gefunden");
      await lockYear(evening.spieljahr, { session, isTestData: req.isTestMode });
      if (evening.status === "gesperrt") throw new YearWriteError(409, "Der Abend ist gesperrt.");
      const job = await photoCleanup.enqueue(evening, session);
      await Poll.deleteMany(scopedFilter(req, { eveningId: evening._id }), { session });
      await Evening.deleteOne(scopedFilter(req, { _id: evening._id }), { session });
      await rebuildUserStatsForYear(evening.spieljahr, { session, isTestData: req.isTestMode });
      return job;
    }, transactionOptions);
    const cleanup = await photoCleanup.afterCommit(job ? [job] : [], req.isTestMode);
    return res.json({
      message: "Abend inkl. Umfrage und Stats-Verknüpfungen gelöscht",
      cleanup,
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler beim Löschen:", err.message);
    return res.status(500).json({ error: "Fehler beim Löschen" });
  }
};

exports.getEveningClosePreview = async (req, res) => {
  const evening = await Evening.findOne(scopedFilter(req, { _id: req.params.id }))
    .populate(historicalUser("participantIds", "displayName"))
    .populate(historicalGame("games.gameId", "name"));
  if (!evening) return res.status(404).json({ error: "Abend nicht gefunden" });
  if (!(await requireEveningYear(req, res, evening, { activeOnly: true }))) return;
  if (evening.status !== "fixiert") {
    return res.status(409).json({ error: "Der Abend ist bereits abgeschlossen." });
  }

  const view = historicalEveningObject(evening);
  const { blockers, warnings } = validateEveningClosing(view);
  const names = new Map(view.participantIds.map((participant) => [
    normalizeId(participant), participant?.displayName,
  ]));
  const preview = {
    version: evening.__v ?? 0,
    blockers: blockers.map((issue) => issue.userIds ? {
      ...issue, participantNames: issue.userIds.map((id) => names.get(id) || "Teilnehmer"),
    } : issue),
    warnings,
    hasPhoto: Boolean(getEveningPhotoResponseFields(evening).groupPhotoUrl),
    placements: [],
  };
  if (!blockers.length) {
    const stats = calculateEveningStats(view);
    const totals = new Map(stats.playerPoints.map(({ userId, points }) => [normalizeId(userId), points]));
    preview.placements = stats.placements.map(({ userId, place }) => {
      const id = normalizeId(userId);
      return { userId: id, name: names.get(id) || "Teilnehmer", place, points: totals.get(id) };
    });
  }
  res.json({ preview });
};

exports.changeEveningStatus = async (req, res) => {
  try {
    const { status, date, expectedVersion } = req.body;
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );

    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    const oldStatus = evening.status;
    const oldDate = evening.date?.getTime?.() || null;

    // Ungültiger Status
    const validStatuses = ["offen", "fixiert", "abgeschlossen", "gesperrt"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: "Ungültiger Status" });
    }

    if (status === "gesperrt") {
      return res.status(409).json({
        error: "Abende werden ausschliesslich durch den Jahresabschluss gesperrt.",
      });
    }

    const statusYear = await requireEveningYear(req, res, evening, {
      activeOnly: status === "abgeschlossen",
    });
    if (!statusYear) return;

    assertEveningTransition(evening, status);
    if (expectedVersion !== undefined && expectedVersion !== (evening.__v ?? 0)) {
      return res.status(409).json({ code: "EVENING_CHANGED", error: "Der Abend wurde inzwischen geändert. Bitte erneut prüfen." });
    }

    if (status === "offen") {
      if (evening.games.length > 0) {
        return res.status(400).json({
          error:
            "Terminfixierung kann nicht zurückgesetzt werden, solange Spiele erfasst sind.",
        });
      }
      evening.date = null;
    }

    if (status === "fixiert") {
      const nextDate = Object.prototype.hasOwnProperty.call(req.body, "date")
        ? parsePlanningDate(date)
        : evening.date;
      if (!nextDate || Number.isNaN(nextDate.getTime())) {
        return res.status(400).json({
          error: "Zum Fixieren ist ein Termin erforderlich",
        });
      }
      if (date !== undefined && nextDate.getTime() !== oldDate) quarterDate(date, "body.date");
      evening.date = nextDate;
    }

    evening.status = status;
    await saveEveningPlanning(req, evening);

    // Rückgabe
    const updated = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"))
      .populate(historicalGame("games.gameId"))
      .populate(historicalUser("games.scores.userId", "displayName"));

    const view = historicalEveningObject(updated);
    const response = {
      ...view,
      games: await withEveningGameCategories(view.games),
      ...getEveningPhotoResponseFields(updated),
      yearStatus: getYearStatus(statusYear),
      spielleiterRef: updated.spielleiterId,
      participantRefs: updated.participantIds,
    };

    res.json({ message: "Status geändert", evening: response });

    if (oldStatus === "fixiert" && status === "abgeschlossen") {
      setImmediate(() => {
        sendResultsAvailableNotification({
          eveningId: evening._id,
          actorId: req.user._id,
          date: evening.date,
          participantIds: evening.participantIds,
          isTestData: req.isTestMode,
        }).catch((error) => {
          console.error(
            "Push-Versand für verfügbare Resultate fehlgeschlagen:",
            error.message,
          );
        });
      });
    } else if (
      oldStatus === "fixiert" &&
      status === "fixiert" &&
      oldDate !== (evening.date?.getTime?.() || null)
    ) {
      setImmediate(() => {
        sendEveningChangedNotification({
          eveningId: evening._id,
          actorId: req.user._id,
          date: evening.date,
          dateChanged: true,
          isTestData: req.isTestMode,
        }).catch((error) => {
          console.error(
            "Push-Versand für geänderten Termin fehlgeschlagen:",
            error.message,
          );
        });
      });
    }
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler beim Statuswechsel:", err.message);
    res.status(500).json({ error: "Fehler beim Statuswechsel" });
  }
};

// Self-service answers are separate from administrative roster corrections.
exports.updateParticipation = async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ error: "Ungültige Abend-ID." });
    }
    const status = req.body?.status;
    if (!["confirmed", "declined"].includes(status)) {
      return res.status(400).json({ error: "Ungültige Teilnahmeantwort." });
    }
    const evening = await Evening.findOne(scopedFilter(req, { _id: req.params.id }));
    if (!evening) return res.status(404).json({ error: "Abend nicht gefunden" });
    const year = await requireEveningYear(req, res, evening);
    if (!year || !requireSelfParticipation(req, res, evening, year)) return;

    const userId = req.user._id;
    clearParticipantDecline(evening, userId);
    if (status === "confirmed") {
      if (!evening.participantIds.some((id) => normalizeId(id) === normalizeId(userId))) {
        addParticipantAndScores(evening, userId);
      }
    } else {
      removeParticipantAndScores(evening, userId);
      if (!evening.declinedParticipantIds) evening.declinedParticipantIds = [];
      evening.declinedParticipantIds.push(userId);
    }
    // The existing save path rechecks the evening revision and year inside its
    // transaction, so a simultaneous first game or year close cannot be lost.
    await saveEveningWithReferences(req, evening, { userIds: [userId] });
    res.json({ participation: getParticipation(evening, userId, getYearStatus(year)) });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler bei updateParticipation:", err.message);
    res.status(500).json({ error: "Teilnahme konnte nicht geändert werden." });
  }
};

// 🧍‍♂️ Teilnahme hinzufügen
exports.addParticipant = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    const year = await requireEveningYear(req, res, evening);
    if (!year) return;

    if (evening.status === "gesperrt") {
      return res.status(400).json({
        error: "Gesperrte Abende können nicht mehr verändert werden.",
      });
    }

    if (evening.status === "abgeschlossen") {
      return res
        .status(400)
        .json({ error: "Abend ist abgeschlossen – Änderungen nicht erlaubt" });
    }

    const userId = req.body?.userId || req.user?._id;
    if (!userId) {
      return res
        .status(400)
        .json({ error: "Benutzer-ID fehlt (nicht eingeloggt?)" });
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ error: "Ungültige Benutzer-ID." });
    }

    const requesterId = normalizeId(req.user?._id);
    const requestedUserId = normalizeId(userId);
    const isSelf = requesterId === requestedUserId;
    const isPrivileged =
      req.user?.role === "admin" ||
      normalizeId(evening.spielleiterId) === requesterId;

    if (!isSelf && !isPrivileged) {
      return res.status(403).json({
        error: "Nur Spielleiter oder Admins dürfen andere Teilnehmer hinzufügen.",
      });
    }

    if (isSelf && !requireSelfParticipation(req, res, evening, year)) return;

    const userFilter = req.isTestMode
      ? {
          _id: requestedUserId,
          active: true,
          $or: [{ isTestData: true }, { _id: requesterId }],
        }
      : {
          _id: requestedUserId,
          active: true,
          isTestData: { $ne: true },
        };
    const participant = await User.findOne(userFilter).select("_id");
    if (!participant) {
      return res.status(400).json({
        error: "Aktiver Benutzer nicht gefunden.",
      });
    }

    const alreadyParticipating = evening.participantIds.some(
      (id) => normalizeId(id) === requestedUserId,
    );
    if (alreadyParticipating) {
      return res.status(400).json({ error: "Bereits eingetragen." });
    }

    const initializedScores = addParticipantAndScores(evening, userId);
    await saveEveningWithReferences(req, evening, { userIds: [userId], manage: !isSelf });

    const updated = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"));

    res.json({
      message: "Teilnahme bestätigt",
      participants: updated.participantIds,
      initializedScores,
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler bei addParticipant:", err.message);
    res.status(500).json({ error: "Fehler beim Hinzufügen der Teilnahme" });
  }
};

// 🚪 Teilnahme entfernen
exports.removeParticipant = async (req, res) => {
  try {
    const { userId } = req.params;
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    const year = await requireEveningYear(req, res, evening);
    if (!year) return;

    if (evening.status === "gesperrt") {
      return res.status(400).json({
        error: "Gesperrte Abende können nicht mehr verändert werden.",
      });
    }

    if (evening.status === "abgeschlossen" && req.user.role !== "admin") {
      return res
        .status(400)
        .json({ error: "Abend ist abgeschlossen – Änderungen nicht erlaubt" });
    }

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ error: "Ungültige Benutzer-ID." });
    }

    const requesterId = normalizeId(req.user?._id);
    const targetUserId = normalizeId(userId);
    const isSelf = requesterId === targetUserId;
    const isPrivileged =
      req.user?.role === "admin" ||
      normalizeId(evening.spielleiterId) === requesterId;

    if (!isSelf && !isPrivileged) {
      return res.status(403).json({
        error: "Nur Spielleiter oder Admins dürfen andere Teilnehmer entfernen.",
      });
    }

    if (normalizeId(evening.spielleiterId) === targetUserId) {
      return res.status(409).json({
        code: "CANNOT_REMOVE_LEADER",
        error:
          "Der aktuelle Spielleiter kann nicht aus der Teilnehmerliste entfernt werden.",
      });
    }

    const isParticipant = evening.participantIds.some(
      (id) => normalizeId(id) === targetUserId,
    );
    if (!isParticipant) {
      return res.status(404).json({ error: "Teilnehmer nicht gefunden." });
    }

    if (isSelf && !requireSelfParticipation(req, res, evening, year)) return;

    if (hasParticipantPoints(evening, targetUserId)) {
      return res.status(409).json({
        code: "PARTICIPANT_HAS_POINTS",
        error: "Die Person hat bereits Punkte und kann nicht entfernt werden.",
      });
    }

    const removedScores = removeParticipantAndScores(evening, targetUserId);
    const statsRefreshed =
      await saveEveningResults(req, evening, { manage: !isSelf });

    const updated = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"));

    res.json({
      message:
        removedScores.scoreEntries > 0
          ? "Teilnehmer und zugehörige Punktestände entfernt"
          : "Teilnahme entfernt",
      participants: updated.participantIds,
      removedScores,
      statsRefreshed,
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler bei removeParticipant:", err.message);
    res.status(500).json({ error: "Fehler beim Entfernen der Teilnahme" });
  }
};

// 🎮 Spiele eines Abends abrufen
exports.getEveningGames = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalGame("games.gameId"))
      .populate(historicalUser("games.scores.userId", "displayName"));

    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    res.json(await withEveningGameCategories(historicalEveningObject(evening).games));
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler bei getEveningGames:", err.message);
    res.status(500).json({ error: "Fehler beim Laden der Spiele" });
  }
};

// 🎲 Neues Spiel mit Punkten hinzufügen
exports.addEveningGame = async (req, res) => {
  try {
    const created = await addGameOnce(req);

    const updated = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    )
      .populate(historicalGame("games.gameId"))
      .populate(historicalUser("games.scores.userId", "displayName"));

    res.status(created ? 201 : 200).json(await withEveningGameCategories(historicalEveningObject(updated).games));
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    if (err.code === 11000) return res.status(409).json({ error: "Ein Spiel mit diesem Namen existiert bereits. Bitte aus der Spieleliste auswählen." });
    console.error("Fehler bei addEveningGame:", err.message);
    res.status(500).json({ error: "Fehler beim Hinzufügen des Spiels" });
  }
};

// ✏️ Spiel-Eintrag bearbeiten
exports.updateEveningGame = async (req, res) => {
  try {
    const { gameEntryId } = req.params;
    const { scores, notes } = req.body;

    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    if (req.body.expectedVersion !== undefined &&
        (!Number.isInteger(req.body.expectedVersion) || req.body.expectedVersion !== (evening.__v ?? 0))) {
      return res.status(409).json({ error: "Der Abend wurde inzwischen geändert. Deine Eingaben bleiben erhalten. Bitte vor dem erneuten Speichern neu laden und vergleichen." });
    }

    if (!(await requireEveningYear(req, res, evening, { activeOnly: true })))
      return;

    if (evening.status === "abgeschlossen" && req.user.role !== "admin") {
      return res
        .status(400)
        .json({ error: "Abend ist abgeschlossen – Bearbeitung nicht erlaubt" });
    }

    const entry = evening.games.id(gameEntryId);
    if (!entry) {
      return res.status(404).json({ error: "Spieleintrag nicht gefunden" });
    }

    if (scores !== undefined) {
      if (evening.status === "abgeschlossen" && scores.some(({ points }) => points === undefined)) {
        return res.status(400).json({ error: "Bitte alle Punkte ausdrücklich erfassen. Für null Punkte eine 0 eingeben." });
      }
      const enteredScores = scores.map((score) => score.points === undefined ? {
        ...score, points: 0, awaitingPoints: true,
      } : score);
      const validationError = validateScoresForParticipants(
        enteredScores,
        evening.participantIds,
      );
      if (validationError) {
        return res.status(400).json({ error: validationError });
      }
      entry.scores = enteredScores;
    }
    if (notes !== undefined) entry.notes = notes;
    const statsRefreshed = await saveEveningResults(req, evening, { gameplay: true });

    res.json({ message: "Spiel aktualisiert", game: entry, statsRefreshed });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler bei updateEveningGame:", err.message);
    res.status(500).json({ error: "Fehler beim Aktualisieren des Spiels" });
  }
};

// 🗑️ Spiel aus Abend löschen
exports.deleteEveningGame = async (req, res) => {
  try {
    const { gameEntryId } = req.params;
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    if (!evening.games.id(gameEntryId)) {
      return res.status(404).json({ error: "Spieleintrag nicht gefunden" });
    }

    if (!(await requireEveningYear(req, res, evening, { activeOnly: true })))
      return;

    if (evening.status === "abgeschlossen" && req.user.role !== "admin") {
      return res
        .status(400)
        .json({ error: "Abend ist abgeschlossen – Bearbeitung nicht erlaubt" });
    }

    evening.games = evening.games.filter(
      (g) => g._id.toString() !== gameEntryId.toString(),
    );
    const statsRefreshed = await saveEveningResults(req, evening, { gameplay: true });

    res.json({ message: "Spiel gelöscht", statsRefreshed });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler bei deleteEveningGame:", err.message);
    res.status(500).json({ error: "Fehler beim Löschen des Spiels" });
  }
};

exports.getArchivedEvenings = async (req, res) => {
  try {
    const evenings = await Evening.find(
      scopedFilter(req, { status: "gesperrt" }),
    )
      .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
      .populate(historicalUser("participantIds", "displayName profileImageUrl"))
      .sort({ date: -1 });

    const mapped = evenings.map((e) => ({
      ...historicalEveningObject(e),
      ...getEveningStatisticsResponseFields(e),
      ...getEveningPhotoResponseFields(e),
      spielleiterRef: e.spielleiterId,
      participantRefs: e.participantIds,
    }));

    res.json(mapped);
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler beim Laden der Historie:", err);
    res.status(500).json({ error: "Fehler beim Laden der Historie" });
  }
};

exports.recalculateEveningStats = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );

    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    if (!(await requireEveningYear(req, res, evening, { activeOnly: true })))
      return;

    await saveEveningResults(req, evening, { gameplay: true, forceStats: true });
    const stats = calculateRecordedEveningStats(evening);

    res.json({ message: "Statistiken aktualisiert", stats });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Fehler bei Recalculate:", err.message);
    res.status(500).json({ error: "Fehler beim Neuberechnen" });
  }
};

// 👤 Benutzer, die noch nicht Teilnehmer sind (für Dropdown)
exports.getEligibleUsers = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }

    // Hole alle aktiven Benutzer ausser bereits Teilnehmende
    const users = await User.find({
      active: true,
      ...(req.isTestMode
        ? { $or: [{ isTestData: true }, { _id: req.user._id }] }
        : { isTestData: { $ne: true } }),
      _id: { $nin: evening.participantIds },
    }).select("_id displayName role");

    res.json(users);
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler bei getEligibleUsers:", err.message);
    res.status(500).json({ error: "Fehler beim Abrufen der Benutzer" });
  }
};

exports.uploadGroupPhoto = async (req, res) => {
  const { id } = req.params;
  const file = req.file;
  let uploadedPublicId = null;
  let photoSaved = false;

  try {
    if (!file) {
      return res.status(400).json({ error: "Bitte wähle ein Bild aus." });
    }

    const evening = await Evening.findOne(scopedFilter(req, { _id: id }));
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }
    if (!canModifyEveningPhoto(evening, req.user)) {
      return res.status(409).json({
        error:
          "Abendfotos können nur bei fixierten oder abgeschlossenen Abenden geändert werden. Bei gesperrten Abenden ist dies nur als Admin möglich.",
      });
    }
    if (!(await requireEveningYear(req, res, evening, { activeOnly: true })))
      return;

    const confirmsReplacement =
      req.body?.confirmReplacement === true ||
      req.body?.confirmReplacement === "true";
    if (
      (evening.groupPhotoPublicId || evening.groupPhotoUrl) &&
      !confirmsReplacement
    ) {
      return res.status(409).json({
        code: "PHOTO_REPLACEMENT_CONFIRMATION_REQUIRED",
        error: "Das bestehende Abendfoto wird ersetzt.",
      });
    }

    const previousPublicId = evening.groupPhotoPublicId;
    const result = await uploadEveningPhotoOriginal(file.path, id);
    uploadedPublicId = result.public_id;

    const presentation = buildEveningPhotoPresentation({
      publicId: result.public_id,
      version: result.version,
      format: result.format,
      width: result.width,
      height: result.height,
    });

    const job = await savePhotoChange(req, evening, {
      groupPhotoUrl: presentation.url,
      groupPhotoPublicId: result.public_id,
      groupPhotoVersion: result.version,
      groupPhotoFormat: result.format,
      groupPhotoWidth: result.width,
      groupPhotoHeight: result.height,
      groupPhotoBytes: result.bytes,
      groupPhotoOriginalFilename: String(file.originalname || "Abendfoto").slice(0, 255),
      groupPhotoUploadedAt: new Date(),
    });
    photoSaved = true;
    const cleanup = await photoCleanup.afterCommit(job ? [job] : [], req.isTestMode);

    return res.json({
      message: previousPublicId
        ? "Abendfoto ersetzt"
        : "Abendfoto hochgeladen",
      groupPhotoUrl: presentation.url,
      groupPhotoSrcSet: presentation.srcSet,
      groupPhotoWidth: presentation.width,
      groupPhotoHeight: presentation.height,
      cleanup,
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    console.error("Fehler beim Hochladen des Abendfotos:", error);
    if (uploadedPublicId && !photoSaved) {
      try {
        const job = await mongoose.connection.transaction((session) => photoCleanup.enqueue({
          groupPhotoPublicId: uploadedPublicId, isTestData: req.isTestMode,
        }, session), transactionOptions);
        await photoCleanup.afterCommit(job ? [job] : [], req.isTestMode);
      } catch (cleanupError) {
        console.error("Upload-Bereinigung konnte nicht vorgemerkt werden:", cleanupError.message);
      }
    }
    if (sendPlanningError(res, error)) return;
    return res.status(500).json({
      error: "Das Abendfoto konnte nicht hochgeladen werden.",
    });
  } finally {
    await removeTemporaryUpload(file);
  }
};

exports.deleteGroupPhoto = async (req, res) => {
  try {
    if (req.body?.confirmDeletion !== true) {
      return res.status(400).json({
        code: "PHOTO_DELETION_CONFIRMATION_REQUIRED",
        error: "Das Löschen des Abendfotos muss bestätigt werden.",
      });
    }

    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }
    if (!canModifyEveningPhoto(evening, req.user)) {
      return res.status(409).json({
        error:
          "Abendfotos können nur bei fixierten oder abgeschlossenen Abenden gelöscht werden. Bei gesperrten Abenden ist dies nur als Admin möglich.",
      });
    }
    if (!(await requireEveningYear(req, res, evening, { activeOnly: true })))
      return;
    if (!evening.groupPhotoPublicId && !evening.groupPhotoUrl) {
      return res.status(404).json({ error: "Kein Abendfoto vorhanden." });
    }

    const fields = Object.fromEntries([
      "groupPhotoUrl", "groupPhotoPublicId", "groupPhotoVersion", "groupPhotoFormat",
      "groupPhotoWidth", "groupPhotoHeight", "groupPhotoBytes",
      "groupPhotoOriginalFilename", "groupPhotoUploadedAt",
    ].map((field) => [field, undefined]));
    const job = await savePhotoChange(req, evening, fields);
    const cleanup = await photoCleanup.afterCommit(job ? [job] : [], req.isTestMode);
    return res.json({ message: "Abendfoto gelöscht", cleanup });
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (sendPlanningError(res, error)) return;
    console.error("Fehler beim Löschen des Abendfotos:", error);
    return res.status(500).json({
      error: "Das Abendfoto konnte nicht gelöscht werden.",
    });
  }
};

exports.getGroupPhotoOriginal = async (req, res) => {
  try {
    const evening = await Evening.findOne(
      scopedFilter(req, { _id: req.params.id }),
    );
    if (!evening) {
      return res.status(404).json({ error: "Abend nicht gefunden" });
    }
    if (!isEveningPhotoParticipant(evening, req.user)) {
      return res.status(403).json({
        error: "Das Original ist nur für Teilnehmer dieses Abends verfügbar.",
      });
    }

    const photoData = getEveningPhotoData(evening);
    const url = photoData
      ? buildOriginalPhotoUrl(photoData)
      : evening.groupPhotoUrl;
    if (!url) {
      return res.status(404).json({ error: "Kein Abendfoto vorhanden." });
    }

    return res.json({
      url,
      filename: evening.groupPhotoOriginalFilename || "Abendfoto",
      notice:
        "Der Link ist provisorisch nicht zugriffsgeschützt und darf nicht weitergegeben werden.",
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    console.error("Fehler beim Laden des Abendfoto-Originals:", error);
    return res.status(500).json({
      error: "Das Original konnte nicht geladen werden.",
    });
  }
};

require("../middleware/validateInput").validatedControllers("evening", module.exports);
