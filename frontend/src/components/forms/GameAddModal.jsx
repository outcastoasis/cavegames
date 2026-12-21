// src/components/forms/GameAddModal.jsx
import { useEffect, useRef, useState } from "react";
import Dialog from "../ui/Dialog";
import API from "../../services/api";
import Button from "../ui/Button";
import SegmentedControl from "../ui/SegmentedControl";
import { CategoryFilter, CategoryPicker } from "../games/GameCategories";
import { matchesGame } from "../../utils/gameCategories";
import usePendingChanges from "../../hooks/usePendingChanges";
import { confirmDiscardChanges } from "../../services/pendingChanges";
import "../../styles/components/Modal.css";

export default function GameAddModal({ eveningId, onClose, onSuccess }) {
  const [games, setGames] = useState([]);
  const [selectedGame, setSelectedGame] = useState("");
  const [mode, setMode] = useState("existing");
  const [name, setName] = useState("");
  const [categoryIds, setCategoryIds] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [categoryError, setCategoryError] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const savingRef = useRef(false);
  const existingSelectRef = useRef(null);
  const attempt = useRef(null);
  const key = `game-add:${eveningId}`;
  usePendingChanges(key, Boolean(selectedGame || name || categoryIds.length || imageUrl || description), saving);
  const close = async () => { if (!savingRef.current && await confirmDiscardChanges(key)) onClose(); };
  const changeMode = async (next) => {
    if (!(await confirmDiscardChanges(key))) return;
    setSelectedGame("");
    setName("");
    setCategoryIds([]);
    setImageUrl("");
    setDescription("");
    setError("");
    setMode(next);
  };

  useEffect(() => {
    fetchGames();
  }, []);

  const fetchGames = async () => {
    setLoading(true);
    setError("");
    try {
      const [gameResponse, categoryResponse] = await Promise.allSettled([API.get("/games"), API.get("/games/categories")]);
      if (gameResponse.status === "rejected") throw gameResponse.reason;
      setGames(gameResponse.value.data);
      if (!gameResponse.value.data.length) setMode("new");
      setCategoryError(categoryResponse.status === "rejected");
      if (categoryResponse.status === "fulfilled") setCategories(categoryResponse.value.data);
    } catch {
      setError("Fehler beim Laden der Spieleliste.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (savingRef.current || loading) return;
    if (mode === "existing" && !selectedGame) return setError("Bitte ein Spiel auswählen.");
    if (mode === "new" && !name.trim()) return setError("Spielname ist erforderlich.");
    const payload = mode === "existing" ? { gameId: selectedGame } : { newGame: {
      name: name.trim(), categoryIds, imageUrl: imageUrl.trim(), description: description.trim(),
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
      onClose={close} busy={saving} loading={loading} initialFocusRef={existingSelectRef}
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
            <SegmentedControl ariaLabel="Spiel erfassen" value={mode} disabled={saving || uncertain}
              onChange={changeMode} options={[{ value: "existing", label: "Bestehend" }, { value: "new", label: "Neu" }]} />
            {mode === "existing" && <>
              <input type="search" className="input" aria-label="Spiel suchen" placeholder="Spiel suchen" value={search} onChange={(event) => { setSearch(event.target.value); setSelectedGame(""); }} />
              {categories.length > 0 && <CategoryFilter categories={categories} value={categoryFilter} onChange={(value) => { setCategoryFilter(value); setSelectedGame(""); }} />}
            <label htmlFor="game-add-existing">
              Bestehendes Spiel auswählen
            </label>
            <select
              id="game-add-existing"
              ref={existingSelectRef}
              className="input"
              value={selectedGame}
              onChange={(e) => setSelectedGame(e.target.value)}
            >
              <option value="">Spiel auswählen</option>
              {games.filter((game) => matchesGame(game, search, categoryFilter)).map((g) => (
                <option key={g._id} value={g._id}>
                  {g.name}
                  {g.category ? ` (${g.category})` : ""}
                </option>
              ))}
            </select>
            {games.filter((game) => matchesGame(game, search, categoryFilter)).length === 0 && <p className="game-category-legacy">Keine passenden Spiele gefunden.</p>}
            </>}

            {mode === "new" && (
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

                {categoryError ? <Button variant="secondary" onClick={fetchGames}>Kategorien erneut laden</Button> : <CategoryPicker categories={categories} selected={categoryIds} onChange={setCategoryIds} disabled={saving || uncertain} />}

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
                <textarea
                  maxLength={5000}
                  id="game-add-description"
                  className="input"
                  placeholder="Kurzbeschreibung oder Hinweise"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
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
          <Button type="submit" disabled={loading || (mode === "existing" && !selectedGame)} busy={saving}>
            {mode === "existing" ? "Auswählen" : "Speichern"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
