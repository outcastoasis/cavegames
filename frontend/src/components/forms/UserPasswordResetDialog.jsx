import { useRef, useState } from "react";
import Dialog from "../ui/Dialog";
import { KeyRound } from "lucide-react";
import API from "../../services/api";
import {
  Field,
  ModalActions,
  ModalError,
  ModalHeader,
} from "./UserCreateModal";
import "../../styles/components/AdminUserModal.css";

export default function UserPasswordResetDialog({ user, onClose, onSuccess }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (password.length < 6) {
      setError("Das neue Passwort benötigt mindestens 6 Zeichen.");
      return;
    }

    setSubmitting(true);
    try {
      await API.patch(`/users/${user._id}`, { password });
      onSuccess("Passwort aktualisiert");
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          "Passwort konnte nicht aktualisiert werden.",
      );
      setSubmitting(false);
    }
  };

  return (
    <Dialog panel overlayClassName="admin-user-modal-overlay"
      onClose={onClose} busy={submitting} initialFocusRef={inputRef}
      aria-labelledby="user-password-title"
      className="admin-user-modal admin-user-modal--compact"
    >
      <ModalHeader
        icon={<KeyRound size={21} />}
        id="user-password-title"
        subtitle={`Neuer Zugang für ${user.displayName}.`}
        title="Passwort ändern"
      />

      <form className="admin-user-modal-form" onSubmit={handleSubmit}>
        <Field label="Neues Passwort">
          <input className="ui-input ui-input--compact"
            ref={inputRef}
            autoComplete="new-password"
            disabled={submitting}
            minLength={6}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Mindestens 6 Zeichen"
            required
            type="password"
            value={password}
          />
        </Field>
        <ModalError message={error} />
        <ModalActions
          busy={submitting}
          onClose={onClose}
          submitLabel="Passwort speichern"
        />
      </form>
    </Dialog>
  );
}
