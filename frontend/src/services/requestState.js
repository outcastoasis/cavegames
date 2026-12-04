export function requestMessage(error, fallback = "Die Daten konnten nicht geladen werden.") {
  if (error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT" || error?.name === "TimeoutError" ||
      error?.config?.signal?.reason?.name === "TimeoutError") {
    return "Die Verbindung dauert zu lange. Bitte erneut versuchen.";
  }
  return error?.response?.data?.error || fallback;
}

export function saveMessage(error, fallback = "Speichern fehlgeschlagen. Deine Eingaben bleiben erhalten.") {
  if (!error?.response) return "Speicherbestätigung fehlt. Bitte zuerst den aktuellen Stand prüfen.";
  return requestMessage(error, fallback);
}

// Bounds browser APIs that do not themselves accept an AbortSignal.
export function waitWithSignal(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || new DOMException("Abgebrochen", "AbortError"));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
