import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import PageProblem from "../components/ui/PageProblem";
import { ComponentLoadError } from "../utils/lazyComponent";

export default function RouteError({ standalone = false }) {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  return <PageProblem status={status} standalone={standalone}
    onRetry={error instanceof ComponentLoadError ? () => window.location.reload() : undefined} />;
}
