import { useRouteLoading } from "../context/contentStage";
import Feedback from "../components/ui/Feedback";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useState } from "react";
import {
  Navigate,
  useNavigate,
  useOutletContext,
  useParams,
} from "react-router-dom";
import {
  ArrowLeft,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  CirclePlay,
  Gamepad2,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import YearCloseDialog from "../components/forms/YearCloseDialog";
import YearEveningModal from "../components/forms/YearEveningModal";
import EveningCard from "../components/evenings/EveningCard";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import PageLoader from "../components/ui/PageLoader";
import StatusBadge from "../components/ui/StatusBadge";
import Toast from "../components/ui/Toast";
import useToast from "../hooks/useToast";
import PublishRecapDialog from "../components/yearResults/PublishRecapDialog";
import YearCorrectionDialog from "../components/yearResults/YearCorrectionDialog";
import YearCorrectionLog from "../components/yearResults/YearCorrectionLog";
import { useAuth } from "../context/authState";
import API from "../services/api";
import { formatSwissDate } from "../utils/swissDateTime";
import {
  YEAR_STATUSES,
  getYearStatus,
  getYearStatusMeta,
} from "../utils/yearLifecycle";
import "../styles/pages/YearDetail.css";

const statusTone = {
  offen: "warning",
  fixiert: "success",
  abgeschlossen: "primary",
  gesperrt: "neutral",
};

export default function YearDetail() {
  const { user } = useAuth();
  const { year } = useParams();
  const navigate = useNavigate();
  const { setTitle } = useOutletContext();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  useRouteLoading(loading);
  const [loadError, setLoadError] = useState("");
  const [editEvening, setEditEvening] = useState(null);
  const [fixEvening, setFixEvening] = useState(null);
  const [users, setUsers] = useState([]);
  const [years, setYears] = useState([]);
  const [closeState, setCloseState] = useState(null);
  const [closeError, setCloseError] = useState("");
  const [closing, setClosing] = useState(false);
  const [confirmAction, setConfirmActionState] = useState(null);
  const [dialogError, setDialogError] = useState("");
  const setConfirmAction = (value) => { setDialogError(""); setConfirmActionState(value); };
  const [actionBusy, setActionBusy] = useState(false);
  const [toastMessage, setToastMessage, dismissToast] = useToast();
  const [correctEvening, setCorrectEvening] = useState(null);
  const [publishOpen, setPublishOpen] = useState(false);

  const startRequest = useDataRequest();
  const fetchYearData = useCallback(async ({ showLoader = false, signal } = {}) => {
    const request = startRequest(signal);
    if (showLoader) setLoading(true);

    try {
      const response = await API.get(`/years/${year}`, { signal: request.signal });
      if (!request.isCurrent()) return false;
      setData(response.data);
      setLoadError("");
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Jahresdaten:", error);
      setLoadError(
        error.response?.data?.error || "Jahresdaten konnten nicht geladen werden.",
      );
      return false;
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
    return true;
  }, [startRequest, year]);
  usePageRefresh(fetchYearData, { blocked: actionBusy || closing });

  useEffect(() => {
    setTitle(`Jahr ${year}`);
    fetchYearData();
  }, [fetchYearData, setTitle, year]);

  if (!user || user.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  const fetchAdminOptions = async () => {
    if (users.length && years.length) return true;

    try {
      const [usersResponse, yearsResponse] = await Promise.all([
        API.get("/users"),
        API.get("/years"),
      ]);
      setUsers(usersResponse.data.filter((item) => item.active !== false));
      setYears(yearsResponse.data);
      return true;
    } catch (error) {
      setToastMessage(
        error.response?.data?.error ||
          "Daten für die Bearbeitung konnten nicht geladen werden.", "error", 0,
      );
      return false;
    }
  };

  const openEditEvening = async (evening) => {
    if (await fetchAdminOptions()) setEditEvening(evening);
  };

  const handleOpenClosePreview = async () => {
    setCloseError("");
    setCloseState({ loading: true, preview: null });
    try {
      const response = await API.get(`/years/${year}/close-preview`);
      setCloseState({ loading: false, preview: response.data.preview });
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
      const response = await API.post(`/years/${year}/close`);
      setCloseState(null);
      await fetchYearData();
      setToastMessage(response.data.message || "Jahr abgeschlossen");
    } catch (error) {
      if (error.response?.data?.preview) {
        setCloseState({
          loading: false,
          preview: error.response.data.preview,
        });
      }
      setCloseError(error.response?.data?.error || "Jahr konnte nicht abgeschlossen werden.");
    } finally {
      setClosing(false);
    }
  };

  const handleActivateYear = async () => {
    if (actionBusy) return;

    if (data?.activeYear && Number(data.activeYear) !== Number(year)) {
      setToastMessage(
        `Jahr ${data.activeYear} ist bereits aktiv und muss zuerst abgeschlossen werden.`,
      );
      return;
    }

    setActionBusy(true);
    try {
      const response = await API.post(`/years/${year}/activate`);
      await fetchYearData();
      setToastMessage(response.data.message || "Jahr aktiviert");
    } catch (error) {
      setToastMessage(
        error.response?.data?.error || "Jahr konnte nicht aktiviert werden.", "error", 0,
      );
      await fetchYearData();
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmedAction = async () => {
    if (!confirmAction || actionBusy) return;
    const { type, evening } = confirmAction;

    setDialogError("");
    setActionBusy(true);
    try {
      if (type === "delete-year") {
        const response = await API.delete(`/years/${year}`);
        setConfirmAction(null);
        navigate("/admin/years", { replace: true, state: { toast: { message: response.data.message || "Jahr gelöscht", tone: "success" } } });
        return;
      }

      if (type === "delete-evening") {
        await API.delete(`/evenings/${evening._id}`);
        setToastMessage("Abend gelöscht");
      } else {
        await API.patch(`/evenings/${evening._id}/status`, { status: "offen" });
        setToastMessage("Terminfixierung zurückgesetzt");
      }

      setConfirmAction(null);
      await fetchYearData();
    } catch (error) {
      setDialogError(error.response?.data?.error || "Aktion konnte nicht ausgeführt werden.");
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="page-shell page-shell--compact year-detail-page">
        <PageLoader
          compact
          message="Abende und Status werden vorbereitet."
          title="Spieljahr wird geladen"
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page-shell page-shell--compact year-detail-page">
        <Feedback message={loadError || "Keine Jahresdaten gefunden."} onRetry={() => fetchYearData()} />
      </div>
    );
  }

  const { year: yearData, evenings } = data;
  const yearStatus = getYearStatus(yearData);
  const yearStatusMeta = getYearStatusMeta(yearData);
  const canPublish = yearData.resultRevision && !yearData.resultPublishedAt &&
    yearData.resultRevealedRevision === yearData.resultRevision;
  const blockingActiveYear =
    data.activeYear && Number(data.activeYear) !== Number(yearData.year)
      ? data.activeYear
      : null;
  const summary = getYearSummary(evenings);
  const confirmation = getConfirmationContent(
    confirmAction,
    year,
    evenings.length,
    yearStatus,
  );

  return (
    <div className="page-shell page-shell--compact year-detail-page">
      <Feedback message={loadError} onRetry={() => fetchYearData()} />
      <Toast {...toastMessage} onClose={dismissToast} />

      <Button
        className="year-detail-back"
        leadingIcon={<ArrowLeft size={18} />}
        onClick={() => navigate("/admin/years")}
        size="sm"
        variant="ghost"
      >
        Zurück
      </Button>

      <Card
        as="section"
        className={`year-detail-summary year-detail-summary--${yearStatus}`}
        padding="md"
      >
        <div className="year-detail-summary__header">
          <div>
            <span>Spieljahr</span>
            <h1>{yearData.year}</h1>
          </div>
          <div className="year-detail-summary__badges">
            <StatusBadge
              label={yearStatusMeta.label}
              tone={yearStatusMeta.tone}
            />
            {yearData.resultRevision && <StatusBadge label={yearData.resultPublishedAt ? "Freigegeben" : "Unveröffentlicht"}
              tone={yearData.resultPublishedAt ? "success" : "warning"} />}
            {yearData.isTestData && (
              <StatusBadge label="Test" tone="warning" />
            )}
          </div>
        </div>

        {yearStatus === YEAR_STATUSES.ACTIVE && yearData.activatedAt && (
          <p className="year-detail-summary__lifecycle-date">
            <CirclePlay size={16} aria-hidden="true" />
            Aktiv seit {formatSwissDate(yearData.activatedAt)}
          </p>
        )}

        {yearStatus === YEAR_STATUSES.CLOSED && yearData.closedAt && (
          <p className="year-detail-summary__closed-at">
            <CalendarCheck2 size={16} aria-hidden="true" />
            Abgeschlossen am {formatSwissDate(yearData.closedAt)}
          </p>
        )}

        <div className="year-detail-metrics">
          <Metric icon={<CalendarDays size={19} />} label="Abende" value={evenings.length} />
          <Metric icon={<Users size={19} />} label="Teilnahmen" value={summary.participants} />
          <Metric icon={<Gamepad2 size={19} />} label="Spiele" value={summary.games} />
          <Metric icon={<Trophy size={19} />} label="Punkte" value={summary.points} />
        </div>

        {evenings.length > 0 && (
          <div className="year-detail-statuses" aria-label="Status der Abende">
            {Object.entries(summary.statusCounts)
              .filter(([, count]) => count > 0)
              .map(([status, count]) => (
                <StatusBadge
                  key={status}
                  label={`${count} ${getStatusLabel(status)}`}
                  showDot={false}
                  tone={statusTone[status]}
                />
              ))}
          </div>
        )}

        <div className="year-detail-summary__actions">
          {yearStatus === YEAR_STATUSES.PLANNED && (
            <div className="year-detail-summary__activation">
              <Button
                aria-describedby={
                  blockingActiveYear ? "year-activation-blocked" : undefined
                }
                disabled={Boolean(blockingActiveYear)}
                busy={actionBusy}
                leadingIcon={<CirclePlay size={18} />}
                onClick={handleActivateYear}
                size="sm"
              >
                Jahr aktivieren
              </Button>
              {blockingActiveYear && (
                <span id="year-activation-blocked">
                  Jahr {blockingActiveYear} ist bereits aktiv.
                </span>
              )}
            </div>
          )}
          {yearStatus === YEAR_STATUSES.ACTIVE && (
            <Button
              leadingIcon={<CalendarCheck2 size={18} />}
              onClick={handleOpenClosePreview}
              size="sm"
            >
              Abschluss prüfen
            </Button>
          )}
          {yearStatus === YEAR_STATUSES.CLOSED && yearData.resultRevision && <>
            {canPublish && <Button size="sm" leadingIcon={<Send size={18} />} onClick={() => setPublishOpen(true)}>
              Endstand freigeben
            </Button>}
            <Button size="sm" variant={canPublish || yearData.resultPublishedAt ? "secondary" : "primary"}
              leadingIcon={<CirclePlay size={18} />} onClick={() => navigate(`/admin/years/${year}/verkuendung`)}>
              {canPublish || yearData.resultPublishedAt ? "Verkündung wiederholen" : "Rangverkündung starten"}
            </Button>
          </>}
          <Button
            leadingIcon={<Trash2 size={18} />}
            onClick={() => setConfirmAction({ type: "delete-year" })}
            size="sm"
            variant="danger-ghost"
          >
            Jahr löschen
          </Button>
        </div>
      </Card>

      <section className="year-detail-section" aria-labelledby="year-evenings-title">
        <div className="year-detail-section__heading">
          <h2 id="year-evenings-title">Spieleabende</h2>
          <span>{evenings.length}</span>
        </div>

        {evenings.length === 0 ? (
          <Card className="year-detail-empty" padding="md" variant="muted">
            <CalendarDays size={22} aria-hidden="true" />
            <p>In diesem Jahr sind noch keine Abende vorhanden.</p>
          </Card>
        ) : (
          <div className="year-detail-list">
            {evenings.map((evening) => (
              <EveningCard
                actionLabel="Details"
                evening={evening}
                footer={
                  yearStatus !== YEAR_STATUSES.CLOSED ? (
                    <EveningAdminActions
                      evening={evening}
                      onDelete={() =>
                        setConfirmAction({ type: "delete-evening", evening })
                      }
                      onEdit={() => openEditEvening(evening)}
                      onFix={() => setFixEvening(evening)}
                      onReset={() =>
                        setConfirmAction({ type: "reset-evening", evening })
                      }
                    />
                  ) : evening.status === "gesperrt" && evening.games?.some((game) => game.scores?.length) ? (
                    <Button size="sm" variant="secondary" leadingIcon={<Pencil size={17} />} onClick={() => setCorrectEvening(evening)}>
                      Abendresultat korrigieren
                    </Button>
                  ) : null
                }
                key={evening._id}
                to={`/abende/${evening._id}`}
              />
            ))}
          </div>
        )}
      </section>

      {yearData.resultCorrectedAt && <YearCorrectionLog key={yearData.resultRevision} year={year} evenings={evenings} />}

      {publishOpen && <PublishRecapDialog year={year} revision={yearData.resultRevision}
        onCancel={() => setPublishOpen(false)} onReload={() => { setPublishOpen(false); fetchYearData(); }}
        onPublished={() => { setPublishOpen(false); setToastMessage("Der Jahresrückblick ist freigegeben."); fetchYearData(); }} />}

      {correctEvening && <YearCorrectionDialog evening={correctEvening} revision={yearData.resultRevision || 0}
        onClose={() => setCorrectEvening(null)} onReload={() => { setCorrectEvening(null); fetchYearData(); }}
        onSaved={() => { setCorrectEvening(null); setToastMessage("Die Korrektur wurde übernommen."); fetchYearData(); }} />}

      {editEvening && (
        <YearEveningModal
          evening={editEvening}
          onClose={() => setEditEvening(null)}
          onSuccess={async (message) => {
            await fetchYearData();
            setToastMessage(message);
          }}
          users={users}
          years={years}
        />
      )}

      {fixEvening && (
        <YearEveningModal
          evening={fixEvening}
          mode="fix"
          onClose={() => setFixEvening(null)}
          onSuccess={async (message) => {
            await fetchYearData();
            setToastMessage(message);
          }}
        />
      )}

      <YearCloseDialog
        error={closeError}
        busy={closing}
        loading={Boolean(closeState?.loading)}
        onClose={() => setCloseState(null)}
        onConfirm={handleCloseYear}
        open={Boolean(closeState)}
        preview={closeState?.preview}
        year={year}
      />

      <ConfirmDialog
        error={dialogError}
        busy={actionBusy}
        confirmLabel={confirmation.confirmLabel}
        danger={confirmation.danger}
        icon={confirmation.icon}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmedAction}
        open={Boolean(confirmAction)}
        title={confirmation.title}
      >
        <p>{confirmation.description}</p>
      </ConfirmDialog>
    </div>
  );
}

function EveningAdminActions({ evening, onDelete, onEdit, onFix, onReset }) {
  return (
    <div className="year-detail-evening-actions">
      <Button
        aria-label="Abend bearbeiten"
        iconOnly
        onClick={onEdit}
        size="sm"
        title="Abend bearbeiten"
        variant="secondary"
      >
        <Pencil size={18} />
      </Button>
      {evening.status === "offen" && (
        <Button
          aria-label="Termin fixieren"
          iconOnly
          onClick={onFix}
          size="sm"
          title="Termin fixieren"
        >
          <CalendarCheck2 size={18} />
        </Button>
      )}
      {evening.status === "fixiert" && (
        <Button
          aria-label="Terminfixierung zurücksetzen"
          iconOnly
          onClick={onReset}
          size="sm"
          title="Terminfixierung zurücksetzen"
          variant="secondary"
        >
          <RotateCcw size={18} />
        </Button>
      )}
      <Button
        aria-label="Abend löschen"
        iconOnly
        onClick={onDelete}
        size="sm"
        title="Abend löschen"
        variant="danger-ghost"
      >
        <Trash2 size={18} />
      </Button>
    </div>
  );
}

function Metric({ icon, label, value }) {
  return (
    <div className="year-detail-metric">
      <span aria-hidden="true">{icon}</span>
      <strong>{value}</strong>
      <small>{label}</small>
    </div>
  );
}

function getYearSummary(evenings) {
  return evenings.reduce(
    (summary, evening) => {
      summary.participants += evening.participantRefs?.length || 0;
      summary.games += evening.games?.length || 0;
      summary.points += Number(evening.totalPoints) || 0;
      if (summary.statusCounts[evening.status] != null) {
        summary.statusCounts[evening.status] += 1;
      }
      return summary;
    },
    {
      participants: 0,
      games: 0,
      points: 0,
      statusCounts: {
        offen: 0,
        fixiert: 0,
        abgeschlossen: 0,
        gesperrt: 0,
      },
    },
  );
}

function getStatusLabel(status) {
  const labels = {
    offen: "offen",
    fixiert: "fixiert",
    abgeschlossen: "abgeschlossen",
    gesperrt: "gesperrt",
  };
  return labels[status] || status;
}

function getConfirmationContent(action, year, eveningCount, yearStatus) {
  if (action?.type === "delete-evening") {
    return {
      confirmLabel: "Abend löschen",
      danger: true,
      description:
        "Der Abend, seine Umfrage und die zugehörigen Jahresstatistiken werden entfernt.",
      icon: <Trash2 size={24} />,
      title: "Abend löschen?",
    };
  }

  if (action?.type === "reset-evening") {
    return {
      confirmLabel: "Zurücksetzen",
      danger: false,
      description:
        "Der Termin wird entfernt und eine vorhandene Abstimmung wieder geöffnet.",
      icon: <RotateCcw size={24} />,
      title: "Terminfixierung zurücksetzen?",
    };
  }

  return {
    confirmLabel: "Jahr löschen",
    danger: true,
    description: `Jahr ${year} und ${eveningCount} zugehörige${
      eveningCount === 1 ? "r Abend" : " Abende"
    } werden inklusive Umfragen, Statistiken und Gruppenfotos dauerhaft gelöscht.${
      yearStatus === YEAR_STATUSES.ACTIVE
        ? " Danach ist kein Spieljahr aktiv, bis ein geplantes Jahr aktiviert wird."
        : ""
    }`,
    icon: <Trash2 size={24} />,
    title: `Jahr ${year} löschen?`,
  };
}
