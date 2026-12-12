const { validateEveningClosing } = require("./eveningClosing");
const { normalizeId } = require("./eveningParticipants");

function getEveningLabel(evening) {
  const date = evening.date
    ? new Date(evening.date).toLocaleDateString("de-CH")
    : "Datum offen";
  return `${date} (${evening.status})`;
}

function validateYearClosing(evenings) {
  const blockers = [];
  const warnings = [];
  const valuedPlayers = new Set();

  if (evenings.length === 0) {
    blockers.push({
      id: "year-empty",
      label: "Jahr ohne Abende",
      date: null,
      status: "leer",
      participantCount: 0,
      gamesCount: 0,
      issues: ["Keine Abende im Jahr vorhanden"],
      warnings: [],
    });
  }

  const eveningChecks = evenings.map((evening) => {
    const issues = [];
    if (evening.status !== "abgeschlossen") {
      issues.push("Abend ist noch nicht abgeschlossen");
    }
    const validation = validateEveningClosing(evening);
    const format = ({ gameName, message }) => gameName ? `${gameName}: ${message}` : message;
    issues.push(...validation.blockers.map(format));

    const check = {
      id: evening._id,
      label: getEveningLabel(evening),
      date: evening.date,
      status: evening.status,
      participantCount: evening.participantIds?.length || 0,
      gamesCount: evening.games?.length || 0,
      issues: [...new Set(issues)],
      warnings: [...new Set(validation.warnings.map(format))],
    };

    if (check.issues.length) blockers.push(check);
    else (evening.participantIds || []).forEach((id) => valuedPlayers.add(normalizeId(id)));
    if (check.warnings.length) warnings.push(check);
    return check;
  });

  return {
    canClose: blockers.length === 0,
    summary: {
      eveningsTotal: evenings.length,
      playersTotal: valuedPlayers.size,
      blockersTotal: blockers.length,
      warningsTotal: warnings.length,
    },
    blockers,
    warnings,
    evenings: eveningChecks,
  };
}

module.exports = { getEveningLabel, validateYearClosing };
