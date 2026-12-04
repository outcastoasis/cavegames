import { useEffect, useRef } from "react";

export default function useModalFocus(dialogRef, onClose, busy) {
  const handlers = useRef({ onClose, busy });
  useEffect(() => {
    handlers.current = { onClose, busy };
  }, [onClose, busy]);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () =>
      [
        ...(dialogRef.current?.querySelectorAll(
          "button:not(:disabled), input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex='0']",
        ) || []),
      ].filter((element) => element.getClientRects().length);
    focusable()[0]?.focus();
    const keydown = (event) => {
      if (event.key === "Escape" && !handlers.current.busy) {
        event.preventDefault();
        handlers.current.onClose();
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      if (!items.length) {
        event.preventDefault();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          !dialogRef.current?.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !dialogRef.current?.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [dialogRef]);
}
