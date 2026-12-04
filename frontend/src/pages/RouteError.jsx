import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import PageProblem from "../components/ui/PageProblem";

export default function RouteError({ standalone = false }) {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  return <PageProblem status={status} standalone={standalone} />;
}
