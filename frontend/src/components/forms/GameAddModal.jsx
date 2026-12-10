// src/components/forms/GameAddModal.jsx
import { useEffect, useRef, useState } from "react";
import Dialog from "../ui/Dialog";
import API from "../../services/api";
import Button from "../ui/Button";
import usePendingChanges from "../../hooks/usePendingChanges";
import { confirmDiscardChanges } from "../../services/pendingChanges";
import "../../styles/components/Modal.css";

export default function GameAddModal({ eveningId, onClose, onSuccess }) {
  const [games, setGames] = useState([]);
  const [selectedGame, setSelectedGame] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const savingRef = useRef(false);
  const attempt = useRef(null);
  const key = `game-add:${eveningId}`;
  usePendingChanges(key, Boolean(selectedGame || name || category || imageUrl || description), saving);
  const close = async () => { if (!savingRef.current && await confirmDiscardChanges(key)) onClose(); };

  useEffect(() => {
    fetchGames();
  }, []);

  const fetchGames = async () => {
    try {
      const res = await API.get("/games");
      setGames(res.data);
    } catch {
      setError("Fehler beim Laden der Spieleliste.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (savingRef.current || loading) return;
    if (!selectedGame && !name.trim()) return setError("Spielname ist erforderlich.");
    const payload = selectedGame ? { gameId: selectedGame } : { newGame: {
      name: name.trim(), category: category.trim(), imageUrl: imageUrl.trim(), description: description.trim(),
    } };
    const fingerprint = JSON.stringify(payload);
    // Keep the same key after a lost response. Changed input is a new operation.
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, requestId: crypto.randomUUID() };
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await API.post(`/evenings/${eveningId}/games`, { ...payload, requestId: attempt.current.requestId });
      await onSuccess?.();
      onClose();
    } catch (err) {
      const unknownResult = !err.response || err.response.status >= 500;
      setUncertain(unknownResult);
      setError(unknownResult
        ? "Die Speicherung konnte nicht bestätigt werden. Bitte unverändert erneut versuchen; dieselbe Aktion wird nur einmal gespeichert."
        : err.response?.data?.error || "Fehler beim Hinzufügen.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog overlayClassName="modal-overlay game-add-modal-overlay"
      onClose={close} busy={saving} loading={loading}
      className="modal game-add-modal"
      aria-labelledby="game-add-modal-title"
    >
      <h2 id="game-add-modal-title">Spiel auswählen oder hinzufügen</h2>

      <form onSubmit={handleSubmit} className="modal-form" aria-busy={saving}>
        <fieldset disabled={saving || uncertain} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "contents" }}>
        {loading ? (
          <p>Lade Spiele...</p>
        ) : (
          <>
            <label htmlFor="game-add-existing">
              Bestehendes Spiel auswählen
            </label>
            <select
              id="game-add-existing"
              className="input"
              value={selectedGame}
              onChange={(e) => setSelectedGame(e.target.value)}
            >
              <option value="">– Neues Spiel anlegen –</option>
              {games.map((g) => (
                <option key={g._id} value={g._id}>
                  {g.name}
                  {g.category ? ` (${g.category})` : ""}
                </option>
              ))}
            </select>

            {!selectedGame && (
              <>
                <label htmlFor="game-add-name">Spielname</label>
                <input
                  maxLength={120}
                  id="game-add-name"
                  className="input"
                  placeholder="z. B. Codenames"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />

                <label htmlFor="game-add-category">Kategorie (optional)</label>
                <input
                  maxLength={80}
                  id="game-add-category"
                  className="input"
                  placeholder="z. B. Party, Strategie, Karten..."
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />

                <label htmlFor="game-add-image">Bild-URL (optional)</label>
                <input
                  maxLength={2048}
                  id="game-add-image"
                  className="input"
                  placeholder="Link zu einem Spielbild"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                />

                <label htmlFor="game-add-description">
                  Beschreibung (optional)
                </label>
                <input
                  maxLength={5000}
                  id="game-add-description"
                  className="input"
                  placeholder="Kurzbeschreibung oder Hinweise"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </>
            )}
          </>
        )}

        </fieldset>
        {error && <p className="error-text" role="alert">{error}</p>}
        {saving && <p role="status">Spiel wird hinzugefügt…</p>}

        <div className="modal-actions">
          <Button
            onClick={close}
            disabled={loading || saving}
            variant="secondary"
          >
            Abbrechen
          </Button>
          <Button type="submit" disabled={loading || saving}>
            {saving ? "Wird gespeichert…" : selectedGame ? "Auswählen" : "Speichern"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
