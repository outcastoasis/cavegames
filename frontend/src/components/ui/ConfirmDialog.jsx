import { useId, useRef } from "react";
import Dialog from "./Dialog";
import { AlertTriangle } from "lucide-react";
import Button from "./Button";
import Feedback from "./Feedback";
import "../../styles/components/ConfirmDialog.css";

export default function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel = "Bestätigen",
  cancelLabel = "Abbrechen",
  busy = false,
  error,
  danger = false,
  describeContent = true,
  icon = null,
  onCancel,
  onConfirm,
}) {
  const cancelButtonRef = useRef(null);

  const id = useId();

  if (!open) return null;

  return (
    <Dialog panel overlayClassName="confirm-dialog-overlay" className="confirm-dialog"
      onClose={onCancel} busy={busy} initialFocusRef={cancelButtonRef}
      role={danger ? "alertdialog" : "dialog"}
      aria-labelledby={`${id}-title`}
      aria-describedby={children && describeContent ? `${id}-description` : undefined}
    >
      {icon !== false && <div
        className={`confirm-dialog-icon confirm-dialog-icon--${
          danger ? "danger" : "primary"
        }`}
        aria-hidden="true"
      >
        {icon || <AlertTriangle size={24} />}
      </div>}
      <div className="confirm-dialog-content">
        <h2 id={`${id}-title`}>{title}</h2>
        {children && <div id={`${id}-description`}>{children}</div>}
      </div>
      <Feedback message={error} />
      <div className={`confirm-dialog-actions${cancelLabel ? "" : " confirm-dialog-actions--single"}`}>
        {cancelLabel && <Button
          ref={cancelButtonRef}
          onClick={onCancel}
          disabled={busy}
          variant="secondary"
        >
          {cancelLabel}
        </Button>}
        <Button
          onClick={onConfirm}
          busy={busy}
          variant={danger ? "danger" : "primary"}
        >
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
