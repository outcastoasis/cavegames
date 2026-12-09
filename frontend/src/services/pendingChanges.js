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
// The request is shared by local cancel, navigation, logout and scope changes.
const listeners = new Set();
let request = null;
export const subscribeConfirmation = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const getConfirmation = () => request;
const notify = () => listeners.forEach((listener) => listener());
export function resolveConfirmation(approved) {
  if (!request) return;
  const current = request;
  request = null;
  notify();
  current.resolve(approved && !hasPendingSaves());
}
export async function confirmDiscardChanges(key) {
  const entries = key ? [pending.get(key)].filter(Boolean) : [...pending.values()];
  const saving = entries.some((entry) => entry.saving);
  if (!saving && !entries.some((entry) => entry.dirty)) return true;
  // A second action must never inherit approval intended for the first action.
  if (request) return false;
  return new Promise((resolve) => {
    request = { saving, resolve };
    notify();
  });
}
