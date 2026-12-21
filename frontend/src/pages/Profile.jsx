import LoadingRegion from "../components/ui/LoadingRegion";
import { useRouteLoading } from "../context/contentStage";
import Feedback from "../components/ui/Feedback";
import { saveMessage } from "../services/requestState";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import {
  Award,
  BarChart3,
  CalendarCheck2,
  CalendarDays,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  Gauge,
  LockKeyhole,
  Medal,
  Percent,
  Shield,
  Trophy,
  UserRoundCheck,
} from "lucide-react";
import { useAuth } from "../context/authState";
import { useTestMode } from "../context/testMode";
import API from "../services/api";
import ChartPlaceholder from "../components/charts/ChartPlaceholder";
import ChartWrapper from "../components/charts/ChartWrapper";
import lazyComponent from "../utils/lazyComponent";
import defaultAvatar from "../assets/images/avatar.jpg";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import SegmentedControl from "../components/ui/SegmentedControl";
import { SkeletonBlock } from "../components/ui/Skeleton";
import Switch from "../components/ui/Switch";
import Toast from "../components/ui/Toast";
import useToast from "../hooks/useToast";
import { YearAwards } from "../components/yearResults/YearResultViews";
import { formatSwissDate } from "../utils/swissDateTime";
import { YEAR_STATUSES, getYearStatus } from "../utils/yearLifecycle";
import "../styles/pages/Profile.css";

const ActivityHeatmap = lazyComponent(() => import("../components/charts/ActivityHeatmap"));
const BarYearComparison = lazyComponent(() => import("../components/charts/BarYearComparison"));
const LinePointsChart = lazyComponent(() => import("../components/charts/LinePointsChart"));
const MultiYearPointsChart = lazyComponent(() => import("../components/charts/MultiYearPointsChart"));
const MultiYearWinRateChart = lazyComponent(() => import("../components/charts/MultiYearWinRateChart"));
const PiePlacementChart = lazyComponent(() => import("../components/charts/PiePlacementChart"));

const YEAR_CHART_OPTIONS = [
  { value: "placements", label: "Plätze" },
  { value: "points", label: "Punkte" },
  { value: "activity", label: "Aktivität" },
];

const MULTI_CHART_OPTIONS = [
  { value: "points", label: "Punkte" },
  { value: "winRate", label: "Siege" },
  { value: "placements", label: "Plätze" },
  { value: "activity", label: "Aktivität" },
];

function MetricCard({ icon, label, value, wide = false }) {
  return (
    <Card
      className={`profile-metric${wide ? " profile-metric--wide" : ""}`}
      padding="sm"
    >
      <span className="profile-metric__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="profile-metric__label">{label}</span>
      <strong className="profile-metric__value">{value}</strong>
    </Card>
  );
}

function SectionHeading({ count, eyebrow, title }) {
  return (
    <div className="profile-section-heading">
      <div>
        {eyebrow && <span>{eyebrow}</span>}
        <h2>{title}</h2>
      </div>
      {count != null && <strong>{count}</strong>}
    </div>
  );
}

const formatProfileNumber = (value, maximumFractionDigits = 0) => {
  if (value == null || value === "") return "–";
  const number = Number(value);
  if (!Number.isFinite(number)) return "–";

  return new Intl.NumberFormat("de-CH", {
    maximumFractionDigits,
  }).format(number);
};

const formatProfilePercent = (value) => {
  const formattedValue = formatProfileNumber(value, 1);
  return formattedValue === "–" ? "–" : `${formattedValue}%`;
};

