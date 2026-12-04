import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import Feedback from "../components/ui/Feedback";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import {
  AlertTriangle,
  ArchiveRestore,
  Check,
  Database,
  Download,
  FileArchive,
  ImageOff,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "../context/authState";
import API from "../services/api";
import { backupError, saveDownload } from "../services/backupFiles";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import ActionNotice from "../components/ui/ActionNotice";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import StatusBadge from "../components/ui/StatusBadge";
import Toast from "../components/ui/Toast";
import PhotoCleanupCard from "../components/PhotoCleanupCard";
import "../styles/pages/AdminBackups.css";

const labels = {
  User: "Spieler",
  Game: "Spiele",
  Year: "Jahre",
  Evening: "Abende",
  Poll: "Umfragen",
  UserStat: "Statistiken",
  PushSubscription: "Push-Geräte",
  NotificationPreference: "Einstellungen",
  NotificationDelivery: "Zustellungen",
};
const makeForm = (file, confirmed = false) => {
  const body = new FormData();
  body.append("backup", file);
  if (confirmed) body.append("confirmSafety", "true");
  return body;
};

export default function AdminBackups() {
  const { user, logout } = useAuth();
  const { setTitle } = useOutletContext();
  const [status, setStatus] = useState(null);
  const [file, setFile] = useState(null);
  const [summary, setSummary] = useState(null);
  const [ticket, setTicket] = useState("");
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [statusError, setStatusError] = useState("");
  const fileInput = useRef(null);
  const startRequest = useDataRequest();

  const loadStatus = useCallback(async ({ signal } = {}) => {
    const request = startRequest(signal);
    try {
      const response = await API.get("/backups/status", { signal: request.signal });
      if (!request.isCurrent()) return false;
      setStatusError("");
      setStatus(response.data);
      setTicket(response.data.pending?.ticket || "");
      return true;
    } catch (failure) {
      if (request.isCurrent()) setStatusError(await backupError(failure));
      return false;
    } finally { request.finish(); }
  }, [startRequest]);
  usePageRefresh(loadStatus, { blocked: Boolean(busy) || Boolean(ticket) });
  useEffect(() => {
    setTitle("Backups");
    if (user?.role === "admin") loadStatus();
  }, [loadStatus, setTitle, user?.role]);
  useEffect(() => {
    if (!ticket) return;
    const preventClose = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventClose);
    return () => window.removeEventListener("beforeunload", preventClose);
  }, [ticket]);

  if (user?.role !== "admin") return <Navigate to="/" replace />;
  const available = status?.enabled === true;
  const otherMaintenance = status?.mode === "maintenance" && !ticket;
  const restoreStep = !summary ? 1 : ticket ? 3 : 2;

  const run = async (action, operation) => {
    if (busy) return;
    setBusy(action);
    setError("");
    try {
      await operation();
    } catch (failure) {
      const reason = await backupError(failure);
      await loadStatus();
      setError(reason);
    } finally {
      setBusy("");
    }
  };
  const inspectFile = async (event) => {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected || busy) return;
    setFile(null);
    setSummary(null);
    setSaved(false);
    if (selected.size > 5 * 1024 * 1024) {
      setError("Die Datei darf höchstens 5 MB gross sein.");
      return;
    }
    await run("inspect", async () => {
      const response = await API.post("/backups/inspect", makeForm(selected));
      if (status?.pending && status.pending.sourceSha !== response.data.sha256)
        throw new Error(
          "Bitte dieselbe Backup-Datei wählen oder den offenen Auftrag abbrechen.",
        );
      setFile(selected);
      setSummary(response.data);
    });
  };
  const prepare = () =>
    run("prepare", async () => {
      const response = await API.post("/backups/prepare", makeForm(file), {
        responseType: "blob",
        timeout: 180_000,
      });
      const receivedTicket = response.headers["x-backup-ticket"];
      await loadStatus();
      if (!receivedTicket)
        throw new Error(
          "Wiederherstellungsfreigabe fehlt. Bitte Auftrag abbrechen.",
        );
      setTicket(receivedTicket);
      saveDownload(response, "cavegames-sicherheit.json.gz");
      setSaved(false);
    });
  const cancel = () =>
    run("cancel", async () => {
      await API.post("/backups/cancel", null, {
        headers: { "X-Backup-Ticket": ticket },
      });
      setTicket("");
      setSaved(false);
      setConfirm(false);
      await loadStatus();
      setMessage("Wiederherstellung abgebrochen");
    });
  const restore = () =>
    run("restore", async () => {
      try {
        await API.post("/backups/restore", makeForm(file, saved), {
          headers: { "X-Backup-Ticket": ticket },
          timeout: 180_000,
        });
      } catch (failure) {
        const result = await API.post("/backups/result", null, {
          headers: { "X-Backup-Ticket": ticket },
        }).catch(() => null);
        if (result?.data.requiresRecovery)
          throw new Error(
            "Datenübernahme erfolgt. Wartung muss geprüft werden.",
          );
        if (!result?.data.restored) throw failure;
      }
      setTicket("");
      setConfirm(false);
      // All previous tokens are now invalid; end the local session deliberately.
      sessionStorage.setItem("cavegames:restored", "true");
      logout();
    });

  return (
    <div
      className="page-shell page-shell--compact admin-backups-page"
      aria-busy={Boolean(busy)}
    >
      {message && <Toast message={message} onClose={() => setMessage("")} />}
      <Feedback message={statusError} onRetry={() => loadStatus()} />
      {error && (
        <ActionNotice
          icon={<AlertTriangle size={21} />}
          title={error}
          tone="error"
          role="alert"
        />
      )}
      {status && !available && (
        <ActionNotice
          icon={<ShieldCheck size={22} />}
          title="Freigabe ausstehend"
          tone="warning"
        >
          Nach Prüfung der Datenbank-Einrichtung aktivierbar.
        </ActionNotice>
      )}
      {status?.mode === "maintenance" && (
        <ActionNotice
          icon={<ArchiveRestore size={22} />}
          title={ticket ? "Wiederherstellung vorbereitet" : "Wartung aktiv"}
          tone="warning"
        >
          {ticket
            ? "Die App bleibt bis zur Wiederherstellung oder zum Abbruch pausiert."
            : "Bitte später erneut versuchen."}
        </ActionNotice>
      )}
      <Card as="section" padding="md" className="backup-overview">
        <div className="backup-heading">
          <Database size={23} aria-hidden="true" />
          <h2>Daten sichern</h2>
          <StatusBadge label="Live + Test" tone="neutral" />
        </div>
        <p>
          <ImageOff size={17} aria-hidden="true" /> Enthält Bildverknüpfungen,
          keine Bilddateien.
        </p>
        <div className="backup-actions">
          <Button
            leadingIcon={
              busy === "export" ? (
                <LoaderCircle className="backup-spinner" />
              ) : (
                <Download />
              )
            }
            disabled={!available || Boolean(busy) || status?.mode !== "ready"}
            onClick={() =>
              run("export", async () => {
                const response = await API.post("/backups/export", null, {
                  responseType: "blob",
                  timeout: 180_000,
                });
                saveDownload(response);
                setMessage("Backup heruntergeladen");
              })
            }
          >
            Backup herunterladen
          </Button>
          <Button
            leadingIcon={<RefreshCw />}
            iconOnly
            aria-label="Status aktualisieren"
            title="Status aktualisieren"
            variant="secondary"
            disabled={Boolean(busy)}
            onClick={loadStatus}
          />
        </div>
      </Card>
      <Card as="section" padding="md" className="backup-import">
        <div className="backup-heading">
          <ArchiveRestore size={23} aria-hidden="true" />
          <h2>Wiederherstellen</h2>
        </div>
        <ol className="backup-steps" aria-label="Ablauf der Wiederherstellung">
          {["Datei prüfen", "Stand sichern", "Daten ersetzen"].map(
            (label, index) => (
              <li
                key={label}
                aria-current={restoreStep === index + 1 ? "step" : undefined}
              >
                <span className="backup-step-number" aria-hidden="true">
                  {restoreStep > index + 1 ? <Check size={17} /> : index + 1}
                </span>
                <span>{label}</span>
              </li>
            ),
          )}
        </ol>
        {ticket && !summary && (
          <ActionNotice
            icon={<Upload size={21} />}
            title="Vorbereitung fortsetzen"
          >
            Dieselbe Backup-Datei erneut auswählen oder den Auftrag abbrechen.
          </ActionNotice>
        )}
        <input
          ref={fileInput}
          hidden
          type="file"
          accept=".gz,.json.gz"
          onChange={inspectFile}
          aria-label="Backup-Datei auswählen"
        />
        <Button
          leadingIcon={
            busy === "inspect" ? (
              <LoaderCircle className="backup-spinner" />
            ) : (
              <Upload />
            )
          }
          variant="secondary"
          disabled={!available || Boolean(busy) || otherMaintenance}
          onClick={() => fileInput.current?.click()}
        >
          {file ? "Andere Datei" : "Datei auswählen"}
        </Button>
        {summary && (
          <>
            <div className="backup-file">
              <FileArchive size={22} aria-hidden="true" />
              <div>
                <strong>{file.name}</strong>
                <span>
                  {new Date(summary.createdAt).toLocaleString("de-CH")}
                </span>
              </div>
              <Check size={19} aria-label="Datei geprüft" />
            </div>
            <ActionNotice
              icon={ticket ? <ShieldCheck size={21} /> : <Download size={21} />}
              title={
                !ticket
                  ? "Nächster Schritt: Sicherheitskopie herunterladen"
                  : saved
                    ? "Bereit zur Wiederherstellung"
                    : "Nächster Schritt: Download bestätigen"
              }
              tone={!ticket ? "warning" : "primary"}
              role="status"
              aria-live="polite"
            >
              {!ticket
                ? "Sichert den aktuellen Stand. Dabei wird die App bis zur Wiederherstellung oder zum Abbruch pausiert."
                : saved
                  ? "Wähle «Wiederherstellen» und bestätige anschliessend den Ersatz des Datenstands."
                  : "Prüfe, ob die Sicherheitskopie gespeichert ist, und setze unten das Häkchen."}
            </ActionNotice>
            <details className="backup-details">
              <summary>Enthaltene Daten</summary>
              <dl className="backup-counts">
                {summary.counts.map((entry) => (
                  <div key={entry.name}>
                    <dt>{labels[entry.label] || entry.label}</dt>
                    <dd>{entry.count}</dd>
                  </div>
                ))}
              </dl>
            </details>
            {summary.warnings.map((warning) => (
              <ActionNotice
                key={warning}
                icon={<AlertTriangle size={20} />}
                title={warning}
                tone="warning"
              />
            ))}
            <Button
              leadingIcon={
                busy === "prepare" ? (
                  <LoaderCircle className="backup-spinner" />
                ) : (
                  <Download />
                )
              }
              variant={ticket ? "secondary" : "primary"}
              disabled={Boolean(busy)}
              onClick={prepare}
            >
              {ticket
                ? "Sicherheitskopie erneut herunterladen"
                : "Sicherheitskopie herunterladen"}
            </Button>
            {ticket && (
              <label className="backup-safety-confirm">
                <input
                  type="checkbox"
                  checked={saved}
                  disabled={Boolean(busy)}
                  onChange={(event) => setSaved(event.target.checked)}
                />
                <span>Sicherheitskopie gespeichert</span>
              </label>
            )}
          </>
        )}
        <p className="backup-restore-help" id="backup-restore-help">
          {ticket
            ? "Alle Live- und Testdaten inklusive Benutzerkonten werden ersetzt. Danach erneut mit den Zugangsdaten des Backups anmelden."
            : "Wiederherstellen wird nach der bestätigten Sicherheitskopie freigegeben."}
        </p>
        <div className="backup-actions">
          <Button
            leadingIcon={<ArchiveRestore />}
            variant="danger"
            disabled={!ticket || !file || !saved || Boolean(busy)}
            aria-describedby="backup-restore-help"
            onClick={() => setConfirm(true)}
          >
            Wiederherstellen
          </Button>
          {ticket && (
            <Button
              leadingIcon={<X />}
              variant="secondary"
              disabled={Boolean(busy)}
              onClick={cancel}
            >
              Abbrechen
            </Button>
          )}
        </div>
      </Card>
      <PhotoCleanupCard disabled={Boolean(busy) || status?.mode === "maintenance"} />
      <ConfirmDialog
        open={confirm}
        title="Gesamten Datenstand ersetzen?"
        confirmLabel="Wiederherstellen"
        busyLabel="Wird wiederhergestellt …"
        busy={busy === "restore"}
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={restore}
      >
        <p>
          Live- und Testdaten sowie Benutzerkonten werden durch den Stand vom{" "}
          {summary
            ? new Date(summary.createdAt).toLocaleString("de-CH")
            : "Backup"}{" "}
          ersetzt. Danach ist eine neue Anmeldung erforderlich.
        </p>
      </ConfirmDialog>
    </div>
  );
}
