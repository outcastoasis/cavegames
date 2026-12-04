import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight, CalendarDays, Check, CheckCircle2, Clock3,
  LockKeyhole, MapPin, RefreshCw, UserRound, Users, Vote,
} from "lucide-react";
import API from "../../services/api";
import usePendingChanges from "../../hooks/usePendingChanges";
import AvatarStack from "../ui/AvatarStack";
import Button from "../ui/Button";
import Card from "../ui/Card";
import StatusBadge from "../ui/StatusBadge";
import { formatSwissDate, formatSwissTime } from "../../utils/swissDateTime";

const toId = (value) => String(value?._id ?? value ?? "");
const equal = (a, b) => [...a].sort().join("|") === [...b].sort().join("|");
const savedSelection = (poll, userId) => (poll.options || [])
  .filter((option) => option.votes?.some((voter) => toId(voter) === toId(userId)))
  .map((option) => new Date(option.date).toISOString());
const dateLabel = (value) => formatSwissDate(value, {
  weekday: "short", day: "2-digit", month: "short", year: "numeric",
});
const timeLabel = (value) => formatSwissTime(value, { hour: "2-digit", minute: "2-digit" });

export default function PollCard({ poll, user, readOnly = false, busy = false, onRefresh, onFinalize }) {
  const [form, setForm] = useState(() => {
    const dates = savedSelection(poll, user?._id);
    return { selected: dates, saved: dates, hasSaved: dates.length > 0, saving: false, error: "", conflict: false };
  });
  const savingRef = useRef(false);
  const changed = !equal(form.selected, form.saved);
  const key = `${readOnly ? "poll-history" : "poll"}:${poll._id}`;
  usePendingChanges(key, !readOnly && changed, form.saving);
  const disabled = busy || form.saving;
  const evening = poll.eveningId;
  const leader = evening.spielleiterId;
  const canFinalize = !readOnly && toId(leader) === toId(user?._id);
  const correctedDate = readOnly && !poll.options.some((option) =>
    +new Date(option.date) === +new Date(poll.finalizedOption));

  useEffect(() => {
    const dates = savedSelection(poll, user?._id);
    // Refresh server votes without replacing drafts in this or another card.
    setForm((previous) => ({
      ...previous,
      selected: !previous.saving && equal(previous.selected, previous.saved)
        ? dates : previous.selected,
      saved: dates,
      hasSaved: previous.hasSaved || dates.length > 0,
    }));
  }, [poll, user?._id]);

  const save = async () => {
    if (savingRef.current || disabled || !changed) return;
    savingRef.current = true;
    const submitted = [...form.selected];
    setForm((previous) => ({ ...previous, saving: true, error: "", conflict: false }));
    try {
      await API.patch(`/polls/${poll._id}/vote`, { optionDates: submitted });
      setForm((previous) => ({ ...previous, saved: submitted, hasSaved: true }));
      await onRefresh();
    } catch (error) {
      setForm((previous) => ({
        ...previous,
        error: error.response?.data?.error || "Auswahl konnte nicht gespeichert werden.",
        conflict: [404, 409].includes(error.response?.status),
      }));
      // A conflict alone does not prove finalization (it may be a concurrent
      // vote). Refresh before removing a draft; failed reads keep it intact.
      if ([404, 409].includes(error.response?.status)) await onRefresh();
    } finally {
      savingRef.current = false;
      setForm((previous) => ({ ...previous, saving: false }));
    }
  };

  return (
    <Card as="article" id={`poll-${poll._id}`} tabIndex={-1}
      aria-labelledby={`poll-title-${poll._id}`}
      className={`polls-card polls-card--${readOnly ? "finalized" : "active"}`}>
      <div className="polls-card__header">
        <div className="polls-card__title-group">
          <span className="polls-card__icon" aria-hidden="true"><Vote size={22} /></span>
          <div>
            <h3 id={`poll-title-${poll._id}`}>Spieljahr {evening.spieljahr}</h3>
            <p className="polls-card__host"><UserRound size={16} aria-hidden="true" />
              {leader?.displayName || "Spielleitung offen"}</p>
          </div>
        </div>
        <div className="polls-card__tools">
          <StatusBadge label={readOnly ? "Fixiert" : poll.yearStatus === "planned" ? "Geplant" : "Offen"}
            tone={readOnly ? "success" : "warning"} />
          <Link className="ui-button ui-button--ghost polls-detail-link" to={`/abende/${evening._id}`}
            aria-label={`Abenddetails Spieljahr ${evening.spieljahr}`} title="Abenddetails">
            <ArrowUpRight size={20} aria-hidden="true" />
          </Link>
        </div>
      </div>
      {evening.location && <p className="polls-card__location"><MapPin size={16} aria-hidden="true" />{evening.location}</p>}
      {correctedDate && <div className="polls-corrected-date" aria-label="Fixierter Termin">
        <span className="poll-option__date"><CalendarDays size={17} aria-hidden="true" />
          <time dateTime={poll.finalizedOption}>{dateLabel(poll.finalizedOption)}</time></span>
        <span className="poll-option__time"><Clock3 size={17} aria-hidden="true" />{timeLabel(poll.finalizedOption)}</span>
      </div>}
      <div className={`polls-options${readOnly ? " polls-options--readonly" : ""}`}>
        {[...(poll.options || [])].sort((a, b) => new Date(a.date) - new Date(b.date)).map((option) => {
          const date = new Date(option.date).toISOString();
          const selected = form.selected.includes(date);
          const chosen = readOnly && date === new Date(poll.finalizedOption).toISOString();
          const voters = [...new Map((option.votes || []).filter((voter) => voter?.displayName)
            .map((voter) => [toId(voter), voter])).values()];
          const count = option.votes?.length || 0;
          const max = Math.max(0, ...poll.options.map((entry) => entry.votes?.length || 0));
          const percentage = max ? Math.round(count / max * 100) : 0;
          const body = <>
            <span className="poll-option__schedule">
              <span className="poll-option__date"><CalendarDays size={17} aria-hidden="true" />
                <time dateTime={date}>{dateLabel(date)}</time></span>
              <span className="poll-option__time"><Clock3 size={17} aria-hidden="true" />{timeLabel(date)}</span>
            </span>
            {!readOnly && <span className="poll-option__progress" aria-hidden="true"><span style={{ width: `${percentage}%` }} /></span>}
            <span className="poll-option__meta">
              <span className="poll-option__vote-count"><Users size={16} aria-hidden="true" />
                {count} {count === 1 ? "Stimme" : "Stimmen"}</span>
              <AvatarStack users={voters} showNames />
            </span>
          </>;
          return <div key={date} className={`poll-option${readOnly ? " poll-option--readonly" : selected ? " poll-option--selected" : ""}${chosen ? " poll-option--chosen" : ""}`}>
            {readOnly ? <div className="poll-option__readonly-body">{body}</div> :
              <label className="poll-option__choice">
                <input className="poll-option__input" type="checkbox" checked={selected} disabled={disabled}
                  aria-label={`${dateLabel(date)}, ${timeLabel(date)}`}
                  onChange={() => setForm((previous) => ({
                    ...previous, error: "", conflict: false,
                    selected: previous.selected.includes(date)
                      ? previous.selected.filter((entry) => entry !== date) : [...previous.selected, date],
                  }))} />
                <span className="poll-option__selection" aria-hidden="true">{selected && <Check size={16} />}</span>
                <span className="poll-option__body">{body}</span>
              </label>}
            {canFinalize && <Button className="poll-option__finalize" disabled={disabled}
              leadingIcon={<LockKeyhole size={17} />} variant="secondary" size="sm"
              onClick={() => onFinalize({ poll, date: option.date, dirty: changed })}>Fixieren</Button>}
            {chosen && <span className="poll-option__chosen-label"><CheckCircle2 size={17} aria-hidden="true" />Gewählt</span>}
          </div>;
        })}
      </div>
      {!readOnly && <>
        {form.error && <div className="polls-feedback polls-feedback--error" role="alert">
          <p>{form.error}</p>
          {form.conflict && <Button variant="secondary" leadingIcon={<RefreshCw size={18} />} onClick={onRefresh}>Neu laden</Button>}
        </div>}
        {!form.saving && (changed || form.hasSaved) && <div className="polls-save-status" role="status" aria-live="polite">
          {!changed && <CheckCircle2 size={16} aria-hidden="true" />}
          {changed ? "Nicht gespeichert" : "Gespeichert"}
        </div>}
        <Button className="polls-vote-button" fullWidth disabled={disabled || !changed} aria-busy={form.saving}
          leadingIcon={<Vote size={18} />} onClick={save}>
          {form.saving ? "Wird gespeichert…" : "Auswahl speichern"}
        </Button>
      </>}
    </Card>
  );
}
