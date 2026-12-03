const { randomUUID } = require("crypto");
const mongoose = require("mongoose");

const COLLECTION = "app_operations";
const CONTROL_ID = "backups-v1";
class OperationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const enabled = () => process.env.ADMIN_BACKUPS_ENABLED === "true";
const control = () => mongoose.connection.db.collection(COLLECTION);

async function state() {
  const doc = await control().findOne({ _id: CONTROL_ID });
  if (!doc)
    throw new OperationError(
      503,
      "Backup-Einrichtung muss zuerst geprüft und ausgeführt werden.",
    );
  return doc;
}

async function enter(kind, { authentication = false } = {}) {
  const id = randomUUID();
  const availability = authentication
    ? { $or: [{ mode: "ready" }, { mode: "maintenance", phase: "waiting" }] }
    : { mode: "ready" };
  const result = await control().updateOne(
    { _id: CONTROL_ID, ...availability },
    {
      $push: { operations: { id, kind, startedAt: new Date() } },
    },
  );
  if (!result.matchedCount) {
    await state();
    throw new OperationError(
      423,
      "Wiederherstellung läuft. Bitte kurz warten.",
    );
  }
  let released = false;
  return async () => {
    if (released) return;
    await control().updateOne(
      { _id: CONTROL_ID },
      { $pull: { operations: { id } } },
    );
    released = true;
  };
}

async function withAppOperation(kind, operation) {
  if (!enabled()) return operation();
  const release = await enter(kind);
  try {
    return await operation();
  } finally {
    await release();
  }
}

async function operationMiddleware(req, res, next) {
  if (
    !enabled() ||
    req.path === "/health" ||
    /^\/backups(?:\/|$)/.test(req.path)
  )
    return next();
  try {
    const release = await enter(`${req.method} ${req.path.split("?")[0]}`, {
      authentication: /^\/auth(?:\/|$)/.test(req.path),
    });
    const context = {
      activeHandlers: 0,
      ended: false,
      releasing: false,
      finish() {
        if (!this.ended || this.activeHandlers || this.releasing) return;
        this.releasing = true;
        release().catch((error) =>
          console.error(
            "Operation konnte nicht freigegeben werden:",
            error.message,
          ),
        );
      },
    };
    req.appOperation = context;
    const ended = () => {
      context.ended = true;
      context.finish();
    };
    // A closed connection is released only after its admitted handlers finish.
    // There is no expiring lease or automatic takeover of crashed processes.
    res.once("finish", ended);
    res.once("close", ended);
    next();
  } catch (error) {
    sendOperationError(res, error);
  }
}

async function drain(owner) {
  const deadline = Date.now() + 12_000;
  while (true) {
    const current = await state();
    if (current.owner !== owner)
      throw new OperationError(409, "Wartungsauftrag wurde verändert.");
    if (!current.operations.length) return current;
    if (Date.now() >= deadline)
      throw new OperationError(
        409,
        "Es laufen noch Aktionen. Bitte später erneut versuchen.",
      );
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function acquire(actorId, purpose) {
  if (!enabled())
    throw new OperationError(503, "Backups sind noch nicht freigeschaltet.");
  const owner = randomUUID();
  const result = await control().updateOne(
    { _id: CONTROL_ID, mode: "ready" },
    {
      $set: {
        mode: "maintenance",
        phase: "draining",
        owner,
        actorId: String(actorId),
        purpose,
        startedAt: new Date(),
      },
    },
  );
  if (!result.matchedCount) {
    await state();
    throw new OperationError(
      423,
      "Ein anderer Wartungsauftrag ist bereits aktiv.",
    );
  }
  try {
    await drain(owner);
    return owner;
  } catch (error) {
    await release(owner);
    throw error;
  }
}

async function release(owner) {
  await control().updateOne(
    { _id: CONTROL_ID, owner },
    {
      $set: { mode: "ready", phase: null, owner: null },
      $unset: { actorId: "", purpose: "", startedAt: "", pending: "" },
    },
  );
}

async function avatarFence(session) {
  if (!enabled()) return;
  const result = await control().updateOne(
    { _id: CONTROL_ID, mode: "ready" },
    { $inc: { avatarRevision: 1 } },
    { session },
  );
  if (!result.matchedCount)
    throw new OperationError(
      423,
      "Wiederherstellung läuft. Bitte kurz warten.",
    );
}

function sendOperationError(res, error) {
  if (error instanceof OperationError) {
    res.status(error.status).json({ error: error.message });
    return true;
  }
  console.error("Wartungszugriff fehlgeschlagen:", error.message);
  res.status(503).json({ error: "Datenzugriff derzeit nicht verfügbar." });
  return true;
}

module.exports = {
  COLLECTION,
  CONTROL_ID,
  OperationError,
  enabled,
  control,
  state,
  enter,
  withAppOperation,
  operationMiddleware,
  acquire,
  release,
  drain,
  avatarFence,
  sendOperationError,
};
