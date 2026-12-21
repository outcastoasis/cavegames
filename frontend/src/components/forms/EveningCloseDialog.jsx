import useLoadingPresentation from "../../hooks/useLoadingPresentation";
import { useRef } from "react";
import { ArrowDown, CalendarDays, CircleAlert, ClipboardCheck, Gamepad2, Image, Pencil, TriangleAlert, Users } from "lucide-react";
import Button from "../ui/Button";
import Dialog from "../ui/Dialog";
import Feedback from "../ui/Feedback";
import { SkeletonBlock } from "../ui/Skeleton";
import "../../styles/components/YearCloseDialog.css";

const corrections = {
  INVALID_DATE: ["Termin bearbeiten", CalendarDays],
  NO_PARTICIPANTS: ["Zur Teilnehmerliste", Users],
  INVALID_PARTICIPANTS: ["Zur Teilnehmerliste", Users],
  NO_GAMES: ["Zu den Spielen", Gamepad2],
  INVALID_GAME: ["Zum Spiel", Gamepad2],
  MISSING_SCORES: ["Punkte bearbeiten", Pencil],
  INVALID_SCORES: ["Punkte bearbeiten", Pencil],
};

export default function EveningCloseDialog({ review, busy, onClose, onRetry, onConfirm, onCorrect }) {
  const titleRef = useRef(null);
  const { preview, loading, error } = review;
  const presentation = useLoadingPresentation(loading && !preview);

  return (
    <Dialog panel className="year-close-dialog evening-close-dialog" overlayClassName="year-close-overlay"
      aria-labelledby="evening-close-title" initialFocusRef={titleRef} busy={busy} loading={presentation.waiting} onClose={onClose}>
      <div className="year-close-dialog__header">
        <span aria-hidden="true"><ClipboardCheck size={23} /></span>
        <h2 id="evening-close-title" tabIndex={-1} ref={titleRef}>Abend prüfen</h2>
      </div>

      <div className="year-close-dialog__content">
        <Feedback message={error} onRetry={!preview ? onRetry : undefined} busy={busy} />
        {presentation.waiting && <div className="loading-region__placeholder">
          {presentation.showLoader && <div className="year-close-skeleton" role="status" aria-label="Abend wird geprüft">
            <SkeletonBlock className="year-close-skeleton__body" />
          </div>}
        </div>}
        {preview && !presentation.waiting && <>
          {preview.blockers.length > 0 && (
            <section className="year-close-preview-section">
              <h3><CircleAlert size={17} aria-hidden="true" />Vor dem Abschluss korrigieren</h3>
              <div className="year-close-preview-list">
                {preview.blockers.map((issue) => {
                  const [label, Icon] = corrections[issue.code] || [];
                  const message = issue.allUnrecorded ? "Punkte noch nicht erfasst." : issue.participantNames?.length
                    ? `Punkte fehlen für ${issue.participantNames.join(", ")}.` : issue.message;
                  return (
                    <div className="year-close-preview-item year-close-preview-item--error" key={`${issue.code}-${issue.gameEntryId || ""}`}>
                      <div>
                        <strong>{issue.gameName || issue.message}</strong>
                        {issue.gameName && <p>{message}</p>}
                      </div>
                      {Icon && <Button variant="ghost" size="sm" iconOnly aria-label={issue.gameName ? `${label}: ${issue.gameName}` : label}
                        title={label} disabled={busy} onClick={() => onCorrect(issue)}>
                        <Icon size={18} />
                      </Button>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {preview.placements.length > 0 && (
            <section className="year-close-preview-section">
              <h3>Platzierungen</h3>
              <ol className="evening-close-placements">
                {preview.placements.map(({ userId, name, place, points }) => (
                  <li key={userId}><span>{place}. {name}</span><strong>{points} Pkt.</strong></li>
                ))}
              </ol>
            </section>
          )}
          {preview.warnings.length > 0 && (
            <section className="year-close-preview-section">
              <h3><TriangleAlert size={17} aria-hidden="true" />Nullwertungen prüfen</h3>
              <div className="year-close-preview-list">
                {preview.warnings.map(({ gameEntryId, gameName, message }) => (
                  <div className="year-close-preview-item year-close-preview-item--warning" key={gameEntryId}>
                    <div><strong>{gameName}</strong><p>{message}.</p></div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {!preview.hasPhoto && (
            <div className="evening-close-photo">
              <Image size={18} aria-hidden="true" />
              <span>Abendfoto fehlt noch. Es ist optional.</span>
              <Button variant="ghost" size="sm" iconOnly aria-label="Zum Abendfoto" title="Zum Abendfoto"
                disabled={busy} onClick={() => onCorrect({ code: "PHOTO" })}>
                <ArrowDown size={18} />
              </Button>
            </div>
          )}
        </>}
      </div>

      <div className="year-close-dialog__actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>Zurück</Button>
        <Button busy={busy} disabled={presentation.waiting || !preview || preview.blockers.length > 0} onClick={onConfirm}>
          Abend abschliessen
        </Button>
      </div>
    </Dialog>
  );
}
