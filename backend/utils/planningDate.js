const swissFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function swissParts(date) {
  return Object.fromEntries(swissFormatter.formatToParts(date)
    .filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}
function swissDay(date) {
  const parts = swissParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function parsePlanningDate(value) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;
  const [year, month, day, hour, minute, second] = parts.slice(1).map((part) => Number(part ?? 0));
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month, 0);
  if (month < 1 || month > 12 || day < 1 || day > calendar.getUTCDate() ||
      hour > 23 || minute > 59 || second > 59) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isQuarterHour(date) {
  const parts = swissParts(date);
  return Number(parts.minute) % 15 === 0 && Number(parts.second) === 0 && date.getUTCMilliseconds() === 0;
}

module.exports = { parsePlanningDate, isQuarterHour, swissDay };
