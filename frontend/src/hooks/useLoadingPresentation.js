import { useLayoutEffect, useState } from "react";

export const LOADER_DELAY = 180;
export const LOADER_MINIMUM = 350;

// Only the visible indicator has a minimum lifetime. Reads start independently.
export default function useLoadingPresentation(pending, enabled = true, minimum = LOADER_MINIMUM, delay = LOADER_DELAY) {
  const [visibleSince, setVisibleSince] = useState(null);

  useLayoutEffect(() => {
    if (!enabled) {
      if (visibleSince !== null) setVisibleSince(null);
      return undefined;
    }
    if (pending && visibleSince === null) {
      const timer = setTimeout(() => setVisibleSince(performance.now()), delay);
      return () => clearTimeout(timer);
    }
    if (!pending && visibleSince !== null) {
      const remaining = Math.max(0, minimum - (performance.now() - visibleSince));
      const timer = setTimeout(() => setVisibleSince(null), remaining);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [pending, enabled, visibleSince, minimum, delay]);

  return { waiting: enabled && (pending || visibleSince !== null), showLoader: enabled && visibleSince !== null };
}
