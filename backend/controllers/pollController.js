const { sendInputError } = require("../utils/inputValidation");
// backend/controllers/pollController.js

const Poll = require("../models/Poll");
const Evening = require("../models/Evening");
const User = require("../models/User");
const { loadPlayerPolls } = require("../services/playerPollService");
const { scopedFilter } = require("../utils/testMode");
const { referenceUser } = require("../services/historyProtectionService");
const { historicalUser, historicalPollObject } = require("../utils/historicalPopulation");
const { getRespondedUserIds, pollForViewer } = require("../utils/pollResponses");
const {
  PlanningError,
  parsePlanningDate,
  isPollOpen,
  assertOpenPoll,
  withPlanning,
  sendPlanningError,
} = require("../services/eveningPlanningService");
const {
  sendPollCreatedNotification,
  sendPollUpdatedNotification,
  sendPollFinalizedNotification,
} = require("../services/pushNotificationService");

// 🟢 Umfrage erstellen
exports.createPoll = async (req, res) => {
  const { eveningId, options } = req.body;
  const userId = req.user._id || req.user.userId;

  if (!userId) {
    console.error("❗ FEHLER: Kein gültiger userId im Token vorhanden.");
    return res.status(401).json({
      error: "Token enthält keine Benutzer-ID",
      details: req.user,
    });
  }

  try {
    if (!Array.isArray(options) || options.length < 2 || options.length > 5) {
      throw new PlanningError(400, "Zwei bis fünf Terminvorschläge sind erforderlich.");
    }
    const dates = options.map((option) => parsePlanningDate(option?.date));
    if (dates.some((date) => !date) || new Set(dates.map(Number)).size !== dates.length) {
      throw new PlanningError(400, "Terminvorschläge müssen gültig und unterschiedlich sein.");
    }
    const { poll, spieljahr } = await withPlanning(
      req, { eveningId, manage: true }, async ({ evening, session }) => {
        assertOpenPoll(evening);
        const existing = await Poll.findOne(scopedFilter(req, { eveningId })).session(session);
        if (existing || evening.pollId) {
          throw new PlanningError(409, "Für diesen Abend existiert bereits eine Umfrage.");
        }
        await referenceUser(req, userId, session, { account: true });
        const poll = new Poll({
          eveningId,
          options: dates.map((date) => ({ date, votes: [] })),
          createdBy: userId,
          isTestData: req.isTestMode,
        });
        await poll.save({ session });
        evening.pollId = poll._id;
        return { poll, spieljahr: evening.spieljahr };
      },
    );
    res.status(201).json(poll);

    setImmediate(() => {
      sendPollCreatedNotification({
        pollId: poll._id,
        creatorId: userId,
        spieljahr,
        isTestData: req.isTestMode,
      }).catch((error) => {
        console.error(
          "Push-Versand für neue Umfrage fehlgeschlagen:",
          error.message,
        );
      });
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    if (err?.code === 11000) {
      return res.status(409).json({ error: "Umfrage bereits vorhanden" });
    }
    console.error("❌ Poll Create Error:", err);
    res.status(500).json({
      error: "Umfrage konnte nicht erstellt werden",
      details: err.message,
    });
  }
};

// Match options by their stable ID, never by date or array position.
exports.updatePoll = async (req, res) => {
  try {
    const { options, expectedOptionsVersion } = req.body;
    const dates = options.map((option) => parsePlanningDate(option.date));
    const ids = options.filter((option) => option._id).map((option) => option._id);
    if (new Set(dates.map(Number)).size !== dates.length || new Set(ids).size !== ids.length) {
      throw new PlanningError(400, "Terminvorschläge und Auswahl-IDs müssen unterschiedlich sein.");
    }
    const result = await withPlanning(req, { pollId: req.params.id, manage: true }, async ({ evening, poll, session }) => {
      assertOpenPoll(evening, poll);
      if ((poll.optionsVersion ?? 0) !== expectedOptionsVersion) {
        throw new PlanningError(409, "Die Umfrage wurde inzwischen bearbeitet. Bitte neu laden und die Änderungen erneut prüfen.");
      }
      const existing = new Map(poll.options.map((option) => [String(option._id), option]));
      const added = options.some((option) => !option._id);
      const nextOptions = options.map((option, index) => {
        const previous = option._id ? existing.get(option._id) : null;
        if (option._id && !previous) {
          throw new PlanningError(400, "Die Auswahl enthält einen unbekannten Terminvorschlag.");
        }
        // Keep unchanged legacy dates valid; corrected/new dates follow creation rules.
        if (!previous || Number(previous.date) !== Number(dates[index])) {
          require("../middleware/validateInput").newPollDate(option.date, `body.options.${index}.date`);
        }
        return previous
          ? { _id: previous._id, date: dates[index], votes: previous.votes }
          : { date: dates[index], votes: [] };
      });
      if (nextOptions.length === poll.options.length && nextOptions.every((option, index) =>
        String(option._id) === String(poll.options[index]._id) && Number(option.date) === Number(poll.options[index].date))) {
        return { poll, added: false, spieljahr: evening.spieljahr };
      }
      poll.options = nextOptions;
      const voters = new Set(poll.options.flatMap((option) => option.votes.map(String)));
      // Losing a last selection means pending, never an implicit decline.
      // Declines only apply to the options the user actually saw.
      if (poll.responses !== undefined) {
        poll.responses = poll.responses.filter((response) => response.status === "available"
          ? voters.has(String(response.userId)) : !added);
      }
      poll.optionsVersion = expectedOptionsVersion + 1;
      await poll.save({ session });
      return { poll, added, spieljahr: evening.spieljahr };
    });
    res.json(result.poll);
    if (result.added) setImmediate(() => {
      sendPollUpdatedNotification({
        pollId: result.poll._id,
        actorId: req.user._id,
        spieljahr: result.spieljahr,
        isTestData: req.isTestMode,
      }).catch((error) => console.error("Push-Versand für geänderte Umfrage fehlgeschlagen:", error.message));
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    console.error("Poll Update Error:", err);
    res.status(500).json({ error: "Umfrage konnte nicht bearbeitet werden" });
  }
};

// 📄 Umfrage anzeigen
exports.getPoll = async (req, res) => {
  try {
    const poll = await Poll.findOne(
      scopedFilter(req, { _id: req.params.id }),
    ).populate(historicalUser("options.votes"))
      .populate(historicalUser("responses.userId"));

    if (!poll) {
      return res.status(404).json({
        error: "Umfrage nicht gefunden",
        details: "Es existiert keine Umfrage mit dieser ID.",
      });
    }

    const evening = req.user.role === "admin" ? null : await Evening.findOne(
      scopedFilter(req, { _id: poll.eveningId }),
    ).select("spielleiterId").lean();
    res.set("Cache-Control", "private, no-store")
      .json(pollForViewer(historicalPollObject(poll), req.user, { leader: evening?.spielleiterId }));
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({
      error: "Fehler beim Laden der Umfrage",
      details: err.message,
    });
  }
};

exports.getPollResponses = async (req, res) => {
  const { poll, evening } = req;
  try {
    const [populated, eligibleUsers] = await Promise.all([
      poll.populate([historicalUser("options.votes", "displayName"), historicalUser("responses.userId", "displayName")]),
      isPollOpen(evening, poll) ? User.find({ active: true, isTestData: { $ne: true } }).select("displayName").lean() : null,
    ]);
    const { options, responses = [] } = historicalPollObject(populated);
    const responded = getRespondedUserIds({ options, responses });
    const pendingUsers = eligibleUsers?.filter((user) => !responded.has(String(user._id))) ?? null;

    res.set("Cache-Control", "private, no-store").json({ options, responses, pendingUsers });
  } catch (err) {
    console.error("Fehler beim Laden der Umfragerückmeldungen:", err.message);
    res.status(500).json({ error: "Rückmeldungen konnten nicht geladen werden." });
  }
};

// ✅ Stimme abgeben
exports.votePoll = async (req, res) => {
  const userId = req.user._id || req.user.userId;
  const { optionDates, responseStatus } = req.body;

  try {
    if (!Array.isArray(optionDates) || optionDates.some((date) => !parsePlanningDate(date))) {
      throw new PlanningError(400, "Ungültige Terminauswahl");
    }
    const selected = new Set(optionDates.map((date) => parsePlanningDate(date).toISOString()));
    // Old clients can still select/clear dates. A decline always requires an
    // explicit status, so an empty legacy request never becomes a decline.
    const status = responseStatus === undefined
      ? (selected.size ? "available" : "pending") : responseStatus;
    if (!["available", "unavailable", "pending"].includes(status) ||
        (status === "available" ? selected.size === 0 : selected.size !== 0)) {
      throw new PlanningError(400, "Antwortstatus und Terminauswahl stimmen nicht überein.");
    }
    await withPlanning(req, { pollId: req.params.id }, async ({ evening, poll, session }) => {
      assertOpenPoll(evening, poll);
      if ((poll.optionsVersion ?? 0) !== (req.body.expectedOptionsVersion ?? 0)) {
        throw new PlanningError(409, "Die Terminvorschläge wurden geändert. Bitte neu laden und deine Auswahl erneut prüfen.");
      }
      await referenceUser(req, userId, session, { account: true });
      const available = new Set(poll.options.map((option) => option.date.toISOString()));
      if ([...selected].some((date) => !available.has(date))) {
        throw new PlanningError(400, "Die Auswahl enthält einen unbekannten Termin.");
      }
      poll.options.forEach((option) => {
        option.votes = option.votes.filter((id) => String(id) !== String(userId));
        if (selected.has(option.date.toISOString())) option.votes.push(userId);
      });
      poll.responses = (poll.responses || []).filter((response) => String(response.userId) !== String(userId));
      if (status !== "pending") poll.responses.push({ userId, status });
      await poll.save({ session });
    });
    res.json({ message: "Abstimmung erfolgreich gespeichert" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    res.status(500).json({
      error: "Abstimmung fehlgeschlagen",
      details: err.message,
    });
  }
};

// 🏁 Umfrage finalisieren
exports.finalizePoll = async (req, res) => {
  const { finalizedDate } = req.body;
  const finalizedDateValue = parsePlanningDate(finalizedDate);

  if (!finalizedDateValue) {
    return res.status(400).json({ error: "Ungültiger Termin" });
  }

  try {
    const poll = await withPlanning(
      req, { pollId: req.params.id, manage: true }, async ({ evening, poll, session }) => {
        assertOpenPoll(evening, poll);
        if (!poll.options.some((option) => option.date.getTime() === finalizedDateValue.getTime())) {
          throw new PlanningError(400, "Bitte einen vorhandenen Terminvorschlag auswählen.");
        }
        poll.finalizedOption = finalizedDateValue;
        evening.date = finalizedDateValue;
        evening.status = "fixiert";
        await poll.save({ session });
        return poll;
      },
    );

    res.json({
      message: "Termin wurde erfolgreich fixiert",
      finalizedDate: finalizedDateValue,
    });

    setImmediate(() => {
      sendPollFinalizedNotification({
        pollId: poll._id,
        actorId: req.user._id,
        date: finalizedDateValue,
        isTestData: req.isTestMode,
      }).catch((error) => {
        console.error(
          "Push-Versand für fixierten Termin fehlgeschlagen:",
          error.message,
        );
      });
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    res.status(500).json({
      error: "Finalisierung fehlgeschlagen",
      details: err.message,
    });
  }
};

// ❌ Umfrage löschen
exports.deletePoll = async (req, res) => {
  try {
    await withPlanning(req, { pollId: req.params.id, manage: true }, async ({ evening, poll, session }) => {
      await Poll.deleteOne(scopedFilter(req, { _id: poll._id }), { session });
      evening.pollId = null;
    });

    res.json({ message: "Umfrage wurde gelöscht" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    res.status(500).json({
      error: "Fehler beim Löschen der Umfrage",
      details: err.message,
    });
  }
};

exports.reopenPoll = async (req, res) => {
  try {
    await withPlanning(req, { pollId: req.params.id, manage: true }, async ({ evening, poll, session }) => {
      if (!["offen", "fixiert"].includes(evening.status) || evening.games.length > 0) {
        throw new PlanningError(409, "Umfrage kann nur vor der Spieleerfassung neu geöffnet werden.");
      }
      poll.finalizedOption = undefined;
      evening.date = null;
      evening.status = "offen";
      await poll.save({ session });
    });

    res.json({ message: "Umfrage wurde neu geöffnet" });
  } catch (err) {
    if (sendInputError(res, err)) return;
    if (sendPlanningError(res, err)) return;
    res.status(500).json({
      error: "Fehler beim Öffnen der Umfrage",
      details: err.message,
    });
  }
};

// Player overview and explicitly requested history, excluding closed years.
exports.getPlayerPolls = async (req, res) => {
  const { view = "open", year } = req.query;
  if (!["open", "history"].includes(view) || (view === "history" &&
    (typeof year !== "string" || !/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 2200))) {
    return res.status(400).json({ error: "Ungültige Umfrageansicht oder ungültiges Spieljahr." });
  }
  try {
    res.set("Cache-Control", "private, no-store").json(await loadPlayerPolls(req));
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler beim Laden der Spielerumfragen:", err.message);
    res.status(500).json({ error: "Umfragen konnten nicht geladen werden." });
  }
};

// Administrative overview retains access to all polls.
exports.getAllPolls = async (req, res) => {
  try {
    const polls = await Poll.find(scopedFilter(req))
      .populate({ path: "eveningId", select: "date status spielleiterId spieljahr games", match: scopedFilter(req) })
      .populate("createdBy", "displayName role") // Ersteller der Umfrage
      .populate(historicalUser("options.votes"))
      .populate(historicalUser("responses.userId"));

    res.set("Cache-Control", "private, no-store")
      .json(polls.map((poll) => pollForViewer(historicalPollObject(poll), req.user)));
  } catch (err) {
    if (sendInputError(res, err)) return;
    console.error("Fehler beim Laden der Umfragen:", err.message);
    res.status(500).json({
      error: "Fehler beim Laden der Umfragen",
      details: err.message,
    });
  }
};

require("../middleware/validateInput").validatedControllers("poll", module.exports);
