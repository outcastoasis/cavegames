import { useRouteReady } from "../../context/contentStage";
import useLoadingPresentation from "../../hooks/useLoadingPresentation";
import "../../styles/components/Motion.css";

// A smaller data-dependent section uses the same timing as page navigation.
export default function LoadingRegion({ pending, fallback, children, className = "" }) {
  const routeReady = useRouteReady();
  const presentation = useLoadingPresentation(pending && routeReady);
  const waiting = pending || presentation.waiting;
  const showLoader = presentation.showLoader;
  return <div className={`loading-region ${className}`.trim()} aria-busy={waiting || undefined}>
    {waiting ? <div className="loading-region__placeholder">{showLoader ? fallback : null}</div>
      : <div className="loading-region__content">{children}</div>}
  </div>;
}
