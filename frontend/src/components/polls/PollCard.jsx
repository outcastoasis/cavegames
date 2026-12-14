import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight, CalendarDays, Check, CheckCircle2, Clock3,
  LockKeyhole, MapPin, RefreshCw, UserRound, Users, Vote,
} from "lucide-react";
import API from "../../services/api";
import { getConfirmation, subscribeConfirmation } from "../../services/pendingChanges";
import usePendingChanges from "../../hooks/usePendingChanges";
import AvatarStack from "../ui/AvatarStack";
import Button from "../ui/Button";
import Card from "../ui/Card";
import StatusBadge from "../ui/StatusBadge";
import { formatSwissDate, formatSwissTime } from "../../utils/swissDateTime";
import { equalResponse, pollResponse, pollVoteCount, pollVoteLabel, pollVoters } from "../../utils/pollResponses";
import PollResponses from "./PollResponses";

const toId = (value) => String(value?._id ?? value ?? "");
const dateLabel = (value) => formatSwissDate(value, {
  weekday: "short", day: "2-digit", month: "short", year: "numeric",
});
const timeLabel = (value) => formatSwissTime(value, { hour: "2-digit", minute: "2-digit" });

export default function PollCard({ poll, user, readOnly = false, busy = false, onRefresh, onFinalize, onSaveError }) {
  const [form, setForm] = useState(() => {
    const response = pollResponse(poll, user?._id);
    return { draft: response, saved: response, saving: false, error: "", conflict: false, uncertain: false };
  });
  const savingRef = useRef(false);
  const mounted = useRef(true);
  const changed = !equalResponse(form.draft, form.saved) || form.uncertain || Boolean(form.error);
  const key = `${readOnly ? "poll-history" : "poll"}:${poll._id}`;
  usePendingChanges(key, !readOnly && changed, form.saving);
  const confirmation = useSyncExternalStore(subscribeConfirmation, getConfirmation);
  const disabled = busy || Boolean(confirmation);
  const evening = poll.eveningId;
  const leader = evening.spielleiterId;
  const canViewVoters = user?.role === "admin" || (Boolean(user?._id) && toId(leader) === toId(user._id));
  const canFinalize = !readOnly && canViewVoters;
  const options = poll.options || [];
  const maxVotes = Math.max(0, ...options.map(pollVoteCount));
  const correctedDate = readOnly && !options.some((option) =>
    +new Date(option.date) === +new Date(poll.finalizedOption));

  useEffect(() => {
    const response = pollResponse(poll, user?._id);
    // Reads started by other cards may predate this card's commit. Only adopt
    // server state while idle; drafts, failed writes and in-flight writes win.
    setForm((previous) => previous.saving || previous.error || previous.uncertain ||
      !equalResponse(previous.draft, previous.saved) ? previous :
      { ...previous, draft: response, saved: response });
  }, [poll, user?._id]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const save = useCallback(async () => {
    if (savingRef.current || disabled || readOnly || !changed) return;
    savingRef.current = true;
    const submitted = form.draft;
    setForm((previous) => ({ ...previous, saving: true, error: "", conflict: false }));
    try {
      await API.patch(`/polls/${poll._id}/vote`, {
        optionDates: submitted.optionDates, responseStatus: submitted.status,
        expectedOptionsVersion: poll.optionsVersion ?? 0,
      });
      if (!mounted.current) return;
      setForm((previous) => ({ ...previous, saved: submitted, uncertain: false }));
      await onRefresh();
    } catch (error) {
      if (!mounted.current) return;
      setForm((previous) => ({
        ...previous,
        error: error.response?.data?.error || "Antwort konnte nicht gespeichert werden.",
        conflict: [404, 409].includes(error.response?.status),
        // A lost response may still have committed. Even reverting the draft
        // to its old value must then write again rather than claim success.
        uncertain: true,
      }));
      // A conflict alone does not prove finalization (it may be a concurrent
      // vote). Refresh before removing a draft; failed reads keep it intact.
      if ([404, 409].includes(error.response?.status)) await onRefresh();
    } finally {
      savingRef.current = false;
      if (mounted.current) setForm((previous) => ({ ...previous, saving: false }));
    }
  }, [disabled, readOnly, changed, form.draft, poll._id, poll.optionsVersion, onRefresh]);

  useEffect(() => {
    const retrying = form.saving && form.uncertain && !form.error;
    onSaveError?.(poll._id, form.error || retrying
      ? { message: form.error, retry: save, disabled: busy || form.saving, retrying } : null);
  }, [onSaveError, poll._id, form.error, form.uncertain, busy, form.saving, save]);

  useEffect(() => () => onSaveError?.(poll._id, null), [onSaveError, poll._id]);

  useEffect(() => {
    if (readOnly || disabled || form.saving || form.error || !changed) return;
    // Debounce quick choices, serialize requests, and send the latest draft
    // after a running request finishes. Failures require an explicit retry.
    const timer = setTimeout(save, 350);
    return () => clearTimeout(timer);
  }, [readOnly, disabled, form.saving, form.error, changed, save]);

  const chooseDates = (date) => setForm((previous) => {
    const optionDates = previous.draft.optionDates.includes(date)
      ? previous.draft.optionDates.filter((entry) => entry !== date) : [...previous.draft.optionDates, date];
    return { ...previous, draft: { optionDates, status: optionDates.length ? "available" : "pending" }, error: "", conflict: false };
  });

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
        {[...options].sort((a, b) => new Date(a.date) - new Date(b.date)).map((option) => {
          const date = new Date(option.date).toISOString();
          const selected = form.draft.optionDates.includes(date);
          const chosen = readOnly && date === new Date(poll.finalizedOption).toISOString();
          const count = pollVoteCount(option);
          const percentage = maxVotes ? Math.round(count / maxVotes * 100) : 0;
          const body = <>
            <span className="poll-option__schedule">
              <span className="poll-option__date"><CalendarDays size={17} aria-hidden="true" />
                <time dateTime={date}>{dateLabel(date)}</time></span>
              <span className="poll-option__time"><Clock3 size={17} aria-hidden="true" />{timeLabel(date)}</span>
            </span>
            {!readOnly && <span className="poll-option__progress" aria-hidden="true"><span style={{ width: `${percentage}%` }} /></span>}
            <span className="poll-option__meta">
              <span className="poll-option__vote-count"><Users size={16} aria-hidden="true" />
                {pollVoteLabel(count)}</span>
              {canViewVoters && <AvatarStack users={pollVoters(option)} />}
            </span>
          </>;
          return <div key={date} className={`poll-option${readOnly ? " poll-option--readonly" : selected ? " poll-option--selected" : ""}${chosen ? " poll-option--chosen" : ""}`}>
            {readOnly ? <div className="poll-option__readonly-body">{body}</div> :
              <label className="poll-option__choice">
                <input className="poll-option__input" type="checkbox" checked={selected} disabled={disabled}
                  aria-label={`${dateLabel(date)}, ${timeLabel(date)}`}
                  onChange={() => chooseDates(date)} />
                <span className="poll-option__selection" aria-hidden="true">{selected && <Check size={16} />}</span>
                <span className="poll-option__body">{body}</span>
              </label>}
            {canFinalize && <Button className="poll-option__finalize" disabled={disabled || form.saving}
              leadingIcon={<LockKeyhole size={17} />} variant="secondary" size="sm"
              onClick={() => onFinalize({ poll, option, dirty: changed })}>Fixieren</Button>}
            {chosen && <span className="poll-option__chosen-label"><CheckCircle2 size={17} aria-hidden="true" />Gewählt</span>}
          </div>;
        })}
        {!readOnly && <div className={`poll-option${form.draft.status === "unavailable" ? " poll-option--selected" : ""}`}>
          <label className="poll-option__choice">
            <input className="poll-option__input" type="checkbox" checked={form.draft.status === "unavailable"}
              disabled={disabled} aria-label="Kein Termin möglich"
              onChange={() => setForm((previous) => ({ ...previous, error: "", conflict: false,
                draft: { optionDates: [], status: previous.draft.status === "unavailable" ? "pending" : "unavailable" },
              }))} />
            <span className="poll-option__selection" aria-hidden="true">{form.draft.status === "unavailable" && <Check size={16} />}</span>
            <span className="poll-option__body"><span className="poll-option__date">Kein Termin möglich</span></span>
          </label>
        </div>}
      </div>
      {!readOnly && <>
        {form.error && <div className="polls-feedback polls-feedback--error"
          role={onSaveError ? "group" : "alert"} aria-label={onSaveError ? "Speicherfehler" : undefined}>
          <p>{form.error}</p>
          <Button variant="secondary" disabled={form.saving || busy} leadingIcon={<RefreshCw size={18} />} onClick={save}>Erneut versuchen</Button>
          {form.conflict && <Button variant="secondary" disabled={form.saving || busy} onClick={onRefresh}>Neu laden</Button>}
        </div>}
        <div className="polls-save-status" role="status" aria-live="polite">
          {!changed && !form.saving && form.saved.status !== "pending" && <CheckCircle2 size={16} aria-hidden="true" />}
          {form.error ? "Nicht gespeichert – erneut versuchen" : form.saving || changed ? "Wird gespeichert…" :
            form.saved.status === "pending" ? "Noch keine Antwort" : "Gespeichert"}
        </div>
        {form.draft.status === "pending" && <p className="polls-answer-hint">Wenn kein Termin passt, wähle «Kein Termin möglich».</p>}
      </>}
      <PollResponses poll={poll} canViewDetails={canViewVoters} disabled={disabled || form.saving || (changed && !form.error)} />
    </Card>
  );
}
