import { isTestModeEnabled } from "../context/testMode";
import API, { getWriteSequence, hasActiveWrites } from "./api";
import { getAccessToken } from "./authSession";

const candidateMaxAge = 15_000;
let candidateSnapshot;

function scope() {
  return `${isTestModeEnabled()}:${getAccessToken()}:${getWriteSequence()}`;
}

export async function loadEveningCards(signal) {
  const requestScope = scope();
  const canShare = !hasActiveWrites();
  const { data } = await API.get("/evenings/cards", { signal });
  if (canShare && !signal.aborted && !hasActiveWrites() && requestScope === scope()) {
    candidateSnapshot = {
      scope: requestScope,
      time: performance.now(),
      candidates: data.filter((evening) => evening.status === "offen" && !evening.date && !evening.pollId),
    };
  }
  return data;
}

export async function loadPollCandidates(signal, { reuse = false } = {}) {
  if (reuse && !hasActiveWrites() && candidateSnapshot && candidateSnapshot.scope === scope() &&
      performance.now() - candidateSnapshot.time < candidateMaxAge) {
    return candidateSnapshot.candidates;
  }
  const { data } = await API.get("/evenings/poll-candidates", { signal });
  return data;
}
