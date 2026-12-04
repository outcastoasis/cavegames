import { useCallback, useEffect, useRef } from "react";

// Each loader owns its latest read. Aborting a read must never cancel a write.
export default function useDataRequest() {
  const latest = useRef(null);
  useEffect(() => () => latest.current?.abort(), []);
  return useCallback((parentSignal) => {
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    const abort = () => controller.abort();
    if (parentSignal?.aborted) abort();
    else parentSignal?.addEventListener("abort", abort, { once: true });
    return {
      signal: controller.signal,
      isCurrent: () => latest.current === controller && !controller.signal.aborted,
      finish: () => parentSignal?.removeEventListener("abort", abort),
    };
  }, []);
}
