const v = require("../utils/inputValidation");
const { parsePlanningDate, isQuarterHour, swissDay } = require("../utils/planningDate");
const { NOTIFICATION_CATEGORY_KEYS } = require("../utils/notificationPreferences");
const opt = v.optional;
const gameFields = {
  name: v.text(120, { min: 1, label: "Der Spielname" }),
  category: opt(v.text(80, { label: "Die Kategorie" })),
  categoryIds: opt(v.list(v.id, 0, 30)),
  description: opt(v.text(5000, { label: "Die Beschreibung" })),
  imageUrl: opt(v.imageUrl),
};
const date = (value, field) => {
  if (!parsePlanningDate(value)) v.fail(field, "Bitte einen gültigen Termin mit Zeitzone übermitteln.");
  return value;
};
const quarterDate = (value, field) => {
  date(value, field);
  if (!isQuarterHour(parsePlanningDate(value))) v.fail(field, "Termine müssen auf einer Viertelstunde liegen.");
  return value;
};
const newPollDate = (value, field, now = new Date()) => {
  quarterDate(value, field);
  if (swissDay(parsePlanningDate(value)) < swissDay(now)) v.fail(field, "Terminvorschläge dürfen nicht an vergangenen Tagen liegen (Schweizer Zeit).");
  return value;
};
// Preserve omissions until the score handler can distinguish an unrecorded score from an explicit zero.
const points = (value, field) => value === undefined || value === "" ? undefined :
  v.integer(0, 1_000_000, "Die Punktzahl")(value, field);
const scores = v.list(v.object({ userId: v.id, points }));
const expectedRevision = v.integer(1, Number.MAX_SAFE_INTEGER, "Die Ergebnisversion");
const empty = {};
const contracts = {
  game: {
    createGame: { body: gameFields },
    updateGame: { body: { ...Object.fromEntries(Object.entries(gameFields).map(([key, rule]) => [key, opt(rule)])), archived: opt(v.boolean) }, update: true },
    getGames: { query: { includeArchived: opt(v.booleanParameter), categoryId: opt(v.id) } },
  },
  gameCategory: {
    getCategories: { query: { includeArchived: opt(v.booleanParameter) } },
    createCategory: { body: { name: v.text(80, { min: 1, label: "Der Kategoriename" }), group: v.choice("format", "character") } },
    updateCategory: { body: { name: opt(v.text(80, { min: 1, label: "Der Kategoriename" })), group: opt(v.choice("format", "character")), archived: opt(v.boolean) }, update: true },
    mergeCategory: { body: { targetId: v.id } },
  },
  user: {
    createUser: { body: { username: v.text(30, { min: 3, label: "Der Benutzername" }), displayName: v.text(50, { min: 3, label: "Der Anzeigename" }), password: v.password, role: v.choice("admin", "spieler") } },
    updateUser: { body: { displayName: opt(v.text(50, { min: 3, label: "Der Anzeigename" })), role: opt(v.choice("admin", "spieler")), active: opt(v.boolean), password: opt(v.password) }, update: true },
    changeOwnPassword: { body: { currentPassword: v.text(10000, { min: 1, trim: false, label: "Das aktuelle Passwort" }), newPassword: v.password } },
    selectUserAvatar: { body: { publicId: v.nullable(v.text(500, { min: 1 })), expectedImage: v.text(1000, { trim: false }) } },
    removeUserAvatar: { body: { expectedImage: opt(v.text(1000, { trim: false })) } },
    uploadUserAvatar: { body: { expectedImage: opt(v.text(1000, { trim: false })) } },
    getAvailableProfileImages: { query: { cursor: opt(v.text(2000, { min: 1, trim: false })) } },
  },
  auth: {
    login: { body: { username: v.text(10000, { min: 1, trim: false, label: "Der Benutzername" }), password: v.text(10000, { min: 1, trim: false, label: "Das Passwort" }) } },
  },
  year: { createYear: { body: { year: v.year } } },
  yearRecap: {
    completePresentation: { body: { expectedRevision } },
    publishRecap: { body: { expectedRevision } },
    correctEvening: { body: {
      expectedRevision: v.integer(0, Number.MAX_SAFE_INTEGER, "Die Ergebnisversion"),
      expectedVersion: v.integer(0, Number.MAX_SAFE_INTEGER, "Die Abendversion"),
      gameEntryId: v.id,
      scores: v.list(v.object({ userId: v.id, points: v.integer(0, 1_000_000, "Die Punktzahl") }), 1),
      reason: v.text(500, { min: 1, label: "Die Begründung" }),
    } },
  },
  evening: {
    createEvening: { body: { spieljahr: v.year, spielleiterId: v.id, location: opt(v.nullable(v.text(120, { label: "Der Ort" }))) } },
    updateEvening: { body: { spieljahr: opt(v.year), spielleiterId: opt(v.id), date: opt(v.nullable(date)), location: opt(v.nullable(v.text(120, { label: "Der Ort" }))) }, update: true },
    changeEveningStatus: { body: { status: v.choice("offen", "fixiert", "abgeschlossen", "gesperrt"), date: opt(date), expectedVersion: opt(v.integer(0, Number.MAX_SAFE_INTEGER, "Die Version")) } },
    addParticipant: { body: { userId: opt(v.id) } },
    updateParticipation: { body: { status: v.choice("confirmed", "declined") } },
    addEveningGame: { body: { requestId: (value, field) => { if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(value)) v.fail(field, "Ungültige Speicherkennung. Bitte den Dialog erneut öffnen."); return value; }, gameId: opt(v.id), newGame: opt(v.object(gameFields)), notes: opt(v.text(5000, { trim: false, label: "Die Notizen" })) } },
    updateEveningGame: { body: { scores: opt(scores), notes: opt(v.text(5000, { trim: false, label: "Die Notizen" })), expectedVersion: opt(v.integer(0, Number.MAX_SAFE_INTEGER, "Die Version")) }, update: true },
    uploadGroupPhoto: { body: { confirmReplacement: opt(v.choice(true, false, "true", "false")) } },
    deleteGroupPhoto: { body: { confirmDeletion: v.boolean } },
  },
  poll: {
    createPoll: { body: { eveningId: v.id, options: v.list(v.object({ date: newPollDate }), 2, 5) } },
    updatePoll: { body: {
      options: v.list(v.object({ _id: opt(v.id), date }), 2, 5),
      expectedOptionsVersion: v.integer(0, Number.MAX_SAFE_INTEGER, "Die Version"),
    } },
    votePoll: { body: { optionDates: v.list(date, 0, 5), responseStatus: opt(v.choice("available", "unavailable", "pending")), expectedOptionsVersion: opt(v.integer(0, Number.MAX_SAFE_INTEGER, "Die Version")) } },
    // Existing historical options can be voted/finalized without rewriting them.
    finalizePoll: { body: { finalizedDate: date } },
    getPlayerPolls: { query: { view: opt(v.choice("open", "history")), year: opt(v.yearParameter), poll: opt(v.id) } },
  },
  stats: Object.fromEntries(["getLeaderboard", "getUserStats", "getEveningStats", "getGameStats"]
    .map((name) => [name, { query: { year: v.yearParameter } }])),
  notification: {
    getSubscriptionStatus: { body: { endpoint: v.text(2048, { min: 1 }) } },
    testNotification: { body: { endpoint: v.text(2048, { min: 1 }) } },
    removeSubscription: { body: { endpoint: v.text(2048, { min: 1 }) } },
    saveSubscription: { body: { subscription: v.object({
      endpoint: v.text(2048, { min: 1 }),
      expirationTime: opt(v.nullable((value, field) => {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) v.fail(field, "Ungültige Ablaufzeit.");
        return value;
      })),
      keys: v.object({ p256dh: v.text(512, { min: 1, trim: false }), auth: v.text(512, { min: 1, trim: false }) }),
    }) } },
    updatePreferences: { body: Object.fromEntries(NOTIFICATION_CATEGORY_KEYS.map((key) => [key, opt(v.boolean)])), update: true },
  },
};

