import useLoadingPresentation from "../hooks/useLoadingPresentation";
import { useRouteLoading, useRouteReady } from "../context/contentStage";
import Feedback from "../components/ui/Feedback";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useRef, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { ChevronDown, History, RefreshCw, Vote } from "lucide-react";
import API from "../services/api";
import { getPendingChanges } from "../services/pendingChanges";
import { useAuth } from "../context/authState";
import PollCard from "../components/polls/PollCard";
import PollFinalizeDialog from "../components/polls/PollFinalizeDialog";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import PageLoader from "../components/ui/PageLoader";
import Toast from "../components/ui/Toast";
import "../styles/pages/Polls.css";

const focusPoll = (id) => {
  const card = document.getElementById(`poll-${id}`);
  if (!card) return;
  card.scrollIntoView({ block: "start" });
  card.focus({ preventScroll: true });
};

export default function Polls() {
  const { user } = useAuth();
  const { setTitle } = useOutletContext();
  const [searchParams] = useSearchParams();
  const targetId = searchParams.get("poll") || "";
  const [data, setData] = useState({ polls: [], historyYears: [], targetHistoryYear: null });
  const [loading, setLoading] = useState(true);
  const routeReady = useRouteLoading(loading);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [pendingFinalize, setPendingFinalize] = useState(null);
  const [finalizing, setFinalizing] = useState(false);
  const [saveErrors, setSaveErrors] = useState({});
  const reportSaveError = useCallback((id, error) => {
    setSaveErrors((previous) => {
      if (!error) {
        if (!previous[id]) return previous;
        const { [id]: _removed, ...remaining } = previous;
        return remaining;
      }
      return { ...previous, [id]: {
        ...error,
        message: error.message || previous[id]?.message || "Antwort konnte nicht gespeichert werden.",
        dismissed: error.retrying || previous[id]?.retrying ? false : previous[id]?.dismissed || false,
      } };
    });
  }, []);
  const notice = data.notice || "";
  const setNotice = (message) => setData((previous) => ({ ...previous, notice: message }));
  const [historyVersions, setHistoryVersions] = useState({});
  const requestId = useRef(0);
  const finalizingRef = useRef(false);
  const startRequest = useDataRequest();

  const fetchPolls = useCallback(async ({ signal } = {}) => {
    const request = startRequest(signal);
    const current = ++requestId.current;
    try {
      const response = await API.get("/polls/player", { params: targetId ? { poll: targetId } : {}, signal: request.signal });
      if (current !== requestId.current || !request.isCurrent()) return null;
      setData((previous) => {
        const removedDrafts = previous.polls.filter((poll) =>
          !response.data.polls.some((entry) => entry._id === poll._id) &&
          getPendingChanges(`poll:${poll._id}`)?.dirty);
        const changedOptions = previous.polls.some((poll) => response.data.polls.some((entry) =>
          entry._id === poll._id && (entry.optionsVersion ?? 0) !== (poll.optionsVersion ?? 0)));
        // A successful overview is authoritative: an unavailable poll can no
        // longer accept this draft. Unmount it and clear its navigation guard.
        // Subsequent refreshes cannot repeat the notice for the removed card.
        return { ...response.data, notice: removedDrafts.length
          ? removedDrafts.length === 1
            ? "Eine Umfrage ist nicht mehr offen. Deine ungespeicherte Auswahl dazu wurde automatisch entfernt."
            : `${removedDrafts.length} Umfragen sind nicht mehr offen. Deine ungespeicherten Auswahlen dazu wurden automatisch entfernt.`
          : changedOptions
            ? "Die Terminvorschläge wurden geändert. Deine gespeicherten Stimmen wurden übernommen, soweit die Vorschläge noch bestehen. Bitte prüfe deine Auswahl erneut; ungespeicherte Eingaben wurden zurückgesetzt."
            : previous.notice || "" };
      });
      setLoadError("");
      return response.data;
    } catch (error) {
      if (current === requestId.current && request.isCurrent()) setLoadError(error.response?.data?.error || "Umfragen konnten nicht geladen werden.");
      return null;
    } finally {
      if (current === requestId.current && request.isCurrent()) setLoading(false);
      request.finish();
    }
  }, [targetId, startRequest]);
  usePageRefresh(fetchPolls, { blocked: finalizing });

  useEffect(() => {
    setTitle("Umfragen");
    fetchPolls();
    return () => { requestId.current += 1; };
  }, [fetchPolls, setTitle]);

  const targetedOpenPoll = data.polls.some((poll) => String(poll._id) === targetId);
  // One popup for the page, including when several independent cards fail.
  // Closed polls disappear immediately; dismissing never discards the draft.
  const failedPolls = data.polls.filter((poll) => saveErrors[poll._id] && !saveErrors[poll._id].dismissed);
  const failedPoll = failedPolls[0];
  const saveError = failedPoll && saveErrors[failedPoll._id];
  useEffect(() => {
    if (routeReady && !loading && targetedOpenPoll) focusPoll(targetId);
  }, [routeReady, loading, targetId, targetedOpenPoll]);

  const finalize = async () => {
    if (!pendingFinalize || finalizingRef.current) return;
    finalizingRef.current = true;
    setFinalizing(true);
    setActionError("");
    const { poll, option } = pendingFinalize;
    try {
      await API.patch(`/polls/${poll._id}/finalize`, { finalizedDate: option.date });
      setData((previous) => ({
        ...previous,
        polls: previous.polls.filter((entry) => entry._id !== poll._id),
        historyYears: previous.historyYears.some((entry) => entry.year === poll.eveningId.spieljahr)
          ? previous.historyYears : [...previous.historyYears, { year: poll.eveningId.spieljahr, status: poll.yearStatus }],
      }));
      setHistoryVersions((previous) => ({
        ...previous, [poll.eveningId.spieljahr]: (previous[poll.eveningId.spieljahr] || 0) + 1,
      }));
      setNotice(`Spieljahr ${poll.eveningId.spieljahr}: Termin fixiert.${pendingFinalize.dirty ? " Deine ungespeicherte Auswahl wurde automatisch entfernt." : ""}`);
      await fetchPolls();
    } catch (error) {
      setActionError(error.response?.data?.error || "Termin konnte nicht fixiert werden.");
      if ([404, 409].includes(error.response?.status)) await fetchPolls();
    } finally {
      setFinalizing(false);
      finalizingRef.current = false;
      setPendingFinalize(null);
    }
  };

  return <div className="page-shell page-shell--compact polls-page">
    {!pendingFinalize && <Toast tone="error" duration={0} notificationId={failedPoll?._id}
      message={saveError ? `Spieljahr ${failedPoll.eveningId.spieljahr}: ${saveError.message}${failedPolls.length > 1 ? ` Weitere betroffene Umfragen: ${failedPolls.length - 1}.` : ""}` : ""}
      onAction={saveError?.retry} actionLabel="Erneut versuchen" actionBusy={saveError?.retrying} actionDisabled={saveError?.disabled}
      onClose={() => failedPoll && setSaveErrors((previous) => previous[failedPoll._id]
        ? { ...previous, [failedPoll._id]: { ...previous[failedPoll._id], dismissed: true } } : previous)} />}
    {loading ? <PageLoader compact title="Umfragen werden geladen" /> : <>
      <Feedback message={loadError} onRetry={() => fetchPolls()} />
      <Feedback message={actionError} onClose={() => setActionError("")} />
      {notice && <Feedback className="polls-notice" message={notice} tone="info" closeLabel="Hinweis schliessen" onClose={() => setNotice("")} />}
      {!loadError && targetId && !targetedOpenPoll && !data.targetHistoryYear &&
        <p className="polls-target-notice" role="status">Diese Umfrage ist nicht mehr verfügbar.</p>}
      <section className="polls-section" aria-labelledby="open-polls-title">
        <div className="polls-section-heading"><h2 id="open-polls-title">Offene Umfragen</h2><span>{data.polls.length}</span></div>
        <div className="polls-list">
          {data.polls.map((poll) => <PollCard key={`${poll._id}:${poll.optionsVersion ?? 0}`} poll={poll} user={user}
            busy={pendingFinalize?.poll._id === poll._id} onRefresh={fetchPolls} onFinalize={setPendingFinalize}
            onSaveError={reportSaveError} />)}
          {!data.polls.length && !loadError && <Card className="polls-empty-state" variant="muted">
            <span className="polls-empty-state__icon" aria-hidden="true"><Vote size={23} /></span>
            <h3>Keine offenen Umfragen</h3>
          </Card>}
        </div>
      </section>
      {data.historyYears.map(({ year, status }) => <PollHistory key={year} year={year} status={status} user={user}
        version={historyVersions[year] || 0} targetId={data.targetHistoryYear === year ? targetId : ""} />)}
    </>}
    <PollFinalizeDialog option={pendingFinalize?.option} year={pendingFinalize?.poll.eveningId.spieljahr}
      busy={finalizing} onCancel={() => setPendingFinalize(null)} onConfirm={finalize} />
  </div>;
}

