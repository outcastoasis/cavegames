import { Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ContentStageContext, useRouteLoading } from "../../context/contentStage";
import useLoadingPresentation from "../../hooks/useLoadingPresentation";
import PageLoader from "./PageLoader";
import "../../styles/components/Motion.css";

function ResolvedContent({ children }) {
  useRouteLoading(false);
  return children;
}

function PendingModule() {
  useRouteLoading(true);
  return null;
}

// Keep the destination mounted behind the loader so its real data requests
// can start immediately. A route owns this stage until it is first revealed.
export default function ContentStage({ children, mode = "route", direction = "fade", initialOnly = true,
  fallback, title, onPresentationState }) {
  const pendingMarkers = useRef(new Set());
  const [pending, setPending] = useState(true);
  const [presented, setPresented] = useState(false);
  const { waiting, showLoader } = useLoadingPresentation(pending && (!initialOnly || !presented), true, mode === "route" ? 450 : undefined, mode === "route" ? 250 : undefined);
  const ready = !waiting;
  const report = useCallback((marker, loading) => {
    if (loading) pendingMarkers.current.add(marker);
    else pendingMarkers.current.delete(marker);
    setPending(pendingMarkers.current.size > 0);
    return () => {
      pendingMarkers.current.delete(marker);
      setPending(pendingMarkers.current.size > 0);
    };
  }, []);

  useLayoutEffect(() => {
    if (ready && !presented) setPresented(true);
  }, [ready, presented]);

  useLayoutEffect(() => {
    onPresentationState?.({ ready, showLoader });
  }, [ready, showLoader, onPresentationState]);

  const context = useMemo(() => ({ report, ready }), [report, ready]);

  return <div className={`content-stage content-stage--${mode} content-stage--${direction}`}
    data-ready={ready} aria-busy={!ready || undefined}>
    {waiting && <div className="content-stage__loading">
      {showLoader && (fallback || <PageLoader title={title} compact={mode === "route"} stageIndicator />)}
    </div>}
    <div className="content-stage__content" inert={ready ? undefined : true} aria-hidden={!ready || undefined}>
      <ContentStageContext.Provider value={context}>
        <Suspense fallback={<PendingModule />}>
          <ResolvedContent>{children}</ResolvedContent>
        </Suspense>
      </ContentStageContext.Provider>
    </div>
  </div>;
}
