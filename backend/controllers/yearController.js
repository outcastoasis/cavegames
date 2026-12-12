const { sendInputError } = require("../utils/inputValidation");
const settledAll = require("../utils/settledAll");
const { historicalUser, historicalGame, historicalEveningObject } = require("../utils/historicalPopulation");
const Year = require("../models/Year");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const UserStat = require("../models/UserStat");
const mongoose = require("mongoose");
const { lockYear, transactionOptions, YearWriteError, sendYearWriteError } = require("../services/yearWriteService");
const photoCleanup = require("../services/photoCleanupService");
const {
  calculateEveningStats,
  rebuildUserStatsForYear,
} = require("../utils/stats");
const { scopedFilter } = require("../utils/testMode");
const { validateYearClosing } = require("../utils/yearClosing");
const { buildYearResult, publicYear } = require("../services/yearResultService");
const {
  YEAR_STATUSES,
  getYearStatus,
} = require("../utils/yearLifecycle");

function parseYear(value) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : null;
}

function getYearFilter(req, year) {
  return scopedFilter(req, { year });
}

async function loadClosingEvenings(req, year, session) {
  const query = Evening.find(scopedFilter(req, { spieljahr: year }))
    .sort({ date: 1, createdAt: 1, _id: 1 })
    .populate(historicalGame("games.gameId", "name"));
  if (session) query.session(session);
  const evenings = await query;
  return evenings.map(historicalEveningObject);
}

