import { useCallback, useEffect, useMemo, useState } from "react";
import { confirmDiscardChanges } from "../services/pendingChanges";
import {
  isTestModeEnabled,
  setTestModeEnabled,
  TestModeContext,
} from "./testMode";

export function TestModeProvider({ children }) {
  const [testMode, setTestModeState] = useState(isTestModeEnabled);

  const setTestMode = useCallback((enabled) => {
    if (enabled === testMode) return;
    if (!confirmDiscardChanges()) return;
    setTestModeEnabled(enabled);
    setTestModeState(enabled);
  }, [testMode]);

  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key && event.key !== "testModeEnabled") return;
      const enabled = isTestModeEnabled();
      if (enabled === testMode) return;
      if (!confirmDiscardChanges()) {
        // Keep API scope and the mounted form in agreement after a change
        // from another tab as well; never save a live draft into test data.
        setTestModeEnabled(testMode);
        return;
      }
      setTestModeState(enabled);
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [testMode]);

  const value = useMemo(
    () => ({ testMode, setTestMode }),
    [testMode, setTestMode]
  );

  return (
    <TestModeContext.Provider value={value}>
      {children}
    </TestModeContext.Provider>
  );
}
