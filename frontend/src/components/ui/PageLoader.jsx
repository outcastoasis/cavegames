import { useRouteReady } from "../../context/contentStage";
import CaveLoader from "./CaveLoader";
import "../../styles/components/Loading.css";

export default function PageLoader({
  title = "Cavegames wird geladen",
  message = "",
  compact = false,
  stageIndicator = false,
}) {
  const ready = useRouteReady();
  if (!ready && !stageIndicator) return null;
  return (
    <div className={compact ? "page-loader page-loader--compact" : "page-loader"}>
      <CaveLoader />
      <div className="page-loader__text" role="status" aria-live="polite">
        <strong>{title}</strong>
        {message && <span>{message}</span>}
      </div>
    </div>
  );
}
