import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import useDataRequest from "../../hooks/useDataRequest";
import API from "../../services/api";
import { requestMessage } from "../../services/requestState";
import { formatSwissDate, formatSwissDateTime } from "../../utils/swissDateTime";
import Button from "../ui/Button";
import Card from "../ui/Card";
import Feedback from "../ui/Feedback";
import LoadingRegion from "../ui/LoadingRegion";
import { YearAwards } from "./YearResultViews";

export default function YearCorrectionLog({ year, evenings }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const startRequest = useDataRequest();
  const load = useCallback(async () => {
    const request = startRequest();
    setLoading(true);
    setError("");
    try {
      const { data } = await API.get(`/years/${year}/recap/corrections`, { signal: request.signal });
      if (request.isCurrent()) setEntries(data);
    } catch (error) {
      if (request.isCurrent()) setError(requestMessage(error, "Änderungsverlauf konnte nicht geladen werden."));
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
  }, [startRequest, year]);

  return <Card as="section" className="year-correction-log">
    <Button variant="ghost" aria-expanded={open} aria-controls="year-correction-log" onClick={() => {
      setOpen(!open);
      if (!open && !entries && !loading) load();
    }}>Änderungsverlauf</Button>
    <div id="year-correction-log" hidden={!open}>
      {open && <LoadingRegion pending={loading && !entries} fallback={<p role="status">Änderungen werden geladen.</p>}>
      <Feedback message={error} onRetry={load} />
      {entries && <ol>{entries.map((entry) => {
        const evening = evenings.find(({ _id }) => _id === entry.eveningId);
        const game = evening?.games.find(({ _id }) => _id === entry.gameEntryId);
        return <li key={entry.revision}>
          {evening && <Link className="year-result-link" to={`/abende/${entry.eveningId}`} state={{ adminYear: year }}>
            {formatSwissDate(evening.date)} · {game?.gameId?.name || "Spielabend"}
          </Link>}
          <p><strong>{entry.actorName}</strong> · {formatSwissDateTime(entry.at, { dateStyle: "medium", timeStyle: "short" })}</p>
          {entry.scores.map(({ userId, name, before, after }) => <p key={userId}>{name} · {before} → {after} Punkte</p>)}
          <p>{entry.reason}</p>
          {entry.previousAwards?.length > 0 && <details>
            <summary>Auszeichnungen vor der Korrektur</summary>
            <YearAwards awards={entry.previousAwards} showNames linkEvenings={false} />
          </details>}
        </li>;
      })}</ol>}
      </LoadingRegion>}
    </div>
  </Card>;
}
