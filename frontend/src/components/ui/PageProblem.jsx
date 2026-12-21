import { useEffect, useRef } from "react";
import { Compass, House, LogIn, RefreshCw, TriangleAlert } from "lucide-react";
import { useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { useAuth } from "../../context/authState";
import { useRouteReady } from "../../context/contentStage";
import Button from "./Button";
import Card from "./Card";
import "../../styles/components/PageProblem.css";

export default function PageProblem({ status = 404, standalone = false, onRetry }) {
  const { token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const setTitle = useOutletContext()?.setTitle;
  const heading = useRef(null);
  const routeReady = useRouteReady();
  const notFound = status === 404;
  const title = notFound ? "Seite nicht gefunden" : "Seite konnte nicht angezeigt werden";
  const Container = standalone ? "main" : "div";

  useEffect(() => {
    setTitle?.("Cavegames");
    if (routeReady) heading.current?.focus({ preventScroll: true });
  }, [setTitle, title, routeReady]);

  return <Container className={`page-shell page-shell--compact page-problem${standalone ? " page-problem--standalone" : ""}`}>
    <Card as="section" className="page-problem__card" aria-labelledby="page-problem-title">
      <span className="page-problem__icon" aria-hidden="true">
        {notFound ? <Compass size={28} /> : <TriangleAlert size={28} />}
      </span>
      <span className="page-problem__code" aria-hidden="true">{status}</span>
      <h1 id="page-problem-title" ref={heading} tabIndex={-1}>{title}</h1>
      <p>{notFound ? "Diese Adresse gibt es nicht oder sie wurde verschoben." : "Bitte versuche es erneut oder öffne die Startseite."}</p>
      <div className="page-problem__actions">
        {!notFound && <Button leadingIcon={<RefreshCw size={18} />}
          onClick={onRetry || (() => navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true }))}>
          Erneut versuchen
        </Button>}
        <Button leadingIcon={token ? <House size={18} /> : <LogIn size={18} />}
          variant={notFound ? "primary" : "secondary"} onClick={() => navigate(token ? "/" : "/login", { replace: true })}>
          {token ? "Zur Startseite" : "Zur Anmeldung"}
        </Button>
      </div>
    </Card>
  </Container>;
}
