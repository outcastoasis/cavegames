import { useState } from "react";
import Dialog from "../ui/Dialog";
import SwissDateTimeInput from "./SwissDateTimeInput";
import { CalendarPlus, Plus, Trash2 } from "lucide-react";
import API from "../../services/api";
import Button from "../ui/Button";
import {
  getSwissTodayInputValue,
  swissDateTimeInputToIso,
} from "../../utils/swissDateTime";
import "../../styles/components/PollCreateModal.css";

export default function PollCreateModal({ onClose, eveningId, onSuccess }) {
  const [options, setOptions] = useState([{ value: "" }]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
      { value: "" },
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

    const validOptions = options.filter((option) => option.value);
    if (validOptions.length < 2) {
      setError("Mindestens zwei gültige Terminvorschläge nötig.");
      return;
    }

    const dates = validOptions.map((option) => swissDateTimeInputToIso(option.value));
    if (dates.some((date) => !date)) return setError("Bitte gültige Termine wählen. Diese Uhrzeit existiert bei der Zeitumstellung möglicherweise nicht.");
    if (new Set(dates).size !== dates.length) return setError("Die Terminvorschläge müssen unterschiedlich sein.");
    const payload = {
      eveningId,
      options: dates.map((date) => ({ date })),
    };

    setSubmitting(true);
    try {
      const response = await API.post("/polls", payload);
      onSuccess?.(response.data);
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || "Fehler beim Erstellen.");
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
          <CalendarPlus size={23} />
        </span>
        <div>
          <h2 id="poll-modal-title">Umfrage erstellen</h2>
          <p>Zwei bis fünf Terminvorschläge.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="poll-modal-form">
        <div className="poll-modal-options">
          {options.map((option, index) => (
            <div key={index} className="poll-option-row">
              <div className="poll-modal-field poll-modal-field--datetime">
                <SwissDateTimeInput
                  dateLabel={`Datum für Vorschlag ${index + 1}`}
                  timeLabel={`Uhrzeit für Vorschlag ${index + 1} (Schweizer Zeit)`}
                  disabled={submitting}
                  min={getSwissTodayInputValue()}
                  onChange={(value) => handleChange(index, value)}
                  value={option.value}
                />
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
