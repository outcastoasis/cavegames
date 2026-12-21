import { useRouteLoading } from "../context/contentStage";
import Feedback from "../components/ui/Feedback";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import {
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CirclePlay,
  Clock3,
  Plus,
  Trash2,
} from "lucide-react";
import YearCloseDialog from "../components/forms/YearCloseDialog";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { SkeletonBlock } from "../components/ui/Skeleton";
import StatusBadge from "../components/ui/StatusBadge";
import Toast from "../components/ui/Toast";
import useToast from "../hooks/useToast";
import { useAuth } from "../context/authState";
import { useTestMode } from "../context/testMode";
import API from "../services/api";
import { formatSwissDate } from "../utils/swissDateTime";
import {
  YEAR_STATUSES,
  getYearStatus,
  getYearStatusMeta,
} from "../utils/yearLifecycle";
import "../styles/pages/AdminYears.css";

const emptyStatusCounts = {
  offen: 0,
  fixiert: 0,
  abgeschlossen: 0,
  gesperrt: 0,
};

export default function AdminYears() {
  const { user } = useAuth();
  const { testMode } = useTestMode();
  const navigate = useNavigate();
  const location = useLocation();
  const { setTitle } = useOutletContext();
  const [years, setYears] = useState([]);
  const [newYear, setNewYear] = useState("");
  const [loading, setLoading] = useState(true);
  useRouteLoading(loading);
  const [loadError, setLoadError] = useState("");
  const [creating, setCreating] = useState(false);
  const [closeState, setCloseState] = useState(null);
  const [closeError, setCloseError] = useState("");
  const [closing, setClosing] = useState(false);
  const [activateTarget, setActivateTargetState] = useState(null);
  const [activateTargetError, setActivateTargetError] = useState("");
  const setActivateTarget = (value) => { setActivateTargetError(""); setActivateTargetState(value); };
  const [activating, setActivating] = useState(false);
  const [deleteTarget, setDeleteTargetState] = useState(null);
  const [deleteTargetError, setDeleteTargetError] = useState("");
  const setDeleteTarget = (value) => { setDeleteTargetError(""); setDeleteTargetState(value); };
  const [deleting, setDeleting] = useState(false);
  const [toastMessage, setToastMessage, dismissToast] = useToast(location.state?.toast);
  useEffect(() => {
    if (location.state?.toast) navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  const startRequest = useDataRequest();
  const fetchYears = useCallback(async ({ showLoader = false, signal } = {}) => {
    const request = startRequest(signal);
    if (showLoader) setLoading(true);

    try {
      const response = await API.get("/years", { signal: request.signal });
      if (!request.isCurrent()) return false;
      setYears(response.data);
      setLoadError("");
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Jahre:", error);
      setLoadError(
        error.response?.data?.error || "Jahre konnten nicht geladen werden.",
      );
      return false;
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
    return true;
  }, [startRequest]);
  usePageRefresh(fetchYears, { blocked: creating || closing || activating || deleting });

  useEffect(() => {
    setTitle("Jahresverwaltung");
    fetchYears();
  }, [fetchYears, setTitle]);

  if (!user || user.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  const hasActiveYear = years.some(
    (year) => getYearStatus(year) === YEAR_STATUSES.ACTIVE,
  );
  const displayedYears = [...years].sort((first, second) => {
    const priority = {
      [YEAR_STATUSES.ACTIVE]: 0,
      [YEAR_STATUSES.PLANNED]: 1,
      [YEAR_STATUSES.CLOSED]: 2,
    };
    const statusDifference =
      priority[getYearStatus(first)] - priority[getYearStatus(second)];
    return statusDifference || second.year - first.year;
  });

  const handleCreateYear = async (event) => {
    event.preventDefault();
    const parsedYear = Number(newYear);
    if (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2200) {
      setToastMessage("Bitte ein gültiges Jahr eingeben.", "warning");
      return;
    }

    setCreating(true);
    try {
      await API.post("/years", { year: parsedYear });
      setNewYear("");
      await fetchYears();
      setToastMessage(`Jahr ${parsedYear} als geplant angelegt`);
    } catch (error) {
      setToastMessage(
        error.response?.data?.error || "Jahr konnte nicht erstellt werden.", "error", 0,
      );
    } finally {
      setCreating(false);
    }
  };

  const handleActivateYear = async () => {
    if (!activateTarget || activating) return;

    setActivateTargetError("");
    setActivating(true);
    try {
      const response = await API.post(`/years/${activateTarget.year}/activate`);
      setActivateTarget(null);
      await fetchYears();
      setToastMessage(response.data.message || "Jahr aktiviert");
    } catch (error) {
      setActivateTargetError(error.response?.data?.error || "Jahr konnte nicht aktiviert werden.");
    } finally {
      setActivating(false);
    }
  };

  const handleOpenClosePreview = async (year) => {
    setCloseError("");
    setCloseState({ year, loading: true, preview: null });
    try {
      const response = await API.get(`/years/${year}/close-preview`);
      setCloseState({ year, loading: false, preview: response.data.preview });
    } catch (error) {
      setCloseState(null);
      setToastMessage(
        error.response?.data?.error ||
          "Abschlussprüfung konnte nicht geladen werden.", "error", 0,
      );
    }
  };

  const handleCloseYear = async () => {
    if (!closeState?.preview?.canClose || closing) return;

    setCloseError("");
    setClosing(true);
    try {
      const response = await API.post(`/years/${closeState.year}/close`);
      setCloseState(null);
      await fetchYears();
      setToastMessage(response.data.message || "Jahr abgeschlossen");
    } catch (error) {
      if (error.response?.data?.preview) {
        setCloseState((current) => ({
          ...current,
          loading: false,
          preview: error.response.data.preview,
        }));
      }
      setCloseError(error.response?.data?.error || "Jahr konnte nicht abgeschlossen werden.");
    } finally {
      setClosing(false);
    }
  };

  const handleDeleteYear = async () => {
    if (!deleteTarget || deleting) return;

    setDeleteTargetError("");
    setDeleting(true);
    try {
      const response = await API.delete(`/years/${deleteTarget.year}`);
      setYears((current) =>
        current.filter((year) => year._id !== deleteTarget._id),
      );
      setDeleteTarget(null);
      setToastMessage(response.data.message || "Jahr gelöscht");
    } catch (error) {
      setDeleteTargetError(error.response?.data?.error || "Jahr konnte nicht gelöscht werden.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page-shell admin-years-page">
      <Toast {...toastMessage} onClose={dismissToast} />

      <div className="admin-years-toolbar">
        <div className="admin-years-count">
          <CalendarDays size={19} aria-hidden="true" />
          <span>
            {years.length} {years.length === 1 ? "Jahr" : "Jahre"}
          </span>
        </div>
        <StatusBadge
          label={testMode ? "Testdaten" : "Live-Daten"}
          tone={testMode ? "warning" : "neutral"}
        />
      </div>

      <Card as="section" className="admin-years-create" padding="md">
        <form onSubmit={handleCreateYear}>
          <label>
            <span>Neues Spieljahr</span>
            <input
              disabled={creating}
              inputMode="numeric"
              max="2200"
              min="1900"
              onChange={(event) => setNewYear(event.target.value)}
              placeholder="z. B. 2027"
              required
              type="number"
              value={newYear}
            />
          </label>
          <Button
            disabled={!newYear}
            busy={creating}
            leadingIcon={<Plus size={18} />}
            type="submit"
          >
            Jahr planen
          </Button>
        </form>
      </Card>

      {!loading &&
        years.length > 0 &&
        !hasActiveYear && (
          <Card className="admin-years-current-notice" padding="sm" variant="muted">
            <CirclePlay size={20} aria-hidden="true" />
            <div>
              <strong>Kein aktives Spieljahr</strong>
              <span>Aktiviere ein geplantes Jahr für Spiele und Punkte.</span>
            </div>
          </Card>
        )}

      {loadError && years.length > 0 && <Feedback message={loadError} onRetry={() => fetchYears()} />}
      {loading ? (
        <YearListSkeleton />
      ) : loadError && !years.length ? (
        <Feedback message={loadError} onRetry={() => fetchYears()} />
      ) : years.length === 0 ? (
        <Card className="admin-years-state" variant="muted">
          <CalendarDays size={23} aria-hidden="true" />
          <h2>Noch kein Spieljahr</h2>
          <p>Lege das erste Jahr für diesen Datenbereich an.</p>
        </Card>
      ) : (
        <div className="admin-years-list">
          {displayedYears.map((year) => (
            <YearCard
              activationBlocked={hasActiveYear}
              key={year._id}
              onActivate={() => setActivateTarget(year)}
              onClose={() => handleOpenClosePreview(year.year)}
              onDelete={() => setDeleteTarget(year)}
              to={`/admin/years/${year.year}`}
              year={year}
            />
          ))}
        </div>
      )}

      <YearCloseDialog
        error={closeError}
        busy={closing}
        loading={Boolean(closeState?.loading)}
        onClose={() => setCloseState(null)}
        onConfirm={handleCloseYear}
        open={Boolean(closeState)}
        preview={closeState?.preview}
        year={closeState?.year}
      />

      <ConfirmDialog
        busy={activating}
        error={activateTargetError}
        confirmLabel="Jahr aktivieren"
        icon={<CirclePlay size={24} />}
        onCancel={() => setActivateTarget(null)}
        onConfirm={handleActivateYear}
        open={Boolean(activateTarget)}
        title={`Jahr ${activateTarget?.year || ""} aktivieren?`}
      >
        <p>Dieses Jahr wird zum aktuellen Spieljahr.</p>
        <p>Danach können Spiele, Punkte und Abschlüsse erfasst werden.</p>
      </ConfirmDialog>

      <ConfirmDialog
        busy={deleting}
        error={deleteTargetError}
        confirmLabel="Jahr löschen"
        danger
        icon={<Trash2 size={24} />}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteYear}
        open={Boolean(deleteTarget)}
        title={`Jahr ${deleteTarget?.year || ""} löschen?`}
      >
        <p>
          Das Jahr und {deleteTarget?.eveningsTotal || 0} zugehörige
          {deleteTarget?.eveningsTotal === 1 ? "r Abend" : " Abende"} werden
          dauerhaft gelöscht.
        </p>
        <p>Umfragen, Statistiken und Gruppenfotos dieser Abende sind enthalten.</p>
        {getYearStatus(deleteTarget) === YEAR_STATUSES.ACTIVE && (
          <p>Danach ist kein Spieljahr aktiv, bis ein geplantes Jahr aktiviert wird.</p>
        )}
      </ConfirmDialog>
    </div>
  );
}

function YearCard({
  activationBlocked,
  onActivate,
  onClose,
  onDelete,
  to,
  year,
}) {
  const counts = { ...emptyStatusCounts, ...year.statusCounts };
  const activeCount = counts.offen + counts.fixiert;
  const completedCount = counts.abgeschlossen + counts.gesperrt;
  const yearStatus = getYearStatus(year);
  const yearStatusMeta = getYearStatusMeta(year);

  return (
    <Card
      as="article"
      className={`admin-year-card admin-year-card--${yearStatus}`}
      padding="md"
    >
      <Link to={to}
        aria-label={`Details zum Spieljahr ${year.year} öffnen`}
        className="admin-year-card__open"
      />

      <div className="admin-year-card__header">
        <div className="admin-year-card__title">
          <span>Spieljahr</span>
          <h2>{year.year}</h2>
        </div>
        <div className="admin-year-card__header-end">
          <StatusBadge
            label={yearStatusMeta.label}
            tone={yearStatusMeta.tone}
          />
          <span className="admin-year-card__open-indicator" aria-hidden="true">
            Details <ChevronRight size={19} />
          </span>
        </div>
      </div>

      <div className="admin-year-card__facts">
        <YearFact
          icon={<CalendarDays size={17} />}
          value={`${year.eveningsTotal || 0} Abende`}
        />
        <YearFact
          icon={<CheckCircle2 size={17} />}
          value={`${completedCount} abgeschlossen`}
        />
        <YearFact
          icon={<Clock3 size={17} />}
          value={`${activeCount} ausstehend`}
        />
      </div>

      {year.closedAt && (
        <p className="admin-year-card__closed-at">
          <CalendarCheck2 size={16} aria-hidden="true" />
          {formatSwissDate(year.closedAt)}
        </p>
      )}

      <div
        className={`admin-year-card__actions${
          yearStatus === YEAR_STATUSES.CLOSED
            ? " admin-year-card__actions--closed"
            : ""
        }`}
      >
        {yearStatus === YEAR_STATUSES.PLANNED && (
          <Button
            disabled={activationBlocked}
            leadingIcon={<CirclePlay size={18} />}
            onClick={onActivate}
            size="sm"
            title={
              activationBlocked
                ? "Das aktive Jahr muss zuerst abgeschlossen werden"
                : "Als aktuelles Spieljahr festlegen"
            }
          >
            Aktivieren
          </Button>
        )}
        {yearStatus === YEAR_STATUSES.ACTIVE && (
          <Button
            leadingIcon={<CalendarCheck2 size={18} />}
            onClick={onClose}
            size="sm"
          >
            Abschluss prüfen
          </Button>
        )}
        <Button
          aria-label={`Jahr ${year.year} löschen`}
          iconOnly
          onClick={onDelete}
          size="sm"
          title="Jahr löschen"
          variant="danger-ghost"
        >
          <Trash2 size={18} />
        </Button>
      </div>
    </Card>
  );
}

function YearFact({ icon, value }) {
  return (
    <span>
      <span aria-hidden="true">{icon}</span>
      {value}
    </span>
  );
}

function YearListSkeleton() {
  return (
    <div className="admin-years-list" aria-label="Jahre werden geladen">
      {Array.from({ length: 3 }).map((_, index) => (
        <Card className="admin-year-skeleton" key={index} padding="md">
          <SkeletonBlock className="admin-year-skeleton__title" />
          <SkeletonBlock className="admin-year-skeleton__badge" />
          <SkeletonBlock className="admin-year-skeleton__facts" />
          <SkeletonBlock className="admin-year-skeleton__actions" />
        </Card>
      ))}
    </div>
  );
}
