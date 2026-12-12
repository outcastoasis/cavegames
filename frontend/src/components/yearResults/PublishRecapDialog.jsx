import { useRef, useState } from "react";
import { Send } from "lucide-react";
import ConfirmDialog from "../ui/ConfirmDialog";
import Feedback from "../ui/Feedback";
import API from "../../services/api";
import { saveMessage } from "../../services/requestState";

export default function PublishRecapDialog({ year, revision, onCancel, onPublished, onReload }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requiresReload, setRequiresReload] = useState(false);
  const pending = useRef(false);
  async function publish() {
    if (pending.current || requiresReload) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const { data } = await API.post(`/years/${year}/recap/publish`, { expectedRevision: revision });
      onPublished(data);
    } catch (error) {
      setError(saveMessage(error, "Endstand konnte nicht freigegeben werden."));
      setRequiresReload(error.response?.status === 409 || !error.response);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <ConfirmDialog open title="Endstand freigeben?" icon={<Send />} busy={busy}
    confirmLabel={requiresReload ? "Stand neu laden" : "Endstand freigeben"} onCancel={onCancel}
    describeContent={false} onConfirm={requiresReload ? onReload : publish}>
    <p>Der Rückblick erscheint für alle Spieler in Historie und Profil.</p>
    {error && <Feedback message={error} />}
  </ConfirmDialog>;
}
