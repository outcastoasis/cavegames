import { useEffect, useSyncExternalStore } from "react";
import { Outlet, useBlocker } from "react-router-dom";
import { confirmDiscardChanges, shouldWarnBeforeUnload, hasPendingChanges,
  subscribeConfirmation, getConfirmation, resolveConfirmation } from "../services/pendingChanges";

import ConfirmDialog from "./ui/ConfirmDialog";

export default function PendingChangesGuard() {
  const confirmation = useSyncExternalStore(subscribeConfirmation, getConfirmation);
  const blocker = useBlocker(hasPendingChanges);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let active = true;
    confirmDiscardChanges().then((approved) => {
      if (!active) return;
      if (approved) blocker.proceed();
      else blocker.reset();
    });
    return () => { active = false; };
  }, [blocker]);
  useEffect(() => {
    const warn = (event) => {
      if (!shouldWarnBeforeUnload()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      resolveConfirmation(false);
    };
  }, []);
  return <>
    <Outlet />
    <ConfirmDialog open={Boolean(confirmation)}
      title={confirmation?.saving ? "Speichern läuft noch" : "Ungespeicherte Änderungen verwerfen?"}
      cancelLabel={confirmation?.saving ? null : "Behalten"}
      confirmLabel={confirmation?.saving ? "Verstanden" : "Verwerfen"}
      danger={!confirmation?.saving}
      onCancel={() => resolveConfirmation(false)}
      onConfirm={() => resolveConfirmation(!confirmation?.saving)} />
  </>;
}
