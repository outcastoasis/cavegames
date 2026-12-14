const idOf = (value) => String(value?._id ?? value ?? "");

export function pollVoters(option) {
  return [...new Map((option?.votes || []).filter((voter) => voter?.displayName)
    .map((voter) => [idOf(voter._id ?? voter.displayName), voter])).values()];
}

export function pollVoteCount(option) {
  return option?.voteCount ?? option?.votes?.length ?? 0;
}

export function pollVoteLabel(count) {
  return `${count} ${count === 1 ? "Stimme" : "Stimmen"}`;
}

export function pollResponse(poll, userId) {
  const optionDates = (poll.options || []).filter((option) =>
    option.votes?.some((voter) => idOf(voter) === idOf(userId)))
    .map((option) => new Date(option.date).toISOString());
  const response = poll.responses?.find((entry) => idOf(entry.userId) === idOf(userId));
  return { status: response?.status || (optionDates.length ? "available" : "pending"), optionDates };
}

export function equalResponse(a, b) {
  return a.status === b.status && [...a.optionDates].sort().join("|") === [...b.optionDates].sort().join("|");
}

export function pollRespondents(poll) {
  const responses = new Map();
  for (const option of poll.options || []) {
    for (const voter of option.votes || []) responses.set(idOf(voter), { user: voter, status: "available" });
  }
  for (const response of poll.responses || []) {
    responses.set(idOf(response.userId), { user: response.userId, status: response.status });
  }
  return [...responses.values()].filter((entry) => ["available", "unavailable"].includes(entry.status));
}
