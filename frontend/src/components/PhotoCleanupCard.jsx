import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useState } from "react";
import { ImageOff, RefreshCw } from "lucide-react";
import API from "../services/api";
import Card from "./ui/Card";
import Button from "./ui/Button";
import ActionNotice from "./ui/ActionNotice";
import Feedback from "./ui/Feedback";
import { useTestMode } from "../context/testMode";

export default function PhotoCleanupCard({ disabled = false }) {
  const { testMode } = useTestMode();
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const startRequest = useDataRequest();
  const load = useCallback(async ({ signal } = {}) => {
    const request = startRequest(signal);
    try {
      const response = await API.get("/photo-cleanup", { signal: request.signal });
      if (!request.isCurrent()) return false;
      setSummary(response.data);
      setError("");
      return true;
    } catch (failure) {
      if (request.isCurrent()) setError(failure.response?.data?.error || "Bildbereinigung konnte nicht geladen werden.");
      return false;
    } finally { request.finish(); }
  }, [startRequest]);
  usePageRefresh(load, { blocked: busy || disabled });
  useEffect(() => { load(); }, [load]);

  const retry = async () => {
    if (busy || disabled) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await API.post("/photo-cleanup/retry", null, { timeout: 120_000 });
      setSummary(response.data);
      setMessage(response.data.pending
        ? `${response.data.completed} Bilder entfernt. ${response.data.pending} Bereinigungen bleiben vorgemerkt.`
        : "Alle vorgemerkten Bildbereinigungen wurden geprüft und erledigt.");
    } catch (failure) {
      setError(failure.response?.data?.error || "Bildbereinigung fehlgeschlagen. Du kannst sie erneut versuchen.");
    } finally { setBusy(false); }
  };

  return (
    <Card as="section" padding="md" className="backup-cleanup" aria-busy={busy}>
      <div className="backup-heading">
        <ImageOff aria-hidden="true" />
        <h2>Bildbereinigung</h2>
      </div>
      <p className="backup-restore-help">
        {summary ? `${summary.pending} ausstehende Bereinigungen (${testMode ? "Testbereich" : "normaler Bereich"}).` : !error && "Bereinigungen werden geladen."}
        {" "}Fehlgeschlagene Löschungen bleiben gespeichert und können erneut versucht werden.
      </p>
      <Feedback message={error} onRetry={load} busy={busy || disabled} />
      {message && <p role="status">{message}</p>}
      {summary?.recent?.filter((job) => job.lastError).slice(0, 1).map((job) => (
        <ActionNotice key={job._id} title={job.lastError} tone="warning" />
      ))}
      <div className="backup-actions">
        <Button disabled={busy || disabled || !summary?.pending} onClick={retry}
          leadingIcon={<RefreshCw aria-hidden="true" />}>
          {busy ? "Bereinigung läuft …" : "Bereinigung erneut versuchen"}
        </Button>
        <Button disabled={busy || disabled} onClick={load} variant="secondary"
          aria-label="Bildbereinigungen aktualisieren" iconOnly leadingIcon={<RefreshCw />} />
      </div>
    </Card>
  );
}
