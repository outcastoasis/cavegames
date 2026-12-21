import { createContext, useContext, useLayoutEffect, useRef } from "react";

export const ContentStageContext = createContext(null);

// Register a page's primary data readiness, in addition to the lazy module.
export function useRouteLoading(pending) {
  const context = useContext(ContentStageContext);
  const marker = useRef(Symbol("content-loading"));
  const report = context?.report;
  useLayoutEffect(() => report?.(marker.current, pending), [report, pending]);
  return context?.ready ?? true;
}

export function useRouteReady() {
  return useContext(ContentStageContext)?.ready ?? true;
}