function PollHistory({ year, status, user, version, targetId }) {
  const routeReady = useRouteReady();
  const [expanded, setExpanded] = useState(Boolean(targetId));
  const [result, setResult] = useState({ polls: [], version: -1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastTarget, setLastTarget] = useState(targetId);
  const historyPresentation = useLoadingPresentation(routeReady && expanded && result.version < 0 && !error);
  // Same-page links can target history after the overview has already mounted.
  if (targetId !== lastTarget) {
    setLastTarget(targetId);
    if (targetId) setExpanded(true);
  }

  const startRequest = useDataRequest();
  const loadHistory = useCallback(async ({ signal, keepData = false } = {}) => {
    const request = startRequest(signal);
    if (!keepData) setLoading(true);
    try {
      const response = await API.get("/polls/player", { params: { view: "history", year }, signal: request.signal });
      if (!request.isCurrent()) return false;
      setError("");
      setResult({ polls: response.data.polls, version });
      return true;
    } catch (failure) {
      if (request.isCurrent()) setError(failure.response?.data?.error || "Verlauf konnte nicht geladen werden.");
      return false;
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
  }, [startRequest, year, version]);
  usePageRefresh((options) => {
    if (expanded) return loadHistory({ ...options, keepData: true });
    setResult((previous) => ({ ...previous, version: -1 }));
    return true;
  });
  useEffect(() => {
    if (expanded && result.version !== version) loadHistory();
  }, [expanded, result.version, version, loadHistory]);

  useEffect(() => {
    if (routeReady && expanded && !loading && !historyPresentation.waiting && result.polls.some((poll) => String(poll._id) === targetId)) focusPoll(targetId);
  }, [routeReady, expanded, loading, historyPresentation.waiting, result.polls, targetId]);

  return <section className="polls-section polls-section--history">
    <h2 className="polls-history-heading"><Button id={`poll-history-toggle-${year}`} variant="secondary" fullWidth
      className="polls-history-toggle" aria-expanded={expanded} aria-controls={`poll-history-${year}`}
      leadingIcon={<History size={20} />} trailingIcon={<ChevronDown size={20} />}
      onClick={() => setExpanded((previous) => !previous)}>
      Fixierte Umfragen · {year}{status === "planned" ? " · Geplant" : ""}
    </Button></h2>
    <div id={`poll-history-${year}`} role="region" aria-labelledby={`poll-history-toggle-${year}`} hidden={!expanded}>
      <Feedback message={error} onRetry={() => loadHistory({ keepData: true })} />
      {historyPresentation.waiting ? <div className="loading-region__placeholder polls-history-loading" role="status">
          {historyPresentation.showLoader && <PageLoader compact title="Verlauf wird geladen" />}
        </div> :
        <div className="polls-history motion-reveal">
          {result.polls.map((poll) => <PollCard key={poll._id} poll={poll} user={user} readOnly />)}
          {!error && result.version === version && !result.polls.length && <p className="polls-target-notice">Keine fixierten Umfragen.</p>}
        </div>}
    </div>
  </section>;
}
