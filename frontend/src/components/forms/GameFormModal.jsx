import Feedback from "../ui/Feedback";
import { useRef, useState } from "react";
import Dialog from "../ui/Dialog";
import { Gamepad2, Pencil } from "lucide-react";
import API from "../../services/api";
import Button from "../ui/Button";
import { CategoryPicker } from "../games/GameCategories";
import usePendingChanges from "../../hooks/usePendingChanges";
import { confirmDiscardChanges } from "../../services/pendingChanges";
import "../../styles/components/AdminGameModal.css";

export default function GameFormModal({ game, categories = [], onClose, onSuccess }) {
  const isEditing = Boolean(game?._id);
  const [form, setForm] = useState(() => ({
    name: game?.name || "",
    imageUrl: game?.imageUrl || "",
    description: game?.description || "",
  }));
  const [categoryIds, setCategoryIds] = useState(game?.categoryIds || []);
  const [categoriesChanged, setCategoriesChanged] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const firstInputRef = useRef(null);
  const savingRef = useRef(false);
  const pendingKey = `game-catalog:${game?._id || "new"}`;
  usePendingChanges(pendingKey, categoriesChanged || Object.entries(form).some(([key, value]) => value !== (game?.[key] || "")), submitting);
  const close = async () => { if (!savingRef.current && await confirmDiscardChanges(pendingKey)) onClose(); };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    setError("");

    if (!form.name.trim()) {
      setError("Bitte einen Spielnamen eingeben.");
      return;
    }

    setSubmitting(true);
    savingRef.current = true;
    const payload = {
      ...form,
      name: form.name.trim(),
      ...(!isEditing || categoriesChanged ? { categoryIds } : {}),
      imageUrl: form.imageUrl.trim(),
      description: form.description.trim(),
    };

    try {
      if (isEditing) {
        await API.patch(`/games/${game._id}`, payload);
      } else {
        await API.post("/games", payload);
      }

      await onSuccess?.(
        isEditing ? "Spiel aktualisiert" : "Spiel erstellt",
      );
      onClose();
    } catch (requestError) {
      setError(
        requestError.response?.data?.error ||
          `Spiel konnte nicht ${isEditing ? "aktualisiert" : "erstellt"} werden.`,
      );
      setSubmitting(false);
    } finally { savingRef.current = false; }
  };

  return (
    <Dialog panel overlayClassName="admin-game-modal-overlay"
      onClose={close} busy={submitting} initialFocusRef={firstInputRef}
      aria-labelledby="admin-game-modal-title"
      className="admin-game-modal"
    >
      <div className="admin-game-modal__header">
        <span aria-hidden="true">
          {isEditing ? <Pencil size={21} /> : <Gamepad2 size={22} />}
        </span>
        <div>
          <h2 id="admin-game-modal-title">
            {isEditing ? "Spiel bearbeiten" : "Neues Spiel"}
          </h2>
        </div>
      </div>

      <form className="admin-game-modal__form" onSubmit={handleSubmit}>
        <GameField label="Name">
          <input className="ui-input ui-input--compact"
            ref={firstInputRef}
            autoComplete="off"
            disabled={submitting}
            maxLength={120}
            name="name"
            onChange={handleChange}
            placeholder="z. B. Catan"
            required
            value={form.name}
          />
        </GameField>

        <CategoryPicker categories={categories} selected={categoryIds} disabled={submitting}
          legacy={!categoriesChanged && !Array.isArray(game?.categoryIds) ? game?.category : undefined}
          onChange={(ids) => { setCategoryIds(ids); setCategoriesChanged(true); }} />

        <GameField label="Bild-URL">
          <input className="ui-input ui-input--compact"
            autoCapitalize="none"
            autoComplete="url"
            disabled={submitting}
            inputMode="url"
            maxLength={2048}
            name="imageUrl"
            onChange={handleChange}
            placeholder="https://…"
            type="url"
            value={form.imageUrl}
          />
        </GameField>

        <GameField label="Beschreibung">
          <textarea className="ui-input ui-input--compact"
            disabled={submitting}
            maxLength={5000}
            name="description"
            onChange={handleChange}
            placeholder="Kurze Beschreibung oder Hinweise"
            rows={3}
            value={form.description}
          />
        </GameField>

        {error && (
          <Feedback compact message={error} />
        )}

        <div className="admin-game-modal__actions">
          <Button disabled={submitting} onClick={close} variant="secondary">
            Abbrechen
          </Button>
          <Button busy={submitting} type="submit">
            {isEditing ? "Speichern" : "Erstellen"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function GameField({ children, label }) {
  return (
    <label className="admin-game-modal__field">
      <span>{label}</span>
      {children}
    </label>
  );
}