function validateParams(req) {
  for (const [key, value] of Object.entries(req.params || {})) {
    req.params[key] = key === "year" ? v.yearParameter(value, `params.${key}`) : v.id(value, `params.${key}`);
  }
}

function validatePayload(req, contract = {}) {
  validateParams(req);
  if (req.body === undefined && (Number(req.headers?.["content-length"]) > 0 || req.headers?.["transfer-encoding"])) {
    v.fail("body", "Bitte die Eingaben als JSON übermitteln.");
  }
  const query = v.object({ testMode: opt(v.booleanParameter), ...contract.query })(req.query || {}, "query");
  // Express 5 exposes query through a getter. Use the validated, canonical
  // values for downstream comparisons too (e.g. uppercase ObjectId links).
  Object.defineProperty(req, "query", { value: query, writable: true, configurable: true });
  req.body = v.object(contract.body || empty, { nonempty: contract.update })(req.body === undefined ? {} : req.body);
}

function validateAction(contract = {}) {
  return (req, res, next) => {
    try { validatePayload(req, contract); next(); }
    catch (error) { if (!v.sendInputError(res, error)) next(error); }
  };
}

function validatedControllers(group, controllers) {
  for (const [name, handler] of Object.entries(controllers)) {
    if (name === "validateSubscription") continue;
    const contract = contracts[group]?.[name] || {};
    controllers[name] = async (req, res, next) => {
      try {
        validatePayload(req, contract);
        if (name === "updateEveningGame" && !v.own(req.body, "scores") && !v.own(req.body, "notes")) v.fail("body", "Punkte oder Notizen sind erforderlich.");
        if (name === "addEveningGame" && v.own(req.body, "gameId") === v.own(req.body, "newGame")) v.fail("body", "Bitte genau ein Spiel auswählen oder neu erfassen.");
        if (name === "votePoll" && new Set(req.body.optionDates.map((value) => +parsePlanningDate(value))).size !== req.body.optionDates.length) v.fail("body.optionDates", "Jeder Termin darf nur einmal ausgewählt werden.");
        if (name === "changeEveningStatus" && req.body.date !== undefined && req.body.status !== "fixiert") v.fail("body.date", "Ein Termin darf nur beim Fixieren oder Bearbeiten geändert werden.");
        if (name === "uploadGroupPhoto" && typeof req.body.confirmReplacement === "string" &&
            !req.headers?.["content-type"]?.startsWith("multipart/form-data")) v.fail("body.confirmReplacement", "Bitte einen booleschen Bestätigungswert übermitteln.");
        return await handler(req, res, next);
      } catch (error) {
        if (v.sendInputError(res, error)) return;
        if (next) return next(error);
        throw error;
      } finally {
        // Validation can reject multipart metadata before the controller's own
        // cleanup runs. Never leave its temporary upload behind.
        if (req.file?.path) {
          try { await require("fs/promises").unlink(req.file.path); }
          catch (error) { if (error.code !== "ENOENT") console.error("Temporäre Upload-Datei konnte nicht entfernt werden:", error.message); }
        }
      }
    };
  }
  return controllers;
}

module.exports = { validatedControllers, validatePayload, validateAction, quarterDate, newPollDate };
