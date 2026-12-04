// Competition ranking: equal points share a rank (1, 1, 3). IDs only stabilize
// display order; wins and attendance never break a points tie.
function rankByPoints(entries, pointsField = "points") {
  const sorted = [...entries].sort((first, second) =>
    second[pointsField] - first[pointsField] ||
    String(first.userId?._id ?? first.userId).localeCompare(
      String(second.userId?._id ?? second.userId),
    ),
  );
  let rank = 1;
  return sorted.map((entry, index) => {
    if (index > 0 && entry[pointsField] !== sorted[index - 1][pointsField]) rank = index + 1;
    return { ...entry, rank };
  });
}

function averagePlacement(stats) {
  const placements = stats.flatMap((stat) => stat.placementTrend || [])
    .map((entry) => entry.place)
    .filter((place) => Number.isFinite(place) && place > 0);
  if (!placements.length) return null;
  return placements.reduce((sum, place) => sum + place, 0) / placements.length;
}

module.exports = { rankByPoints, averagePlacement };
