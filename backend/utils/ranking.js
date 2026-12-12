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
  let total = 0;
  let count = 0;
  for (const stat of stats) {
    const placements = (stat.placementTrend || []).map(({ place }) => place)
      .filter((place) => Number.isFinite(place) && place > 0);
    const distributed = [stat.firstPlaces, stat.secondPlaces, stat.thirdPlaces, stat.otherPlaces]
      .reduce((sum, value) => sum + (Number.isFinite(value) && value > 0 ? value : 0), 0);
    const knownPlacements = distributed || (placements.length === 0 ? stat.eveningsAttended : 0);
    if (Number.isFinite(stat.averagePlacement) && stat.averagePlacement > 0 && knownPlacements > placements.length) {
      total += stat.averagePlacement * knownPlacements;
      count += knownPlacements;
    } else {
      total += placements.reduce((sum, place) => sum + place, 0);
      count += placements.length;
    }
  }
  return count ? total / count : null;
}

module.exports = { rankByPoints, averagePlacement };
