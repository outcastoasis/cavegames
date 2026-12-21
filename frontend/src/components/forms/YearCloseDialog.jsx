import useLoadingPresentation from "../../hooks/useLoadingPresentation";
import { useRef } from "react";
import { Link } from "react-router-dom";
import Dialog from "../ui/Dialog";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Gamepad2,
  Info,
  Users,
} from "lucide-react";
import Button from "../ui/Button";
import Feedback from "../ui/Feedback";
import { SkeletonBlock } from "../ui/Skeleton";
import "../../styles/components/YearCloseDialog.css";
import "../../styles/components/YearResultViews.css";

export default function YearCloseDialog({
  busy,
  error,
  loading,
  onClose,
  onConfirm,
  open,
  preview,
  year,
}) {

  const titleRef = useRef(null);
  const presentation = useLoadingPresentation(loading, open);
  if (!open) return null;

  return (
    <Dialog panel overlayClassName="year-close-overlay"
      onClose={onClose} busy={busy} loading={presentation.waiting} initialFocusRef={titleRef}
      aria-labelledby="year-close-title"
      className="year-close-dialog"
    >
      <div className="year-close-dialog__header">
        <span aria-hidden="true">
          <CheckCircle2 size={23} />
        </span>
        <div>
          <h2 ref={titleRef} tabIndex={-1} id="year-close-title">Jahr {year} abschliessen</h2>
          <p>Abende und Punkte vor dem Sperren prüfen.</p>
        </div>
      </div>

      <Feedback message={error} />
      {presentation.waiting ? (
        <div className="loading-region__placeholder">{presentation.showLoader && <ClosePreviewSkeleton />}</div>
      ) : preview ? (
        <div className="year-close-dialog__content">
          <div className="year-close-summary">
            <SummaryItem
              icon={<CalendarDays size={18} />}
              label="Abende"
              value={preview.summary.eveningsTotal}
            />
            {preview.summary.playersTotal != null && <SummaryItem icon={<Users size={18} />} label="Gewertete Spieler" value={preview.summary.playersTotal} />}
            <SummaryItem
              icon={<AlertTriangle size={18} />}
              label="Blocker"
              tone={preview.summary.blockersTotal ? "error" : "success"}
              value={preview.summary.blockersTotal}
            />
            <SummaryItem
              icon={<Info size={18} />}
              label="Hinweise"
              tone={preview.summary.warningsTotal ? "warning" : "neutral"}
              value={preview.summary.warningsTotal}
            />
          </div>

          {preview.blockers.length > 0 && (
            <PreviewSection
              items={preview.blockers}
              title="Vor dem Abschluss"
              tone="error"
              valuesKey="issues"
              year={year}
            />
          )}

          {preview.warnings.length > 0 && (
            <PreviewSection
              items={preview.warnings}
              title="Hinweise"
              tone="warning"
              valuesKey="warnings"
              year={year}
            />
          )}
          {preview.warnings.length > 0 && <p className="year-close-zero-hint">Gültige Nullwertungen zählen mit und können zu geteilten Rängen führen.</p>}

          <div
            className={`year-close-result year-close-result--${
              preview.canClose ? "success" : "error"
            }`}
            role="status"
          >
            {preview.canClose ? (
              <CheckCircle2 size={19} aria-hidden="true" />
            ) : (
              <AlertTriangle size={19} aria-hidden="true" />
            )}
            <span>
              {preview.canClose
                ? "Bereit: Punkte werden neu berechnet und alle Abende gesperrt."
                : "Der Abschluss ist noch nicht möglich."}
            </span>
          </div>
        </div>
      ) : (
        <p className="year-close-dialog__unavailable">
          Die Abschlussprüfung ist nicht verfügbar.
        </p>
      )}

      <div className="year-close-dialog__actions">
        <Button disabled={busy} onClick={onClose} variant="secondary">
          Abbrechen
        </Button>
        <Button
          disabled={presentation.waiting || !preview?.canClose}
          busy={busy}
          onClick={onConfirm}
        >
          Jahr abschliessen
        </Button>
      </div>
    </Dialog>
  );
}

function SummaryItem({ icon, label, tone = "neutral", value }) {
  return (
    <div className={`year-close-summary__item year-close-summary__item--${tone}`}>
      <span aria-hidden="true">{icon}</span>
      <strong>{value}</strong>
      <small>{label}</small>
    </div>
  );
}

function PreviewSection({ items, title, tone, valuesKey, year }) {
  return (
    <section className="year-close-preview-section">
      <h3>{title}</h3>
      <div className="year-close-preview-list">
        {items.map((item) => (
          <div
            className={`year-close-preview-item year-close-preview-item--${tone}`}
            key={`${tone}-${item.id}`}
          >
            {item.id === "year-empty" ? <strong>{item.label}</strong> : <Link className="year-result-link"
              to={`/abende/${item.id}`} state={{ adminYear: Number(year) }}>{item.label}</Link>}
            <span className="year-close-preview-item__facts">
              <span>
                <Users size={15} aria-hidden="true" />
                {item.participantCount}
              </span>
              <span>
                <Gamepad2 size={15} aria-hidden="true" />
                {item.gamesCount}
              </span>
            </span>
            <ul>
              {item[valuesKey].map((value) => (
                <li key={value}>{value}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function ClosePreviewSkeleton() {
  return (
    <div className="year-close-skeleton" aria-label="Abschluss wird geprüft">
      <div>
        <SkeletonBlock />
        <SkeletonBlock />
        <SkeletonBlock />
      </div>
      <SkeletonBlock className="year-close-skeleton__body" />
    </div>
  );
}
