import { useState } from "react";
import { ChevronRight, Users } from "lucide-react";
import Button from "../ui/Button";
import PollResponseDialog from "./PollResponseDialog";
import { pollRespondents } from "../../utils/pollResponses";
import "../../styles/components/PollResponses.css";

export default function PollResponses({ poll, canViewDetails = false, disabled = false }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const respondents = pollRespondents(poll);
  const unavailable = respondents.filter((entry) => entry.status === "unavailable");
  const total = poll.responseCounts?.total ?? respondents.length;
  const declines = poll.responseCounts?.unavailable ?? unavailable.length;
  const label = `${total} ${total === 1 ? "Rückmeldung" : "Rückmeldungen"}`;
  return <div className="polls-responses">
    {canViewDetails ? <Button className="polls-responses__trigger" variant="secondary" size="sm"
      leadingIcon={<Users size={16} />} trailingIcon={<ChevronRight size={16} />}
      aria-label={`${label} ansehen`} aria-haspopup="dialog" disabled={disabled}
      onClick={() => setDetailsOpen(true)}>{label}</Button> : <span><Users size={16} aria-hidden="true" />{label}</span>}
    {declines > 0 && <div>Kein Termin möglich: {declines}</div>}
    {canViewDetails && detailsOpen && <PollResponseDialog pollId={poll._id} year={poll.eveningId?.spieljahr}
      onClose={() => setDetailsOpen(false)} />}
  </div>;
}
