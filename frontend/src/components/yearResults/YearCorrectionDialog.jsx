import { useId, useRef, useState } from "react";
import Button from "../ui/Button";
import ConfirmDialog from "../ui/ConfirmDialog";
import Dialog from "../ui/Dialog";
import Feedback from "../ui/Feedback";
import usePendingChanges from "../../hooks/usePendingChanges";
import API from "../../services/api";
import { saveMessage } from "../../services/requestState";
import { formatSwissDate } from "../../utils/swissDateTime";
import "../../styles/components/YearCloseDialog.css";
import "../../styles/components/YearResultViews.css";

const idOf = (value) => String(value?._id ?? value ?? "");
const validPoints = (value) => Number.isInteger(value) && value >= 0 && value <= 1_000_000;

export default function YearCorrectionDialog({ evening, revision, onClose, onSaved, onReload }) {
  const [gameId, setGameId] = useState(evening.games[0]._id);
  const [draft, setDraft] = useState({});
  const [nextGame, setNextGame] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requiresReload, setRequiresReload] = useState(false);
  const pending = useRef(false);
  const title = useRef(null);
  const key = useId();
  const game = evening.games.find(({ _id }) => _id === gameId);
  const dirty = reason.trim() !== "" || Object.keys(draft).length > 0;
  usePendingChanges(key, dirty, busy);
  const names = new Map(evening.participantRefs?.map((user) => [idOf(user), user.displayName]));
  const changed = (game.scores || []).filter(({ userId }) => Object.hasOwn(draft, idOf(userId)));
  const invalid = changed.some(({ userId }) => {
    const value = draft[idOf(userId)];
    return value.trim() === "" || !validPoints(Number(value));
  });

  function editScore(userId, before, value) {
    setDraft((current) => {
      const updated = { ...current };
      if (value.trim() && Number(value) === before) delete updated[userId];
      else updated[userId] = value;
      return updated;
    });
  }

  function switchGame(id) {
    setGameId(id);
    setDraft({});
    setReason("");
    setError("");
    setNextGame(null);
  }

  async function save(event) {
    event.preventDefault();
    if (!changed.length || invalid || !reason.trim() || pending.current || requiresReload) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await API.patch(`/years/${evening.spieljahr}/recap/evenings/${evening._id}`, {
        expectedRevision: revision,
        expectedVersion: evening.__v ?? 0,
        gameEntryId: gameId,
        scores: changed.map(({ userId }) => ({ userId: idOf(userId), points: Number(draft[idOf(userId)]) })),
        reason: reason.trim(),
      });
      onSaved();
    } catch (error) {
      setError(saveMessage(error, "Die Korrektur konnte nicht gespeichert werden."));
      setRequiresReload(error.response?.status === 409 || !error.response);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <><Dialog panel className="year-close-dialog year-correction-dialog" aria-labelledby={`${key}-title`}
    initialFocusRef={title} busy={busy} onClose={onClose}>
    <header><h2 ref={title} tabIndex={-1} id={`${key}-title`}>Abendresultat korrigieren</h2>
      <p>{formatSwissDate(evening.date, { dateStyle: "long" })}</p></header>
    <form onSubmit={save}>
      <label htmlFor={`${key}-game`}>Spieleintrag</label>
      <select id={`${key}-game`} value={gameId} disabled={busy || requiresReload} onChange={(event) => {
        if (dirty) setNextGame(event.target.value);
        else switchGame(event.target.value);
      }}>
        {evening.games.map((entry, index) => <option key={entry._id} value={entry._id}>
          {index + 1}. {entry.gameId?.name || "Gelöschtes Spiel"}
        </option>)}
      </select>
      <fieldset disabled={busy}>
        <legend>{game.gameId?.name || "Spielpunkte"}</legend>
        {(game.scores || []).filter((score) => !score.awaitingPoints && validPoints(score.points)).map((score) => {
          const userId = idOf(score.userId);
          const inputId = `${key}-${userId}`;
          return <div className="year-correction-dialog__score" key={userId}>
            <label htmlFor={inputId}>{names.get(userId) || "Gelöschter Spieler"}</label>
            <small id={`${inputId}-current`}>Erfasst {score.points}</small>
            <input id={inputId} aria-describedby={`${inputId}-current`} type="number" inputMode="numeric" min="0" max="1000000" step="1" required
              value={draft[userId] ?? score.points} onChange={(event) => editScore(userId, score.points, event.target.value)} />
          </div>;
        })}
      </fieldset>
      <label htmlFor={`${key}-reason`}>Begründung</label>
      <textarea id={`${key}-reason`} rows={2} required maxLength={500} value={reason} disabled={busy}
        onChange={(event) => setReason(event.target.value)} />
      <p>Die Jahreswertung und die Auszeichnungen werden aus den korrigierten Punkten neu berechnet.</p>
      {error && <Feedback message={error} />}
      <div className="year-close-dialog__actions">
        <Button variant="secondary" onClick={onClose} disabled={busy}>Abbrechen</Button>
        {requiresReload ? <Button onClick={onReload}>Stand neu laden</Button>
          : <Button type="submit" busy={busy} disabled={!changed.length || invalid || !reason.trim()}>Korrektur speichern</Button>}
      </div>
    </form>
  </Dialog>
  {nextGame && <ConfirmDialog open title="Spieleintrag wechseln?" confirmLabel="Eingaben verwerfen"
    onConfirm={() => switchGame(nextGame)} onCancel={() => setNextGame(null)}>
    <p>Deine Eingaben für den aktuellen Spieleintrag werden verworfen.</p>
  </ConfirmDialog>}
  </>;
}
