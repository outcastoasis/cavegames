const idOf = (value) => String(value?._id ?? value ?? "");

// Explicit responses take precedence. Votes remain the read-only fallback for
// polls created before response tracking; reading never migrates old records.
function getRespondedUserIds(poll) {
  const statuses = new Map();
  for (const option of poll?.options || []) {
    for (const voter of option.votes || []) statuses.set(idOf(voter), "available");
  }
  for (const response of poll?.responses || []) {
    statuses.set(idOf(response.userId), response.status);
  }
  return new Set([...statuses].filter(([, status]) =>
    ["available", "unavailable"].includes(status)).map(([id]) => id));
}

module.exports = { getRespondedUserIds };
