import { useCallback } from "react";
import API from "../services/api";
import { saveMessage } from "../services/requestState";

export default function useParticipationAction({ busy, lock, setBusy, setError, reload }) {
  return useCallback(async (eveningId, status) => {
    if (busy || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await API.patch(`/evenings/${eveningId}/participation`, { status });
      await reload();
    } catch (error) {
      setError(saveMessage(error, "Teilnahme konnte nicht geändert werden."));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, [busy, lock, setBusy, setError, reload]);
}
