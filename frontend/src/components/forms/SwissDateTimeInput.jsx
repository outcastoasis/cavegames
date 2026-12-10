import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { getSwissTodayInputValue, swissDateTimeInputToIso } from "../../utils/swissDateTime";
import { formatPickerValue, parsePickerInput, pickerDateToWallTime, wallTimeToPickerDate } from "../../utils/datePicker";
import "../../styles/components/SwissDateTimeInput.css";

const DatePicker = lazy(() => import("./DatePickerCalendar"));

const quarterHours = Array.from({ length: 96 }, (_, index) =>
  `${String(Math.floor(index / 4)).padStart(2, "0")}:${String(index % 4 * 15).padStart(2, "0")}`);

export default function SwissDateTimeInput({ value, onChange, disabled, min, required,
  inputRef, dateLabel = "Datum und Zeit", describedBy }) {
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const rootRef = useRef(null);
  const fieldRef = useRef(null);
  const timesRef = useRef(null);
  const initialValue = useRef(value);
  const panelId = useId();
  const errorId = useId();
  const fieldId = useId();
  const selected = wallTimeToPickerDate(value);
  const fallback = wallTimeToPickerDate(`${min || getSwissTodayInputValue()}T19:00`);
  const active = selected || fallback;
  const [day, time] = pickerDateToWallTime(active).split("T");
  const unchanged = value === initialValue.current;
  const error = !value ? "" : !selected || !swissDateTimeInputToIso(value)
    ? "Bitte ein gültiges Datum und eine gültige Zeit wählen. Die Zeitumstellung wird berücksichtigt."
    : !unchanged && Number(time.slice(3)) % 15 !== 0
      ? "Bitte eine Zeit in Viertelstunden wählen."
      : min && day < min ? "Bitte heute oder einen späteren Tag wählen." : "";

  const close = () => { setOpen(false); fieldRef.current?.focus({ preventScroll: true }); };
  useEffect(() => { fieldRef.current?.setCustomValidity(error); }, [error]);
  useEffect(() => {
    if (!open) return;
    const outside = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const list = timesRef.current;
    const selectedTime = list?.querySelector('[aria-selected="true"]');
    if (list && selectedTime) list.scrollTop = selectedTime.offsetTop - list.clientHeight / 2 + selectedTime.clientHeight / 2;
  }, [open, time]);

  const selectTime = (nextTime) => onChange(`${day}T${nextTime}`);
  const timeKey = (event, index) => {
    const next = event.key === "ArrowDown" || event.key === "ArrowRight" ? index + 1
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? index - 1
        : event.key === "Home" ? 0 : event.key === "End" ? 95 : null;
    if (next === null) return;
    event.preventDefault();
    const buttons = [...timesRef.current.querySelectorAll("button")];
    const direction = event.key === "End" || next < index ? -1 : 1;
    let target = Math.min(95, Math.max(0, next));
    while (buttons[target]?.disabled) target += direction;
    buttons[target]?.focus();
  };

  return (
    <div ref={rootRef} className={`swiss-date-time${open ? " swiss-date-time--open" : ""}`}>
      <label className="swiss-date-time__label" htmlFor={fieldId}>
        <span>{dateLabel}</span>
      </label>
      <div className="swiss-date-time__control">
          <input id={fieldId} ref={(element) => { fieldRef.current = element; if (inputRef) inputRef.current = element; }}
            aria-label={dateLabel} aria-describedby={[describedBy, touched && error ? errorId : ""].filter(Boolean).join(" ") || undefined}
            aria-invalid={Boolean(error) || undefined} aria-controls={open ? panelId : undefined}
            value={formatPickerValue(value)} placeholder="TT.MM.JJJJ HH:mm" required={required} disabled={disabled}
            maxLength={16}
            autoComplete="off" onClick={() => setOpen(true)} onBlur={() => setTouched(true)}
            onInvalid={() => setTouched(true)}
            onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); } }}
            onChange={(event) => onChange(parsePickerInput(event.target.value))} />
        <button type="button" className="swiss-date-time__toggle" disabled={disabled}
        aria-label={`${dateLabel} ${open ? "schliessen" : "auswählen"}`} aria-expanded={open}
        aria-controls={panelId} data-dialog-escape-dismiss={open ? "" : undefined}
          onClick={() => open ? close() : setOpen(true)}><CalendarDays size={18} aria-hidden="true" /></button>
      </div>
      {touched && error && <p id={errorId} className="swiss-date-time__error" role="alert">{error}</p>}
      {open && !disabled && <div id={panelId} className="swiss-date-time__panel" role="group" aria-label={`${dateLabel} Auswahl`}>
        <Suspense fallback={<span role="status">Kalender wird geladen…</span>}><DatePicker inline selected={selected} openToDate={active}
          minDate={min ? wallTimeToPickerDate(`${min}T00:00`) : undefined}
          onChange={(date) => { if (date) onChange(`${pickerDateToWallTime(date).slice(0, 10)}T${time}`); }}
          showMonthDropdown showYearDropdown dropdownMode="select" calendarStartDay={1}
          previousMonthAriaLabel="Vorheriger Monat" nextMonthAriaLabel="Nächster Monat"
          monthDropdownItemNumber={12} yearDropdownItemNumber={200} /></Suspense>
        <div className="swiss-date-time__times">
          <span className="swiss-date-time__caption">Zeit</span>
          <div ref={timesRef} className="swiss-date-time__time-list" role="listbox" aria-label="Zeit">
            {quarterHours.map((hour, index) => {
              const unavailable = !swissDateTimeInputToIso(`${day}T${hour}`);
              return <button key={hour} type="button" role="option" aria-selected={hour === time}
                disabled={unavailable} tabIndex={hour === time || (!quarterHours.includes(time) && hour === "19:00") ? 0 : -1}
                onKeyDown={(event) => timeKey(event, index)} onClick={() => selectTime(hour)}>{hour}</button>;
            })}
          </div>
        </div>
        <button type="button" className="swiss-date-time__done" onClick={close}>Fertig</button>
      </div>}
    </div>
  );
}
