import { formatSwissDate } from "../../utils/swissDateTime.js";
import { getYearResultSummary } from "../../utils/yearResults.js";
import { players } from "./data.js";

const isScore = (value) => Number.isInteger(value) && value >= 0 && value <= 1_000_000;
const pointsLabel = (points) => `${points} ${points === 1 ? "Punkt" : "Punkte"}`;

export const shortDate = (date) => formatSwissDate(date, { day: "numeric", month: "short" });
export const fullDate = (date) => formatSwissDate(date, { day: "numeric", month: "long", year: "numeric" });

export function rankByPoints(entries) {
  const sorted = [...entries].sort((a, b) => b.totalPoints - a.totalPoints || a.userId.localeCompare(b.userId));
  let rank = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || entry.totalPoints !== sorted[index - 1].totalPoints) rank = index + 1;
    return { ...entry, rank };
  });
}

function checkEvening(evening) {
  const { participantIds, games, date, status } = evening;
  const issues = [];
  const warnings = [];
  if (status !== "abgeschlossen" && status !== "gesperrt") issues.push("Abend ist noch offen");
  if (!date || !Number.isFinite(Date.parse(date))) issues.push("Kein gültiger Termin");
  if (!participantIds.length) issues.push("Keine Teilnehmenden erfasst");
  if (new Set(participantIds).size !== participantIds.length || participantIds.some((id) => !players[id])) {
    issues.push("Ungültige Teilnehmerliste");
  }
  if (!games.length) issues.push("Keine Spiele erfasst");

  for (const { name, scores } of games) {
    const values = participantIds.map((id) => scores[id]);
    const missing = participantIds.filter((id) => scores[id] === undefined);
    if (missing.length) issues.push(`${name} · Punkte fehlen für ${missing.map((id) => players[id]?.displayName || id).join(", ")}`);
    if (values.some((value) => value !== undefined && !isScore(value)) ||
        Object.keys(scores).some((id) => !participantIds.includes(id))) {
      issues.push(`${name} · Ungültige Punkte`);
    }
    if (values.length && values.every((value) => value === 0)) warnings.push(`${name} · Alle Punkte sind 0`);
  }
  return { issues, warnings };
}

function calculateEvening(evening) {
  const { issues, warnings } = checkEvening(evening);
  const rows = issues.length ? [] : rankByPoints(evening.participantIds.map((userId) => ({
    userId,
    totalPoints: evening.games.reduce((total, game) => total + game.scores[userId], 0),
  })));
  return {
    ...evening, issues, warnings, rows,
    participantRefs: evening.participantIds.map((id) => players[id]),
    spielleiterRef: players[evening.spielleiterId],
    playerPoints: rows.map(({ userId, totalPoints }) => ({ userId, points: totalPoints })),
    winnerIds: rows.filter(({ rank }) => rank === 1).map(({ userId }) => userId),
    totalPoints: rows.reduce((total, row) => total + row.totalPoints, 0),
  };
}

export function calculateYear(records) {
  const evenings = records.map(calculateEvening).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const valued = evenings.filter((evening) => evening.rows.length);
  const byPlayer = new Map();

  for (const evening of valued) {
    for (const row of evening.rows) {
      if (!byPlayer.has(row.userId)) {
        byPlayer.set(row.userId, { userId: row.userId, totalPoints: 0, wins: 0, trend: [] });
      }
      const stats = byPlayer.get(row.userId);
      stats.totalPoints += row.totalPoints;
      stats.wins += Number(row.rank === 1);
      stats.trend.push({ ...row, eveningId: evening.id, date: evening.date });
    }
  }

  const leaderboard = rankByPoints([...byPlayer.values()].map((stats) => ({
    ...stats,
    attendance: stats.trend.length,
    averagePlace: stats.trend.reduce((total, row) => total + row.rank, 0) / stats.trend.length,
    bestEvening: stats.trend.reduce((best, row) => row.totalPoints > best.totalPoints ? row : best),
  })));
  const winner = getYearResultSummary(leaderboard, true);
  return {
    evenings,
    leaderboard,
    winner,
    canClose: Boolean(evenings.length) && evenings.every((evening) => !evening.issues.length),
    counts: { evenings: valued.length, players: leaderboard.length, games: valued.reduce((total, evening) => total + evening.games.length, 0) },
    awards: calculateAwards(valued, leaderboard, winner),
  };
}

function calculateAwards(evenings, leaderboard, winner) {
  const awards = [];
  const add = (kind, evidence, userIds, eveningId) => {
    if (!userIds.length) return;
    awards.push({ kind, evidence, userIds, eveningId, id: `${kind}-${eveningId || "year"}` });
  };

  if (winner.points > 0) add("champion", `${pointsLabel(winner.points)} im Spieljahr`, winner.leaders.map((row) => row.userId));

  if (evenings.length > 1) {
    add("attendance", `${evenings.length} von ${evenings.length} Abenden dabei`,
      leaderboard.filter((row) => row.attendance === evenings.length).map((row) => row.userId));
  }

  const hostCounts = new Map();
  const positiveWinners = new Set();
  const closeWins = [];
  const bestScore = Math.max(0, ...leaderboard.map((row) => row.bestEvening.totalPoints));
  for (const evening of evenings) {
    if (evening.spielleiterRef) {
      const id = evening.spielleiterId;
      hostCounts.set(id, (hostCounts.get(id) || 0) + 1);
    }
    if (evening.rows[0].totalPoints > 0) evening.winnerIds.forEach((id) => positiveWinners.add(id));
    if (evening.rows.length > 1 && evening.winnerIds.length === 1) {
      closeWins.push({ evening, userId: evening.winnerIds[0], margin: evening.rows[0].totalPoints - evening.rows[1].totalPoints });
    }
  }

  if (bestScore > 0) {
    const records = new Map();
    for (const { userId, bestEvening } of leaderboard.filter((row) => row.bestEvening.totalPoints === bestScore)) {
      if (!records.has(bestEvening.eveningId)) records.set(bestEvening.eveningId, []);
      records.get(bestEvening.eveningId).push(userId);
    }
    for (const [id, userIds] of records) {
      const evening = evenings.find((entry) => entry.id === id);
      add("record", `${pointsLabel(bestScore)} am ${shortDate(evening.date)}`, userIds, id);
    }
  }

  const mostWins = Math.max(0, ...leaderboard.map((row) => row.wins));
  add("wins", `${mostWins} ${mostWins === 1 ? "Abendsieg" : "Abendsiege"}`,
    leaderboard.filter((row) => row.wins === mostWins && positiveWinners.has(row.userId)).map((row) => row.userId));

  const mostHosts = Math.max(0, ...hostCounts.values());
  add("host", `${mostHosts} ${mostHosts === 1 ? "Abend" : "Abende"} als Spielleitung`,
    [...hostCounts].filter(([, count]) => count === mostHosts).map(([id]) => id));

  const smallestMargin = Math.min(...closeWins.map(({ margin }) => margin));
  const alreadyAwarded = new Set();
  for (const { evening, userId, margin } of closeWins) {
    if (margin !== smallestMargin || alreadyAwarded.has(userId)) continue;
    add("close", `${pointsLabel(margin)} Vorsprung am ${shortDate(evening.date)}`, [userId], evening.id);
    alreadyAwarded.add(userId);
  }
  return awards;
}
