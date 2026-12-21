// Preserve IDs when an older record already has a missing reference. These
// placeholders are response-only; they never create or repair database records.
function historicalUser(path, select = "displayName profileImageUrl") {
  return {
    path, select, retainNullValues: true,
    transform: (doc, id) => doc || (id ? { _id: id, displayName: "Gelöschter Spieler", active: false } : null),
  };
}

function historicalGame(path, select = "name category categoryIds imageUrl description") {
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

function historicalPollObject(poll) {
  const plain = poll.toObject?.() || poll;
  // Mongoose passes a null original ID for missing users inside response
  // subdocuments. Population metadata retains the original array of IDs.
  const userIds = poll.populated?.("responses.userId");
  for (const [index, response] of (plain.responses || []).entries()) {
    const originalId = userIds?.[index];
    if (originalId && (!response.userId || Array.isArray(response.userId._id) ||
        String(response.userId._id) !== String(originalId))) {
      response.userId = { _id: originalId, displayName: "Gelöschter Spieler", active: false };
    }
  }
  const voterIds = poll.populated?.("options.votes");
  for (const [optionIndex, option] of (plain.options || []).entries()) {
    const originals = voterIds?.[optionIndex];
    if (!Array.isArray(originals)) continue;
    // For nested vote arrays Mongoose can also pass another array as the
    // transform ID. Reconcile against the original IDs, not that placeholder.
    option.votes = originals.map((id) => (option.votes || []).find((voter) =>
      voter && !Array.isArray(voter._id) && String(voter._id) === String(id)) || {
      _id: id, displayName: "Gelöschter Spieler", active: false,
    });
  }
  return plain;
}

module.exports = { historicalUser, historicalGame, historicalEveningObject, historicalPollObject };
