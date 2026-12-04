// Deliberately NOT run by app startup, npm install, builds or deployments.
// Review docs/Backups.md before executing against any existing database.
const mongoose = require("mongoose");
const { COLLECTION, CONTROL_ID } = require("../services/appOperationService");
const { assertIndexes } = require("../services/backupService");

async function run() {
  const action = process.argv[2];
  if (!["--check", "--prepare", "--recover"].includes(action))
    throw new Error(
      "Aufruf: node scripts/backupStorage.js --check|--prepare|--recover",
    );
  if (!process.env.MONGODB_URI)
    throw new Error(
      "MONGODB_URI muss ausdrücklich gesetzt werden. Es wird keine .env geladen.",
    );
  if (
    action !== "--check" &&
    process.env.CONFIRM_BACKUP_STORAGE_CHANGE !== "yes"
  )
    throw new Error("Nach Prüfung CONFIRM_BACKUP_STORAGE_CHANGE=yes setzen.");
  if (
    action === "--recover" &&
    process.env.CONFIRM_ALL_APP_INSTANCES_STOPPED !== "yes"
  )
    throw new Error(
      "Wiederherstellung erst nach Stoppen aller App-Instanzen und Worker entsperren.",
    );
  await mongoose.connect(process.env.MONGODB_URI, {
    autoCreate: false,
    autoIndex: false,
  });
  await assertIndexes();
  const collection = mongoose.connection.db.collection(COLLECTION);
  const existing = await collection.findOne({ _id: CONTROL_ID });
  if (action === "--check") {
    console.log(
      JSON.stringify({
        applicationIndexes: "ok",
        controlPrepared: Boolean(existing),
        mode: existing?.mode || "not-prepared",
        phase: existing?.phase,
        activeOperations: existing?.operations?.length || 0,
        lastRestore: existing?.lastRestore || null,
        openJobCommitted: Boolean(
          existing?.owner && existing.owner === existing.lastRestore?.owner,
        ),
      }),
    );
  } else if (action === "--prepare") {
    await collection.updateOne(
      { _id: CONTROL_ID },
      {
        $setOnInsert: {
          mode: "ready",
          phase: null,
          owner: null,
          operations: [],
          avatarRevision: 0,
        },
      },
      { upsert: true },
    );
    console.log(
      "Steuerdokument vorbereitet. Bestehende App-Daten und Indizes wurden nicht geändert.",
    );
  } else {
    if (!existing) throw new Error("Steuerdokument fehlt.");
    await collection.updateOne(
      { _id: CONTROL_ID },
      {
        $set: { mode: "ready", phase: null, owner: null, operations: [] },
        $unset: { actorId: "", pending: "", purpose: "", startedAt: "" },
      },
    );
    console.log(
      "Wartung entsperrt. App-Daten wurden nicht verändert. Vor Neustart letzten Restore-Status prüfen.",
    );
  }
}
if (require.main === module) {
  run()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
module.exports = { run };
