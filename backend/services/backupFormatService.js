const { createHash } = require("crypto");
const { gzipSync, gunzipSync } = require("zlib");
const mongoose = require("mongoose");
const { OperationError } = require("./appOperationService");
const { upgradeLegacyBackup } = require("../utils/gameCategoryMigration");
const { normalizeCategoryName } = require("./gameCategoryService");

const MODELS = [
  "User",
  "Game",
  "Year",
  "Evening",
  "Poll",
  "UserStat",
  "PushSubscription",
  "NotificationPreference",
  "NotificationDelivery",
  "GameCategory",
].map((name) => require(`../models/${name}`));
const EJSON = mongoose.mongo.BSON.EJSON;
const MAX_RAW_BYTES = 20 * 1024 * 1024;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_DOCUMENTS = 20_000;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const number = (value) => Number(value?.valueOf?.() ?? value);
const id = (value) => String(value?._id ?? value ?? "");
function fail(message) {
  throw new OperationError(400, message);
}

function encode(payload) {
  const canonical = EJSON.stringify(payload, { relaxed: false });
  const sha256 = digest(canonical);
  const raw = Buffer.from(
    JSON.stringify({ sha256, payload: JSON.parse(canonical) }),
  );
  if (raw.length > MAX_RAW_BYTES)
    fail("Der Datenstand ist für das App-Backup zu gross.");
  const buffer = gzipSync(raw);
  if (buffer.length > MAX_FILE_BYTES)
    fail("Die Backup-Datei überschreitet 5 MB.");
  return { buffer, sha256 };
}

function decode(buffer) {
  if (
    !Buffer.isBuffer(buffer) ||
    !buffer.length ||
    buffer.length > MAX_FILE_BYTES
  )
    fail("Backup-Datei fehlt oder überschreitet 5 MB.");
  try {
    const raw = gunzipSync(buffer, { maxOutputLength: MAX_RAW_BYTES });
    const envelope = JSON.parse(raw.toString("utf8"));
    if (
      !envelope ||
      typeof envelope.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(envelope.sha256)
    )
      fail("Ungültige Backup-Prüfsumme.");
    const canonical = JSON.stringify(envelope.payload);
    if (digest(canonical) !== envelope.sha256)
      fail("Die Backup-Prüfsumme stimmt nicht überein.");
    const payload = EJSON.parse(canonical, { relaxed: false });
    if (
      payload.format !== "cavegames-backup" ||
      ![1, 2].includes(number(payload.version)) ||
      payload.scope !== "all" ||
      payload.media !== "links"
    ) {
      fail("Dieses Backup-Format wird nicht unterstützt.");
    }
    if (
      typeof payload.createdAt !== "string" ||
      Number.isNaN(Date.parse(payload.createdAt))
    )
      fail("Ungültiger Backup-Zeitpunkt.");
    if (number(payload.version) === 1) {
      const legacyNames = MODELS.filter((model) => model.modelName !== "GameCategory").map((model) => model.collection.collectionName);
      if (!payload.data || Object.keys(payload.data).length !== legacyNames.length || legacyNames.some((name) => !Array.isArray(payload.data[name]))) fail("Das Backup enthält nicht alle benötigten Datenbereiche.");
      if (payload.data.games.some((game) => Object.hasOwn(game, "categoryIds"))) fail("Ungültige Kategorien im alten Backupformat.");
      payload.data = upgradeLegacyBackup(payload.data);
      payload.version = 2;
    }
    return { payload, sha256: envelope.sha256 };
  } catch (error) {
    if (error instanceof OperationError) throw error;
    fail("Die Datei ist kein gültiges Cavegames-Backup.");
  }
}

function valuesAt(value, parts) {
  if (value == null) return [];
  if (Array.isArray(value))
    return value.flatMap((entry) => valuesAt(entry, parts));
  if (!parts.length) return [value];
  return valuesAt(value[parts[0]], parts.slice(1));
}

function safeDocument(value, depth = 0) {
  if (depth > 45) fail("Zu stark verschachtelte Backup-Daten.");
  if (
    value == null ||
    typeof value !== "object" ||
    value instanceof Date ||
    Buffer.isBuffer(value)
  )
    return;
  if (value._bsontype) {
    if (typeof value.toExtendedJSON !== "function")
      fail("Ungültiger MongoDB-Datentyp.");
    if (
      ![
        "ObjectId",
        "Double",
        "Int32",
        "Long",
        "Decimal128",
        "Binary",
        "Timestamp",
      ].includes(value._bsontype)
    )
      fail("Nicht unterstützter MongoDB-Datentyp.");
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (
      ["__proto__", "constructor", "prototype"].includes(key) ||
      key.startsWith("$") ||
      key.includes(".")
    )
      fail("Ungültiges Datenfeld im Backup.");
    safeDocument(entry, depth + 1);
  }
}

function validateYearResult(record) {
  const revision = number(record.resultRevision);
  const revealed = record.resultRevealedRevision == null ? null : number(record.resultRevealedRevision);
  const hasResultData = [record.result, record.resultRevision, record.resultPublishedAt, record.resultCorrectedAt,
    record.resultRevealedRevision, record.resultCorrections].some((value) => value != null);
  if (!hasResultData) return;
  if (record.status !== "closed" || !record.result || !Number.isSafeInteger(revision) || revision < 1 ||
      (revealed !== null && revealed !== revision) || (record.resultPublishedAt && revealed !== revision) ||
      (record.resultCorrections || []).some((entry) => number(entry.revision) > revision)) {
    fail(`Ungültiger Jahresabschluss im Backup: ${id(record._id)}`);
  }
}

