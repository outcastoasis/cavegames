import LoadingRegion from "../components/ui/LoadingRegion";
import { useRouteLoading } from "../context/contentStage";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { CalendarDays, CircleCheck, LockKeyhole, Trophy } from "lucide-react";
import API from "../services/api";
import { requestMessage } from "../services/requestState";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useAuth } from "../context/authState";
import EveningCard from "../components/evenings/EveningCard";
import Card from "../components/ui/Card";
import Feedback from "../components/ui/Feedback";
import PageLoader from "../components/ui/PageLoader";
import SegmentedControl from "../components/ui/SegmentedControl";
import { SkeletonBlock } from "../components/ui/Skeleton";
import YearLedgerDialog from "../components/yearResults/YearLedgerDialog";
import { PersonalYearResult, YearAwards, YearRanking } from "../components/yearResults/YearResultViews";
import { getYearResultSummary } from "../utils/yearResults";
import { formatSwissDate } from "../utils/swissDateTime";
import "../styles/pages/Historie.css";

export default function Historie() {
  const { user } = useAuth();
  const { setTitle } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [archive, setArchive] = useState(null);
  const [archiveError, setArchiveError] = useState("");
  const [recap, setRecap] = useState(null);
  const [recapError, setRecapError] = useState("");
  const [player, setPlayer] = useState(null);
  const startArchiveRequest = useDataRequest();
  const startRecapRequest = useDataRequest();
  const desiredYear = Number(params.get("year"));
  const years = archive?.years || [];
  const selectedYear = years.includes(desiredYear) ? desiredYear : years[0];
  const evenings = archive?.grouped[selectedYear] || [];
  const result = recap?.year === selectedYear ? recap : null;
  useRouteLoading((!archive && !archiveError) || Boolean(selectedYear && !result && !recapError));

  const loadRecap = useCallback(async (year, { signal } = {}) => {
    const request = startRecapRequest(signal);
    setRecapError("");
    try {
      const { data } = await API.get(`/years/${year}/recap`, { signal: request.signal });
      if (!request.isCurrent()) return false;
      setRecap(data);
      return true;
    } catch (error) {
      if (request.isCurrent()) setRecapError(requestMessage(error, "Der Jahresrückblick konnte nicht geladen werden."));
      return false;
    } finally { request.finish(); }
  }, [startRecapRequest]);

  const fetchArchived = useCallback(async ({ signal } = {}) => {
    const request = startArchiveRequest(signal);
    try {
      const [cards, recaps] = await Promise.all([
        API.get("/evenings/archived", { signal: request.signal }),
        API.get("/years/recaps", { signal: request.signal }),
      ]);
      if (!request.isCurrent()) return false;
      const grouped = {};
      for (const evening of cards.data) (grouped[evening.spieljahr] ??= []).push(evening);
      const years = [...new Set([...Object.keys(grouped).map(Number), ...recaps.data])].sort((a, b) => b - a);
      setArchive({ grouped, years });
      setArchiveError("");
      return years;
    } catch (error) {
      if (request.isCurrent()) setArchiveError(requestMessage(error, "Die Historie konnte nicht geladen werden."));
      return false;
    } finally { request.finish(); }
  }, [startArchiveRequest]);

  usePageRefresh(async (options) => {
    const years = await fetchArchived(options);
    if (years === false) return false;
    const nextYear = years.includes(desiredYear) ? desiredYear : years[0];
    return nextYear && nextYear === selectedYear ? loadRecap(nextYear, options) : true;
  });
  useEffect(() => { setTitle("Historie"); fetchArchived(); }, [fetchArchived, setTitle]);
  useEffect(() => { if (selectedYear) loadRecap(selectedYear); }, [loadRecap, selectedYear]);

  const winner = useMemo(() => result?.state === "published" ? getYearResultSummary(result.leaderboard, true) : null, [result]);

  if (!archive && !archiveError) return <div className="page-shell page-shell--compact historie-page">
    <PageLoader compact title="Historie wird geladen" message="Archivierte Spielabende werden vorbereitet." />
  </div>;

  return <div className="page-shell page-shell--compact historie-page">
    <Feedback message={archiveError} onRetry={fetchArchived} />
    {archive && (selectedYear ? <>
      <SegmentedControl ariaLabel="Spieljahr auswählen" className="historie-year-selector"
        onChange={(year) => { setPlayer(null); setRecapError(""); setParams({ year: String(year) }); }}
        options={years.map((year) => ({ label: String(year), value: year }))} value={selectedYear} />

      <section className="historie-section historie-recap" aria-labelledby="historie-summary-title">
        <div className="historie-section-heading"><h2 id="historie-summary-title">Jahresrückblick</h2></div>
        <LoadingRegion className="historie-loading-region" pending={!result && !recapError}
          fallback={<Card><SkeletonBlock className="historie-recap__skeleton" /></Card>}>
        <Feedback message={recapError} onRetry={() => loadRecap(selectedYear)} />
        {result && <>
          {winner?.leaders.length > 0 && <Card padding="none" className="historie-winner">
            <span className="historie-winner__icon"><Trophy size={23} aria-hidden="true" /></span>
            <div className="historie-winner__copy"><span>{winner.leaders.length > 1 ? "Geteilter Jahressieg" : "Jahressieg"}</span>
              <div className="historie-winner__names">{winner.leaders.map(({ userId, name }) => <strong key={userId}>{name}</strong>)}</div>
            </div>
            <span className="historie-winner__points">{winner.leaders.length > 1 && "Je "}{winner.points} Punkte</span>
          </Card>}
          {result.state !== "published" && <Card variant="muted" className="historie-recap__notice">
            <LockKeyhole size={21} aria-hidden="true" /><div><h3>{result.state === "unpublished" ? "Jahr geschlossen" : "Spieljahr läuft"}</h3>
              <p>Die Jahresrangliste erscheint nach der Freigabe.</p></div>
          </Card>}
          {result.correctedAt && <p className="historie-recap__correction"><CircleCheck size={17} aria-hidden="true" />
            Korrigiert am {formatSwissDate(result.correctedAt)}
          </p>}
          <PersonalYearResult result={result.myResult} published={result.state === "published"} />
          {winner?.leaders.length > 0 && <Card as="section" padding="none" className="historie-recap__ranking">
            <h3 id="jahresrangliste">Jahresrangliste</h3>
            <p>Wähle einen Namen für den Punktebeleg.</p>
            <YearRanking leaderboard={result.leaderboard} currentUserId={user?._id} onPlayer={(row) => setPlayer({ year: selectedYear, row })} />
            <details><summary>Wie wird gewertet?</summary><p>Die Punkte aller gewerteten Abende zählen. Gleiche Punkte ergeben denselben Rang. Der nächste Rang entspricht der Position in der Liste.</p></details>
          </Card>}
          {result.awards?.length > 0 && <Card padding="none" className="historie-recap__awards"><details>
            <summary>Auszeichnungen des Spieljahrs</summary>
            <YearAwards awards={result.awards} year={selectedYear} showNames />
          </details></Card>}
        </>}
        </LoadingRegion>
      </section>

      {evenings.length > 0 && <section className="historie-section" aria-labelledby="historie-evenings-title">
        <div className="historie-section-heading"><h2 id="historie-evenings-title">Spielabende</h2><span>{evenings.length}</span></div>
        <div key={selectedYear} className="historie-evening-list motion-reveal">{evenings.map((evening) => <EveningCard key={evening._id}
          evening={evening} currentUserId={user?._id} actionLabel="Details" showPersonalWinBadge showResult
          to={`/abende/${evening._id}`} linkState={{ historyYear: selectedYear }} />)}</div>
      </section>}
    </> : <Card as="section" className="historie-empty-state" variant="muted">
      <span className="historie-empty-state__icon"><CalendarDays size={23} aria-hidden="true" /></span>
      <h2>Noch keine Historie</h2><p>Archivierte Spielabende erscheinen später hier.</p>
    </Card>)}
    {player && player.year === selectedYear && <YearLedgerDialog year={selectedYear} player={player.row} onClose={() => setPlayer(null)} />}
  </div>;
}
