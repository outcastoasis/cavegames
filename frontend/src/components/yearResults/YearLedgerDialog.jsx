import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronRight, X } from "lucide-react";
import { Link } from "react-router-dom";
import API from "../../services/api";
import useDataRequest from "../../hooks/useDataRequest";
import { requestMessage } from "../../services/requestState";
import { formatSwissDate } from "../../utils/swissDateTime";
import Dialog from "../ui/Dialog";
import Button from "../ui/Button";
import Feedback from "../ui/Feedback";
import LoadingRegion from "../ui/LoadingRegion";
import { SkeletonBlock } from "../ui/Skeleton";
import "../../styles/components/YearCloseDialog.css";
import "../../styles/components/YearResultViews.css";

export default function YearLedgerDialog({ year, player, onClose }) {
  const title = useRef(null);
  const startRequest = useDataRequest();
  const [attempt, retry] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const request = startRequest();
    API.get(`/years/${year}/recap/players/${player.userId}`, { signal: request.signal })
      .then(({ data }) => { if (request.isCurrent()) setData(data); })
      .catch((error) => { if (request.isCurrent()) setError(requestMessage(error, "Punktebeleg konnte nicht geladen werden.")); })
      .finally(request.finish);
  }, [attempt, player.userId, startRequest, year]);

  return <Dialog panel className="year-close-dialog year-ledger-dialog" aria-labelledby="year-ledger-title"
    initialFocusRef={title} onClose={onClose}>
    <header className="year-ledger-dialog__heading"><div><small>Spieljahr {year}</small>
      <h2 id="year-ledger-title" ref={title} tabIndex={-1}>{player.name}</h2></div>
      <Button size="sm" variant="ghost" iconOnly aria-label="Schliessen" title="Schliessen" onClick={onClose}><X /></Button>
    </header>
    <p className="year-ledger-dialog__sum"><span>Jahrespunkte</span><strong>{data?.totalPoints ?? player.totalPoints}</strong></p>
    <LoadingRegion pending={!data && !error} fallback={<SkeletonBlock className="year-ledger-loading" />}>
    {error && <Feedback message={error} onRetry={() => { setError(""); retry((value) => value + 1); }} />}
    {data && (data.evenings.length ? <ul className="year-ledger-dialog__list">{data.evenings.map(({ date, eveningId, points, place }, index) => {
      const label = <><CalendarDays size={17} aria-hidden="true" /><span><strong>{formatSwissDate(date)}</strong>
        {place != null && <small>Abendrang {place}</small>}</span><strong>{points == null ? "–" : `${points} Pkt.`}</strong></>;
      return <li key={eveningId || index}>{eveningId ? <Link to={`/abende/${eveningId}`} state={{ historyYear: year }}>
        {label}<ChevronRight size={17} aria-hidden="true" />
      </Link> : <div>{label}</div>}</li>;
    })}</ul> : <p>Für dieses Spieljahr sind keine einzelnen Abendresultate vorhanden.</p>)}
    </LoadingRegion>
  </Dialog>;
}
