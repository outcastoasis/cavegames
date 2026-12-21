// frontend/src/layouts/DashboardLayout.jsx

import { Outlet, useLocation, useMatches } from "react-router-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Header from "../components/common/Header";
import Navbar from "../components/common/Navbar";
import { useAuth } from "../context/authState";
import { mountRouteSnapshot, clearRouteSnapshot } from "../services/routeSnapshot";
import { useTestMode } from "../context/testMode";
import { PageRefreshContext } from "../context/pageRefresh";
import { attachCavePullToRefresh } from "../services/pullToRefresh";
import { hasPendingSaves } from "../services/pendingChanges";
import { hasActiveWrites } from "../services/api";
import Feedback from "../components/ui/Feedback";
import ContentStage from "../components/ui/ContentStage";
import RouteSnapshotBoundary from "../components/ui/RouteSnapshotBoundary";
import "../components/ui/cavegamesLoaderElement";
import "../styles/layouts/DashboardLayout.css";

const isDetail = (path) => /^\/abende\/[^/]+$/.test(path) || /^\/admin\/years\/[^/]+$/.test(path);

function directionFor(from, to) {
  if (from === to) return "fade";
  if (isDetail(from) && !isDetail(to)) return "back";
  if (isDetail(to) && !isDetail(from)) return "forward";
  return "fade";
}

export default function DashboardLayout() {
  const location = useLocation();
  const { testMode } = useTestMode();
  const { user } = useAuth();
  const scope = `${user?._id}/${user?.role}/${testMode}`;
  const matches = useMatches();
  const routeKey = `${location.pathname}-${scope}`;
  const [navigation, setNavigation] = useState({ path: location.pathname, key: routeKey, direction: "fade" });
  if (navigation.key !== routeKey) {
    setNavigation({ path: location.pathname, key: routeKey, direction: directionFor(navigation.path, location.pathname) });
  }
  const [pageTitle, setPageTitle] = useState({ key: "", value: "Cavegames" });
  const routeMatch = matches.at(-1);
  const title = pageTitle.key === routeKey ? pageTitle.value :
    typeof routeMatch?.handle?.title === "function" ? routeMatch.handle.title(routeMatch.params) : routeMatch?.handle?.title || "Cavegames";
  const setTitle = useCallback((value) => setPageTitle({ key: routeKey, value }), [routeKey]);
  const outletContext = useMemo(() => ({ setTitle }), [setTitle]);
  const tasks = useRef(new Set());
  const scroller = useRef(null);
  const content = useRef(null);
  const header = useRef(null);
  const logo = useRef(null);
  const status = useRef(null);
  const control = useRef(null);
  const previousCover = useRef(null);
  const previousScope = useRef(null);
  const previousTitleRef = useRef(null);
  const [previousTitle, setPreviousTitle] = useState(null);
  const snapshotTimer = useRef(null);
  const clearPrevious = useCallback(() => {
    clearTimeout(snapshotTimer.current);
    snapshotTimer.current = null;
    previousScope.current = null;
    previousTitleRef.current = null;
    setPreviousTitle(null);
    const cover = previousCover.current;
    if (cover) {
      clearRouteSnapshot(cover);
      cover.hidden = true;
      cover.removeAttribute("data-previous-path");
      cover.removeAttribute("data-leaving");
    }
  }, []);
  const preservePrevious = useCallback(({ snapshot, path: leavingPath, scope: leavingScope, title: leavingTitle }) => {
    const cover = previousCover.current;
    if (!cover?.isConnected) return;
    // Rapid navigation retains the last screen the user actually saw.
    if (!cover.hidden && previousScope.current === leavingScope) {
      clearTimeout(snapshotTimer.current);
      cover.removeAttribute("data-leaving");
      setPreviousTitle(previousTitleRef.current);
      return;
    }
    clearPrevious();
    previousScope.current = leavingScope;
    previousTitleRef.current = leavingTitle;
    setPreviousTitle(leavingTitle);
    mountRouteSnapshot(cover, snapshot);
    cover.dataset.previousPath = leavingPath;
    cover.hidden = false;
    // Establish the old visual before a very fast response can start its fade.
    void cover.offsetWidth;
  }, [clearPrevious]);
  const presentDestination = useCallback(({ ready, showLoader }) => {
    const cover = previousCover.current;
    if (!cover || cover.hidden) return;
    if (previousScope.current !== scope) {
      clearPrevious();
      return;
    }
    if (!ready && !showLoader) return;
    setPreviousTitle(null);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      clearPrevious();
      return;
    }
    cover.dataset.leaving = "true";
    clearTimeout(snapshotTimer.current);
    const duration = Number.parseFloat(getComputedStyle(cover).getPropertyValue("--motion-exit-ms")) || 160;
    snapshotTimer.current = setTimeout(clearPrevious, duration);
  }, [scope, clearPrevious]);
  useLayoutEffect(() => {
    if (previousScope.current !== null && previousScope.current !== scope) clearPrevious();
  }, [scope, clearPrevious]);
  useLayoutEffect(() => clearPrevious, [clearPrevious]);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const register = useCallback((task) => {
    tasks.current.add(task);
    return () => tasks.current.delete(task);
  }, []);
  const canRefresh = useCallback(() => !hasPendingSaves() && !hasActiveWrites() &&
    !document.querySelector('[role="dialog"], [aria-modal="true"], .content-stage--route[data-ready="false"]') &&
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
    return () => { cleanup(); control.current = null; };
  }, [canRefresh, location.pathname, location.search, testMode]);

  useLayoutEffect(() => { scroller.current.scrollTop = 0; }, [location.pathname, testMode]);

  const refresh = () => {
    if (!canRefresh()) {
      setNotice("Bitte zuerst die Bearbeitung oder laufende Aktion abschliessen.");
      return;
    }
    void control.current?.refresh();
  };

  return (
    <PageRefreshContext.Provider value={register}>
      <Header title={previousTitle ?? title} />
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
              <RouteSnapshotBoundary path={location.pathname} scope={scope} title={title}
                contentRef={content} viewportRef={scroller} onCapture={preservePrevious}>
                <ContentStage key={routeKey} direction={navigation.direction} title={`${title} wird geladen`}
                  onPresentationState={presentDestination}>
                  <Outlet context={outletContext} />
                </ContentStage>
              </RouteSnapshotBoundary>
            </fieldset>
          </div>
        </div>
        <div ref={previousCover} className="route-previous" hidden inert aria-hidden="true" />
      </main>
      <Navbar />
    </PageRefreshContext.Provider>
  );
}
