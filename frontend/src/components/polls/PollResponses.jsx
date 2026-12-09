import { Users } from "lucide-react";
import AvatarStack from "../ui/AvatarStack";
import { pollRespondents } from "../../utils/pollResponses";
import "../../styles/components/PollResponses.css";

export default function PollResponses({ poll }) {
  const respondents = pollRespondents(poll);
  const unavailable = respondents.filter((entry) => entry.status === "unavailable");
  return <div className="polls-responses">
    <span><Users size={16} aria-hidden="true" />
      {respondents.length} {respondents.length === 1 ? "Rückmeldung" : "Rückmeldungen"}</span>
    {unavailable.length > 0 && <div className="polls-responses__declines">
      <span>Kein Termin möglich: {unavailable.length}</span>
      <AvatarStack users={unavailable.map((entry) => entry.user).filter((user) => user?.displayName)} showNames />
    </div>}
  </div>;
}