exports.getYears = async (req, res) => {
  try {
    const [years, eveningSummary] = await settledAll([
      Year.find(scopedFilter(req)).sort({ year: -1 }).lean(),
      Evening.aggregate([
        { $match: scopedFilter(req) },
        {
          $group: {
            _id: { year: "$spieljahr", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const summaryByYear = new Map();
    eveningSummary.forEach((entry) => {
      const year = Number(entry._id.year);
      const summary = summaryByYear.get(year) || {
        eveningsTotal: 0,
        statusCounts: {
          offen: 0,
          fixiert: 0,
          abgeschlossen: 0,
          gesperrt: 0,
        },
      };
      summary.statusCounts[entry._id.status] = entry.count;
      summary.eveningsTotal += entry.count;
      summaryByYear.set(year, summary);
    });

    res.json(
      years.map((year) => ({
        ...year,
        ...(summaryByYear.get(year.year) || {
          eveningsTotal: 0,
          statusCounts: {
            offen: 0,
            fixiert: 0,
            abgeschlossen: 0,
            gesperrt: 0,
          },
        }),
      })),
    );
  } catch (error) {
    if (sendInputError(res, error)) return;
    console.error("Fehler beim Laden der Jahre:", error);
    res.status(500).json({ error: "Fehler beim Laden der Jahre" });
  }
};

exports.getCurrentYear = async (req, res) => {
  try {
    const year = await Year.findOne(
      scopedFilter(req, { status: YEAR_STATUSES.ACTIVE }),
    ).lean();
    if (!year) {
      return res.status(404).json({ error: "Kein aktives Spieljahr festgelegt" });
    }
    return res.json(year);
  } catch (error) {
    if (sendInputError(res, error)) return;
    console.error("Fehler beim Laden des aktiven Jahres:", error);
    return res.status(500).json({ error: "Aktives Jahr konnte nicht geladen werden" });
  }
};

exports.createYear = async (req, res) => {
  try {
    const year = parseYear(req.body.year);
    if (!year) {
      return res.status(400).json({ error: "Gültiges Jahr erforderlich" });
    }

    const exists = await Year.findOne(getYearFilter(req, year));
    if (exists) {
      return res.status(409).json({ error: "Jahr existiert bereits" });
    }

    const newYear = await Year.create({
      year,
      status: YEAR_STATUSES.PLANNED,
      isTestData: req.isTestMode,
    });
    return res.status(201).json(newYear);
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (error?.code === 11000) {
      return res.status(409).json({ error: "Jahr existiert bereits" });
    }
    console.error("Fehler beim Erstellen des Jahres:", error);
    return res.status(500).json({ error: "Fehler beim Erstellen" });
  }
};

exports.activateYear = async (req, res) => {
  try {
    const year = parseYear(req.params.year);
    if (!year) return res.status(400).json({ error: "Ungültiges Jahr" });

    const yearDoc = await mongoose.connection.transaction(async (session) => {
      const document = await lockYear(year, { session, isTestData: req.isTestMode });
      if (getYearStatus(document) === YEAR_STATUSES.ACTIVE) return document;
      const activeYear = await Year.findOne(scopedFilter(req, {
        status: YEAR_STATUSES.ACTIVE, _id: { $ne: document._id },
      })).session(session);
      if (activeYear) throw new YearWriteError(409,
        `Jahr ${activeYear.year} ist bereits aktiv und muss zuerst abgeschlossen werden.`,
        { code: "ACTIVE_YEAR_EXISTS", activeYear: activeYear.year });
      document.status = YEAR_STATUSES.ACTIVE;
      document.activatedAt = new Date();
      document.closedAt = undefined;
      await document.save({ session });
      return document;
    }, transactionOptions);

    return res.json({
      message: `Jahr ${year} ist jetzt aktiv`,
      year: yearDoc,
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (sendYearWriteError(res, error)) return;
    if (error?.code === 11000) {
      return res.status(409).json({
        error: "Es ist bereits ein anderes Spieljahr aktiv.",
      });
    }
    console.error("Fehler beim Aktivieren des Jahres:", error);
    return res.status(500).json({ error: "Jahr konnte nicht aktiviert werden" });
  }
};

exports.getYearDetails = async (req, res) => {
  try {
    const year = parseYear(req.params.year);
    if (!year) return res.status(400).json({ error: "Ungültiges Jahr" });

    const yearDoc = await Year.findOne(getYearFilter(req, year));
    if (!yearDoc) return res.status(404).json({ error: "Jahr nicht gefunden" });

    const [evenings, activeYear] = await settledAll([
      Evening.find(scopedFilter(req, { spieljahr: year }))
        .sort({ date: 1, createdAt: 1 })
        .populate(historicalUser("spielleiterId", "displayName profileImageUrl"))
        .populate(historicalUser("participantIds", "displayName profileImageUrl"))
        .populate(historicalGame("games.gameId", "name")),
      Year.findOne(
        scopedFilter(req, { status: YEAR_STATUSES.ACTIVE }),
      ).select("year"),
    ]);

    const response = evenings.map((evening) => ({
      ...historicalEveningObject(evening),
      spielleiterRef: evening.spielleiterId,
      participantRefs: evening.participantIds,
    }));

    return res.json({
      year: yearDoc,
      evenings: response,
      activeYear: activeYear?.year || null,
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    console.error("Fehler beim Laden des Jahres:", error);
    return res.status(500).json({ error: "Fehler beim Laden des Jahres" });
  }
};

exports.getYearClosePreview = async (req, res) => {
  try {
    const year = parseYear(req.params.year);
    if (!year) return res.status(400).json({ error: "Ungültiges Jahr" });

    const yearDoc = await Year.findOne(getYearFilter(req, year));
    if (!yearDoc) return res.status(404).json({ error: "Jahr nicht gefunden" });
    if (getYearStatus(yearDoc) !== YEAR_STATUSES.ACTIVE) {
      return res.status(409).json({
        error:
          getYearStatus(yearDoc) === YEAR_STATUSES.CLOSED
            ? "Jahr ist bereits abgeschlossen"
            : "Nur das aktive Jahr kann abgeschlossen werden.",
      });
    }

    const evenings = await loadClosingEvenings(req, year);
    return res.json({
      year: yearDoc,
      preview: validateYearClosing(evenings),
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    console.error("Fehler bei der Abschluss-Vorschau:", error);
    return res
      .status(500)
      .json({ error: "Fehler bei der Abschluss-Vorschau" });
  }
};

exports.closeYear = async (req, res) => {
  try {
    const year = parseYear(req.params.year);
    if (!year) return res.status(400).json({ error: "Ungültiges Jahr" });
    const yearDoc = await mongoose.connection.transaction(async (session) => {
      const document = await lockYear(year, { session, isTestData: req.isTestMode,
        allowedStatuses: [YEAR_STATUSES.ACTIVE] });
      const evenings = await loadClosingEvenings(req, year, session);
      const preview = validateYearClosing(evenings);
      if (!preview.canClose) {
        throw new YearWriteError(400, "Jahr kann noch nicht abgeschlossen werden.", { preview });
      }
      const operations = evenings.map((evening) => ({
        updateOne: {
          filter: scopedFilter(req, { _id: evening._id, status: "abgeschlossen",
            __v: evening.__v ?? { $exists: false } }),
          update: { $set: { ...calculateEveningStats(evening), status: "gesperrt" }, $inc: { __v: 1 } },
        },
      }));
      const written = await Evening.bulkWrite(operations, { session });
      if (written.matchedCount !== operations.length) {
        throw new YearWriteError(409, "Ein Abend wurde inzwischen geändert. Bitte Abschluss erneut prüfen.");
      }
      const statistics = await rebuildUserStatsForYear(year, { session, isTestData: req.isTestMode });
      document.status = YEAR_STATUSES.CLOSED;
      document.closedAt = new Date();
      document.resultRevision = 1;
      document.result = buildYearResult(evenings, statistics);
      await document.save({ session });
      return document;
    }, transactionOptions);
    return res.json({
      message: req.isTestMode
        ? "Testjahr erfolgreich abgeschlossen"
        : "Jahr erfolgreich abgeschlossen",
      year: publicYear(yearDoc),
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (sendYearWriteError(res, error)) return;
    console.error("Fehler beim Abschliessen des Jahres:", error);
    return res
      .status(500)
      .json({ error: "Fehler beim Abschliessen des Jahres" });
  }
};

exports.deleteYear = async (req, res) => {
  try {
    const year = parseYear(req.params.year);
    if (!year) return res.status(400).json({ error: "Ungültiges Jahr" });

    const { evenings, jobs } = await mongoose.connection.transaction(async (session) => {
      await lockYear(year, { session, isTestData: req.isTestMode,
        allowedStatuses: ["planned", "active", "closed"] });
      const evenings = await Evening.find(scopedFilter(req, { spieljahr: year }))
        .select("_id groupPhotoPublicId groupPhotoUrl isTestData").session(session);
      const jobs = [];
      for (const evening of evenings) {
        const job = await photoCleanup.enqueue(evening, session);
        if (job) jobs.push(job);
      }
      await Poll.deleteMany(scopedFilter(req, { eveningId: { $in: evenings.map((e) => e._id) } }), { session });
      await UserStat.deleteMany(scopedFilter(req, { spieljahr: year }), { session });
      await Evening.deleteMany(scopedFilter(req, { spieljahr: year }), { session });
      await Year.deleteOne(getYearFilter(req, year), { session });
      return { evenings, jobs };
    }, transactionOptions);
    const cleanup = await photoCleanup.afterCommit(jobs, req.isTestMode);
    return res.json({
      message: `Jahr ${year} und ${evenings.length} Abend${
        evenings.length === 1 ? "" : "e"
      } gelöscht`,
      deletedEvenings: evenings.length,
      cleanup,
    });
  } catch (error) {
    if (sendInputError(res, error)) return;
    if (sendYearWriteError(res, error)) return;
    console.error("Fehler beim Löschen des Jahres:", error);
    return res.status(500).json({ error: "Jahr konnte nicht gelöscht werden" });
  }
};

require("../middleware/validateInput").validatedControllers("year", module.exports);
