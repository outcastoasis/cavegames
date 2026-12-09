// frontend/src/pages/Login.jsx

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/authState";
import "../styles/pages/Login.css";
import logo from "../assets/images/icon-512.png";
import { LogIn, User, Lock } from "lucide-react";
import Spinner from "../components/ui/Spinner";
import Toast from "../components/ui/Toast";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [restored, setRestored] = useState(() => sessionStorage.getItem("cavegames:restored") === "true");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [backendWaiting, setBackendWaiting] = useState(false);
  const [backendAvailable, setBackendAvailable] = useState(null);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let active = true;
    let retryTimer;

    const checkBackend = async () => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2500);
      let isAvailable = false;

      try {
        const res = await fetch(
          `${import.meta.env.VITE_API_BASE_URL}/health`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );
        isAvailable = res.ok;
      } catch {
        isAvailable = false;
      } finally {
        window.clearTimeout(timeout);
      }

      if (!active) return;

      setBackendAvailable(isAvailable);

      if (!isAvailable) {
        retryTimer = window.setTimeout(checkBackend, 3000);
      }
    };

    checkBackend();

    return () => {
      active = false;
      window.clearTimeout(retryTimer);
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || backendAvailable === false) return;

    setError("");
    setIsSubmitting(true);
    setBackendWaiting(false);

    const controller = new AbortController();
    const backendWaitingTimer = window.setTimeout(() => {
      setBackendWaiting(true);
    }, 1200);
    const requestTimeout = window.setTimeout(() => {
      controller.abort();
    }, 12000);

    try {
      const res = await fetch(
        `${import.meta.env.VITE_API_BASE_URL}/auth/login`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
          signal: controller.signal,
        }
      );

      const data = await res.json().catch(() => ({}));

      if (!res.ok) throw new Error(data.error || "Login fehlgeschlagen");

      setBackendAvailable(true);
      login(data.user, data.token);
      const returnTarget = location.state?.from;
      navigate(
        typeof returnTarget === "string" && returnTarget.startsWith("/")
          ? returnTarget
          : "/",
        { replace: true },
      );
    } catch (err) {
      if (err.name === "AbortError") {
        setError(
          "Das Backend antwortet noch nicht. Bitte kurz warten und erneut versuchen."
        );
      } else {
        setError(
          err.message === "Failed to fetch"
            ? "Backend nicht erreichbar. Der Server startet vermutlich noch."
            : err.message
        );
      }
    } finally {
      window.clearTimeout(backendWaitingTimer);
      window.clearTimeout(requestTimeout);
      setBackendWaiting(false);
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-wrapper">
      {restored && <Toast message="Backup wiederhergestellt. Bitte erneut anmelden." onClose={() => { sessionStorage.removeItem("cavegames:restored"); setRestored(false); }} />}
      <div className="login-header">
        <img src={logo} alt="Logo" />
      </div>

      <div className="login-card">
        <h2>
          <LogIn size={20} /> Login
        </h2>
        <form onSubmit={handleSubmit} aria-busy={isSubmitting}>
          <label htmlFor="login-username">Benutzername</label>
          <div className="icon-input">
            <User size={18} aria-hidden="true" />
            <input
              type="text"
              id="login-username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={error ? "login-error" : undefined}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={isSubmitting || backendAvailable === false}
              required
            />
          </div>

          <label htmlFor="login-password">Passwort</label>
          <div className="icon-input">
            <Lock size={18} aria-hidden="true" />
            <input
              type="password"
              id="login-password"
              name="password"
              autoComplete="current-password"
              aria-describedby={error ? "login-error" : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting || backendAvailable === false}
              required
            />
          </div>

          <button
            type="submit"
            className="button login-button"
            disabled={isSubmitting || backendAvailable === false}
          >
            {isSubmitting && <Spinner size="small" label="Login läuft" />}
            <span>{isSubmitting ? "Einloggen..." : "Einloggen"}</span>
          </button>
          {backendAvailable === false && (
            <div className="login-status login-status--warning" role="status">
              Backend wird gestartet. Wir prüfen automatisch erneut...
            </div>
          )}
          {backendWaiting && (
            <div className="login-status" role="status">
              Backend wird gestartet. Bitte kurz warten...
            </div>
          )}
          {error && <p id="login-error" role="alert" className="login-error">{error}</p>}
        </form>
      </div>
    </div>
  );
}
