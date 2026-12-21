import useLoadingPresentation from "../../hooks/useLoadingPresentation";
// src/components/forms/GameAddModal.jsx
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import Dialog from "../ui/Dialog";
import API from "../../services/api";
import Button from "../ui/Button";
import Feedback from "../ui/Feedback";
import GameThumbnail from "../games/GameThumbnail";
import SegmentedControl from "../ui/SegmentedControl";
import { CategoryFilter, CategoryPicker } from "../games/GameCategories";
import { matchesGame } from "../../utils/gameCategories";
import usePendingChanges from "../../hooks/usePendingChanges";
import { confirmDiscardChanges } from "../../services/pendingChanges";
import "../../styles/components/GameAddModal.css";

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
  const [loadError, setLoadError] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const presentation = useLoadingPresentation(loading);
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const savingRef = useRef(false);
  const searchRef = useRef(null);
  const attempt = useRef(null);
  const key = `game-add:${eveningId}`;
  usePendingChanges(key, Boolean(selectedGame || name || categoryIds.length || imageUrl || description), saving);
  const close = async () => { if (!savingRef.current && await confirmDiscardChanges(key)) onClose(); };
  const changeMode = async (next) => {
    if (savingRef.current || uncertain) return;
    if (!(await confirmDiscardChanges(key))) return;
    setSelectedGame("");
    setName("");
    setCategoryIds([]);
    setImageUrl("");
    setDescription("");
    setError("");
    setSearch("");
    setCategoryFilter("");
    setMode(next);
  };

  useEffect(() => {
    fetchGames();
  }, []);

  const fetchGames = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [gameResponse, categoryResponse] = await Promise.allSettled([API.get("/games"), API.get("/games/categories")]);
      setCategoryError(categoryResponse.status === "rejected");
      if (categoryResponse.status === "fulfilled") setCategories(categoryResponse.value.data);
      if (gameResponse.status === "rejected") throw gameResponse.reason;
      setGames(gameResponse.value.data);
      if (!gameResponse.value.data.length) setMode("new");
    } catch {
      setLoadError("Spiele konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  };

  const saveGame = async (payload) => {
    if (savingRef.current || presentation.waiting) return;
    const fingerprint = JSON.stringify(payload);
    // Keep the same key after a lost response. Changed input is a new operation.
    if (uncertain && attempt.current?.fingerprint !== fingerprint) return;
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, payload, requestId: crypto.randomUUID() };
    savingRef.current = true;
    setSelectedGame(payload.gameId || "");
    setSaving(true);
    setError("");
    try {
      await API.post(`/evenings/${eveningId}/games`, { ...payload, requestId: attempt.current.requestId });
      await onSuccess?.();
      onClose();
    } catch (err) {
      const unknownResult = !err.response || err.response.status >= 500;
      setUncertain(unknownResult);
      if (!unknownResult) setSelectedGame("");
      setError(unknownResult
        ? "Die Speicherung konnte nicht bestätigt werden. Bitte unverändert erneut versuchen; dieselbe Aktion wird nur einmal gespeichert."
        : err.response?.data?.error || "Fehler beim Hinzufügen.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (uncertain && attempt.current) return saveGame(attempt.current.payload);
    if (mode !== "new") return;
    if (!name.trim()) return setError("Spielname ist erforderlich.");
    return saveGame({ newGame: { name: name.trim(), categoryIds, imageUrl: imageUrl.trim(), description: description.trim() } });
  };

  const filteredGames = games.filter((game) => uncertain ? game._id === selectedGame : matchesGame(game, search, categoryFilter));

  return (
    <Dialog panel overlayClassName="game-add-modal-overlay"
      onClose={close} busy={saving} loading={presentation.waiting} initialFocusRef={searchRef}
      className="game-add-modal"
      aria-labelledby="game-add-modal-title"
    >
      <h2 id="game-add-modal-title" tabIndex={-1}>Spiel hinzufügen</h2>

      <form onSubmit={handleSubmit} className="game-add-form" aria-busy={saving || presentation.waiting}>
        <fieldset className="game-add-fields" disabled={saving || uncertain || presentation.waiting}>
        {presentation.waiting ? (
          <div className="loading-region__placeholder">{presentation.showLoader && <p className="game-add-saving motion-reveal" role="status">Spiele werden geladen…</p>}</div>
        ) : (
          <>
            <SegmentedControl ariaLabel="Spiel erfassen" value={mode} disabled={saving || uncertain}
              onChange={changeMode} options={[{ value: "existing", label: "Spielkatalog" }, { value: "new", label: "Neues Spiel" }]} />
            {mode === "existing" && <>
              <label className="game-add-search">
                <Search size={19} aria-hidden="true" />
                <input ref={searchRef} type="search" aria-label="Spiel suchen" placeholder="Spiel suchen" data-touch-focus-target="game-add-modal-title"
                  value={search} onChange={(event) => { setSearch(event.target.value); setError(""); }} />
              </label>
              {categories.length > 0 && <CategoryFilter categories={categories} value={categoryFilter} onChange={(value) => { setCategoryFilter(value); setError(""); }} />}
              {categoryError && !loadError && <Feedback message="Kategorien konnten nicht geladen werden." onRetry={fetchGames} />}
              {loadError ? <Feedback message={loadError} onRetry={fetchGames} /> : filteredGames.length > 0 ? (
                <ul className="game-add-list" aria-label="Verfügbare Spiele">
                  {filteredGames.map((game) => (
                    <li key={game._id}>
                      <Button className={`game-add-choice${selectedGame === game._id ? " game-add-choice--pending" : ""}`} fullWidth variant="ghost" trailingIcon={<ChevronRight size={20} />}
                        aria-label={`${game.name} hinzufügen`} busy={saving && selectedGame === game._id}
                        disabled={saving || uncertain} onClick={() => saveGame({ gameId: game._id })}>
                        <span className="game-add-choice-image" aria-hidden="true">
                          <GameThumbnail imageUrl={game.imageUrl} iconSize={20} />
                        </span>
                        <span className="game-add-choice-copy">
                          <strong>{game.name}</strong>
                          {game.category && <span className="game-add-choice-category">{game.category}</span>}
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : <p className="game-add-empty" role="status">{games.length ? "Keine passenden Spiele gefunden." : "Noch keine Spiele im Katalog."}</p>}
            </>}

            {mode === "new" && (
              <>
                <label className="game-add-field">
                  <span>Spielname</span>
                  <input
                    maxLength={120}
                    id="game-add-name"
                    className="ui-input game-add-input"
                    placeholder="z. B. Codenames"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    data-touch-focus-target="game-add-modal-title"
                  />
                </label>

                {categoryError ? <Feedback message="Kategorien konnten nicht geladen werden." onRetry={fetchGames} /> : <CategoryPicker categories={categories} selected={categoryIds} onChange={setCategoryIds} disabled={saving || uncertain} />}

                <label className="game-add-field">
                  <span>Bild-URL (optional)</span>
                  <input
                    maxLength={2048}
                    id="game-add-image"
                    className="ui-input game-add-input"
                    inputMode="url"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="Link zu einem Spielbild"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                  />
                </label>

                <label className="game-add-field">
                  <span>Beschreibung (optional)</span>
                  <textarea
                    maxLength={5000}
                    id="game-add-description"
                    className="ui-input game-add-input"
                    placeholder="Kurzbeschreibung oder Hinweise"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                  />
                </label>
              </>
            )}
          </>
        )}

        </fieldset>
        {error && <Feedback message={error} />}
        {saving && <p className="game-add-saving" role="status">Spiel wird hinzugefügt…</p>}

        <div className={`game-add-actions${mode === "new" && !uncertain ? " game-add-actions--two" : ""}`}>
          <Button
            onClick={close}
            disabled={saving}
            variant="secondary"
          >
            Abbrechen
          </Button>
          {(mode === "new" || uncertain) && <Button type="submit" disabled={presentation.waiting} busy={saving}>{uncertain ? "Erneut versuchen" : "Speichern"}</Button>}
        </div>
      </form>
    </Dialog>
  );
}
