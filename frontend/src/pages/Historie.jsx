import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import Feedback from "../components/ui/Feedback";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import {
  CalendarDays,
  RefreshCw,
  Trophy,
  UserRoundCheck,
  Users,
} from "lucide-react";
import API from "../services/api";
import { useAuth } from "../context/authState";
import EveningCard from "../components/evenings/EveningCard";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import PageLoader from "../components/ui/PageLoader";
import SegmentedControl from "../components/ui/SegmentedControl";
import { SkeletonBlock } from "../components/ui/Skeleton";
import "../styles/pages/Historie.css";
import { getYearResultSummary } from "../utils/yearResults";

export default function Historie() {
  const { user } = useAuth();
  const { setTitle } = useOutletContext();
  const navigate = useNavigate();

  const [groupedEvenings, setGroupedEvenings] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedYear, setSelectedYear] = useState(null);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const summaryRequestRef = useRef(0);
  const selectedYearRef = useRef(null);
  useEffect(() => { selectedYearRef.current = selectedYear; }, [selectedYear]);
  const startArchiveRequest = useDataRequest();
  const startSummaryRequest = useDataRequest();

  const years = useMemo(
    () =>
      Object.keys(groupedEvenings)
        .map(Number)
        .sort((a, b) => b - a),
    [groupedEvenings],
  );

  const evenings = useMemo(
    () => groupedEvenings[selectedYear] || [],
    [groupedEvenings, selectedYear],
  );

  const loadYearStats = useCallback(
    async (year, { signal, keepData = false } = {}) => {
      const request = startSummaryRequest(signal);
      const requestId = ++summaryRequestRef.current;
      if (!keepData) setSummary(null);
      if (!keepData) setSummaryLoading(true);

      try {
        const [leaderResponse, eveningResponse] = await Promise.all([
          API.get(`/stats/leaderboard?year=${year}`, { signal: request.signal }),
          API.get(`/stats/evenings?year=${year}`, { signal: request.signal }),
        ]);
        if (requestId !== summaryRequestRef.current || !request.isCurrent()) return false;
        const result = getYearResultSummary(
          leaderResponse.data, eveningResponse.data.isFinal === true,
        );
        setSummaryError("");
        setSummary({
          result,
          totalEvenings: eveningResponse.data.totalEvenings ?? 0,
          avgParticipants: eveningResponse.data.avgParticipants ?? 0,
        });
      } catch (error) {
        if (requestId !== summaryRequestRef.current || !request.isCurrent()) return false;
        console.error("Fehler beim Laden der Jahresstatistik:", error);
        setSummaryError("Die Jahresübersicht konnte nicht geladen werden.");
        return false;
      } finally {
        if (requestId === summaryRequestRef.current && request.isCurrent()) setSummaryLoading(false);
        request.finish();
      }
      return true;
    },
    [startSummaryRequest],
  );

  const fetchArchived = useCallback(async ({ showLoader = false, signal } = {}) => {
    const request = startArchiveRequest(signal);
    if (showLoader) setLoading(true);

    try {
      const response = await API.get("/evenings/archived", { signal: request.signal });
      if (!request.isCurrent()) return false;
      const nextGroupedEvenings = response.data.reduce((grouped, evening) => {
        const year = Number(evening.spieljahr);
        if (!grouped[year]) grouped[year] = [];
        grouped[year].push(evening);
        return grouped;
      }, {});
      const sortedYears = Object.keys(nextGroupedEvenings)
        .map(Number)
        .sort((a, b) => b - a);

      setLoadError("");
      setGroupedEvenings(nextGroupedEvenings);
      const nextYear = sortedYears.includes(selectedYearRef.current)
        ? selectedYearRef.current : sortedYears[0] || null;
      setSelectedYear(nextYear);
      if (nextYear) return await loadYearStats(nextYear, { signal, keepData: nextYear === selectedYearRef.current });
      setSummary(null);
      return true;
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Historie:", error);
      setLoadError("Die Historie konnte nicht geladen werden.");
      return false;
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
  }, [startArchiveRequest, loadYearStats]);

  usePageRefresh(fetchArchived);
  useEffect(() => { setTitle("Historie"); fetchArchived(); }, [fetchArchived, setTitle]);

  if (loading) {
    return (
      <div className="page-shell page-shell--compact historie-page">
        <PageLoader
          compact
          title="Historie wird geladen"
          message="Archivierte Spielabende werden vorbereitet."
        />
      </div>
    );
  }

  return (
    <div className="page-shell page-shell--compact historie-page">
      {loadError && years.length > 0 && <Feedback message={loadError} onRetry={() => fetchArchived()} />}
      {summaryError && summary && <Feedback message={summaryError} onRetry={() => loadYearStats(selectedYear, { keepData: true })} />}
      {loadError && years.length === 0 ? (
        <Feedback message={loadError} onRetry={() => fetchArchived()} />
      ) : years.length === 0 ? (
        <Card as="section" className="historie-empty-state" variant="muted">
          <span className="historie-empty-state__icon" aria-hidden="true">
            <CalendarDays size={23} />
          </span>
          <h2>Noch keine Historie</h2>
          <p>Archivierte Spielabende erscheinen später hier.</p>
        </Card>
      ) : (
        <>
          <SegmentedControl
            ariaLabel="Spieljahr auswählen"
            className="historie-year-selector"
            onChange={(year) => { setSelectedYear(year); loadYearStats(year); }}
            options={years.map((year) => ({
              label: String(year),
              value: year,
            }))}
            value={selectedYear}
          />

          <section
            className="historie-section"
            aria-labelledby="historie-summary-title"
          >
            <div className="historie-section-heading">
              <h2 id="historie-summary-title">Jahresübersicht</h2>
              <span>{selectedYear}</span>
            </div>

            <Card className="historie-summary" padding="md">
              {summaryLoading ? (
                <HistorySummarySkeleton />
              ) : summaryError && !summary ? (
                <div className="historie-summary-error">
                  <p>{summaryError}</p>
                  <Button
                    leadingIcon={<RefreshCw size={17} />}
                    onClick={() => loadYearStats(selectedYear)}
                    size="sm"
                    variant="secondary"
                  >
                    Erneut laden
                  </Button>
                </div>
              ) : (
                summary && (
                  <>
                    <div className="historie-winner">
                      <span className="historie-winner__icon" aria-hidden="true">
                        <Trophy size={25} />
                      </span>
                      <div className="historie-winner__copy">
                        <span>{summary.result.label}</span>
                        <div className="historie-winner__names">
                          {summary.result.leaders.length ? summary.result.leaders.map((leader) => (
                            <strong key={leader.userId}>{leader.name}</strong>
                          )) : <strong>–</strong>}
                        </div>
                      </div>
                      <span className="historie-winner__points">
                        {summary.result.points == null ? "–" :
                          `${summary.result.leaders.length > 1 ? "Je " : ""}${summary.result.points} Punkte`}
                      </span>
                    </div>

                    <div className="historie-summary-grid">
                      <SummaryMetric
                        icon={<CalendarDays size={18} />}
                        label="Abende"
                        value={summary.totalEvenings}
                      />
                      <SummaryMetric
                        icon={<Users size={18} />}
                        label="Ø Teilnehmer"
                        value={summary.avgParticipants}
                      />
                      <SummaryMetric
                        icon={<UserRoundCheck size={18} />}
                        label="Spielleiter"
                        value={new Set((groupedEvenings[selectedYear] || []).map((evening) => evening.spielleiterRef?._id).filter(Boolean).map(String)).size}
                      />
                    </div>
                  </>
                )
              )}
            </Card>
          </section>

          <section
            className="historie-section"
            aria-labelledby="historie-evenings-title"
          >
            <div className="historie-section-heading">
              <h2 id="historie-evenings-title">Spielabende</h2>
              <span>{evenings.length}</span>
            </div>

            <div className="historie-evening-list">
              {evenings.map((evening) => (
                <EveningCard
                  actionLabel="Abend ansehen"
                  className="historie-evening-card"
                  currentUserId={user?._id}
                  evening={evening}
                  key={evening._id}
                  onOpen={() => navigate(`/abende/${evening._id}`)}
                  showPersonalWinBadge
                  showResult
                />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function SummaryMetric({ icon, label, value }) {
  return (
    <div className="historie-summary-metric">
      <span aria-hidden="true">{icon}</span>
      <strong>{value}</strong>
      <small>{label}</small>
    </div>
  );
}

function HistorySummarySkeleton() {
  return (
    <div className="historie-summary-skeleton" aria-label="Jahresübersicht wird geladen">
      <SkeletonBlock className="historie-summary-skeleton__winner" />
      <div className="historie-summary-skeleton__metrics">
        <SkeletonBlock />
        <SkeletonBlock />
        <SkeletonBlock />
      </div>
    </div>
  );
}
