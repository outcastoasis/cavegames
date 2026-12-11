// frontend/src/layouts/DashboardLayout.jsx

import { Outlet, useLocation } from "react-router-dom";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Header from "../components/common/Header";
import Navbar from "../components/common/Navbar";
import { useTestMode } from "../context/testMode";
import { PageRefreshContext } from "../context/pageRefresh";
import { attachCavePullToRefresh } from "../services/pullToRefresh";
import { hasPendingSaves } from "../services/pendingChanges";
import { hasActiveWrites } from "../services/api";
import Feedback from "../components/ui/Feedback";
import PageLoader from "../components/ui/PageLoader";
import "../components/ui/cavegamesLoaderElement";
import "../styles/layouts/DashboardLayout.css";

export default function DashboardLayout() {
  const [title, setTitle] = useState("Cavegames");
  const location = useLocation();
  const { testMode } = useTestMode();
  const tasks = useRef(new Set());
  const scroller = useRef(null);
  const content = useRef(null);
  const header = useRef(null);
  const logo = useRef(null);
  const status = useRef(null);
  const control = useRef(null);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const register = useCallback((task) => {
    tasks.current.add(task);
    return () => tasks.current.delete(task);
  }, []);
  const canRefresh = useCallback(() => !hasPendingSaves() && !hasActiveWrites() &&
    !document.querySelector('[role="dialog"], [aria-modal="true"]') &&
    ![...tasks.current].some((task) => task.blocked()), []);

  useEffect(() => {
    setRefreshError("");
    setNotice("");
    const cleanup = attachCavePullToRefresh({
      scroller: scroller.current, content: content.current, header: header.current,
      loader: logo.current, status: status.current, canRefresh,
      async onRefresh({ signal }) {
        setNotice("");
        setRefreshError("");
        const results = await Promise.allSettled([...tasks.current].map((task) => task.run({ signal })));
        if (signal.aborted) return;
        if (results.some((result) => result.status === "rejected" || result.value === false || result.value === null)) {
          const failure = new Error("Nicht alle Inhalte konnten aktualisiert werden. Der bisherige Stand bleibt sichtbar.");
          failure.presented = results.every((result) => result.status === "fulfilled");
          throw failure;
        }
        // Allow React to commit the fetched data before the success pose.
        await new Promise((resolve) => requestAnimationFrame(resolve));
      },
      onState(phase) { setRefreshing(phase === "loading" || phase === "complete"); },
      onError(error) { if (!error.presented) setRefreshError(error.message); },
    });
    control.current = cleanup;
    scroller.current.scrollTop = 0;
    return () => { cleanup(); control.current = null; };
  }, [canRefresh, location.pathname, location.search, testMode]);

  const refresh = () => {
    if (!canRefresh()) {
      setNotice("Bitte zuerst die Bearbeitung oder laufende Aktion abschliessen.");
      return;
    }
    void control.current?.refresh();
  };

  return (
    <PageRefreshContext.Provider value={register}>
      <Header title={title} />
      {testMode && <div className="testmode-banner">Du bist im Testmodus</div>}
      <main className={`dashboard-main${testMode ? " dashboard-main--test" : ""}`}>
        <div className="refresh-header" ref={header}>
          <cavegames-loader ref={logo} aria-hidden="true" />
          <span ref={status} role="status" aria-live="polite" aria-atomic="true" />
        </div>
        <div className="refresh-scroll" ref={scroller} tabIndex={0} aria-label="Seiteninhalt">
          <div className="refresh-content" ref={content}>
            <div className="page-shell">
              <Feedback message={notice} tone="info" onClose={() => setNotice("")} />
              <Feedback message={refreshError} onRetry={refresh} busy={refreshing} onClose={() => setRefreshError("")} />
            </div>
            <fieldset className="refresh-fields" disabled={refreshing} aria-label="Seitenaktionen">
              <div className="route-transition" key={`${location.pathname}-${testMode}`}>
                <Suspense fallback={<PageLoader compact />}>
                  <Outlet context={{ setTitle }} />
                </Suspense>
              </div>
            </fieldset>
          </div>
        </div>
      </main>
      <Navbar />
    </PageRefreshContext.Provider>
  );
}
