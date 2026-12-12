const mongoose = require("mongoose");
const Year = require("../models/Year");
const Evening = require("../models/Evening");
const User = require("../models/User");
const { scopedFilter } = require("../utils/testMode");
const { normalizeId } = require("../utils/eveningParticipants");
const { calculateEveningStats, rebuildUserStatsForYear } = require("../utils/stats");
const { validateEveningClosing } = require("../utils/eveningClosing");
const { lockYear, transactionOptions, YearWriteError, sendYearWriteError } = require("../services/yearWriteService");
const {
  buildYearResult, rankStatistics, namedResults, readYearResult, listRecapYears, eveningLedger,
} = require("../services/yearResultService");

const yearNumber = (req) => Number(req.params.year);
const sameId = (first, second) => normalizeId(first) === normalizeId(second);
const rowFor = (players, userId) => players.find(({ stat }) => sameId(stat.userId, userId));
const send = (res, result) => res.set("Cache-Control", "private, no-store").json(result);

exports.getRecapYears = async (req, res) => send(res, await listRecapYears(req.isTestMode));

exports.getRecap = async (req, res) => {
  const year = yearNumber(req);
  const { record, state, snapshot, statistics, exists } = await readYearResult(year, req.isTestMode);
  if (!record && !exists) return res.status(404).json({ error: "Spieljahr nicht gefunden." });
  const players = snapshot?.players || rankStatistics(statistics || []);
  const personal = rowFor(players, req.user._id);
  const myResult = personal ? {
    totalPoints: personal.stat.totalPoints, eveningsAttended: personal.stat.eveningsAttended,
    totalWins: personal.stat.totalWins,
    ...(state === "published" && { rank: personal.rank }),
  } : null;
  if (state !== "published") return send(res, { year, state, myResult });

  return send(res, {
    year, state, myResult,
    revision: record?.resultRevision,
    correctedAt: record?.resultCorrectedAt,
    ...await namedResults(players, snapshot?.awards),
  });
};

exports.getRecapLedger = async (req, res) => {
  const { state, snapshot, statistics } = await readYearResult(yearNumber(req), req.isTestMode, { publishedOnly: true });
  if (state !== "published") return res.status(403).json({ error: "Der Jahresrückblick ist noch unveröffentlicht." });
  const row = rowFor(snapshot?.players || rankStatistics(statistics || []), req.params.userId);
  if (!row) return res.status(404).json({ error: "Für diesen Spieler ist keine Jahreswertung vorhanden." });
  const user = await User.findById(row.stat.userId).select("displayName").lean();
  const evenings = eveningLedger(row.stat);
  if (!snapshot && evenings.some(({ eveningId }) => eveningId)) {
    const records = await Evening.find(scopedFilter(req, { spieljahr: yearNumber(req),
      _id: { $in: evenings.map(({ eveningId }) => eveningId).filter(Boolean) }, status: { $in: ["abgeschlossen", "gesperrt"] } }))
      .select("_id").lean();
    const available = new Set(records.map(({ _id }) => normalizeId(_id)));
    for (const evening of evenings) if (!available.has(normalizeId(evening.eveningId))) delete evening.eveningId;
  }
  return send(res, { name: user?.displayName || "Gelöschter Spieler", totalPoints: row.stat.totalPoints, evenings });
};

exports.getMyAwards = async (req, res) => {
  const years = await Year.find(scopedFilter(req, { status: "closed", resultPublishedAt: { $type: "date" },
    "result.awards.userIds": req.user._id })).select("year +result").sort({ year: -1 }).lean();
  return send(res, years.map(({ year, result }) => ({
    year, awards: result.awards.filter(({ userIds }) => userIds.some((id) => sameId(id, req.user._id)))
      .map(({ kind, value, eveningId, date }) => ({ kind, value, eveningId, date })),
  })));
};

exports.getPresentation = async (req, res) => {
  const record = await Year.findOne(scopedFilter(req, { year: yearNumber(req), status: "closed" })).select("+result").lean();
  if (!record?.result) return res.status(404).json({ error: "Für dieses Spieljahr liegt keine Verkündung vor." });
  return send(res, {
    year: record.year, revision: record.resultRevision, counts: record.result.counts,
    published: Boolean(record.resultPublishedAt), photoEveningId: record.result.photoEveningId,
    ...await namedResults(record.result.players, record.result.awards),
  });
};

exports.getRecapCorrections = async (req, res) => {
  const record = await Year.findOne(scopedFilter(req, { year: yearNumber(req), status: "closed" }))
    .select("+resultCorrections").lean();
  if (!record) return res.status(404).json({ error: "Abgeschlossenes Spieljahr nicht gefunden." });
  const corrections = record.resultCorrections || [];
  const ids = corrections.flatMap(({ actorId, scores, previousAwards = [] }) => [
    actorId, ...scores.map(({ userId }) => userId), ...previousAwards.flatMap(({ userIds }) => userIds),
  ]);
  const users = ids.length ? await User.find({ _id: { $in: ids } }).select("displayName").lean() : [];
  const names = new Map(users.map(({ _id, displayName }) => [normalizeId(_id), displayName]));
  const name = (id) => names.get(normalizeId(id)) || "Gelöschter Spieler";
  return send(res, [...corrections].reverse().map((entry) => ({
    ...entry, actorName: name(entry.actorId), scores: entry.scores.map((score) => ({ ...score, name: name(score.userId) })),
    previousAwards: (entry.previousAwards || []).map((award) => ({ ...award,
      recipients: award.userIds.map((userId) => ({ userId, name: name(userId) })),
    })),
  })));
};

