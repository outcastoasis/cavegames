import { useContext, useEffect, useRef } from "react";
import { PageRefreshContext } from "../context/pageRefresh";

// Visible child sections register too, so the logo waits for every visible read.
export default function usePageRefresh(callback, { enabled = true, blocked = false } = {}) {
  const register = useContext(PageRefreshContext);
  const current = useRef({ callback, blocked });
  useEffect(() => { current.current = { callback, blocked }; });
  useEffect(() => {
    if (!register || !enabled) return undefined;
    return register({
      run: (options) => current.current.callback(options),
      blocked: () => current.current.blocked,
    });
  }, [register, enabled]);
}