export default function Profile() {
  const { setTitle } = useOutletContext();
  const { user, setUser } = useAuth();
  const { testMode, setTestMode } = useTestMode();
  const [params, setParams] = useSearchParams();
  const statsView = params.get("view") === "auszeichnungen" ? "awards" : params.get("view") === "alle" ? "all" : "year";
  const viewAllYears = statsView === "all";
  const userId = user?._id;

  const [yearList, setYearList] = useState([]);
  const [publishedYears, setPublishedYears] = useState(new Set());
  const [selectedYear, setSelectedYear] = useState(null);
  const [yearStats, setYearStats] = useState(null);
  const [multiStats, setMultiStats] = useState(null);
  const [loadingYears, setLoadingYears] = useState(true);
  const [loadingYear, setLoadingYear] = useState(false);
  const [loadingMulti, setLoadingMulti] = useState(false);
  const [yearListError, setYearListError] = useState("");
  const [yearError, setYearError] = useState("");
  const [multiError, setMultiError] = useState("");
  const [awards, setAwards] = useState(null);
  const [awardError, setAwardError] = useState("");
  const [showMoreYearStats, setShowMoreYearStats] = useState(false);
  const [activeYearChart, setActiveYearChart] = useState("placements");
  const [activeMultiChart, setActiveMultiChart] = useState("points");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [toast, showToast, dismissToast] = useToast();
  useRouteLoading(statsView === "awards" ? !awards && !awardError : viewAllYears ? loadingYears || loadingMulti || (!multiStats && !multiError) : loadingYears || loadingYear);
  const avatarInputRef = useRef(null);
  const selectedYearRef = useRef(null);
  useEffect(() => { selectedYearRef.current = selectedYear; }, [selectedYear]);
  const startYearRequest = useDataRequest();
  const startYearsRequest = useDataRequest();
  const startMultiRequest = useDataRequest();
  const startAwardRequest = useDataRequest();

  const loadYearStats = useCallback(
    async (year, { signal, keepData = false } = {}) => {
      if (!year || !userId) return true;
      const request = startYearRequest(signal);
      if (!keepData) setLoadingYear(true);
      if (!keepData) setYearStats(null);

      try {
        const response = await API.get(`/stats/user/${userId}?year=${year}`, { signal: request.signal });
        if (!request.isCurrent()) return false;
        setYearError("");
        setYearStats(response.data);
      } catch (error) {
        if (!request.isCurrent()) return false;
        console.error("Fehler beim Laden der Jahresstatistik:", error);
        setYearError("Die Jahresstatistik konnte nicht geladen werden.");
        return false;
      } finally {
        if (request.isCurrent()) setLoadingYear(false);
        request.finish();
      }
      return true;
    },
    [userId, startYearRequest],
  );

  const loadAvailableYears = useCallback(async ({ signal, preserveSelection = false, loadStats = true } = {}) => {
    if (!userId) return true;
    const request = startYearsRequest(signal);
    if (!preserveSelection) setLoadingYears(true);

    try {
      const [response, recaps] = await Promise.all([
        API.get("/years", { signal: request.signal }),
        API.get("/years/recaps", { signal: request.signal }),
      ]);
      if (!request.isCurrent()) return false;
      const statisticalYears = response.data.filter(
        (item) => getYearStatus(item) !== YEAR_STATUSES.PLANNED,
      );
      const years = [...new Set([...statisticalYears.map((item) => item.year), ...recaps.data])].sort((a, b) => b - a);
      const activeYear = statisticalYears.find(
        (item) => getYearStatus(item) === YEAR_STATUSES.ACTIVE,
      );
      const initialYear = activeYear?.year || years[0] || null;

      setYearListError("");
      setYearList(years);
      const known = new Set(statisticalYears.map(({ year }) => year));
      setPublishedYears(new Set([
        ...statisticalYears.filter((item) => getYearStatus(item) === YEAR_STATUSES.CLOSED &&
          (!item.resultRevision || item.resultPublishedAt)).map(({ year }) => year),
        ...recaps.data.filter((year) => !known.has(year)),
      ]));
      const nextYear = preserveSelection && years.includes(selectedYearRef.current)
        ? selectedYearRef.current : initialYear;
      setSelectedYear(nextYear);
      if (!nextYear) {
        startYearRequest(signal).finish();
        setYearStats(null);
        setYearError("");
        setLoadingYear(false);
      }
      if (loadStats && nextYear) return await loadYearStats(nextYear, {
        signal: request.signal, keepData: preserveSelection && nextYear === selectedYearRef.current,
      });
      return { year: nextYear };
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Jahre:", error);
      setYearListError("Die Spieljahre konnten nicht geladen werden.");
      return false;
    } finally {
      if (request.isCurrent()) setLoadingYears(false);
      request.finish();
    }
  }, [loadYearStats, userId, startYearsRequest, startYearRequest]);

  const loadMultiYearStats = useCallback(async ({ signal, keepData = false } = {}) => {
    if (!userId) return true;
    const request = startMultiRequest(signal);
    if (!keepData) setLoadingMulti(true);

    try {
      const response = await API.get(`/stats/user/${userId}/all`, { signal: request.signal });
      if (!request.isCurrent()) return false;
      setMultiError("");
      setMultiStats(response.data);
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Gesamtstatistik:", error);
      setMultiError("Die Gesamtstatistik konnte nicht geladen werden.");
      return false;
    } finally {
      if (request.isCurrent()) setLoadingMulti(false);
      request.finish();
    }
    return true;
  }, [userId, startMultiRequest]);

  const loadAwards = useCallback(async ({ signal } = {}) => {
    const request = startAwardRequest(signal);
    setAwardError("");
    try {
      const { data } = await API.get("/years/awards", { signal: request.signal });
      if (!request.isCurrent()) return false;
      setAwards(data);
      return true;
    } catch {
      if (request.isCurrent()) setAwardError("Die Auszeichnungen konnten nicht geladen werden.");
      return false;
    } finally { request.finish(); }
  }, [startAwardRequest]);

  usePageRefresh(async (options) => {
    if (statsView === "awards") return loadAwards(options);
    const years = await loadAvailableYears({ ...options, preserveSelection: true, loadStats: false });
    if (years === false) return false;
    return viewAllYears ? loadMultiYearStats({ ...options, keepData: true })
      : loadYearStats(years.year, { ...options, keepData: years.year === selectedYear });
  }, { blocked: avatarUploading });

  useEffect(() => {
    setTitle("Profil");
    loadAvailableYears();
  }, [loadAvailableYears, setTitle]);
  useEffect(() => {
    if (statsView === "awards") loadAwards();
    if (statsView === "all") loadMultiYearStats({ keepData: true });
    if (statsView === "year" && selectedYearRef.current) loadYearStats(selectedYearRef.current, { keepData: true });
  }, [statsView, loadAwards, loadMultiYearStats, loadYearStats]);

  const selectedYearIndex = yearList.indexOf(selectedYear);
  const previousYear =
    selectedYearIndex >= 0 ? yearList[selectedYearIndex + 1] : null;
  const nextYear = selectedYearIndex > 0 ? yearList[selectedYearIndex - 1] : null;

  const podiums = (yearStats?.firstPlaces ?? 0) + (yearStats?.secondPlaces ?? 0) + (yearStats?.thirdPlaces ?? 0);
  const rankedEvenings = podiums + (yearStats?.otherPlaces ?? 0);
  const topThreeRate = rankedEvenings ? Math.round(100 * podiums / rankedEvenings) : null;
  const eveningResults = yearStats?.eveningResults ?? yearStats?.scoreTrend ?? [];

  const handleAvatarChange = async (event) => {
    const file = event.target.files[0];
    if (!file || avatarUploading) return;

    setAvatarUploading(true);
    showToast("Profilbild wird hochgeladen …", "info", 0);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await API.patch(`/users/${userId}/avatar`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      if (response.data.url) {
        setUser((currentUser) => ({
          ...currentUser,
          profileImageUrl: response.data.url,
        }));
        showToast(response.data.warning || "Profilbild aktualisiert", response.data.warning ? "warning" : "success");
      } else {
        showToast("Das aktualisierte Profilbild konnte nicht bestätigt werden. Bitte prüfe dein Profil.", "error", 0);
      }
    } catch (error) {
      const status = error?.response?.status;
      const apiMessage = error?.response?.data?.error;

      if (status === 413) showToast(apiMessage || "Bild ist zu gross", "error");
      else if (status === 415)
        showToast(apiMessage || "Bildformat wird nicht unterstützt", "error");
      else showToast(saveMessage(error, "Profilbild konnte nicht hochgeladen werden"), "error", error?.response ? undefined : 0);
    } finally {
      setAvatarUploading(false);
      event.target.value = "";
    }
  };

  const handleViewChange = (view) => {
    setParams(view === "awards" ? { view: "auszeichnungen" } : view === "all" ? { view: "alle" } : {});
  };

  const handleYearChange = (year) => {
    if (!year || year === selectedYear) return;
    setSelectedYear(year);
    setShowMoreYearStats(false);
    loadYearStats(year);
  };

  return (
    <div className="page-shell profile-page">
      {yearListError && yearList.length > 0 && <Feedback message={yearListError} onRetry={() => loadAvailableYears({ preserveSelection: true })} />}
      {statsView === "year" && yearError && yearStats && <Feedback message={yearError} onRetry={() => loadYearStats(selectedYear, { keepData: true })} />}
      {viewAllYears && multiError && multiStats && <Feedback message={multiError} onRetry={() => loadMultiYearStats({ keepData: true })} />}
      <Toast {...toast} onClose={dismissToast} />

      <div className="profile-header-grid">
        <Card as="section" className="profile-identity" padding="md">
          <div className="profile-avatar-section">
            <input
              type="file"
              ref={avatarInputRef}
              accept="image/*"
              hidden
              onChange={handleAvatarChange}
            />
            <button
              type="button"
              className="profile-avatar-button"
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Profilbild ändern"
              disabled={avatarUploading}
            >
              <img
                src={user?.profileImageUrl || defaultAvatar}
                alt=""
                className="profile-avatar-image"
              />
              <span className="profile-avatar-edit" aria-hidden="true">
                <Camera size={16} />
              </span>
            </button>
          </div>

          <div className="profile-identity__copy">
            <span className="profile-identity__eyebrow">Dein Profil</span>
            <h1>{user?.displayName || "Spieler"}</h1>
            <p>@{user?.username || "–"}</p>
            {user?.role === "admin" && (
              <span className="profile-role-badge">
                <Shield size={14} aria-hidden="true" />
                Admin
              </span>
            )}
          </div>
        </Card>

        {user?.role === "admin" && (
          <Card
            as="section"
            className="profile-mode-card"
            padding="md"
            variant={testMode ? "accent" : "muted"}
          >
            <span className="profile-mode-card__icon" aria-hidden="true">
              <FlaskConical size={20} />
            </span>
            <Switch
              checked={testMode}
              description="Testdaten getrennt von Live-Daten verwenden."
              label={testMode ? "Testmodus aktiv" : "Live-Modus aktiv"}
              onChange={setTestMode}
            />
          </Card>
        )}
      </div>

      <SegmentedControl
        ariaLabel="Statistikzeitraum auswählen"
        className="profile-view-control"
        onChange={handleViewChange}
        options={[
          { label: "Jahresstatistik", value: "year" },
          { label: "Alle Jahre", value: "all" },
          { label: "Auszeichnungen", value: "awards" },
        ]}
        value={statsView}
      />

      {statsView === "year" && (
        <section className="profile-view" aria-labelledby="profile-year-title">
          <div className="profile-year-heading">
            <SectionHeading
              eyebrow={yearStats?.isFinal === false ? "Spieljahr · Zwischenstand" : "Spieljahr"}
              title={selectedYear || "Statistik"}
            />

            {yearList.length > 0 && (
              <div className="profile-year-controls">
                <Button
                  aria-label="Vorheriges Jahr anzeigen"
                  disabled={!previousYear || loadingYear}
                  iconOnly
                  onClick={() => handleYearChange(previousYear)}
                  size="sm"
                  variant="secondary"
                >
                  <ChevronLeft size={19} />
                </Button>

                <select
                  aria-label="Spieljahr"
                  className="profile-year-select"
                  value={selectedYear || ""}
                  onChange={(event) => handleYearChange(Number(event.target.value))}
                  disabled={loadingYear}
                >
                  {yearList.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>

                <Button
                  aria-label="Nächstes Jahr anzeigen"
                  disabled={!nextYear || loadingYear}
                  iconOnly
                  onClick={() => handleYearChange(nextYear)}
                  size="sm"
                  variant="secondary"
                >
                  <ChevronRight size={19} />
                </Button>
              </div>
            )}
          </div>

          <LoadingRegion className="profile-loading-region" pending={loadingYears || loadingYear} fallback={<ProfileStatsSkeleton />}>
          {yearListError && !yearList.length ? (
            <Feedback message={yearListError} onRetry={loadAvailableYears} />
          ) : yearError && !yearStats ? (
            <Feedback
              message={yearError}
              onRetry={() => loadYearStats(selectedYear)}
            />
          ) : !yearStats ? (
            <Card className="profile-state" variant="muted">
              <CalendarDays size={22} aria-hidden="true" />
              <p>{publishedYears.has(selectedYear) ? "In diesem Spieljahr nicht gewertet."
                : selectedYear ? "Für dieses Spieljahr hast du noch keine Statistik." : "Noch keine Spieljahre vorhanden."}</p>
            </Card>
          ) : (
              <>
                <div className="profile-metric-grid profile-metric-grid--primary">
                  {yearStats.annualRank != null && <MetricCard icon={<Medal size={19} />} label="Jahresrang" value={formatProfileNumber(yearStats.annualRank)} />}
                  <MetricCard icon={<Trophy size={19} />} label="Jahrespunkte" value={formatProfileNumber(yearStats.totalPoints, 3)} />
                  <MetricCard icon={<CalendarCheck2 size={19} />} label="Teilnahmen" value={formatProfileNumber(yearStats.eveningsAttended)} />
                  {yearStats.annualRank == null && <MetricCard icon={<Percent size={19} />} label="Gewinnrate" value={formatProfilePercent(yearStats.winRate)} />}
                  <MetricCard icon={<Medal size={19} />} label="Ø Abendplatz" value={formatProfileNumber(yearStats.averagePlacement, 1)} />
                </div>
                {yearStats.annualRank != null && <Link className="year-result-link" to={`/historie?year=${selectedYear}`}>
                  Zur Jahresrangliste <ChevronRight size={17} aria-hidden="true" />
                </Link>}
                {yearStats.yearResultState === "unpublished" && <p className="profile-year-embargo">
                  <LockKeyhole size={17} aria-hidden="true" /> Jahresrang folgt nach der Freigabe.
                </p>}

                <Button
                  className="profile-more-button"
                  fullWidth
                  onClick={() => setShowMoreYearStats((expanded) => !expanded)}
                  trailingIcon={<ChevronDown className={showMoreYearStats ? "is-expanded" : ""} size={18} />}
                  variant="ghost"
                  aria-expanded={showMoreYearStats}
                >
                  {showMoreYearStats ? "Weniger Kennzahlen" : "Mehr Kennzahlen"}
                </Button>

                {showMoreYearStats && (
                  <div className="profile-metric-grid profile-metric-grid--secondary motion-reveal">
                    {yearStats.annualRank != null && <MetricCard icon={<Percent size={19} />} label="Gewinnrate" value={formatProfilePercent(yearStats.winRate)} />}
                    <MetricCard icon={<Gauge size={19} />} label="Ø Punkte" value={formatProfileNumber(yearStats.avgPoints, 1)} />
                    <MetricCard icon={<UserRoundCheck size={19} />} label="Teilnahmequote" value={formatProfilePercent(yearStats.attendanceRate)} />
                    <MetricCard icon={<Award size={19} />} label="Top 3" value={formatProfilePercent(topThreeRate)} />
                    <MetricCard icon={<Shield size={19} />} label="Spielleiter" value={`${formatProfileNumber(yearStats.spielleiterCount)}×`} />
                    <MetricCard icon={<BarChart3 size={19} />} label="Bester Abend" value={formatProfileNumber(yearStats.bestEveningPoints, 3)} />
                    <MetricCard icon={<BarChart3 size={19} />} label="Tiefster Abend" value={formatProfileNumber(yearStats.worstEveningPoints, 3)} />
                    <MetricCard icon={<Trophy size={19} />} label="Top-3-Schnitt" value={formatProfileNumber(yearStats.peakPerformance, 1)} />
                  </div>
                )}

                <section className="profile-section">
                  <SectionHeading eyebrow="Auswertung" title="Dein Jahr" />
                  <SegmentedControl
                    ariaLabel="Jahresdiagramm auswählen"
                    className="profile-chart-control profile-chart-control--scroll"
                    onChange={setActiveYearChart}
                    options={YEAR_CHART_OPTIONS}
                    value={activeYearChart}
                  />

                  {activeYearChart === "placements" && (
                    <ChartWrapper title="Platzierungen">
                      {rankedEvenings > 0 ? (
                        <PiePlacementChart data={yearStats} />
                      ) : (
                        <ChartPlaceholder text="Keine Platzierungen vorhanden" />
                      )}
                    </ChartWrapper>
                  )}

                  {activeYearChart === "points" && (
                    <ChartWrapper title="Punkteverlauf">
                      {yearStats.scoreTrend?.some(({ points }) => Number.isFinite(points)) ? (
                        <LinePointsChart data={yearStats.scoreTrend} />
                      ) : (
                        <ChartPlaceholder text="Noch keine Punkte vorhanden" />
                      )}
                    </ChartWrapper>
                  )}

                  {activeYearChart === "activity" && (
                    <ChartWrapper title={`Teilnahmen ${selectedYear}`}>
                      <ActivityHeatmap
                        years={[selectedYear]}
                        showYearLabel={false}
                        byYear={{
                          [selectedYear]: {
                            totalPossibleEvenings: yearStats.totalPossibleEvenings,
                            eveningsAttended: yearStats.eveningsAttended,
                          },
                        }}
                      />
                    </ChartWrapper>
                  )}
                </section>

                <section className="profile-section">
                  <SectionHeading count={eveningResults.length} eyebrow="Verlauf" title="Spielabende" />
                  {eveningResults.length ? (
                    <ul className="profile-evening-list">
                      {eveningResults.map((entry, index) => {
                        const { eveningId, place } = entry;
                        const Item = eveningId ? Link : "div";
                        const formattedDate = formatSwissDate(entry.date, {
                          weekday: "short",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        });
                        const action = eveningId ? {
                          to: `/abende/${eveningId}`,
                          "aria-label": `Spieleabend vom ${formattedDate} öffnen`,
                        } : {};

                        return (
                          <Card as="li" key={eveningId || index} padding="none">
                            <Item className="profile-evening-entry" {...action}>
                              <span className="profile-evening-date">
                                <CalendarDays size={18} aria-hidden="true" />
                                <strong>{formattedDate}</strong>
                              </span>
                              <span className="profile-evening-metrics">
                                <span><small>Punkte</small><strong>{formatProfileNumber(entry.points, 3)}</strong></span>
                                <span><small>Platz</small><strong>{formatProfileNumber(place)}</strong></span>
                              </span>
                              {eveningId && <span className="profile-evening-action" aria-hidden="true">
                                <span>Details</span><ChevronRight size={18} />
                              </span>}
                            </Item>
                          </Card>
                        );
                      })}
                    </ul>
                  ) : (
                    <Card className="profile-state" variant="muted">
                      <CalendarDays size={22} aria-hidden="true" />
                      <p>Für dieses Spieljahr sind keine einzelnen Abendresultate verfügbar.</p>
                    </Card>
                  )}
                </section>
              </>
          )}
          </LoadingRegion>
        </section>
      )}

      {viewAllYears && (
        <section className="profile-view">
          <SectionHeading eyebrow="Gesamtstatistik" title="Alle Jahre" />
          <LoadingRegion className="profile-loading-region" pending={loadingMulti || (!multiStats && !multiError)} fallback={<ProfileStatsSkeleton />}>
          {multiError && !multiStats ? (
            <Feedback message={multiError} onRetry={loadMultiYearStats} />
          ) : !multiStats?.years.length ? (
            <Card className="profile-state" variant="muted">
              <BarChart3 size={22} aria-hidden="true" />
              <p>Du hast noch keine Statistik über deine Spieljahre.</p>
            </Card>
          ) : (
              <>
                <div className="profile-metric-grid profile-metric-grid--global">
                  <MetricCard icon={<Trophy size={19} />} label="Punkte" value={formatProfileNumber(multiStats.global.totalPoints, 3)} />
                  <MetricCard icon={<Gauge size={19} />} label="Ø Punkte" value={formatProfileNumber(multiStats.global.avgPoints, 1)} />
                  <MetricCard icon={<UserRoundCheck size={19} />} label="Teilnahmequote" value={formatProfilePercent(multiStats.global.attendanceRate)} />
                  <MetricCard icon={<Percent size={19} />} label="Gewinnrate" value={formatProfilePercent(multiStats.global.winRate)} />
                  <MetricCard icon={<Medal size={19} />} label="Ø Abendplatz" value={formatProfileNumber(multiStats.global.avgPlacement, 1)} wide />
                </div>

                <section className="profile-section">
                  <SectionHeading eyebrow="Entwicklung" title="Jahresvergleich" />
                  <SegmentedControl
                    ariaLabel="Gesamtdiagramm auswählen"
                    className="profile-chart-control profile-chart-control--scroll"
                    onChange={setActiveMultiChart}
                    options={MULTI_CHART_OPTIONS}
                    value={activeMultiChart}
                  />

                  {activeMultiChart === "points" && (
                    <ChartWrapper title="Punkte pro Jahr"><MultiYearPointsChart years={multiStats.years} byYear={multiStats.byYear} /></ChartWrapper>
                  )}
                  {activeMultiChart === "winRate" && (
                    <ChartWrapper title="Gewinnrate pro Jahr"><MultiYearWinRateChart years={multiStats.years} byYear={multiStats.byYear} /></ChartWrapper>
                  )}
                  {activeMultiChart === "placements" && (
                    <ChartWrapper title="Platzierungen pro Jahr"><BarYearComparison years={multiStats.years} byYear={multiStats.byYear} /></ChartWrapper>
                  )}
                  {activeMultiChart === "activity" && (
                    <ChartWrapper title="Teilnahmen pro Jahr"><ActivityHeatmap years={multiStats.years} byYear={multiStats.byYear} /></ChartWrapper>
                  )}
                </section>

                <section className="profile-section">
                  <SectionHeading count={multiStats.years.length} eyebrow="Übersicht" title="Jahr für Jahr" />
                  <div className="profile-year-grid">
                    {multiStats.years.map((year) => {
                      const stats = multiStats.byYear[year];
                      return (
                        <Card as="article" className="profile-year-card" key={year} padding="md">
                          <h3>{year}</h3>
                          <dl>
                            <div><dt>Punkte</dt><dd>{formatProfileNumber(stats.totalPoints, 3)}</dd></div>
                            <div><dt>Teilnahmen</dt><dd>{formatProfileNumber(stats.eveningsAttended)}
                              {stats.totalPossibleEvenings > 0 && stats.totalPossibleEvenings >= stats.eveningsAttended && `/${stats.totalPossibleEvenings}`}</dd></div>
                            <div><dt>Gewinnrate</dt><dd>{formatProfilePercent(stats.winRate)}</dd></div>
                            {stats.annualRank != null && <div><dt>Jahresrang</dt><dd>{stats.annualRank}</dd></div>}
                          </dl>
                        </Card>
                      );
                    })}
                  </div>
                </section>
              </>
          )}
          </LoadingRegion>
        </section>
      )}
      {statsView === "awards" && <section className="profile-view profile-awards" aria-label="Auszeichnungen">
        <LoadingRegion className="profile-loading-region" pending={!awards && !awardError} fallback={<ProfileStatsSkeleton />}>
        <Feedback message={awardError} onRetry={loadAwards} />
        {awards?.length === 0 && <Card className="profile-state" variant="muted">
          <Award size={22} aria-hidden="true" /><p>Hier erscheinen deine Auszeichnungen aus freigegebenen Spieljahren.</p>
        </Card>}
        {awards?.map(({ year, awards: entries }) => <Card as="section" key={year}>
          <SectionHeading title={`Spieljahr ${year}`} />
          <YearAwards awards={entries} year={year} fromProfile />
        </Card>)}
        </LoadingRegion>
      </section>}
    </div>
  );
}

function ProfileStatsSkeleton() {
  return (
    <div className="profile-skeleton" aria-label="Profilstatistik wird geladen">
      <div className="profile-skeleton__metrics">
        {Array.from({ length: 4 }).map((_, index) => (
          <SkeletonBlock key={index} />
        ))}
      </div>
      <SkeletonBlock className="profile-skeleton__chart" />
    </div>
  );
}
