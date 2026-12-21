import LoadingRegion from "../ui/LoadingRegion";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import useDataRequest from "../../hooks/useDataRequest";
import API from "../../services/api";
import { requestMessage } from "../../services/requestState";
import { pollRespondents, pollVoteCount, pollVoteLabel, pollVoters } from "../../utils/pollResponses";
import { formatSwissDate, formatSwissTime } from "../../utils/swissDateTime";
import Button from "../ui/Button";
import Dialog from "../ui/Dialog";
import Feedback from "../ui/Feedback";
import Spinner from "../ui/Spinner";
import PollVoterList from "./PollVoterList";
import "../../styles/components/PollResponseDialog.css";

const byName = (first, second) => first.displayName.localeCompare(second.displayName, "de-CH");

export default function PollResponseDialog({ pollId, year, onClose }) {
  const titleId = useId();
  const title = useRef(null);
  const startRequest = useDataRequest();
  const [attempt, retry] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const request = startRequest();
    API.get(`/polls/${pollId}/responses`, { signal: request.signal })
      .then(({ data }) => { if (request.isCurrent()) setData(data); })
      .catch((error) => { if (request.isCurrent()) setError(requestMessage(error, "Rückmeldungen konnten nicht geladen werden.")); })
      .finally(request.finish);
  }, [attempt, pollId, startRequest]);

  return <Dialog className="poll-response-dialog" aria-labelledby={titleId} initialFocusRef={title} onClose={onClose}>
    <header className="poll-response-dialog__header">
      <div>
        <h2 id={titleId} ref={title} tabIndex={-1}>Rückmeldungen</h2>
        {year && <p>Spieljahr {year}</p>}
      </div>
      <Button size="sm" variant="ghost" iconOnly aria-label="Schliessen" onClick={onClose}><X /></Button>
    </header>
    <div className="poll-response-dialog__content">
      <LoadingRegion pending={!data && !error} fallback={<Spinner label="Rückmeldungen werden geladen" />}>
        {error && <Feedback message={error} onRetry={() => { setError(""); retry((value) => value + 1); }} />}
        {data && <PollResponseDetails data={data} />}
      </LoadingRegion>
    </div>
  </Dialog>;
}

function PollResponseDetails({ data }) {
  const respondents = pollRespondents(data);
  const groups = [
    ["Termin gewählt", "available"],
    ["Kein Termin möglich", "unavailable"],
  ].map(([label, status]) => ({ label, users: respondents.filter((entry) => entry.status === status).map((entry) => entry.user) }));
  if (data.pendingUsers) groups.push({ label: "Noch offen", users: data.pendingUsers });

  return <>
    <div className="poll-response-dialog__groups">
      {groups.map(({ label, users }) => <div className="poll-response-dialog__group" key={label}>
        <h3>{label}{" "}<span>{users.length}</span></h3>
        <PollVoterList users={[...users].sort(byName)} />
      </div>)}
    </div>
    <div className="poll-response-dialog__options">
      <h3>Stimmen pro Termin</h3>
      {[...data.options].sort((first, second) => new Date(first.date) - new Date(second.date)).map((option) => {
        const { date } = option;
        const voters = pollVoters(option).sort(byName);
        const label = <>
          <time dateTime={date}>
            <span>{formatSwissDate(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span>{" "}
            <span>{formatSwissTime(date, { hour: "2-digit", minute: "2-digit" })} Uhr</span>
          </time>
          <span className="poll-response-dialog__count">{pollVoteLabel(pollVoteCount(option))}</span>
        </>;
        return voters.length > 0 ? <details className="poll-response-dialog__option" key={date}>
          <summary className="poll-response-dialog__date" tabIndex={0}>{label}<ChevronDown size={16} aria-hidden="true" /></summary>
          <PollVoterList users={voters} />
        </details> : <div className="poll-response-dialog__date" key={date}>{label}</div>;
      })}
    </div>
  </>;
}
