import "../../styles/components/SwissDateTimeInput.css";

const quarterHours = Array.from({ length: 96 }, (_, index) =>
  `${String(Math.floor(index / 4)).padStart(2, "0")}:${String(index % 4 * 15).padStart(2, "0")}`);

// Values are Swiss wall-clock times. The caller converts them to UTC only
// when saving; the device's timezone never participates in this control.
export default function SwissDateTimeInput({ value, onChange, disabled, min, required,
  inputRef, dateLabel = "Datum", timeLabel = "Uhrzeit (Schweizer Zeit)", describedBy }) {
  const [day = "", time = "19:00"] = (value || "").split("T");
  return (
    <div className="swiss-date-time">
      <label>
        <span>Datum</span>
        <input ref={inputRef} type="date" aria-label={dateLabel} aria-describedby={describedBy}
          value={day} min={min} required={required} disabled={disabled}
          onChange={(event) => onChange(event.target.value ? `${event.target.value}T${time}` : "")} />
      </label>
      <label>
        <span>Schweizer Zeit</span>
        <select aria-label={timeLabel} aria-describedby={describedBy} value={time}
          disabled={disabled || !day} onChange={(event) => onChange(`${day}T${event.target.value}`)}>
          {!quarterHours.includes(time) && <option value={time} disabled>{time} (bisher)</option>}
          {quarterHours.map((hour) => <option key={hour} value={hour}>{hour}</option>)}
        </select>
      </label>
    </div>
  );
}
