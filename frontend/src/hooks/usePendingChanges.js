import { useLayoutEffect } from "react";
import { removePendingChanges, setPendingChanges } from "../services/pendingChanges";

export default function usePendingChanges(key, dirty, saving = false) {
  useLayoutEffect(() => {
    setPendingChanges(key, { dirty, saving });
    return () => removePendingChanges(key);
  }, [key, dirty, saving]);
}
