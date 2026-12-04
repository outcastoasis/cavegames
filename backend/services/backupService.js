const { randomUUID } = require("crypto");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const AuthSession = require("../models/AuthSession");
const PhotoCleanup = require("../models/PhotoCleanup");
const operations = require("./appOperationService");
const format = require("./backupFormatService");
const { OperationError } = operations;
const AUDIENCE = "cavegames-backup-restore";

function requireEnabled() {
  if (!operations.enabled())
    throw new OperationError(503, "Backups sind noch nicht freigeschaltet.");
}

async function assertAdmin(actor) {
  const user = await User.collection.findOne({
    _id: new mongoose.Types.ObjectId(actor.id),
  });
  if (
    !user ||
    user.role !== "admin" ||
    user.active === false ||
    user.isTestData === true ||
    (user.tokenVersion ?? 0) !== actor.version ||
    (user.authEpoch ?? "") !== actor.epoch
  ) {
    throw new OperationError(
      403,
      "Adminzugang wurde verändert. Bitte erneut anmelden.",
    );
  }
}

async function assertIndexes() {
  // No index creation, schema migration or collection drop is allowed here.
  for (const Model of format.MODELS) {
    let actual;
    try {
      actual = await Model.collection.listIndexes().toArray();
    } catch {
      throw new OperationError(
        409,
        `Datenbereich ${Model.collection.collectionName} muss vorab eingerichtet und geprüft werden.`,
      );
    }
    for (const [key, options] of Model.schema
      .indexes()
      .filter(([, spec]) => spec.unique)) {
      const found = actual.some(
        (index) =>
          index.unique === true &&
          JSON.stringify(index.key) === JSON.stringify(key) &&
          JSON.stringify(index.partialFilterExpression || null) ===
            JSON.stringify(options.partialFilterExpression || null),
      );
      if (!found)
        throw new OperationError(
          409,
          `Eindeutigkeitsindex in ${Model.collection.collectionName} muss zuerst geprüft werden.`,
        );
    }
  }
}

