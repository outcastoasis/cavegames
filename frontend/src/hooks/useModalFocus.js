import { useLayoutEffect, useRef } from "react";

const stack = [];
const inertElements = new Map();
const scrollElements = new Map();
const selector = "a[href], button, input:not([type='hidden']), select, textarea, summary, [tabindex], [contenteditable='true']";
const available = (element) => {
  if (!element || element.matches(":disabled, [hidden]") || element.closest("[inert]") || !element.getClientRects().length || getComputedStyle(element).visibility === "hidden") return false;
  const closedDetails = element.closest("details:not([open])");
  return !closedDetails || closedDetails.querySelector(":scope > summary")?.contains(element);
};
const tabbable = (dialog) => {
  const elements = [...dialog.querySelectorAll(selector)].filter((element) => available(element) && element.tabIndex >= 0);
  return elements.filter((element) => {
    if (element.type !== "radio" || !element.name) return true;
    const group = elements.filter((radio) => radio.type === "radio" && radio.name === element.name && radio.form === element.form);
    return element === (group.find((radio) => radio.checked) || group[0]);
  });
};

function updateLayers() {
  const top = stack.at(-1);
  for (const [element, value] of inertElements) {
    if (value === null) element.removeAttribute("inert");
    else element.setAttribute("inert", value);
  }
  if (!top) {
    inertElements.clear();
    for (const [element, value] of scrollElements) element.style.overflow = value;
    scrollElements.clear();
    return;
  }
  for (const element of document.body.children) {
    if (element === top.overlay || ["SCRIPT", "STYLE"].includes(element.tagName)) continue;
    if (!inertElements.has(element)) inertElements.set(element, element.getAttribute("inert"));
    element.setAttribute("inert", "");
  }
  for (const element of [document.documentElement, document.body, ...document.querySelectorAll(".refresh-scroll")]) {
    if (!scrollElements.has(element)) scrollElements.set(element, element.style.overflow);
    element.style.overflow = "hidden";
  }
  stack.forEach((entry, index) => { entry.overlay.style.zIndex = `calc(var(--z-modal, 1000) + ${index + 1})`; });
}

export default function useModalFocus(dialogRef, overlayRef, { onClose, busy, initialFocusRef, loading }) {
  const handlers = useRef(null);
  useLayoutEffect(() => { handlers.current = { onClose, busy, initialFocusRef, loading }; });
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const entry = { dialog, overlay: overlayRef.current };
    const isTop = () => stack.at(-1) === entry;
    const focusInitial = () => {
      const preferred = handlers.current.initialFocusRef?.current;
      const field = [...dialog.querySelectorAll("input:not([type='hidden']), select, textarea")].find(available);
      const target = handlers.current.loading ? dialog :
        available(preferred) ? preferred : field || tabbable(dialog)[0] || dialog;
      // Composite pickers can supply a non-text focus target on touch devices.
      // Initial dialog focus must not summon the mobile keyboard implicitly.
      const proxyId = target.getAttribute("data-touch-focus-target");
      const proxy = proxyId && window.matchMedia("(any-pointer: coarse)").matches
        ? document.getElementById(proxyId) : null;
      (available(proxy) && dialog.contains(proxy) ? proxy : target).focus({ preventScroll: true });
    };
    entry.focusInitial = focusInitial;
    stack.push(entry);
    updateLayers();
    focusInitial();
    const observer = new MutationObserver(updateLayers);
    observer.observe(document.body, { childList: true });
    const keydown = (event) => {
      if (!isTop()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        const dismiss = dialog.querySelector("[data-dialog-escape-dismiss]");
        if (available(dismiss) && !handlers.current.busy) { dismiss.click(); return; }
        if (!handlers.current.busy) handlers.current.onClose?.();
      }
      if (event.key !== "Tab") return;
      const items = tabbable(dialog);
      const first = items[0];
      const last = items.at(-1);
      if (!items.length) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && (document.activeElement === first || !items.includes(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !items.includes(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    const focusin = (event) => {
      if (!isTop()) return;
      if (!dialog.contains(event.target)) focusInitial();
      else if (event.target !== dialog) entry.lastFocus = event.target;
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("focusin", focusin);
    return () => {
      const wasTop = isTop();
      observer.disconnect();
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focusin);
      stack.splice(stack.indexOf(entry), 1);
      updateLayers();
      if (!wasTop) return;
      if (available(previousFocus) && previousFocus !== document.body) previousFocus.focus({ preventScroll: true });
      else if (stack.length) stack.at(-1).focusInitial();
      else {
        // Deleting an item can remove its trigger. Keep the next step reachable.
        const fallback = document.querySelector("main h1, main h2") || document.querySelector("main, h1, h2");
        if (fallback) {
          if (!fallback.hasAttribute("tabindex")) {
            fallback.setAttribute("tabindex", "-1");
            fallback.addEventListener("blur", () => fallback.removeAttribute("tabindex"), { once: true });
          }
          fallback.focus({ preventScroll: true });
        }
      }
    };
  }, [dialogRef, overlayRef]);
  useLayoutEffect(() => {
    const entry = stack.at(-1);
    if (entry?.dialog !== dialogRef.current) return;
    const active = document.activeElement;
    if (!entry.dialog.contains(active) || active.matches(":disabled")) entry.dialog.focus({ preventScroll: true });
    if (!busy && !loading && document.activeElement === entry.dialog) {
      if (available(entry.lastFocus)) entry.lastFocus.focus({ preventScroll: true });
      else entry.focusInitial();
    }
  });
}
