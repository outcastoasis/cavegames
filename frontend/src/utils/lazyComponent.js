import { lazy } from "react";

export class ComponentLoadError extends Error {}

export default function lazyComponent(load) {
  return lazy(() => load().catch((cause) => {
    throw new ComponentLoadError("Die Ansicht konnte nicht geladen werden.", { cause });
  }));
}
