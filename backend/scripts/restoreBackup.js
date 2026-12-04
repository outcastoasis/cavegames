// Offline disaster recovery into a NEW, EMPTY database only. Never imported by
// the app. Requires explicit operator confirmation; never loads an .env file.
const fs = require("fs/promises");
const { randomUUID } = require("crypto");
const mongoose = require("mongoose");
const format = require("../services/backupFormatService");
const User = require("../models/User");
const AuthSession = require("../models/AuthSession");
const { COLLECTION, CONTROL_ID } = require("../services/appOperationService");

async function run() {
  if (!process.argv[2] || !process.env.MONGODB_URI)
    throw new Error(
      "Backup-Datei und ausdrücklich gesetzte MONGODB_URI der neuen Datenbank erforderlich.",
    );
  if (
    process.env.CONFIRM_BACKUP_NEW_DATABASE !== "yes" ||
    process.env.CONFIRM_ALL_APP_INSTANCES_STOPPED !== "yes"
  ) {
    throw new Error(
      "Nach Prüfung CONFIRM_BACKUP_NEW_DATABASE=yes und CONFIRM_ALL_APP_INSTANCES_STOPPED=yes setzen.",
    );
  }
  const info = await fs.stat(process.argv[2]);
  if (info.size > format.MAX_FILE_BYTES)
    throw new Error("Backup überschreitet 5 MB.");
  const archive = format.decode(await fs.readFile(process.argv[2]));
  await format.validate(archive.payload);
  await mongoose.connect(process.env.MONGODB_URI, {
    autoCreate: false,
    autoIndex: false,
  });
  const db = mongoose.connection.db;
  if ((await db.listCollections({}, { nameOnly: true }).toArray()).length)
    throw new Error(
      "Zieldatenbank ist nicht leer. Es wurde nichts überschrieben.",
    );
  for (const Model of [...format.MODELS, AuthSession]) {
    await Model.createCollection();
    await Model.syncIndexes();
  }
  await db
    .collection(COLLECTION)
    .insertOne({
      _id: CONTROL_ID,
      mode: "ready",
      phase: null,
      owner: null,
      operations: [],
      avatarRevision: 0,
    });
  const session = await mongoose.connection.getClient().startSession();
  try {
    await session.withTransaction(
      async () => {
        for (const Model of format.MODELS) {
          const source = archive.payload.data[Model.collection.collectionName];
          const records =
            Model === User
              ? source.map((record) => ({ ...record, authEpoch: randomUUID() }))
              : source;
          if (records.length)
            await Model.collection.insertMany(records, { session });
        }
        await db
          .collection(COLLECTION)
          .updateOne(
            { _id: CONTROL_ID },
            {
              $set: {
                lastRestore: {
                  owner: `offline-${randomUUID()}`,
                  sha256: archive.sha256,
                  at: new Date(),
                },
              },
            },
            { session },
          );
      },
      { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
    );
  } finally {
    await session.endSession();
  }
  console.log(
    "Backup in neue Datenbank eingespielt. Vor Umstellung der App Daten und Anmeldung prüfen. Bilddateien wurden nicht verändert.",
  );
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
