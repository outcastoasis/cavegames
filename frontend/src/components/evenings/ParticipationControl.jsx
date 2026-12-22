import { CheckCircle2, XCircle } from "lucide-react";
import SegmentedControl from "../ui/SegmentedControl";

export default function ParticipationControl({
  busy = false,
  className = "",
  participation,
  onChange,
  onNotice,
}) {
  const isLeader = participation?.lockedReason === "leader";
  if (!participation?.canEdit && !isLeader) return null;
  return (
    <SegmentedControl
      ariaLabel={isLeader ? "Teilnahme als Spielleiter" : "Teilnahme auswählen"}
      className={className}
      value={participation.status}
      onChange={onChange}
      onReadOnlyClick={isLeader ? () => onNotice("Du bist der Spielleiter und kannst dich nicht selbst abmelden.", "info") : undefined}
      disabled={busy}
      options={[
        {
          value: "confirmed",
          label: "Dabei",
          tone: "success",
          icon: <CheckCircle2 size={18} />,
        },
        {
          value: "declined",
          label: "Nicht dabei",
          tone: "error",
          icon: <XCircle size={18} />,
        },
      ]}
    />
  );
}
