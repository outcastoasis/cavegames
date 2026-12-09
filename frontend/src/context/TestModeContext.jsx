import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { confirmDiscardChanges } from "../services/pendingChanges";
import {
  isTestModeEnabled,
  setTestModeEnabled,
  TestModeContext,
} from "./testMode";

export function TestModeProvider({ children }) {
  const [testMode, setTestModeState] = useState(isTestModeEnabled);

  const scope = useRef({ enabled: testMode, revision: 0 });
  const setTestMode = useCallback(async (enabled) => {
    const current = scope.current;
    if (enabled === current.enabled) return;
    const revision = ++current.revision;
    if (!await confirmDiscardChanges() || revision !== current.revision) return;
    current.enabled = enabled;
    setTestModeEnabled(enabled);
    setTestModeState(enabled);
  }, []);

  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key && event.key !== "testModeEnabled") return;
      const enabled = isTestModeEnabled();
      if (enabled === scope.current.enabled) return;
      // Restore the API scope immediately while the asynchronous dialog is open.
      setTestModeEnabled(scope.current.enabled);
      void setTestMode(enabled);
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [setTestMode]);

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
