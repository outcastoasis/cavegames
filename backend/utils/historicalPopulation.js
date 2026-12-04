// Preserve IDs when an older record already has a missing reference. These
// placeholders are response-only; they never create or repair database records.
function historicalUser(path, select = "displayName profileImageUrl") {
  return {
    path, select, retainNullValues: true,
    transform: (doc, id) => doc || (id ? { _id: id, displayName: "Gelöschter Spieler", active: false } : null),
  };
}

function historicalGame(path, select = "name category imageUrl") {
  return {
    path, select, retainNullValues: true,
    transform: (doc, id) => doc || (id ? { _id: id, name: "Gelöschtes Spiel", archived: true } : null),
  };
}

function historicalEveningObject(evening) {
  const plain = evening.toObject?.() || evening;
  // For references below nested arrays Mongoose may pass null to transform()
  // instead of the original ID. Recover it from population metadata before
  // rendering or calculating statistics, without saving the placeholder.
  const gameIds = evening.populated?.("games.gameId");
  const scoreIds = evening.populated?.("games.scores.userId");
  for (const [gameIndex, game] of (plain.games || []).entries()) {
    if (!game.gameId && gameIds?.[gameIndex]) {
      game.gameId = { _id: gameIds[gameIndex], name: "Gelöschtes Spiel", archived: true };
    }
    for (const [scoreIndex, score] of (game.scores || []).entries()) {
      const originalId = scoreIds?.[gameIndex]?.[scoreIndex];
      if (!score.userId && originalId) {
        score.userId = { _id: originalId, displayName: "Gelöschter Spieler", active: false };
      }
    }
  }
  return plain;
}

module.exports = { historicalUser, historicalGame, historicalEveningObject };
