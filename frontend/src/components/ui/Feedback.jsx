import { AlertCircle, CheckCircle2, Info, RefreshCw, TriangleAlert, X } from "lucide-react";
import { useRef, useState } from "react";
import Button from "./Button";
import "../../styles/components/Feedback.css";

const icons = { error: AlertCircle, success: CheckCircle2, info: Info, warning: TriangleAlert };

export default function Feedback({ message, onRetry, onClose, busy = false, tone = "error",
  compact = false, announce = true, retryLabel = "Erneut laden", actions, id, className = "", closeLabel = "Meldung schliessen" }) {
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
  const Icon = icons[tone] || Info;
  return <div id={id} className={`ui-feedback ui-feedback--${tone}${compact ? " ui-feedback--compact" : ""} ${className}`.trim()}
    role={announce ? tone === "error" ? "alert" : "status" : "group"}
    aria-label={!announce ? "Speicherfehler" : undefined}>
    <Icon size={20} aria-hidden="true" />
    <span>{message}</span>
    {(onRetry || onClose || actions) && <div className="ui-feedback__actions">
      {onRetry && <Button variant="secondary" size="sm" busy={busy || retrying} onClick={retry}
        leadingIcon={<RefreshCw size={17} />}>{retryLabel}</Button>}
      {actions}
      {onClose && <Button iconOnly variant="ghost" aria-label={closeLabel} onClick={onClose}><X size={18} /></Button>}
    </div>}
  </div>;
}
