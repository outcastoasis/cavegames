// frontend/src/components/ui/Toast.jsx

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import Button from "./Button";
import "../../styles/components/Toast.css";

export default function Toast({ message, onClose, duration = 0, tone = "info", onAction, actionLabel, actionDisabled = false, actionBusy = false }) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!duration) return undefined;
    const timer = setTimeout(() => onCloseRef.current?.(), duration);
    return () => clearTimeout(timer);
  }, [message, duration]);

  return createPortal(
    <div
      className={`toast${tone === "error" ? " toast--error" : ""}${onAction ? " toast--action" : ""}`}
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      aria-atomic="true"
    >
      <span>{message}</span>
      {onAction && <Button className="toast-action" variant="secondary" size="sm" disabled={actionDisabled}
        busy={actionBusy} onClick={onAction}>{actionLabel}</Button>}
      {onClose && <button type="button" className="toast-close" aria-label="Meldung schliessen" onClick={onClose}><X size={18} /></button>}
    </div>,
    document.body,
  );
}