function requireRevision(record, expectedRevision) {
  if ((record.resultRevision || 0) !== expectedRevision) {
    throw new YearWriteError(409, "Der Jahresstand wurde inzwischen geändert. Bitte neu laden.", { code: "YEAR_RESULT_CHANGED" });
  }
}

function writeResponse(action) {
  return async (req, res, next) => {
    try {
      const result = await mongoose.connection.transaction((session) => action(req, session), transactionOptions);
      return send(res, result);
    } catch (error) {
      if (!sendYearWriteError(res, error)) return next(error);
    }
  };
}

async function managePresentation(req, session, publish) {
  const record = await lockYear(yearNumber(req), { session, isTestData: req.isTestMode, allowedStatuses: ["closed"] });
  requireRevision(record, req.body.expectedRevision);
  if (record.resultPublishedAt) return { publishedAt: record.resultPublishedAt };
  if (publish && record.resultRevealedRevision !== record.resultRevision) {
    throw new YearWriteError(409, "Bitte zuerst die Rangverkündung bis zum Endstand durchführen.", { code: "YEAR_RESULT_UNREVEALED" });
  }
  if (publish) record.resultPublishedAt = new Date();
  else record.resultRevealedRevision = record.resultRevision;
  await record.save({ session });
  return { revision: record.resultRevision, publishedAt: record.resultPublishedAt };
}

exports.completePresentation = writeResponse((req, session) => managePresentation(req, session, false));
exports.publishRecap = writeResponse((req, session) => managePresentation(req, session, true));

exports.correctEvening = writeResponse(async (req, session) => {
  const year = yearNumber(req);
  const record = await lockYear(year, { session, isTestData: req.isTestMode, allowedStatuses: ["closed"] });
  const { expectedRevision, expectedVersion, gameEntryId, scores, reason } = req.body;
  requireRevision(record, expectedRevision);
  const evening = await Evening.findOne(scopedFilter(req, { _id: req.params.eveningId, spieljahr: year, status: "gesperrt" })).session(session);
  if (!evening) throw new YearWriteError(404, "Gesperrter Abend in diesem Spieljahr nicht gefunden.");
  if ((evening.__v ?? 0) !== expectedVersion) throw new YearWriteError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.", { code: "EVENING_CHANGED" });
  const game = evening.games.id(gameEntryId);
  if (!game) throw new YearWriteError(404, "Spieleintrag nicht gefunden.");
  if (new Set(scores.map(({ userId }) => userId)).size !== scores.length) {
    throw new YearWriteError(400, "Pro Spieler kann ein Punktewert korrigiert werden.");
  }
  const changes = [];
  for (const { userId, points } of scores) {
    const score = game.scores.find((entry) => sameId(entry.userId, userId));
    if (!score || score.awaitingPoints || !Number.isInteger(score.points)) {
      throw new YearWriteError(400, "Nur bereits erfasste Punkte können korrigiert werden.");
    }
    if (score.points === points) continue;
    changes.push({ userId, before: score.points, after: points });
    score.points = points;
  }
  if (!changes.length) throw new YearWriteError(400, "Es wurden keine Punkte geändert.");
  if (validateEveningClosing(evening).blockers.length) {
    throw new YearWriteError(400, "Der Abend enthält unvollständige oder ungültige Resultate.");
  }

  const previous = await Year.findById(record._id).select("+result").session(session).lean();
  const statisticsFields = calculateEveningStats(evening);
  const write = await Evening.updateOne(scopedFilter(req, { _id: evening._id, status: "gesperrt",
    __v: evening.__v ?? { $exists: false } }), { $set: { games: evening.games, ...statisticsFields }, $inc: { __v: 1 } }, { session });
  if (!write.matchedCount) throw new YearWriteError(409, "Der Abend wurde inzwischen geändert. Bitte neu laden.", { code: "EVENING_CHANGED" });
  const statistics = await rebuildUserStatsForYear(year, { session, isTestData: req.isTestMode });
  const evenings = await Evening.find(scopedFilter(req, { spieljahr: year, status: { $in: ["abgeschlossen", "gesperrt"] } }))
    .sort({ date: 1, createdAt: 1, _id: 1 }).session(session).lean();
  const now = new Date();
  const revision = expectedRevision + 1;
  const publishedAt = record.resultPublishedAt || (expectedRevision === 0 ? record.closedAt || record.createdAt || now : null);
  await Year.updateOne({ _id: record._id }, {
    $set: { resultRevision: revision, resultCorrectedAt: now, result: buildYearResult(evenings, statistics),
      ...(publishedAt && { resultPublishedAt: publishedAt, resultRevealedRevision: revision }) },
    ...(!publishedAt && { $unset: { resultRevealedRevision: "" } }),
    $push: { resultCorrections: { revision, at: now, actorId: req.user._id, eveningId: evening._id,
      gameEntryId, reason, scores: changes, previousAwards: previous.result?.awards || [] } },
  }, { session, runValidators: true });
  return { revision, correctedAt: now };
});

require("../middleware/validateInput").validatedControllers("yearRecap", module.exports);
