import { useEffect, useState } from "react";
import { AuthContext } from "./authState";
import {
  AUTH_SESSION_EXPIRED_EVENT,
  AUTH_SESSION_UPDATED_EVENT,
  bootstrapLegacySession,
  clearLegacyAuthStorage,
  endSession,
  refreshSession,
  setAccessToken,
} from "../services/authSession";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const handleUpdated = (event) => {
      if (!active) return;
      setToken(event.detail.token);
      setUser(event.detail.user);
    };
    const handleExpired = () => {
      if (!active) return;
      setToken("");
      setUser(null);
    };
    window.addEventListener(AUTH_SESSION_UPDATED_EVENT, handleUpdated);
    window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpired);

    const restore = async () => {
      setLoading(true);
      setSessionError("");
      try {
        await refreshSession();
      } catch (error) {
        if (![401, 403].includes(error.status)) {
          if (active) setSessionError("Deine Sitzung konnte nicht geprüft werden. Bitte erneut versuchen.");
          return;
        }
        const legacyToken = localStorage.getItem("token");
        if (legacyToken) {
          try {
            await bootstrapLegacySession(legacyToken);
          } catch (legacyError) {
            if ([401, 403].includes(legacyError.status)) {
              clearLegacyAuthStorage();
              setAccessToken("");
            } else if (active) {
              setSessionError("Deine Sitzung konnte nicht geprüft werden. Bitte erneut versuchen.");
            }
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    restore();

    return () => {
      active = false;
      window.removeEventListener(AUTH_SESSION_UPDATED_EVENT, handleUpdated);
      window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, handleExpired);
    };
  }, [restoreAttempt]);

  // Login
  const login = (userData, tokenData) => {
    clearLegacyAuthStorage();
    setAccessToken(tokenData);
    setToken(tokenData);
    setUser(userData);
  };

  // Logout
  const logout = () => {
    void endSession();
    clearLegacyAuthStorage();
    setAccessToken("");
    setToken("");
    setUser(null);
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{ user, setUser, token, login, logout, loading, sessionError,
        retrySession: () => setRestoreAttempt((attempt) => attempt + 1) }}
    >
      {children}
    </AuthContext.Provider>
  );
}

