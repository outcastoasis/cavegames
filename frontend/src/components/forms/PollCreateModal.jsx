import { useState } from "react";
import Dialog from "../ui/Dialog";
import SwissDateTimeInput from "./SwissDateTimeInput";
import { CalendarPlus, Pencil, Plus, Trash2 } from "lucide-react";
import API from "../../services/api";
import Button from "../ui/Button";
import {
  getSwissTodayInputValue,
  swissDateTimeInputToIso,
  toSwissDateTimeInputValue,
} from "../../utils/swissDateTime";
import "../../styles/components/PollCreateModal.css";

export default function PollCreateModal({ onClose, eveningId, onSuccess, poll }) {
  const editing = Boolean(poll);
  const [options, setOptions] = useState(() => poll
    ? poll.options.map((option) => ({ id: option._id, value: toSwissDateTimeInputValue(option.date) }))
    : [{ id: crypto.randomUUID(), value: "" }]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const existing = new Map((poll?.options || []).map((option) => [option._id, option]));
  const removed = (poll?.options || []).filter((option) => !options.some((draft) => draft.id === option._id));
  const removedVotes = removed.reduce((total, option) => total + (option.votes?.length || 0), 0);
  const hasNewOptions = editing && options.some((option) => !existing.has(option.id));

  const handleChange = (index, value) => {
    setOptions((currentOptions) =>
      currentOptions.map((option, optionIndex) =>
        optionIndex === index ? { ...option, value } : option,
      ),
    );
  };

  const addOption = () => {
    if (options.length >= 5) return;
    setOptions((currentOptions) => [
      ...currentOptions,
      { id: crypto.randomUUID(), value: "" },
    ]);
  };

  const removeOption = (index) => {
    setOptions((currentOptions) =>
      currentOptions.filter((_, optionIndex) => optionIndex !== index),
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    const validOptions = editing ? options : options.filter((option) => option.value);
    if (validOptions.length < 2) {
      setError("Mindestens zwei gültige Terminvorschläge nötig.");
      return;
    }

    const dates = validOptions.map((option) => {
      const original = existing.get(option.id);
      return original && option.value === toSwissDateTimeInputValue(original.date)
        ? original.date : swissDateTimeInputToIso(option.value);
    });
    if (dates.some((date) => !date)) return setError("Bitte gültige Termine wählen. Diese Uhrzeit existiert bei der Zeitumstellung möglicherweise nicht.");
    if (new Set(dates).size !== dates.length) return setError("Die Terminvorschläge müssen unterschiedlich sein.");
    const payload = editing ? {
      expectedOptionsVersion: poll.optionsVersion ?? 0,
      options: dates.map((date, index) => ({
        ...(existing.has(validOptions[index].id) ? { _id: validOptions[index].id } : {}), date,
      })),
    } : {
      eveningId,
      options: dates.map((date) => ({ date })),
    };

    setSubmitting(true);
    try {
      const response = editing
        ? await API.patch(`/polls/${poll._id}`, payload)
        : await API.post("/polls", payload);
      onSuccess?.(response.data);
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || (editing ? "Fehler beim Bearbeiten." : "Fehler beim Erstellen."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog overlayClassName="poll-modal-overlay"
      onClose={onClose} busy={submitting}
      aria-labelledby="poll-modal-title"
      className="poll-modal"
    >
      <div className="poll-modal__header">
        <span className="poll-modal__icon" aria-hidden="true">
          {editing ? <Pencil size={23} /> : <CalendarPlus size={23} />}
        </span>
        <div>
          <h2 id="poll-modal-title">{editing ? "Umfrage bearbeiten" : "Umfrage erstellen"}</h2>
          <p>Zwei bis fünf Terminvorschläge.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="poll-modal-form">
        {editing && (
          <div className="poll-modal-warning" role="note">
            <strong>Hinweis zu den Stimmen</strong>
            <p>Änderst du Datum oder Uhrzeit eines Vorschlags, bleiben dessen Stimmen erhalten. Beim Entfernen werden die Stimmen des Vorschlags dauerhaft gelöscht.</p>
            <p>Neue Vorschläge starten ohne Stimmen – auch beim gleichen Datum. Die übrigen Nutzer mit aktivierten Umfrage-Benachrichtigungen erhalten einen Push.</p>
            <p>Ohne verbleibende Auswahl gilt eine Antwort wieder als ausstehend. Bei neuen Vorschlägen gilt das auch für bisherige Absagen.</p>
          </div>
        )}
        <div className="poll-modal-options">
          {options.map((option, index) => (
            <div key={option.id} className="poll-option-row">
              <div className="poll-modal-field poll-modal-field--datetime">
                <SwissDateTimeInput
                  pickerOnly
                  dateLabel={`Datum und Zeit für Vorschlag ${index + 1}`}
                  disabled={submitting}
                  min={editing && existing.has(option.id) ? undefined : getSwissTodayInputValue()}
                  onChange={(value) => handleChange(index, value)}
                  value={option.value}
                />
                {editing && <span>{existing.has(option.id)
                  ? `${existing.get(option.id).votes?.length || 0} ${existing.get(option.id).votes?.length === 1 ? "Stimme bleibt" : "Stimmen bleiben"} erhalten`
                  : "Neuer Vorschlag · 0 Stimmen"}</span>}
              </div>

              {options.length > 1 && (
                <Button
                  aria-label={`Terminvorschlag ${index + 1} entfernen`}
                  className="poll-option-row__remove"
                  disabled={submitting}
                  iconOnly
                  onClick={() => removeOption(index)}
                  size="sm"
                  title="Terminvorschlag entfernen"
                  variant="danger-ghost"
                >
                  <Trash2 size={18} />
                </Button>
              )}
            </div>
          ))}
        </div>

        <Button
          className="poll-modal-add"
          disabled={submitting || options.length >= 5}
          leadingIcon={<Plus size={18} />}
          onClick={addOption}
          size="sm"
          variant="secondary"
        >
          Termin hinzufügen
        </Button>

        {editing && (removed.length > 0 || hasNewOptions) && (
          <div className="poll-modal-warning" role="status">
            {removed.length > 0 && <p>Beim Speichern {removed.length === 1 ? "wird 1 Vorschlag" : `werden ${removed.length} Vorschläge`} mit insgesamt {removedVotes} {removedVotes === 1 ? "Stimme" : "Stimmen"} dauerhaft gelöscht.</p>}
            {hasNewOptions && <p>Neue Vorschläge starten mit 0 Stimmen. Beim Speichern wird eine Push-Benachrichtigung ausgelöst.</p>}
          </div>
        )}

        {error && (
          <p className="poll-error-text" role="alert">
            {error}
          </p>
        )}

        <div className="poll-modal-actions">
          <Button
            disabled={submitting}
            onClick={onClose}
            variant="secondary"
          >
            Abbrechen
          </Button>
          <Button disabled={submitting} type="submit">
            {submitting ? "Wird gespeichert..." : "Umfrage speichern"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