async function capture(createdAt = new Date().toISOString()) {
  const session = await mongoose.connection.getClient().startSession();
  let archive;
  try {
    await session.withTransaction(
      async () => {
        const data = {};
        let total = 0;
        let bytes = 1024;
        for (const Model of format.MODELS) {
          const cursor = Model.collection
            .find(
              {},
              {
                session,
                promoteValues: false,
                promoteLongs: false,
              },
            )
            .sort({ _id: 1 })
            .limit(format.MAX_DOCUMENTS + 1);
          const records = [];
          for await (const record of cursor) {
            bytes +=
              Buffer.byteLength(
                format.EJSON.stringify(record, { relaxed: false }),
              ) + 1;
            total += 1;
            if (total > format.MAX_DOCUMENTS || bytes > format.MAX_RAW_BYTES)
              throw new OperationError(
                409,
                "Der Datenstand ist für das App-Backup zu gross.",
              );
            records.push(record);
          }
          data[Model.collection.collectionName] = records;
        }
        archive = format.encode({
          format: "cavegames-backup",
          version: 1,
          scope: "all",
          media: "links",
          createdAt,
          data,
        });
      },
      { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
    );
    return archive;
  } finally {
    await session.endSession();
  }
}

function ticketFor(current) {
  return jwt.sign(
    { owner: current.owner, actor: current.actorId, ...current.pending },
    process.env.JWT_SECRET,
    { audience: AUDIENCE, expiresIn: "15m" },
  );
}

function readTicket(token, { allowExpired = false } = {}) {
  try {
    const result = jwt.verify(token, process.env.JWT_SECRET, {
      audience: AUDIENCE,
      ignoreExpiration: allowExpired,
      algorithms: ["HS256"],
    });
    if (
      typeof result.owner !== "string" ||
      typeof result.actor !== "string" ||
      typeof result.sourceSha !== "string"
    )
      throw new Error("Invalid ticket");
    return result;
  } catch {
    throw new OperationError(
      401,
      "Wiederherstellungsfreigabe ist ungültig oder abgelaufen.",
    );
  }
}

const actorFromTicket = (ticket) => ({
  id: ticket.actor,
  version: ticket.actorVersion,
  epoch: ticket.actorEpoch,
});

async function status(actor) {
  if (!operations.enabled()) return { enabled: false, mode: "disabled" };
  const current = await operations.state();
  return {
    enabled: true,
    mode: current.mode,
    phase: current.phase,
    ...(current.mode === "maintenance" &&
    current.phase === "waiting" &&
    current.actorId === String(actor.id)
      ? {
          pending: {
            sourceSha: current.pending.sourceSha,
            ticket: ticketFor(current),
          },
        }
      : {}),
  };
}

async function exportBackup(actor) {
  requireEnabled();
  const owner = await operations.acquire(actor.id, "export");
  try {
    await assertAdmin(actor);
    return await capture();
  } finally {
    await operations.release(owner);
  }
}

async function inspect(buffer) {
  requireEnabled();
  const decoded = format.decode(buffer);
  const summary = await format.validate(decoded.payload);
  summary.warnings.push(
    ...(await require("./profileImageService").checkBackupImages(
      decoded.payload.data.users,
    )),
  );
  return { ...summary, sha256: decoded.sha256 };
}

async function result(token) {
  requireEnabled();
  const ticket = readTicket(token, { allowExpired: true });
  const current = await operations.state();
  return {
    restored:
      current.lastRestore?.owner === ticket.owner &&
      current.lastRestore?.sha256 === ticket.sourceSha,
    requiresRecovery:
      current.owner === ticket.owner &&
      current.mode === "maintenance" &&
      current.phase === "restore",
  };
}

async function prepare(actor, buffer) {
  requireEnabled();
  const source = format.decode(buffer);
  await format.validate(source.payload);
  await assertIndexes();
  let current = await operations.state();
  let owner;
  const resuming =
    current.mode === "maintenance" &&
    current.phase === "waiting" &&
    current.actorId === String(actor.id) &&
    current.pending?.sourceSha === source.sha256;
  if (resuming) owner = current.owner;
  else owner = await operations.acquire(actor.id, "restore");
  try {
    await assertAdmin(actor);
    const safetyCreatedAt = resuming
      ? current.pending.safetyCreatedAt
      : new Date().toISOString();
    const archive = await capture(safetyCreatedAt);
    if (resuming && archive.sha256 !== current.pending.safetySha)
      throw new OperationError(
        409,
        "Daten wurden ausserhalb der App verändert. Auftrag abbrechen und neu beginnen.",
      );
    if (!resuming) {
      const pending = {
        sourceSha: source.sha256,
        safetySha: archive.sha256,
        safetyCreatedAt,
        actorVersion: actor.version,
        actorEpoch: actor.epoch,
      };
      await operations
        .control()
        .updateOne(
          { _id: operations.CONTROL_ID, owner },
          { $set: { phase: "waiting", pending } },
        );
      current = await operations.state();
    }
    return { ...archive, ticket: ticketFor(current) };
  } catch (error) {
    if (!resuming) await operations.release(owner);
    throw error;
  }
}

async function cancel(token) {
  requireEnabled();
  const ticket = readTicket(token, { allowExpired: true });
  await assertAdmin(actorFromTicket(ticket));
  const result = await operations.control().updateOne(
    { _id: operations.CONTROL_ID, owner: ticket.owner, phase: "waiting" },
    {
      $set: { mode: "ready", phase: null, owner: null },
      $unset: { actorId: "", purpose: "", startedAt: "", pending: "" },
    },
  );
  if (!result.matchedCount)
    throw new OperationError(
      409,
      "Dieser Auftrag kann nicht mehr abgebrochen werden.",
    );
}

async function restore(token, buffer, confirmed) {
  requireEnabled();
  const ticket = readTicket(token);
  const source = format.decode(buffer);
  if (confirmed !== true || source.sha256 !== ticket.sourceSha)
    throw new OperationError(
      400,
      "Bitte die geprüfte Datei verwenden und die gespeicherte Sicherheitskopie bestätigen.",
    );
  await format.validate(source.payload);
  const before = await operations.state();
  if (
    before.lastRestore?.owner === ticket.owner &&
    before.lastRestore.sha256 === source.sha256
  ) {
    if (before.owner === ticket.owner && before.mode === "maintenance")
      throw new OperationError(
        423,
        "Datenübernahme erfolgt. Wartung muss geprüft werden.",
      );
    return { restored: true };
  }
  await assertAdmin(actorFromTicket(ticket));
  const locked = await operations
    .control()
    .updateOne(
      {
        _id: operations.CONTROL_ID,
        owner: ticket.owner,
        phase: "waiting",
        "pending.sourceSha": ticket.sourceSha,
        "pending.safetySha": ticket.safetySha,
      },
      { $set: { phase: "draining" } },
    );
  if (!locked.matchedCount)
    throw new OperationError(
      409,
      "Der Wiederherstellungsauftrag ist nicht mehr offen.",
    );
  let uncertain = false;
  try {
    await operations.drain(ticket.owner);
    await assertAdmin(actorFromTicket(ticket));
    await assertIndexes();
    const safety = await capture(ticket.safetyCreatedAt);
    if (safety.sha256 !== ticket.safetySha)
      throw new OperationError(
        409,
        "Datenstand hat sich verändert. Bitte eine neue Sicherheitskopie erstellen.",
      );
    await operations
      .control()
      .updateOne(
        { _id: operations.CONTROL_ID, owner: ticket.owner },
        { $set: { phase: "restore" } },
      );
    const session = await mongoose.connection.getClient().startSession();
    try {
      await session.withTransaction(
        async () => {
          for (const Model of format.MODELS)
            await Model.collection.deleteMany({}, { session });
          for (const Model of format.MODELS) {
            const records =
              source.payload.data[Model.collection.collectionName];
            const prepared =
              Model === User
                ? records.map((record) => ({
                    ...record,
                    authEpoch: randomUUID(),
                  }))
                : records;
            if (prepared.length)
              await Model.collection.insertMany(prepared, { session });
          }
          await AuthSession.collection.deleteMany({}, { session });
          // Never replay deletion intent from the state that was replaced.
          // Failed restores roll this cancellation back with the app data.
          await PhotoCleanup.collection.deleteMany({ kind: "evening-photo-cleanup" }, { session });
          const marker = await operations
            .control()
            .updateOne(
              {
                _id: operations.CONTROL_ID,
                owner: ticket.owner,
                phase: "restore",
              },
              {
                $set: {
                  lastRestore: {
                    owner: ticket.owner,
                    sha256: source.sha256,
                    at: new Date(),
                  },
                },
              },
              { session },
            );
          if (!marker.matchedCount)
            throw new OperationError(409, "Wartungsfreigabe wurde verändert.");
        },
        {
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
          maxCommitTimeMS: 10_000,
        },
      );
    } catch (error) {
      uncertain =
        error.hasErrorLabel?.("UnknownTransactionCommitResult") === true;
      throw error;
    } finally {
      await session.endSession();
    }
    return { restored: true };
  } finally {
    // Never automatically clear an uncertain commit or take over a crashed job.
    // The offline recovery command requires all app instances to be stopped.
    if (!uncertain) await operations.release(ticket.owner);
  }
}

module.exports = {
  status,
  exportBackup,
  inspect,
  prepare,
  restore,
  cancel,
  result,
  capture,
  assertIndexes,
  assertAdmin,
  readTicket,
};
