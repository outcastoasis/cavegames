// frontend/src/components/ProtectedRoute.jsx

import { Navigate, useLocation, useMatches } from "react-router-dom";
import { useAuth } from "../context/authState";
import useLoadingPresentation from "../hooks/useLoadingPresentation";
import PageLoader from "./ui/PageLoader";
import Feedback from "./ui/Feedback";
import NotFound from "../pages/NotFound";

export default function ProtectedRoute({ children }) {
  const { token, loading, sessionError, retrySession } = useAuth();
  const location = useLocation();
  const { waiting, showLoader } = useLoadingPresentation(loading);
  const unknownRoute = useMatches().some((match) => match.handle?.notFound);

  if (waiting) {
    if (!showLoader) return null;
    return (
      <PageLoader
        title="Authentifizierung wird geladen"
        message="Wir prüfen deine Sitzung."
      />
    );
  }

  if (!token && unknownRoute) return <NotFound standalone />;
  if (!token && sessionError) return <div className="page-shell"><Feedback message={sessionError} onRetry={retrySession} /></div>;
  if (!token) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}${location.hash}` }}
      />
    );
  }

  return children;
}
