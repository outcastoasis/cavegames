import { TZDate } from "@date-fns/tz";

const pad = (value) => String(value).padStart(2, "0");

// The picker edits wall-clock fields, not instants. A UTC-backed Date keeps
// date-fns calendar arithmetic independent of the device's DST transitions.
// Conversion to a real Swiss instant remains in swissDateTime.js when saving.
export function wallTimeToPickerDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value || "")) return null;
  const date = new TZDate(`${value}:00Z`, "UTC");
  return Number.isFinite(+date) && pickerDateToWallTime(date) === value ? date : null;
}

export function pickerDateToWallTime(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatPickerValue(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(value || "");
  return match ? `${match[3]}.${match[2]}.${match[1]} ${match[4]}` : value || "";
}

export function parsePickerInput(text) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}:\d{2})$/.exec(text);
  return match ? `${match[3]}-${match[2]}-${match[1]}T${match[4]}` : text;
}
