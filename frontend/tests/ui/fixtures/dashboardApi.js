export function dashboardResponse(fields = {}) {
  return {
    todayEvening: null,
    nextEvening: null,
    lastEvening: null,
    dashboardStats: { myEvenings: 0, hostedEvenings: 0 },
    leaderEveningIds: [],
    pendingPolls: [],
    ...fields,
  };
}
