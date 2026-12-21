import Feedback from "../components/ui/Feedback";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { useAuth } from "../context/authState";
import Button from "../components/ui/Button";
import Toast from "../components/ui/Toast";
import logo from "../assets/images/icon-512.png";
import "../styles/pages/Login.css";

const unavailableMessage = "Die Anmeldung ist derzeit nicht möglich. Bitte erneut versuchen.";
const timeoutMessage = "Die Anmeldung dauert zu lange. Bitte erneut versuchen.";

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loginNotice, setLoginNotice] = useState(() => sessionStorage.getItem("cavegames:passwordChanged") ||
    (sessionStorage.getItem("cavegames:restored") === "true" ? "Backup wiederhergestellt. Bitte erneut anmelden." : ""));
  const usernameRef = useRef(null);
  const passwordRef = useRef(null);
  const requestRef = useRef(null);
  const returnFocusRef = useRef(null);
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => () => {
    const request = requestRef.current;
    requestRef.current = null;
    if (request) {
      window.clearTimeout(request.timer);
      request.controller.abort();
    }
  }, []);

  useEffect(() => {
    if (error?.field === "username") usernameRef.current?.focus();
    if (error?.field === "password") passwordRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (isSubmitting || !returnFocusRef.current) return;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (document.activeElement === document.body && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }, [isSubmitting]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (requestRef.current) return;
    if (!username.trim()) {
      setError({ field: "username", message: "Bitte deinen Benutzernamen eingeben." });
      return;
    }
    if (!password) {
      setError({ field: "password", message: "Bitte dein Passwort eingeben." });
      return;
    }

    const request = { controller: new AbortController(), timedOut: false, timer: null };
    requestRef.current = request;
    returnFocusRef.current = document.activeElement;
    request.timer = window.setTimeout(() => {
      request.timedOut = true;
      request.controller.abort();
    }, 12000);
    setError(null);
    setShowPassword(false);
    setIsSubmitting(true);

    try {
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL.replace(/\/$/, "")}/auth/login`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
        signal: request.controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (requestRef.current !== request) return;
      if (request.timedOut) {
        setError({ message: timeoutMessage });
        return;
      }
      if (!response.ok) {
        setError(response.status === 401
          ? { credentials: true, message: "Benutzername oder Passwort stimmt nicht." }
          : { message: response.status === 429
            ? "Zu viele Anmeldeversuche. Bitte später erneut versuchen."
            : unavailableMessage });
        return;
      }
      if (!data?.user?._id || typeof data.token !== "string" || !data.token) {
        setError({ message: unavailableMessage });
        return;
      }

      login(data.user, data.token);
      sessionStorage.removeItem("cavegames:restored");
      sessionStorage.removeItem("cavegames:passwordChanged");
      const returnTarget = location.state?.from;
      const internalTarget = typeof returnTarget === "string" && returnTarget.startsWith("/") &&
        !returnTarget.startsWith("//") && !returnTarget.includes("\\");
      navigate(internalTarget ? returnTarget : "/", { replace: true });
    } catch {
      if (requestRef.current !== request) return;
      setError({ message: request.timedOut ? timeoutMessage : "Keine Verbindung zum Server. Bitte erneut versuchen." });
    } finally {
      window.clearTimeout(request.timer);
      if (requestRef.current === request) {
        requestRef.current = null;
        setIsSubmitting(false);
      }
    }
  };

  const usernameInvalid = error?.field === "username" || error?.credentials;
  const passwordInvalid = error?.field === "password" || error?.credentials;

  return (
    <main className="login-wrapper">
      <Toast message={loginNotice} tone="success" onClose={() => {
        sessionStorage.removeItem("cavegames:restored");
        sessionStorage.removeItem("cavegames:passwordChanged");
        setLoginNotice("");
      }} />
      <section className="login-card" aria-labelledby="login-title">
        <header className="login-brand">
          <img src={logo} alt="Cavegames" width="96" height="96" />
          <h1 id="login-title">Anmelden</h1>
        </header>
        <form className="login-form" onSubmit={handleSubmit} noValidate aria-busy={isSubmitting}>
          <div className="login-field">
            <label htmlFor="login-username">Benutzername</label>
            <input
              ref={usernameRef}
              className="ui-input login-input"
              id="login-username"
              type="text"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={usernameInvalid || undefined}
              aria-describedby={usernameInvalid ? "login-error" : undefined}
              value={username}
              onChange={(event) => { setUsername(event.target.value); setError(null); }}
              readOnly={isSubmitting}
              required
            />
          </div>
          <div className="login-field">
            <label htmlFor="login-password">Passwort</label>
            <div className="login-password-wrap">
              <input
                ref={passwordRef}
                className="ui-input login-input login-input--password"
                id="login-password"
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={passwordInvalid || undefined}
                aria-describedby={passwordInvalid ? "login-error" : undefined}
                value={password}
                onChange={(event) => { setPassword(event.target.value); setError(null); }}
                readOnly={isSubmitting}
                required
              />
              <Button
                className="login-password-toggle"
                iconOnly
                variant="ghost"
                aria-label={showPassword ? "Passwort verbergen" : "Passwort anzeigen"}
                aria-controls="login-password"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
            </div>
          </div>
          {error && <Feedback compact id="login-error" message={error.message} />}
          <Button
            type="submit"
            fullWidth
            busy={isSubmitting}
            trailingIcon={<LogIn />}
          >
            Anmelden
          </Button>
        </form>
        <p className="login-announcement" role="status">{isSubmitting ? "Wird angemeldet…" : ""}</p>
      </section>
    </main>
  );
}
