const { sendInputError } = require("../utils/inputValidation");
const Evening = require("../models/Evening");
const Game = require("../models/Game");
const Poll = require("../models/Poll");
const User = require("../models/User");
const UserStat = require("../models/UserStat");
const Year = require("../models/Year");
const { ensureTestUsers } = require("../utils/testUsers");
const { YEAR_STATUSES } = require("../utils/yearLifecycle");
const mongoose = require("mongoose");
const { lockYears, transactionOptions } = require("../services/yearWriteService");
const photoCleanup = require("../services/photoCleanupService");
const {
  userReferenceInfo, gameReferenceInfo, lockForDeletion,
} = require("../services/historyProtectionService");

exports.resetTestEveningData = async (req, res) => {
  try {
    const jobs = await mongoose.connection.transaction(async (session) => {
      const years = await Year.find({ isTestData: true }).session(session);
      await lockYears(years.map((year) => year.year), { session, isTestData: true,
        allowedStatuses: ["planned", "active", "closed"] });
      const jobs = [];
      for (const evening of await Evening.find({ isTestData: true }).session(session)) {
        const job = await photoCleanup.enqueue(evening, session);
        if (job) jobs.push(job);
      }
      await Poll.deleteMany({ isTestData: true }, { session });
      await Evening.deleteMany({ isTestData: true }, { session });
      await UserStat.deleteMany({ isTestData: true }, { session });
      await Year.updateMany(
        { isTestData: true },
        {
          $set: { status: YEAR_STATUSES.PLANNED },
          $unset: { activatedAt: "", closedAt: "", result: "", resultRevision: "",
            resultPublishedAt: "", resultRevealedRevision: "", resultCorrectedAt: "", resultCorrections: "" },
        }, { session },
      );
      const latestYear = await Year.findOne({ isTestData: true }).sort({ year: -1 }).session(session);
      if (latestYear) {
        latestYear.status = YEAR_STATUSES.ACTIVE;
        latestYear.activatedAt = new Date();
        await latestYear.save({ session });
      }
      return jobs;
    }, transactionOptions);
    const cleanup = await photoCleanup.afterCommit(jobs, true);
    res.json({ message: "Testabend-Daten wurden gelöscht", cleanup });
  } catch (err) {
    if (sendInputError(res, err)) return;
    res
      .status(500)
      .json({ error: "Testabend-Daten konnten nicht gelöscht werden" });
  }
};

exports.resetAllTestData = async (req, res) => {
  try {
    const retained = await mongoose.connection.transaction(async (session) => {
      const years = await Year.find({ isTestData: true }).session(session);
      await lockYears(years.map((year) => year.year), { session, isTestData: true,
        allowedStatuses: ["planned", "active", "closed"] });
      const jobs = [];
      for (const evening of await Evening.find({ isTestData: true }).session(session)) {
        const job = await photoCleanup.enqueue(evening, session);
        if (job) jobs.push(job);
      }
      // Lock candidates first, just like individual deletion. Reference writers
      // use the same documents, so a concurrent live assignment cannot slip in.
      const users = await User.find({ isTestData: true }).session(session);
      const games = await Game.find({ isTestData: true }).session(session);
      for (const user of users) await lockForDeletion(User, { _id: user._id, isTestData: true }, session);
      for (const game of games) await lockForDeletion(Game, { _id: game._id, isTestData: true }, session);
      await Poll.deleteMany({ isTestData: true }, { session });
      await Evening.deleteMany({ isTestData: true }, { session });
      await UserStat.deleteMany({ isTestData: true }, { session });
      await Year.deleteMany({ isTestData: true }, { session });
      const gameReferences = await gameReferenceInfo(games.map((game) => game._id), session);
      const removableGames = games.filter((game) => gameReferences.get(String(game._id)).canDelete);
      await Game.deleteMany({ isTestData: true, _id: { $in: removableGames.map((game) => game._id) } }, { session });
      const userReferences = await userReferenceInfo(users.map((user) => user._id), session);
      const removableUsers = users.filter((user) => userReferences.get(String(user._id)).canDelete);
      await User.deleteMany({ isTestData: true, _id: { $in: removableUsers.map((user) => user._id) } }, { session });
      return { users: users.length - removableUsers.length, games: games.length - removableGames.length, jobs };
    }, transactionOptions);
    const cleanup = await photoCleanup.afterCommit(retained.jobs, true);
    const kept = retained.users + retained.games;
    res.json({
      message: kept ? `Testdaten gelöscht. ${kept} noch verknüpfte Benutzer/Spiele wurden zum Schutz der Historie behalten.` : "Alle Testdaten wurden gelöscht",
      retained: { users: retained.users, games: retained.games },
      cleanup,
    });
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({ error: "Testdaten konnten nicht gelöscht werden" });
  }
};

exports.regenerateTestUsers = async (req, res) => {
  try {
    await ensureTestUsers();
    const users = await User.find({ isTestData: true }, "-passwordHash").sort({
      displayName: 1,
    });
    res.json({ message: "Testspieler wurden erzeugt", users });
  } catch (err) {
    if (sendInputError(res, err)) return;
    res.status(500).json({ error: "Testspieler konnten nicht erzeugt werden" });
  }
};

require("../middleware/validateInput").validatedControllers("testMode", module.exports);
