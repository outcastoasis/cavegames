const mongoose = require("mongoose");
const Year = require("../models/Year");
const { modeFilter } = require("../utils/testMode");
const { getYearStatus } = require("../utils/yearLifecycle");

class YearWriteError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const transactionOptions = {
  readConcern: { level: "snapshot" },
  writeConcern: { w: "majority" },
};

// An actual write on the year, shared by EVERY writer, prevents both stale
// rebuilds and new evenings slipping into a year after its closing validation.
// The increment is transactional; no persistent lease needs crash recovery.
async function lockYear(year, { session, isTestData = false,
  allowedStatuses = ["planned", "active"] } = {}) {
  if (!session) throw new Error("Jahressperre erfordert eine Transaktion.");
  const filter = modeFilter(isTestData, { year: Number(year) });
  const document = await Year.findOne(filter).session(session);
  if (!document) throw new YearWriteError(404, "Spieljahr nicht gefunden.");
  if (!allowedStatuses.includes(getYearStatus(document))) {
    throw new YearWriteError(409, "Das Spieljahr erlaubt diese Änderung nicht mehr. Bitte neu laden.");
  }
  const result = await Year.updateOne(
    { ...filter, status: document.status },
    { $inc: { __v: 1 } },
    { session, timestamps: false },
  );
  if (result.matchedCount !== 1) {
    throw new YearWriteError(409, "Das Spieljahr wurde inzwischen geändert. Bitte neu laden.");
  }
  return document;
}

async function lockYears(years, options) {
  for (const year of [...new Set(years.map(Number))].sort((a, b) => a - b)) {
    await lockYear(year, options);
  }
}

function sendYearWriteError(res, error) {
  if (!(error instanceof YearWriteError)) return false;
  res.status(error.status).json({ error: error.message, ...error.details });
  return true;
}

module.exports = { YearWriteError, lockYear, lockYears, transactionOptions, sendYearWriteError };
