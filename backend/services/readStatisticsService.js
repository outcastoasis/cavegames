const Evening = require("../models/Evening");
const UserStat = require("../models/UserStat");
const { modeFilter } = require("../utils/testMode");
const { buildUserStatsForEvenings } = require("../utils/stats");

const toPlain = (record) => record.toObject?.() || { ...record };

// Read-only overlay: old UserStat documents remain stored as they are. Source
// scores take precedence; summary-only imported years remain available.
async function readStatistics({ year, isTestData = false } = {}) {
  const filter = modeFilter(isTestData, year ? { spieljahr: year } : {});
  const [evenings, cachedStats] = await Promise.all([
    Evening.find(filter)
      .select("date createdAt spieljahr status participantIds spielleiterId games playerPoints maxPoints gamesPlayedCount gameCount")
      .sort({ date: 1, createdAt: 1 }),
    UserStat.find(filter),
  ]);
  const byYear = new Map();
  for (const evening of evenings) {
    const number = Number(evening.spieljahr);
    if (!byYear.has(number)) byYear.set(number, []);
    byYear.get(number).push(evening);
  }
  const cachedByKey = new Map(cachedStats.map((stat) => [
    `${stat.spieljahr}:${stat.userId}`, toPlain(stat),
  ]));
  const result = [];
  for (const [number, records] of byYear) {
    const completed = records.filter((evening) =>
      ["abgeschlossen", "gesperrt"].includes(evening.status),
    );
    for (const calculated of buildUserStatsForEvenings(completed, { year: number, isTestData })) {
      result.push({
        ...cachedByKey.get(`${number}:${calculated.userId}`),
        ...calculated,
      });
    }
  }
  for (const cached of cachedStats) {
    if (!byYear.has(Number(cached.spieljahr))) result.push(toPlain(cached));
  }
  return result.sort((first, second) => first.spieljahr - second.spieljahr);
}

module.exports = { readStatistics };
