import { useRef } from "react";
import { createPortal } from "react-dom";
import useModalFocus from "../../hooks/useModalFocus";
import "../../styles/components/Dialog.css";

// Render only while open so focus and background locks share one lifetime.
export default function Dialog({
  children, onClose, busy = false, loading = false, initialFocusRef,
  overlayClassName = "", className = "", closeOnBackdrop = false, panel = false,
  role = "dialog", ...props
}) {
  const dialogRef = useRef(null);
  const overlayRef = useRef(null);
  useModalFocus(dialogRef, overlayRef, { onClose, busy, loading, initialFocusRef });
  return createPortal(
    <div ref={overlayRef} className={`ui-dialog-overlay ${overlayClassName}`} onClick={(event) => {
      event.stopPropagation();
      if (closeOnBackdrop && !busy && event.target === event.currentTarget) onClose?.();
    }}>
      <div {...props} ref={dialogRef} className={`ui-dialog${panel ? " ui-dialog--panel" : ""} ${className}`} role={role}
        aria-modal="true" aria-busy={busy || undefined} tabIndex={-1}>
        {children}
      </div>
    </div>, document.body,
  );
}
