const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const Year = require("../models/Year");
const { getEveningPhotoResponseFields } = require("./eveningPhotoService");
const { loadPlanningYearStatuses, openPollEveningFilter } = require("./playerPollService");
const { getParticipation, normalizeId } = require("../utils/eveningParticipants");
const { historicalUser } = require("../utils/historicalPopulation");
const { swissDayBounds } = require("../utils/planningDate");
const { getRespondedUserIds } = require("../utils/pollResponses");
const { calculateRecordedEveningStats } = require("../utils/stats");
const { scopedFilter } = require("../utils/testMode");
const { getYearStatus } = require("../utils/yearLifecycle");

const cardFields = "date status spieljahr location spielleiterId participantIds declinedParticipantIds pollId isTestData";
const recapFields = "games.gameId games.scores playerPoints groupPhotoUrl groupPhotoPublicId groupPhotoVersion groupPhotoWidth groupPhotoHeight";

function card(evening, userId, yearStatuses) {
  return {
    _id: evening._id,
    date: evening.date,
    status: evening.status,
    spieljahr: evening.spieljahr,
    location: evening.location,
    pollId: evening.pollId,
    isTestData: evening.isTestData,
    spielleiterRef: evening.spielleiterId,
    gamesPlayedCount: evening.games?.length ?? 0,
    participantCount: evening.participantIds?.length ?? 0,
    participation: getParticipation(evening, userId, yearStatuses.get(evening.spieljahr)),
  };
}

async function loadEveningCards(req) {
  const evenings = await Evening.find(scopedFilter(req, {
    status: { $ne: "gesperrt" },
    $or: [{ date: { $ne: null } }, { status: "offen" }],
  })).select(`${cardFields} games._id`).populate(historicalUser("spielleiterId"))
    .sort({ date: -1, _id: -1 }).lean();
  const years = await Year.find(scopedFilter(req, {
    year: { $in: [...new Set(evenings.map((evening) => evening.spieljahr))] },
  })).select("year status closed").lean();
  const yearStatuses = new Map(years.map((year) => [year.year, getYearStatus(year)]));
  return evenings.map((evening) => card(evening, req.user._id, yearStatuses));
}

async function loadPollCandidates(req) {
  const evenings = await Evening.find(scopedFilter(req, { status: "offen", date: null, pollId: null }))
    .select("spieljahr location spielleiterId isTestData").populate(historicalUser("spielleiterId"))
    .sort({ _id: -1 }).lean();
  return evenings.map(({ _id, spieljahr, location, spielleiterId, isTestData }) => ({
    _id, spieljahr, location, spielleiterRef: spielleiterId, isTestData,
  }));
}

async function loadDashboardNotices(req, yearStatuses) {
  if (!yearStatuses.size) return { leaderEveningIds: [], pendingPolls: [] };
  const userId = req.user._id;
  const actorId = normalizeId(userId);
  const evenings = await Evening.find(scopedFilter(req, {
    status: "offen", date: null, spieljahr: { $in: [...yearStatuses.keys()] },
    $or: [{ pollId: null, spielleiterId: userId }, { ...openPollEveningFilter, pollId: { $ne: null } }],
  })).select("spieljahr pollId").sort({ _id: -1 }).lean();
  const leaderEveningIds = evenings.filter((evening) => !evening.pollId).map((evening) => evening._id);
  const withPoll = evenings.filter((evening) => evening.pollId);
  if (!withPoll.length) return { leaderEveningIds, pendingPolls: [] };

  const polls = await Poll.find(scopedFilter(req, {
    _id: { $in: withPoll.map((evening) => evening.pollId) },
    eveningId: { $in: withPoll.map((evening) => evening._id) },
    finalizedOption: null,
  })).select("eveningId responses.userId responses.status options.votes").lean();
  const pollsById = new Map(polls.map((poll) => [normalizeId(poll._id), poll]));
  const pendingPolls = withPoll.filter((evening) => {
    const poll = pollsById.get(normalizeId(evening.pollId));
    return poll && normalizeId(poll.eveningId) === normalizeId(evening._id) &&
      !getRespondedUserIds(poll).has(actorId);
  }).map(({ pollId, spieljahr }) => ({ pollId, spieljahr }));
  return { leaderEveningIds, pendingPolls };
}

async function loadDashboard(req) {
  const userId = req.user._id;
  const now = new Date();
  const [dayStart, dayEnd] = swissDayBounds(now);
  const planningYears = loadPlanningYearStatuses(req);
  const [upcoming, last, myEvenings, hostedEvenings, yearStatuses, notices, latestRecap] = await Promise.all([
    Evening.findOne(scopedFilter(req, { status: { $ne: "gesperrt" }, date: { $gte: dayStart } }))
      .select(`${cardFields} games._id`).populate(historicalUser("spielleiterId"))
      .sort({ date: 1, _id: 1 }).lean(),
    Evening.findOne(scopedFilter(req, { status: { $in: ["abgeschlossen", "gesperrt"] }, date: { $lt: now } }))
      .select(`${cardFields} ${recapFields}`).populate(historicalUser("spielleiterId"))
      .populate(historicalUser("participantIds")).sort({ date: -1, _id: -1 }),
    Evening.countDocuments(scopedFilter(req, { participantIds: userId })),
    Evening.countDocuments(scopedFilter(req, { spielleiterId: userId })),
    planningYears,
    planningYears.then((years) => loadDashboardNotices(req, years)),
    Year.findOne(scopedFilter(req, { status: "closed", resultPublishedAt: {
      $gte: new Date(+now - 14 * 24 * 60 * 60 * 1000),
    } })).sort({ resultPublishedAt: -1 }).select("year").lean(),
  ]);

  const upcomingCard = upcoming ? card(upcoming, userId, yearStatuses) : null;
  const isToday = upcoming && upcoming.date < dayEnd;
  let lastEvening = null;
  if (last) {
    const { winnerIds, playerPoints } = calculateRecordedEveningStats(last.toObject());
    lastEvening = {
      ...card(last, userId, yearStatuses),
      ...getEveningPhotoResponseFields(last),
      winnerIds,
      participantRefs: last.participantIds,
      playerPoints: playerPoints.filter((entry) => normalizeId(entry.userId) === normalizeId(userId)),
    };
  }

  return {
    todayEvening: isToday ? upcomingCard : null,
    nextEvening: isToday ? null : upcomingCard,
    lastEvening,
    dashboardStats: { myEvenings, hostedEvenings },
    latestRecapYear: latestRecap?.year ?? null,
    ...notices,
  };
}

module.exports = { loadEveningCards, loadDashboard, loadPollCandidates };
