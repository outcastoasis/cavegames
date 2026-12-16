const Year = require("../models/Year");
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const { scopedFilter } = require("../utils/testMode");
const { allowsPlanning, getYearStatus } = require("../utils/yearLifecycle");
const { historicalUser, historicalPollObject } = require("../utils/historicalPopulation");
const { pollForViewer } = require("../utils/pollResponses");

const openPollEveningFilter = { status: "offen", date: null, "games.0": { $exists: false } };
const fixedPollEveningFilter = { status: { $in: ["fixiert", "abgeschlossen"] }, date: { $ne: null } };

async function loadPlanningYearStatuses(req) {
  const years = await Year.find(scopedFilter(req)).select("year status closed").lean();
  return new Map(years.filter(allowsPlanning).map((year) => [year.year, getYearStatus(year)]));
}

// Read evening/year metadata first. Archived poll documents (including their
// options and voters) never enter the player query, even through a direct link.
async function loadPlayerPolls(req) {
  const history = req.query.view === "history";
  const requestedYear = history ? Number(req.query.year) : null;
  const yearStatuses = await loadPlanningYearStatuses(req);
  const empty = { polls: [], historyYears: [], targetHistoryYear: null };
  if (!yearStatuses.size || (history && !yearStatuses.has(requestedYear))) return empty;

  const evenings = await Evening.find(scopedFilter(req, {
    spieljahr: { $in: history ? [requestedYear] : [...yearStatuses.keys()] },
    pollId: { $ne: null },
    ...(history ? fixedPollEveningFilter : { $or: [openPollEveningFilter, fixedPollEveningFilter] }),
  })).select("_id pollId spieljahr status").lean();

  const fixedEvenings = evenings.filter((evening) => evening.status !== "offen");
  const selectedEvenings = history ? fixedEvenings : evenings.filter((evening) => evening.status === "offen");
  const historyYears = [...new Set(fixedEvenings.map((evening) => evening.spieljahr))]
    .sort((a, b) => a - b)
    .map((year) => ({ year, status: yearStatuses.get(year) }));
  const targetHistoryYear = fixedEvenings.find((evening) =>
    String(evening.pollId) === req.query.poll)?.spieljahr ?? null;
  if (!selectedEvenings.length) return { ...empty, historyYears, targetHistoryYear };

  const eveningsById = new Map(selectedEvenings.map((evening) => [String(evening._id), evening]));
  const loadedDocuments = await Poll.find(scopedFilter(req, {
    _id: { $in: selectedEvenings.map((evening) => evening.pollId) },
    eveningId: { $in: selectedEvenings.map((evening) => evening._id) },
    finalizedOption: history ? { $ne: null } : null,
  }))
    .select("eveningId options optionsVersion responses finalizedOption")
    .populate({
      path: "eveningId",
      select: "date status spielleiterId spieljahr location pollId",
      populate: historicalUser("spielleiterId"),
    })
    .populate(historicalUser("options.votes"))
    .populate(historicalUser("responses.userId"));
  const loaded = loadedDocuments.map(historicalPollObject);

  const polls = loaded.filter((poll) => {
    const evening = eveningsById.get(String(poll.eveningId?._id));
    return evening && String(evening.pollId) === String(poll._id) &&
      String(poll.eveningId.pollId) === String(poll._id);
  }).map((poll) => ({
    ...pollForViewer(poll, req.user, { includeVoters: true }),
    yearStatus: yearStatuses.get(poll.eveningId.spieljahr),
  }));
  polls.sort((a, b) => history
    ? new Date(b.finalizedOption) - new Date(a.finalizedOption) || String(a._id).localeCompare(String(b._id))
    : a.eveningId.spieljahr - b.eveningId.spieljahr ||
      Math.min(...a.options.map((option) => +new Date(option.date))) -
      Math.min(...b.options.map((option) => +new Date(option.date))) ||
      String(a._id).localeCompare(String(b._id)));

  return { polls, historyYears, targetHistoryYear };
}

module.exports = { loadPlayerPolls, loadPlanningYearStatuses, openPollEveningFilter };
