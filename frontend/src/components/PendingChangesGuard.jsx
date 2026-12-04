import { useEffect } from "react";
import { Outlet, useBlocker } from "react-router-dom";
import { confirmDiscardChanges, shouldWarnBeforeUnload } from "../services/pendingChanges";

export default function PendingChangesGuard() {
  const blocker = useBlocker(() => !confirmDiscardChanges());
  // A cancelled navigation must not remain queued and fire after later saving.
  useEffect(() => { if (blocker.state === "blocked") blocker.reset(); }, [blocker]);
  useEffect(() => {
    const warn = (event) => {
      if (!shouldWarnBeforeUnload()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  return <Outlet />;
}
