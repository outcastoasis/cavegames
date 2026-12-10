function normalizeId(value) {
  return value?._id?.toString?.() || value?.toString?.() || "";
}

function hasRecordedGames(evening) {
  return Boolean(evening?.games?.length);
}

function getParticipation(evening, userId, yearStatus) {
  const targetId = normalizeId(userId);
  const contains = (ids) => (ids || []).some((id) => normalizeId(id) === targetId);
  return {
    status: contains(evening.participantIds) ? "confirmed" :
      contains(evening.declinedParticipantIds) ? "declined" : "pending",
    canEdit: ["planned", "active"].includes(yearStatus) &&
      evening.status === "fixiert" && !hasRecordedGames(evening) &&
      normalizeId(evening.spielleiterId) !== targetId,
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

    game.scores.push({ userId, points: 0 });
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

function validateScoresForParticipants(scores, participantIds) {
  if (!Array.isArray(scores)) {
    return "Punktestände müssen als Liste übermittelt werden.";
  }

  const expectedIds = new Set((participantIds || []).map(normalizeId));
  const submittedIds = new Set();

  for (const score of scores) {
    const userId = normalizeId(score?.userId);
    if (!userId || !expectedIds.has(userId)) {
      return "Punkte dürfen nur für aktuelle Teilnehmer erfasst werden.";
    }
    if (submittedIds.has(userId)) {
      return "Jeder Teilnehmer darf pro Spiel nur einen Punktestand haben.";
    }
    if (typeof score.points !== "number" || !Number.isInteger(score.points) ||
        score.points < 0 || score.points > 1_000_000) {
      return "Punkte müssen eine ganze Zahl von 0 bis 1000000 sein.";
    }
    submittedIds.add(userId);
  }

  if (submittedIds.size !== expectedIds.size) {
    return "Für jeden aktuellen Teilnehmer muss ein Punktestand vorhanden sein.";
  }

  return null;
}

module.exports = {
  addParticipantAndScores,
  clearParticipantDecline,
  getParticipation,
  getParticipantScoreSummary,
  hasParticipantPoints,
  hasRecordedGames,
  normalizeId,
  removeParticipantAndScores,
  validateScoresForParticipants,
};
