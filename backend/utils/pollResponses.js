const idOf = (value) => String(value?._id ?? value ?? "");

// Explicit responses take precedence. Votes remain the read-only fallback for
// polls created before response tracking; reading never migrates old records.
function getResponseStatuses(poll) {
  const statuses = new Map();
  for (const option of poll?.options || []) {
    for (const voter of option.votes || []) statuses.set(idOf(voter), "available");
  }
  for (const response of poll?.responses || []) {
    statuses.set(idOf(response.userId), response.status);
  }
  return statuses;
}

function getRespondedUserIds(poll) {
  return new Set([...getResponseStatuses(poll)].filter(([, status]) =>
    ["available", "unavailable"].includes(status)).map(([id]) => id));
}

function pollForViewer(poll, user, { leader = poll.eveningId?.spielleiterId, includeVoters = false } = {}) {
  const userId = idOf(user._id);
  if (user.role === "admin" || (userId && idOf(leader) === userId)) return poll;

  const responseCounts = { total: 0, unavailable: 0 };
  for (const status of getResponseStatuses(poll).values()) {
    if (status === "available" || status === "unavailable") responseCounts.total += 1;
    if (status === "unavailable") responseCounts.unavailable += 1;
  }

  return {
    ...poll,
    options: poll.options.map(({ votes, ...option }) => ({
      ...option,
      voteCount: votes.length,
      votes: includeVoters ? votes : (votes.some((voter) => idOf(voter) === userId) ? [userId] : []),
    })),
    responses: poll.responses?.filter((response) => idOf(response.userId) === userId)
      .map((response) => ({ ...response, userId })),
    responseCounts,
  };
}

module.exports = { getRespondedUserIds, pollForViewer };
