// backend/config/db.js
const mongoose = require("mongoose");
const { migrateYearScopes } = require("../utils/yearMigration");
const operations = require("../services/appOperationService");

const connectDB = async () => {
  try {
    const backups = operations.enabled();
    await mongoose.connect(process.env.MONGODB_URI, backups ? { autoCreate: false, autoIndex: false } : {});
    if (backups) await operations.state(); // Explicit reviewed preparation required.
    else await migrateYearScopes();
    console.log("✅ MongoDB verbunden");
  } catch (err) {
    console.error("❌ MongoDB-Verbindung fehlgeschlagen", err.message);
    process.exit(1);
  }
};

module.exports = connectDB;
