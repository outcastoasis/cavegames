function normalizeId(value) {
  return value?._id?.toString?.() || value?.toString?.() || "";
}

function hasRecordedGames(evening) {
  return Boolean(evening?.games?.length);
}

function getParticipation(evening, userId, yearStatus) {
  const targetId = normalizeId(userId);
  const contains = (ids) => (ids || []).some((id) => normalizeId(id) === targetId);
  const participationOpen = ["planned", "active"].includes(yearStatus) &&
    evening.status === "fixiert" && !hasRecordedGames(evening);
  const isLeader = normalizeId(evening.spielleiterId) === targetId;
  return {
    status: contains(evening.participantIds) ? "confirmed" :
      contains(evening.declinedParticipantIds) ? "declined" : "pending",
    canEdit: participationOpen && !isLeader,
    ...(participationOpen && isLeader ? { lockedReason: "leader" } : {}),
  };
}

function clearParticipantDecline(evening, userId) {
  const targetId = normalizeId(userId);
  if (evening.declinedParticipantIds) {
    evening.declinedParticipantIds = evening.declinedParticipantIds.filter(
      (id) => normalizeId(id) !== targetId,
    );
  }
}

function hasParticipantPoints(evening, userId) {
  const targetId = normalizeId(userId);
  if (!hasRecordedGames(evening)) {
    return (evening.playerPoints || []).some((entry) => normalizeId(entry.userId) === targetId &&
      Number.isFinite(entry.points) && entry.points !== 0);
  }
  return (evening.games || []).some((game) => (game.scores || []).some(
    (score) => normalizeId(score.userId) === targetId && Number(score.points) !== 0,
  ));
}

function getParticipantScoreSummary(evening, userId) {
  const targetId = normalizeId(userId);
  let scoreEntries = 0;
  let totalPoints = 0;

  for (const game of evening?.games || []) {
    for (const score of game.scores || []) {
      if (normalizeId(score.userId) !== targetId) continue;
      scoreEntries += 1;
      totalPoints += Number(score.points) || 0;
    }
  }

  return { scoreEntries, totalPoints };
}

function addParticipantAndScores(evening, userId) {
  const targetId = normalizeId(userId);
  clearParticipantDecline(evening, userId);
  evening.participantIds.push(userId);

  let scoreEntriesAdded = 0;
  for (const game of evening.games || []) {
    const alreadyHasScore = (game.scores || []).some(
      (score) => normalizeId(score.userId) === targetId,
    );
    if (alreadyHasScore) continue;

    game.scores.push({ userId, points: 0, awaitingPoints: true });
    scoreEntriesAdded += 1;
  }

  return { scoreEntriesAdded };
}

function removeParticipantAndScores(evening, userId) {
  const targetId = normalizeId(userId);
  const summary = getParticipantScoreSummary(evening, targetId);

  evening.participantIds = (evening.participantIds || []).filter(
    (id) => normalizeId(id) !== targetId,
  );

  for (const game of evening.games || []) {
    game.scores = (game.scores || []).filter(
      (score) => normalizeId(score.userId) !== targetId,
    );
  }

  return summary;
}

function inspectParticipantScores(scores, participantIds) {
  const expectedIds = new Set((participantIds || []).map(normalizeId));
  if (!Array.isArray(scores)) {
    return { error: "Punktestände müssen als Liste übermittelt werden.", missingIds: [...expectedIds] };
  }

  const submittedIds = new Set();
  let error = null;

  for (const score of scores) {
    const userId = normalizeId(score?.userId);
    if (!userId || !expectedIds.has(userId)) {
      error ||= "Punkte dürfen nur für aktuelle Teilnehmer erfasst werden.";
      continue;
    }
    if (submittedIds.has(userId)) {
      error ||= "Jeder Teilnehmer darf pro Spiel nur einen Punktestand haben.";
    }
    if (typeof score.points !== "number" || !Number.isInteger(score.points) ||
        score.points < 0 || score.points > 1_000_000) {
      error ||= "Punkte müssen eine ganze Zahl von 0 bis 1000000 sein.";
    }
    submittedIds.add(userId);
  }

  return { error, missingIds: [...expectedIds].filter((id) => !submittedIds.has(id)) };
}

function validateScoresForParticipants(scores, participantIds) {
  const { error, missingIds } = inspectParticipantScores(scores, participantIds);
  return error || (missingIds.length ? "Für jeden aktuellen Teilnehmer muss ein Punktestand vorhanden sein." : null);
}

module.exports = {
  addParticipantAndScores,
  clearParticipantDecline,
  getParticipation,
  getParticipantScoreSummary,
  hasParticipantPoints,
  hasRecordedGames,
  inspectParticipantScores,
  normalizeId,
  removeParticipantAndScores,
  validateScoresForParticipants,
};