async function validate(payload) {
  const names = MODELS.map((Model) => Model.collection.collectionName);
  if (
    !payload.data ||
    Object.keys(payload.data).length !== names.length ||
    names.some((name) => !Object.hasOwn(payload.data, name))
  )
    fail("Das Backup enthält nicht alle benötigten Datenbereiche.");
  const sets = new Map();
  const counts = [];
  let total = 0;
  for (const Model of MODELS) {
    const name = Model.collection.collectionName;
    const records = payload.data[name];
    if (!Array.isArray(records)) fail(`Ungültiger Datenbereich: ${name}`);
    total += records.length;
    if (total > MAX_DOCUMENTS) fail("Das Backup enthält zu viele Datensätze.");
    const seen = new Set();
    for (const record of records) {
      safeDocument(record);
      if (record?._id?._bsontype !== "ObjectId" || seen.has(id(record._id)))
        fail(`Ungültige oder doppelte ID in ${name}.`);
      seen.add(id(record._id));
      // Validate with the application schema, but retain original raw values,
      // optional legacy fields and BSON types for restoration.
      try {
        await Model.hydrate(record).validate();
      } catch {
        fail(`Ungültiger Datensatz in ${name}: ${id(record._id)}`);
      }
      if (Model.modelName === "Year") validateYearResult(record);
      if (Model.modelName === "GameCategory" && (typeof record.name !== "string" || record.normalizedName !== normalizeCategoryName(record.name))) fail("Ungültiger Kategoriename im Backup.");
      if (Model.modelName === "Game" && Object.hasOwn(record, "categoryIds")) {
        if (!Array.isArray(record.categoryIds) || record.categoryIds.some((value) => value?._bsontype !== "ObjectId") || new Set(record.categoryIds.map(id)).size !== record.categoryIds.length) fail("Ungültige Kategoriezuordnung im Backup.");
      }
    }
    for (const [fields, options] of Model.schema.indexes()) {
      if (!options.unique) continue;
      const keys = new Set();
      for (const record of records) {
        if (
          options.partialFilterExpression &&
          !Object.entries(options.partialFilterExpression).every(
            ([key, expected]) => record[key] === expected,
          )
        )
          continue;
        const key = JSON.stringify(
          Object.keys(fields).map((field) =>
            field === "isTestData" ? record[field] === true : id(record[field]),
          ),
        );
        if (keys.has(key)) fail(`Doppelte eindeutige Werte in ${name}.`);
        keys.add(key);
      }
    }
    sets.set(Model.modelName, seen);
    counts.push({ name, label: Model.modelName, count: records.length });
  }
  const users = payload.data[MODELS[0].collection.collectionName];
  if (
    !users.some(
      (user) =>
        user.role === "admin" &&
        user.active === true &&
        user.isTestData !== true &&
        typeof user.passwordHash === "string" &&
        /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(user.passwordHash),
    )
  )
    fail("Das Backup enthält keinen nutzbaren aktiven Live-Admin.");
  const refs = [
    ["Year", "User", ["result.players.stat.userId", "result.awards.userIds", "resultCorrections.actorId",
      "resultCorrections.scores.userId", "resultCorrections.previousAwards.userIds"]],
    ["Year", "Evening", ["result.photoEveningId", "result.awards.eveningId", "result.players.stat.scoreTrend.eveningId",
      "result.players.stat.placementTrend.eveningId", "resultCorrections.eveningId", "resultCorrections.previousAwards.eveningId"]],
    [
      "Evening",
      "User",
      [
        "organizerId",
        "spielleiterId",
        "participantIds",
        "declinedParticipantIds",
        "games.scores.userId",
        "winnerIds",
        "placements.userId",
        "playerPoints.userId",
      ],
    ],
    ["Evening", "Game", ["games.gameId", "gameCount.gameId"]],
    ["Evening", "Poll", ["pollId"]],
    ["Poll", "Evening", ["eveningId"]],
    ["Poll", "User", ["createdBy", "options.votes", "responses.userId"]],
    ["Game", "User", ["createdBy"]],
    ["Game", "GameCategory", ["categoryIds"]],
    ["UserStat", "User", ["userId"]],
    ["PushSubscription", "User", ["userId"]],
    [
      "UserStat",
      "Evening",
      ["scoreTrend.eveningId", "placementTrend.eveningId"],
    ],
    ["NotificationPreference", "User", ["userId"]],
    ["NotificationDelivery", "User", ["userId"]],
  ];
  let missing = 0;
  for (const [source, target, paths] of refs) {
    const Model = MODELS.find((entry) => entry.modelName === source);
    for (const record of payload.data[Model.collection.collectionName]) {
      for (const path of paths)
      {
        const gaps = valuesAt(record, path.split(".")).filter(
          (value) => value && !sets.get(target).has(id(value)),
        ).length;
        if (target === "GameCategory" && gaps) fail("Das Backup enthält fehlende Kategorieverknüpfungen.");
        missing += gaps;
      }
    }
  }
  return {
    createdAt: payload.createdAt,
    counts,
    total,
    warnings: missing ? [`${missing} historische Referenzlücken`] : [],
  };
}

module.exports = {
  MODELS,
  EJSON,
  MAX_FILE_BYTES,
  MAX_RAW_BYTES,
  MAX_DOCUMENTS,
  digest,
  encode,
  decode,
  validate,
  number,
};
