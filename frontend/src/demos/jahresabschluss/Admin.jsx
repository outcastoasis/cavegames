import { useState } from "react";
import {
  Check, ChevronRight, CircleAlert, ClipboardCheck, LockKeyhole, PencilLine,
  Play, RotateCcw, Send,
} from "lucide-react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import { correction, players } from "./data";
import { fullDate, shortDate } from "./results";
import { BoardArt, Disclosure, GroupMetrics, PanelDialog, YearStatus } from "./Pieces";

const milestones = [
  { Icon: LockKeyhole, title: "Abschluss", done: "Resultate gesperrt", pending: "Resultate prüfen" },
  { Icon: Play, title: "Verkündung", done: "Ränge enthüllt", pending: "Gemeinsam enthüllen" },
  { Icon: Send, title: "Freigabe", done: "In Historie und Profil sichtbar", pending: "Rückblick veröffentlichen" },
];

export function Admin({ season, progress, results, onReview, onPresentation, onPublish, onCorrection, onReset }) {
  const { closedAt, revealedAt, publishedAt, change } = progress;
  const step = [closedAt, revealedAt, publishedAt].filter(Boolean).length;
  const issueCount = results.evenings.filter((evening) => evening.issues.length).length;
  const actions = [
    { title: "Abschluss vorbereiten", text: issueCount === 1 ? "1 Abend braucht deine Aufmerksamkeit." : "Prüfe die Abende, bevor du die Resultate sperrst.", label: "Abschluss prüfen", Icon: ClipboardCheck, action: onReview },
    { title: "Bereit für die Runde?", text: "Starte die Verkündung, wenn alle am Tisch sind.", label: "Rangverkündung starten", Icon: Play, action: onPresentation },
    { title: "Rückblick veröffentlichen", text: "Mit der Freigabe erscheint der Rückblick für alle Spieler.", label: "Endstand freigeben", Icon: Send, action: onPublish },
    { title: "Die Runde kann nachlesen", text: "Jahresresultate und Auszeichnungen sind für alle Spieler sichtbar.", label: "Verkündung wiederholen", Icon: Play, action: onPresentation },
  ];
  const { title, text, label, Icon, action } = actions[step];

  return <>
    <Card as="section" className="yd-year-banner" variant="accent" padding="none" aria-label={`Spieljahr ${season}`}>
      <div className="yd-year-banner__copy">
        <p className="yd-eyebrow">Spieljahr</p><p className="yd-year-number">{season}</p><YearStatus progress={progress} />
      </div>
      <BoardArt />
    </Card>
    <div className="yd-admin-grid">
      <div className="yd-stack">
        <Card as="section" className="yd-admin-action">
          <span className="yd-icon-tile"><Icon aria-hidden="true" /></span>
          <h2>{title}</h2><p>{text}</p>
          <div className="yd-admin-action__buttons">
            <Button onClick={action} trailingIcon={<ChevronRight />}>{label}</Button>
            {step === 2 && <Button variant="ghost" onClick={onPresentation}>Verkündung wiederholen</Button>}
          </div>
        </Card>
        {onCorrection && closedAt && <Card as="section" className="yd-correction-entry">
          <h2>Abendresultat</h2>
          {change ? <Disclosure label={`Korrektur vom ${shortDate(change.at)}`}>
            <p>{players[correction.userId].displayName} · {change.game} · {fullDate(change.eveningDate)}</p>
            <p>{change.before} → {change.after} Punkte</p><p>{change.reason}</p>
          </Disclosure> : <Button variant="secondary" size="sm" leadingIcon={<PencilLine />} onClick={onCorrection}>Abendresultat korrigieren</Button>}
        </Card>}
      </div>
      <Card as="section" className="yd-milestones" aria-label="Ablauf">
        <ol>{milestones.map((milestone, index) => {
          const { Icon: StepIcon, title: stepTitle, done, pending } = milestone;
          return <li key={stepTitle} aria-current={index === step ? "step" : undefined}>
            <span className={`yd-milestone-icon${index < step ? " is-done" : ""}`}>
              {index < step ? <Check aria-hidden="true" /> : <StepIcon aria-hidden="true" />}
            </span>
            <div><strong>{stepTitle}</strong><span>{index < step ? done : pending}</span></div>
          </li>;
        })}</ol>
      </Card>
    </div>
    {onReset && <Button variant="ghost" size="sm" className="yd-reset" leadingIcon={<RotateCcw />} onClick={onReset}>Demo zurücksetzen</Button>}
  </>;
}

export function ReviewDialog({ results, season, onEvening, onClose, onConfirm }) {
  const findings = results.evenings.filter((evening) => evening.issues.length || evening.warnings.length);
  return <PanelDialog title="Abschluss prüfen" subtitle={`Spieljahr ${season}`} onClose={onClose}>
    <GroupMetrics counts={results.counts} />
    {!results.evenings.length && <p role="alert">Für dieses Spieljahr sind keine Abende erfasst.</p>}
    {findings.map((evening) => <div key={evening.id} className={`yd-inline-note${evening.issues.length ? " yd-inline-note--warning" : ""}`}>
      <CircleAlert aria-hidden="true" />
      <div>
        <strong>{evening.issues.length ? "Abschluss blockiert" : "Hinweis zur Wertung"}</strong>
        {[...evening.issues, ...evening.warnings].map((finding) => <p key={finding}>{finding}</p>)}
        {evening.warnings.length > 0 && <p>Gültige Nullwerte können zu geteilten Rängen führen.</p>}
        <button type="button" className="yd-proof" onClick={() => onEvening(evening.id, "noa")}>
          Abend vom {shortDate(evening.date)}<ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>)}
    {results.canClose && <p className="yd-review-ready"><Check aria-hidden="true" /> Alle Resultate sind vollständig.</p>}
    <div className="yd-dialog__actions">
      <Button variant="secondary" onClick={onClose}>Zurück</Button>
      <Button disabled={!results.canClose} onClick={onConfirm}>Jahr abschliessen</Button>
    </div>
  </PanelDialog>;
}

export function CorrectionDialog({ evening, onClose, onSave }) {
  const [reason, setReason] = useState("Übertragungsfehler auf dem Spielzettel");
  const game = evening.games[correction.gameIndex];
  return <PanelDialog title="Abendresultat korrigieren" subtitle={fullDate(evening.date)} onClose={onClose} focusTitle={false}>
    <form onSubmit={(event) => { event.preventDefault(); if (reason.trim()) onSave(reason.trim()); }}>
      <div className="yd-correction-diff"><strong>{game.name} · {players[correction.userId].displayName}</strong>
        <dl><div><dt>Erfasst</dt><dd>{game.scores[correction.userId]} Punkte</dd></div>
          <div><dt>Spielzettel</dt><dd>{correction.points} Punkte</dd></div></dl>
      </div>
      <label className="yd-form-label" htmlFor="yd-reason">Begründung</label>
      <textarea id="yd-reason" required rows={2} maxLength={180} value={reason} onChange={(event) => setReason(event.target.value)} />
      <p className="yd-muted">Rangliste, Statistik und Auszeichnungen werden aus dem korrigierten Abend neu berechnet.</p>
      <div className="yd-dialog__actions">
        <Button variant="secondary" onClick={onClose}>Abbrechen</Button>
        <Button type="submit" disabled={!reason.trim()}>Korrektur speichern</Button>
      </div>
    </form>
  </PanelDialog>;
}
