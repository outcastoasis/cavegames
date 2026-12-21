import { useRouteLoading } from "../context/contentStage";
import Feedback from "../components/ui/Feedback";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import Dialog from "../components/ui/Dialog";
import { Navigate, useOutletContext } from "react-router-dom";
import {
  Gamepad2,
  Archive,
  ArchiveRestore,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import GameFormModal from "../components/forms/GameFormModal";
import GameCategoryAdmin from "../components/games/GameCategoryAdmin";
import GameThumbnail from "../components/games/GameThumbnail";
import { CategoryFilter, GameCategoryLabels, GameDescription } from "../components/games/GameCategories";
import { matchesGame } from "../utils/gameCategories";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { SkeletonBlock } from "../components/ui/Skeleton";
import StatusBadge from "../components/ui/StatusBadge";
import Toast from "../components/ui/Toast";
import useToast from "../hooks/useToast";
import SegmentedControl from "../components/ui/SegmentedControl";
import { useAuth } from "../context/authState";
import { useTestMode } from "../context/testMode";
import API from "../services/api";
import "../styles/pages/AdminGames.css";

const actionLabels = {
  delete: { title: "Spiel endgültig löschen?", confirm: "Endgültig löschen" },
  archive: { title: "Spiel archivieren?", confirm: "Archivieren" },
  restore: { title: "Spiel wiederherstellen?", confirm: "Wiederherstellen" },
};

function GameImage({ imageUrl, name, onPreview }) {
  if (!imageUrl) {
    return (
      <span className="admin-game-image" aria-hidden="true">
        <GameThumbnail iconSize={23} />
      </span>
    );
  }

  return (
    <button
      aria-label={`Bild von ${name} vergrössern`}
      className="admin-game-image admin-game-image--interactive"
      onClick={onPreview}
      type="button"
    >
      <GameThumbnail imageUrl={imageUrl} iconSize={23} />
    </button>
  );
}

export default function AdminGames() {
  const { user } = useAuth();
  const { testMode } = useTestMode();
  const { setTitle } = useOutletContext();
  const [games, setGames] = useState([]);
  const [categories, setCategories] = useState([]);
  const [categoryError, setCategoryError] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [view, setView] = useState("games");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  useRouteLoading(loading);
  const [loadError, setLoadError] = useState("");
  const [formGame, setFormGame] = useState(undefined);
  const [confirmAction, setConfirmActionState] = useState(null);
  const [dialogError, setDialogError] = useState("");
  const setConfirmAction = (value) => { setDialogError(""); setConfirmActionState(value); };
  const [statusFilter, setStatusFilter] = useState("available");
  const [actionBusy, setActionBusy] = useState(false);
  const [previewGame, setPreviewGame] = useState(null);
  const [toast, setToast, dismissToast] = useToast();

  const startRequest = useDataRequest();
  const fetchGames = useCallback(async ({ showLoader = false, signal } = {}) => {
    const request = startRequest(signal);
    if (showLoader) setLoading(true);

    try {
      const [response, categoryResponse] = await Promise.allSettled([
        API.get("/games", { params: { includeArchived: true }, signal: request.signal }),
        API.get("/games/categories", { params: { includeArchived: true }, signal: request.signal }),
      ]);
      if (!request.isCurrent()) return false;
      if (categoryResponse.status === "fulfilled") {
        setCategories(categoryResponse.value.data);
        setCategoryError("");
      } else setCategoryError("Kategorien konnten nicht geladen werden.");
      if (response.status === "rejected") throw response.reason;
      setGames(response.value.data);
      setLoadError("");
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Spiele:", error);
      setLoadError(
        error.response?.data?.error || "Spiele konnten nicht geladen werden.",
      );
      return false;
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
    return true;
  }, [startRequest]);
  usePageRefresh(fetchGames, { blocked: actionBusy });

  useEffect(() => {
    setTitle("Spieleverwaltung");
    fetchGames();
  }, [fetchGames, setTitle]);

  const filteredGames = useMemo(() => {
    return games.filter((game) => {
      if (statusFilter === "available" && game.archived === true) return false;
      if (statusFilter === "archived" && game.archived !== true) return false;
      return matchesGame(game, search, categoryFilter);
    });
  }, [games, search, statusFilter, categoryFilter]);

  if (!user || user.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  const handleConfirmedAction = async () => {
    if (!confirmAction || actionBusy) return;
    const { type, game } = confirmAction;
    setDialogError("");
    setActionBusy(true);

    try {
      if (type === "delete") {
        const response = await API.delete(`/games/${game._id}`);
        setGames((current) => current.filter((item) => item._id !== game._id));
        setToast(response.data.warning || "Spiel endgültig gelöscht", response.data.warning ? "warning" : "success");
      } else {
        const response = await API.patch(`/games/${game._id}`, {
          archived: type === "archive",
        });
        setGames((current) => current.map((item) =>
          item._id === game._id ? { ...item, ...response.data } : item,
        ));
        setToast(type === "archive" ? "Spiel archiviert" : "Spiel wiederhergestellt");
      }
      setConfirmAction(null);
    } catch (error) {
      const message = error.response?.data?.error || "Die Aktion konnte nicht gespeichert werden.";
      if (error.response?.status === 409) {
        setToast(message, "error", 0);
        setConfirmAction(null);
        await fetchGames();
      } else setDialogError(message);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="page-shell admin-games-page">
      <Toast {...toast} onClose={dismissToast} />
      <SegmentedControl ariaLabel="Spieleverwaltung" value={view} onChange={setView} options={[
        { value: "games", label: "Spiele", icon: <Gamepad2 size={18} /> },
        { value: "categories", label: "Kategorien", icon: <Tag size={18} /> },
      ]} />
      {view === "categories" ? <GameCategoryAdmin categories={categories} games={games} readOnly={testMode} loading={loading} error={categoryError || loadError} onChanged={fetchGames} /> : <>

      <div className="admin-games-toolbar">
        <div className="admin-games-count">
          <Gamepad2 size={19} aria-hidden="true" />
          <span>
            {filteredGames.length} {filteredGames.length === 1 ? "Spiel" : "Spiele"}
          </span>
        </div>
        <Button
          leadingIcon={<Plus size={18} />}
          onClick={() => setFormGame(null)}
          size="sm"
        >
          Neues Spiel
        </Button>
      </div>

      <Card as="section" className="admin-games-controls" padding="md">
        <label className="admin-games-search">
          <span className="admin-games-visually-hidden">Spiele suchen</span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Spiele suchen"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <SegmentedControl
          ariaLabel="Spiele nach Archivstatus filtern"
          className="admin-games-status-filter"
          options={[
            { value: "available", label: "Verfügbar" },
            { value: "archived", label: "Archiviert" },
            { value: "all", label: "Alle" },
          ]}
          value={statusFilter}
          onChange={setStatusFilter}
        />
        <CategoryFilter categories={categories} value={categoryFilter} onChange={setCategoryFilter} />
        {categoryError && <Feedback message={categoryError} onRetry={() => fetchGames()} />}
      </Card>

      {loadError && games.length > 0 && <Feedback message={loadError} onRetry={() => fetchGames()} />}
      {loading ? (
        <GameListSkeleton />
      ) : loadError && !games.length ? (
        <Feedback message={loadError} onRetry={() => fetchGames()} />
      ) : filteredGames.length === 0 ? (
        <Card className="admin-games-state" variant="muted">
          <Gamepad2 size={23} aria-hidden="true" />
          <h2>Keine Spiele gefunden</h2>
          <p>Suchbegriff anpassen oder ein neues Spiel erfassen.</p>
        </Card>
      ) : (
        <div className="admin-games-list">
          {filteredGames.map((game) => {
            const isLiveReadonly = testMode && !game.isTestData;

            return (
              <Card
                as="article"
                className="admin-game-card"
                key={game._id}
                padding="md"
              >
                <div className="admin-game-card__identity">
                  <GameImage
                    imageUrl={game.imageUrl}
                    name={game.name}
                    onPreview={() => setPreviewGame(game)}
                  />
                  <div className="admin-game-card__copy">
                    <strong>{game.name}</strong>
                    <GameCategoryLabels game={game} showUnassigned />
                  </div>
                </div>

                {(isLiveReadonly || game.isTestData || game.archived) && (
                  <div className="admin-game-card__badges">
                    {isLiveReadonly && (
                      <StatusBadge label="Live-Katalog" tone="neutral" />
                    )}
                    {game.isTestData && (
                      <StatusBadge label="Test" tone="warning" />
                    )}
                    {game.archived && <StatusBadge label="Archiviert" tone="neutral" />}
                  </div>
                )}

                {game.description?.trim() && <div className="admin-game-card__description"><GameDescription description={game.description} /></div>}

                <div className="admin-game-card__actions">
                  <Button
                    aria-label={`${game.name} ${game.archived ? "wiederherstellen" : "archivieren"}`}
                    disabled={isLiveReadonly || actionBusy}
                    iconOnly
                    onClick={() => setConfirmAction({
                      type: game.archived ? "restore" : "archive", game,
                    })}
                    size="sm"
                    title={game.archived ? "Wiederherstellen" : "Archivieren"}
                    variant="secondary"
                  >
                    {game.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />}
                  </Button>
                  <Button
                    aria-label={`${game.name} bearbeiten`}
                    disabled={isLiveReadonly}
                    iconOnly
                    onClick={() => setFormGame(game)}
                    size="sm"
                    title={
                      isLiveReadonly
                        ? "Live-Spiele sind im Testmodus schreibgeschützt"
                        : "Bearbeiten"
                    }
                    variant="secondary"
                  >
                    <Pencil size={18} />
                  </Button>
                  {game.canDelete === true && (
                    <Button
                      aria-label={`${game.name} löschen`}
                      disabled={isLiveReadonly || actionBusy}
                      iconOnly
                      onClick={() => setConfirmAction({ type: "delete", game })}
                      size="sm"
                      title={
                        isLiveReadonly
                          ? "Live-Spiele sind im Testmodus schreibgeschützt"
                          : "Löschen"
                      }
                      variant="danger-ghost"
                    >
                      <Trash2 size={18} />
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {formGame !== undefined && (
        <GameFormModal
          game={formGame}
          categories={categories}
          onClose={() => setFormGame(undefined)}
          onSuccess={async (message) => {
            await fetchGames();
            setToast(message);
          }}
        />
      )}

      <ConfirmDialog
        error={dialogError}
        busy={actionBusy}
        confirmLabel={actionLabels[confirmAction?.type]?.confirm}
        danger={confirmAction?.type === "delete"}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmedAction}
        open={Boolean(confirmAction)}
        title={actionLabels[confirmAction?.type]?.title}
      >
        <p>
          {confirmAction?.type === "delete"
            ? `„${confirmAction.game.name}“ wird endgültig gelöscht. Das ist nur ohne bestehende Verknüpfungen möglich.`
            : confirmAction?.type === "archive"
              ? `„${confirmAction.game.name}“ bleibt in vergangenen Abenden erhalten und steht für neue Spieleinträge nicht mehr zur Auswahl.`
              : `„${confirmAction?.game.name || "Das Spiel"}“ steht wieder für neue Spieleinträge zur Verfügung.`}
        </p>
      </ConfirmDialog>

      {previewGame && (
        <GameImagePreview
          game={previewGame}
          onClose={() => setPreviewGame(null)}
        />
      )}
      </>}
    </div>
  );
}

function GameImagePreview({ game, onClose }) {
  return (
    <Dialog overlayClassName="admin-game-preview-overlay" className="admin-game-preview"
      aria-label={`Bildvorschau von ${game.name}`} onClose={onClose} closeOnBackdrop>
      <Button
        aria-label="Bildvorschau schliessen"
        className="admin-game-preview__close"
        iconOnly
        onClick={onClose}
        size="sm"
        variant="secondary"
      >
        <X size={18} />
      </Button>
      <img src={game.imageUrl} alt={game.name ? `${game.name} Bild` : ""} />
      <strong>{game.name}</strong>
    </Dialog>
  );
}

function GameListSkeleton() {
  return (
    <div className="admin-games-list" aria-label="Spiele werden geladen">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card className="admin-game-skeleton" key={index} padding="md">
          <SkeletonBlock className="admin-game-skeleton__image" />
          <div>
            <SkeletonBlock className="admin-game-skeleton__name" />
            <SkeletonBlock className="admin-game-skeleton__meta" />
          </div>
          <SkeletonBlock className="admin-game-skeleton__actions" />
        </Card>
      ))}
    </div>
  );
}
