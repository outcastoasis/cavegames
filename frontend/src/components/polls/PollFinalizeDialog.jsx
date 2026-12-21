import { CalendarDays } from "lucide-react";
import ConfirmDialog from "../ui/ConfirmDialog";
import PollVoterList from "./PollVoterList";
import { pollVoteCount, pollVoteLabel, pollVoters } from "../../utils/pollResponses";
import { formatSwissDate, formatSwissTime } from "../../utils/swissDateTime";
import "../../styles/components/PollFinalizeDialog.css";

export default function PollFinalizeDialog({ option, year, busy, error, onCancel, onConfirm }) {
  if (!option) return null;

  const { date } = option;
  const voters = pollVoters(option);

  return (
    <ConfirmDialog open title="Termin fixieren?" confirmLabel="Termin fixieren"
      icon={false} busy={busy} error={error} describeContent={false} onCancel={onCancel} onConfirm={onConfirm}>
      <div className="poll-finalize__details">
        <div className="poll-finalize__schedule">
          <CalendarDays size={22} aria-hidden="true" />
          <div>
            <time dateTime={date}>
              <strong>{formatSwissDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</strong>
              <span>{formatSwissTime(date, { hour: "2-digit", minute: "2-digit" })} Uhr</span>
            </time>
            {year && <span>Spieljahr {year}</span>}
          </div>
        </div>
        <div>
          <h3>{pollVoteLabel(pollVoteCount(option))}</h3>
          <PollVoterList users={voters} />
        </div>
        <p className="poll-finalize__note">Danach endet die Abstimmung.</p>
      </div>
    </ConfirmDialog>
  );
}
