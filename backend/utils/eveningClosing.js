const mongoose = require("mongoose");
const { inspectParticipantScores, normalizeId } = require("./eveningParticipants");

function validateEveningClosing(evening) {
  const blockers = [];
  const warnings = [];
  const participantIds = (evening.participantIds || []).map(normalizeId);
  const validIds = participantIds.filter((id) => mongoose.isObjectIdOrHexString(id));
  const games = evening.games || [];

  if (!evening.date || Number.isNaN(new Date(evening.date).getTime())) {
    blockers.push({ code: "INVALID_DATE", message: "Kein gültiger Termin vorhanden" });
  }
  if (!validIds.length) {
    blockers.push({ code: "NO_PARTICIPANTS", message: "Keine Teilnehmer erfasst" });
  } else if (new Set(validIds).size !== participantIds.length) {
    blockers.push({ code: "INVALID_PARTICIPANTS", message: "Teilnehmerliste ist ungültig" });
  }
  if (!games.length) {
    blockers.push({ code: "NO_GAMES", message: "Keine Spiele erfasst" });
  }

  for (const [index, game] of games.entries()) {
    const gameInfo = {
      gameEntryId: normalizeId(game._id),
      gameName: game.gameId?.name || `Spiel ${index + 1}`,
    };
    if (!mongoose.isObjectIdOrHexString(normalizeId(game.gameId))) {
      blockers.push({ ...gameInfo, code: "INVALID_GAME", message: "Spieleintrag ist ungültig" });
      continue;
    }
    if (!validIds.length) continue;

    const scores = game.scores || [];
    const { error, missingIds } = inspectParticipantScores(scores, validIds);
    const unrecordedIds = new Set(missingIds);
    for (const score of Array.isArray(scores) ? scores : []) {
      const userId = normalizeId(score?.userId);
      if (score?.awaitingPoints && validIds.includes(userId)) unrecordedIds.add(userId);
    }
    if (unrecordedIds.size) {
      blockers.push({
        ...gameInfo, code: "MISSING_SCORES", message: "Score für Teilnehmer fehlt",
        userIds: [...unrecordedIds],
        allUnrecorded: unrecordedIds.size === validIds.length,
      });
    }
    if (error) {
      blockers.push({ ...gameInfo, code: "INVALID_SCORES", message: error });
    }
    if (!error && !unrecordedIds.size && scores.length && scores.every((score) => score.points === 0)) {
      warnings.push({ ...gameInfo, code: "ALL_ZERO", message: "Alle Punkte sind 0" });
    }
  }
  return { blockers, warnings };
}

module.exports = { validateEveningClosing };
