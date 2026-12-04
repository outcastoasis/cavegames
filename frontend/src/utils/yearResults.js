export function getYearResultSummary(leaderboard, isFinal = false) {
  const validEntries = leaderboard.filter((entry) => Number.isFinite(entry.totalPoints));
  if (!validEntries.length) {
    return { leaders: [], points: null, label: "Keine Wertung", isFinal };
  }
  const points = Math.max(...validEntries.map((entry) => entry.totalPoints));
  const leaders = validEntries.filter((entry) => entry.totalPoints === points);
  return {
    leaders,
    points,
    isFinal,
    label: isFinal ? "Jahressieger" : leaders.length > 1 ? "Gemeinsam in Führung" : "In Führung",
  };
}
