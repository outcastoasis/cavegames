import { CheckCircle2, XCircle } from "lucide-react";
import SegmentedControl from "../ui/SegmentedControl";

export default function ParticipationControl({
  busy = false,
  className = "",
  participation,
  onChange,
}) {
  if (!participation?.canEdit) return null;
  return (
    <SegmentedControl
      ariaLabel="Teilnahme auswählen"
      className={className}
      value={participation.status}
      onChange={onChange}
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
