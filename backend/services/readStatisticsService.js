const Evening = require("../models/Evening");
const UserStat = require("../models/UserStat");
const { modeFilter } = require("../utils/testMode");
const { buildUserStatsForEvenings, knownRate } = require("../utils/stats");

const toPlain = (record) => record.toObject?.() || { ...record };

function readImportedSummary(stat, eveningIds) {
  const attendance = knownRate(stat.eveningsAttended, stat.totalPossibleEvenings);
  const wins = knownRate(stat.totalWins, stat.eveningsAttended);
  const availableEvidence = (trend) => (trend || []).filter(({ date }) => date && Number.isFinite(new Date(date).getTime()))
    .map(({ eveningId, ...entry }) => ({ ...entry, ...(eveningIds?.has(String(eveningId)) && { eveningId }) }));
  return {
    ...stat,
    avgPoints: stat.eveningsAttended > 0 && Number.isFinite(stat.totalPoints) ? stat.totalPoints / stat.eveningsAttended : null,
    winRate: wins === null ? null : Math.round(wins * 100),
    attendanceRate: attendance === null ? null : Math.round(attendance * 100),
    scoreTrend: availableEvidence(stat.scoreTrend),
    placementTrend: availableEvidence(stat.placementTrend),
  };
}

// Read-only overlay: old UserStat documents remain stored as they are. Source
// scores take precedence; summary-only imported years remain available.
async function readStatistics({ year, isTestData = false } = {}) {
  const filter = modeFilter(isTestData, year ? { spieljahr: year } : {});
  const evenings = await Evening.find(filter)
    .select("date createdAt spieljahr status participantIds spielleiterId games playerPoints maxPoints gamesPlayedCount gameCount")
    .sort({ date: 1, createdAt: 1, _id: 1 });
  const cachedStats = await UserStat.find(filter);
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
  const calculatedYears = new Set();
  const completedIdsByYear = new Map();
  for (const [number, records] of byYear) {
    const completed = records.filter((evening) =>
      ["abgeschlossen", "gesperrt"].includes(evening.status),
    );
    const statistics = buildUserStatsForEvenings(completed, { year: number, isTestData });
    if (statistics.length) calculatedYears.add(number);
    else completedIdsByYear.set(number, new Set(completed.map(({ _id }) => String(_id))));
    for (const calculated of statistics) {
      result.push({
        ...cachedByKey.get(`${number}:${calculated.userId}`),
        ...calculated,
      });
    }
  }
  for (const cached of cachedByKey.values()) {
    const year = Number(cached.spieljahr);
    if (!calculatedYears.has(year) && cached.eveningsScored == null) {
      result.push(readImportedSummary(cached, completedIdsByYear.get(year)));
    }
  }
  return result.sort((first, second) => first.spieljahr - second.spieljahr);
}

module.exports = { readStatistics };
