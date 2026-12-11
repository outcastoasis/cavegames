import { AlertCircle, RefreshCw, X } from "lucide-react";
import { useRef, useState } from "react";
import Button from "./Button";
import "../../styles/components/Feedback.css";

export default function Feedback({ message, onRetry, onClose, busy = false, tone = "error" }) {
  const [retrying, setRetrying] = useState(false);
  const retryLock = useRef(false);
  const retry = async () => {
    if (retryLock.current || busy) return;
    retryLock.current = true;
    setRetrying(true);
    try { await onRetry(); }
    catch { /* Keep the existing error visible if a retry rejects. */ }
    finally { retryLock.current = false; setRetrying(false); }
  };
  if (!message) return null;
  return <div className={`ui-feedback ui-feedback--${tone}`} role={tone === "error" ? "alert" : "status"}>
    <AlertCircle size={20} aria-hidden="true" />
    <span>{message}</span>
    <div className="ui-feedback__actions">
      {onRetry && <Button variant="secondary" size="sm" busy={busy || retrying} onClick={retry}
        leadingIcon={<RefreshCw size={17} />}>Erneut laden</Button>}
      {onClose && <Button iconOnly variant="ghost" aria-label="Meldung schliessen" onClick={onClose}><X size={18} /></Button>}
    </div>
  </div>;
}
