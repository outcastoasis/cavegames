// One policy for navigation, local replacement, logout and data-mode changes.
// Drafts stay in memory; leaving requires acknowledgement, saving blocks exit.
const pending = new Map();
export const setPendingChanges = (key, value) => pending.set(key, value);
export const removePendingChanges = (key) => pending.delete(key);
export const getPendingChanges = (key) => pending.get(key);
export const hasPendingChanges = () => [...pending.values()].some((entry) => entry.dirty || entry.saving);
export const hasPendingSaves = () => [...pending.values()].some((entry) => entry.saving);
let approvedUnload = false;
export const approveNextUnload = () => { approvedUnload = true; };
export function shouldWarnBeforeUnload() {
  if (approvedUnload) { approvedUnload = false; return false; }
  return hasPendingChanges();
}
export function confirmDiscardChanges(key) {
  const entries = key ? [pending.get(key)].filter(Boolean) : [...pending.values()];
  if (entries.some((entry) => entry.saving)) {
    window.alert("Speichern läuft noch. Bitte warte, bis die Aktion abgeschlossen ist.");
    return false;
  }
  return !entries.some((entry) => entry.dirty) ||
    window.confirm("Ungespeicherte Änderungen verwerfen? Deine Eingaben wurden noch nicht gespeichert.");
}
