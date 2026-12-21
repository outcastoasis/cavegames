import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { useRouteReady } from "../../context/contentStage";
import Button from "./Button";
import "../../styles/components/Toast.css";

const icons = { success: CheckCircle2, info: Info, warning: TriangleAlert, error: AlertCircle };

export default function Toast({ message, onClose, duration, notificationId, tone = "info",
  onAction, actionLabel, actionDisabled = false, actionBusy = false }) {
  const [retained, setRetained] = useState(null);
  const routeReady = useRouteReady();
  const active = Boolean(message);
  const hasAction = Boolean(onAction);
  const dismissible = Boolean(onClose);
  const timeout = duration ?? (hasAction ? 0 : tone === "error" || tone === "warning" ? 8000 : 5000);

  // Retain only the visual information during an exit. An already resolved
  // notification cannot execute its previous action or dismiss a newer one.
  useLayoutEffect(() => {
    if (message) setRetained({ message, tone, timeout, notificationId, hasAction, actionLabel, dismissible });
  }, [message, tone, timeout, notificationId, hasAction, actionLabel, dismissible]);

  const clearRetained = useCallback(() => setRetained(null), []);
  const visible = active ? { message, tone, timeout, notificationId, hasAction, actionLabel, dismissible } : retained;
  if (!visible || !routeReady) return null;

  return <ToastSurface key={`${visible.notificationId ?? visible.message}/${visible.tone}/${visible.timeout}`}
    {...visible} active={active} onClose={onClose} onAction={onAction}
    actionDisabled={actionDisabled} actionBusy={actionBusy} onExited={clearRetained} />;
}

function ToastSurface({ message, tone, timeout, active, hasAction, actionLabel, dismissible,
  onClose, onAction, actionDisabled, actionBusy, onExited }) {
  const toastRef = useRef(null);
  const progressRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const closeRef = useRef(null);
  const [exiting, setExiting] = useState(false);
  const Icon = icons[tone] || Info;

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const element = toastRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const progress = progressRef.current;
    const animation = active && typeof progress?.animate === "function" && timeout > 0 ? progress.animate(
      [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }],
      { duration: timeout, fill: "both", easing: reduced.matches ? "steps(5, end)" : "linear" },
    ) : null;
    animation?.pause();
    if (active && progress && !animation) {
      progress.style.animationDuration = `${timeout}ms`;
      progress.classList.add("toast-countdown__remaining--css");
    }
    let remaining = timeout;
    let started = 0;
    let timer = null;
    let exitTimer = null;
    let disposed = false;
    let closing = false;
    setExiting(false);

    const pause = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
        remaining = Math.max(0, remaining - (performance.now() - started));
      }
      if (animation) {
        animation.pause();
        animation.currentTime = timeout - remaining;
      }
      if (progress) progress.dataset.running = "false";
    };

    const exit = (notify) => {
      if (closing || disposed) return;
      closing = true;
      pause();
      if (remaining <= 0 && animation) animation.currentTime = timeout;
      const style = getComputedStyle(element);
      element.style.setProperty("--toast-exit-opacity", style.opacity);
      element.style.setProperty("--toast-exit-transform", style.transform);
      if (element.contains(document.activeElement)) document.activeElement.blur();
      setExiting(true);
      // Dismiss the logical notification now. Its retained visual can finish
      // fading without affecting a subsequent error or new action.
      if (notify) onCloseRef.current?.();
      const finish = () => {
        if (!disposed) onExited();
      };
      if (reduced.matches || element.hasAttribute("inert")) finish();
      else {
        const exitMs = Number.parseFloat(style.getPropertyValue("--motion-exit-ms")) || 160;
        exitTimer = setTimeout(finish, exitMs);
      }
    };

    closeRef.current = () => exit(true);

    const update = () => {
      if (disposed || closing || !active || !(timeout > 0)) return;
      const paused = document.hidden || element.hasAttribute("inert") ||
        (element.matches(":hover") && window.matchMedia("(hover: hover)").matches) ||
        element.contains(document.activeElement);
      if (paused) pause();
      else if (timer === null) {
        started = performance.now();
        if (animation) {
          animation.currentTime = timeout - remaining;
          animation.play();
        }
        if (progress) progress.dataset.running = "true";
        timer = setTimeout(() => {
          timer = null;
          remaining = 0;
          exit(true);
        }, remaining);
      }
    };

    const observer = new MutationObserver(update);
    observer.observe(element, { attributes: true, attributeFilter: ["inert"] });
    const events = ["pointerenter", "pointerleave", "focusin", "focusout"];
    const afterFocus = () => queueMicrotask(update);
    events.forEach((event) => element.addEventListener(event, afterFocus));
    document.addEventListener("visibilitychange", update);
    if (active) update();
    else exit(false);

    return () => {
      disposed = true;
      observer.disconnect();
      events.forEach((event) => element.removeEventListener(event, afterFocus));
      document.removeEventListener("visibilitychange", update);
      clearTimeout(timer);
      clearTimeout(exitTimer);
      if (animation && progress) {
        const transform = getComputedStyle(progress).transform;
        animation.cancel();
        progress.style.transform = transform;
      }
    };
  }, [active, timeout, onExited]);

  const leaving = exiting || !active;
  return createPortal(
    <div ref={toastRef}
      className={`toast toast--${tone}${hasAction ? " toast--action" : ""}${timeout > 0 ? " toast--timed" : ""}${leaving ? " toast--exiting" : ""}`}
      role={tone === "error" ? "alert" : "status"} aria-live={tone === "error" ? "assertive" : "polite"} aria-atomic="true"
      aria-hidden={leaving || undefined}
    >
      <Icon className="toast-icon" size={20} aria-hidden="true" />
      <span>{message}</span>
      {hasAction && <Button className="toast-action" variant="secondary" size="sm" disabled={leaving || actionDisabled}
        busy={!leaving && actionBusy} onClick={onAction}>{actionLabel}</Button>}
      {dismissible && <Button type="button" variant="ghost" iconOnly className="toast-close"
        disabled={leaving} aria-label="Meldung schliessen" onClick={() => closeRef.current?.()}><X size={18} /></Button>}
      {timeout > 0 && <div className="toast-countdown" aria-hidden="true">
        <div className="toast-countdown__remaining" ref={progressRef} />
      </div>}
    </div>,
    document.body,
  );
}
