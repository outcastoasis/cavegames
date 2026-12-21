import { useRouteLoading } from "../context/contentStage";
import Feedback from "../components/ui/Feedback";
import useDataRequest from "../hooks/useDataRequest";
import usePageRefresh from "../hooks/usePageRefresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useOutletContext } from "react-router-dom";
import {
  ChevronDown,
  ImageOff,
  ImagePlus,
  KeyRound,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import defaultAvatar from "../assets/images/avatar.jpg";
import UserCreateModal from "../components/forms/UserCreateModal";
import UserEditModal from "../components/forms/UserEditModal";
import UserAvatarModal from "../components/forms/UserAvatarModal";
import UserPasswordResetDialog from "../components/forms/UserPasswordResetDialog";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import ConfirmDialog from "../components/ui/ConfirmDialog";
import { SkeletonBlock } from "../components/ui/Skeleton";
import StatusBadge from "../components/ui/StatusBadge";
import Toast from "../components/ui/Toast";
import useToast from "../hooks/useToast";
import { useAuth } from "../context/authState";
import { useTestMode } from "../context/testMode";
import API from "../services/api";
import "../styles/pages/AdminUsers.css";

const initialFilters = {
  status: "all",
  role: "all",
  data: "all",
  sort: "displayName",
};

const actionLabels = {
  delete: { title: "Benutzer endgültig löschen?", confirm: "Endgültig löschen" },
  avatar: { title: "Profilbild entfernen?", confirm: "Entfernen" },
  deactivate: { title: "Benutzer deaktivieren?", confirm: "Deaktivieren" },
  reactivate: { title: "Benutzer wieder aktivieren?", confirm: "Aktivieren" },
};

export default function AdminUsers() {
  const { user, setUser } = useAuth();
  const { testMode } = useTestMode();
  const { setTitle } = useOutletContext();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  useRouteLoading(loading);
  const [loadError, setLoadError] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [avatarUser, setAvatarUser] = useState(null);
  const [passwordUser, setPasswordUser] = useState(null);
  const [confirmAction, setConfirmActionState] = useState(null);
  const [dialogError, setDialogError] = useState("");
  const setConfirmAction = (value) => { setDialogError(""); setConfirmActionState(value); };
  const [actionBusy, setActionBusy] = useState(false);
  const [toastMessage, setToastMessage, dismissToast] = useToast();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(initialFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    setTitle("Benutzerverwaltung");
  }, [setTitle]);

  const startRequest = useDataRequest();
  const fetchUsers = useCallback(async ({ showLoader = false, signal } = {}) => {
    const request = startRequest(signal);
    if (showLoader) setLoading(true);

    try {
      const response = await API.get("/users", { signal: request.signal });
      if (!request.isCurrent()) return false;
      setUsers(response.data);
      setLoadError("");
    } catch (error) {
      if (!request.isCurrent()) return false;
      console.error("Fehler beim Laden der Benutzer:", error);
      setLoadError("Die Benutzer konnten nicht geladen werden.");
      return false;
    } finally {
      if (request.isCurrent()) setLoading(false);
      request.finish();
    }
    return true;
  }, [startRequest]);
  usePageRefresh(fetchUsers, { blocked: actionBusy });

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const visibleUsers = useMemo(
    () =>
      users
        .filter((item) =>
          `${item.displayName} ${item.username}`
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
        .filter((item) => {
          if (filters.status === "active") return item.active !== false;
          if (filters.status === "inactive") return item.active === false;
          return true;
        })
        .filter((item) =>
          filters.role === "all" ? true : item.role === filters.role,
        )
        .filter((item) => {
          if (filters.data === "test") return item.isTestData === true;
          if (filters.data === "live") return item.isTestData !== true;
          return true;
        })
        .sort((first, second) => {
          if (filters.sort === "role")
            return String(first.role).localeCompare(String(second.role));
          if (filters.sort === "status") {
            return (
              Number(second.active !== false) - Number(first.active !== false)
            );
          }
          return String(first.displayName).localeCompare(
            String(second.displayName),
            "de-CH",
          );
        }),
    [filters, search, users],
  );

  if (!user || user.role !== "admin") {
    return <Navigate to="/" replace />;
  }

  const activeFilterCount = Object.entries(filters).filter(
    ([key, value]) => value !== initialFilters[key],
  ).length;

  const updateFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const handleConfirmedAction = async () => {
    if (!confirmAction || actionBusy) return;
    const { type, targetUser } = confirmAction;

    setDialogError("");
    setActionBusy(true);
    try {
      if (type === "delete") {
        const response = await API.delete(`/users/${targetUser._id}`);
        setUsers((current) =>
          current.filter((item) => item._id !== targetUser._id),
        );
        setToastMessage(response.data.warning || "Benutzer endgültig gelöscht", response.data.warning ? "warning" : "success");
      } else if (type === "deactivate" || type === "reactivate") {
        await API.patch(`/users/${targetUser._id}`, {
          active: type === "reactivate",
        });
        await fetchUsers();
        setToastMessage(type === "deactivate" ? "Benutzer deaktiviert. Historische Daten bleiben erhalten." : "Benutzer wieder aktiviert");
      } else {
        const response = await API.delete(`/users/${targetUser._id}/avatar`, {
          data: { expectedImage: targetUser.imageKey },
        });
        setUsers((current) =>
          current.map((item) =>
            item._id === targetUser._id
              ? { ...item, profileImageUrl: null, profileImagePublicId: undefined, imageKey: response.data.imageKey }
              : item,
          ),
        );

        if (targetUser._id === user._id) {
          setUser((current) => ({ ...current, profileImageUrl: null }));
        }
        setToastMessage(response.data.warning || "Profilbild entfernt", response.data.warning ? "warning" : "success");
      }
      setConfirmAction(null);
    } catch (error) {
      const message = error.response?.data?.error ||
          "Die Aktion konnte nicht gespeichert werden.";
      if (error.response?.status === 409) {
        setToastMessage(message, "error", 0);
        setConfirmAction(null);
        await fetchUsers();
      } else setDialogError(message);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="page-shell admin-users-page">
      <Toast {...toastMessage} onClose={dismissToast} />

      <div className="admin-users-toolbar">
        <div className="admin-users-count">
          <Users size={19} aria-hidden="true" />
          <span>{visibleUsers.length} Benutzer</span>
        </div>
        <Button
          leadingIcon={<UserPlus size={18} />}
          onClick={() => setShowCreateModal(true)}
          size="sm"
        >
          Neuer Benutzer
        </Button>
      </div>

      <Card as="section" className="admin-users-controls" padding="md">
        <label className="admin-users-search">
          <span className="admin-users-visually-hidden">Benutzer suchen</span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Name oder Benutzername"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>

        <Button
          aria-expanded={filtersOpen}
          className="admin-users-filter-trigger"
          leadingIcon={<SlidersHorizontal size={18} />}
          onClick={() => setFiltersOpen((open) => !open)}
          size="sm"
          trailingIcon={
            <ChevronDown className={filtersOpen ? "is-open" : ""} size={17} />
          }
          variant="secondary"
        >
          Filter{activeFilterCount ? ` (${activeFilterCount})` : ""}
        </Button>

        {filtersOpen && (
          <div className="admin-users-filter-grid">
            <FilterField
              label="Status"
              onChange={(value) => updateFilter("status", value)}
              options={[
                ["all", "Alle"],
                ["active", "Aktiv"],
                ["inactive", "Deaktiviert"],
              ]}
              value={filters.status}
            />
            <FilterField
              label="Rolle"
              onChange={(value) => updateFilter("role", value)}
              options={[
                ["all", "Alle"],
                ["admin", "Admin"],
                ["spieler", "Spieler"],
              ]}
              value={filters.role}
            />
            <FilterField
              label="Daten"
              onChange={(value) => updateFilter("data", value)}
              options={[
                ["all", "Live & Test"],
                ["live", "Nur Live"],
                ["test", "Nur Test"],
              ]}
              value={filters.data}
            />
            <FilterField
              label="Sortierung"
              onChange={(value) => updateFilter("sort", value)}
              options={[
                ["displayName", "Name"],
                ["role", "Rolle"],
                ["status", "Status"],
              ]}
              value={filters.sort}
            />
            {activeFilterCount > 0 && (
              <Button
                className="admin-users-filter-reset"
                onClick={() => setFilters(initialFilters)}
                size="sm"
                variant="ghost"
              >
                Zurücksetzen
              </Button>
            )}
          </div>
        )}
      </Card>

      {loadError && users.length > 0 && <Feedback message={loadError} onRetry={() => fetchUsers()} />}
      {loading ? (
        <UserListSkeleton />
      ) : loadError && !users.length ? (
        <Feedback message={loadError} onRetry={() => fetchUsers()} />
      ) : visibleUsers.length === 0 ? (
        <Card className="admin-users-state" variant="muted">
          <Users size={23} aria-hidden="true" />
          <h2>Keine Benutzer gefunden</h2>
          <p>Suche oder Filter anpassen.</p>
        </Card>
      ) : (
        <div className="admin-users-list">
          {visibleUsers.map((userItem) => (
            <Card
              as="article"
              className="admin-user-card"
              key={userItem._id}
              padding="md"
            >
              <div className="admin-user-card__identity">
                <img
                  className="admin-user-card__avatar"
                  src={userItem.profileImageUrl || defaultAvatar}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(event) => {
                    event.currentTarget.src = defaultAvatar;
                  }}
                />
                <div className="admin-user-card__copy">
                  <strong>{userItem.displayName}</strong>
                  <span>@{userItem.username}</span>
                </div>
              </div>

              <div className="admin-user-card__badges">
                <StatusBadge
                  label={userItem.role === "admin" ? "Admin" : "Spieler"}
                  tone={userItem.role === "admin" ? "primary" : "neutral"}
                />
                <StatusBadge
                  label={userItem.active === false ? "Deaktiviert" : "Aktiv"}
                  tone={userItem.active === false ? "neutral" : "success"}
                />
                {userItem.isTestData && (
                  <StatusBadge label="Test" tone="warning" />
                )}
              </div>

              <div className="admin-user-card__actions">
                <Button className="admin-avatar-action" aria-label={`Profilbild von ${userItem.displayName} ändern`} title="Profilbild ändern" iconOnly size="sm" variant="secondary"
                  disabled={testMode && !userItem.isTestData} onClick={() => setAvatarUser(userItem)}>
                  <ImagePlus size={18} />
                </Button>
                <Button
                  aria-label={`${userItem.displayName} bearbeiten`}
                  iconOnly
                  onClick={() => setEditUser(userItem)}
                  size="sm"
                  title="Bearbeiten"
                  variant="secondary"
                >
                  <Pencil size={18} />
                </Button>
                <Button
                  aria-label={`Passwort von ${userItem.displayName} ändern`}
                  iconOnly
                  onClick={() => setPasswordUser(userItem)}
                  size="sm"
                  title="Passwort ändern"
                  variant="secondary"
                >
                  <KeyRound size={18} />
                </Button>
                <Button
                  aria-label={`Profilbild von ${userItem.displayName} entfernen`}
                  disabled={!userItem.profileImageUrl}
                  iconOnly
                  onClick={() =>
                    setConfirmAction({ type: "avatar", targetUser: userItem })
                  }
                  size="sm"
                  title="Profilbild entfernen"
                  variant="secondary"
                >
                  <ImageOff size={18} />
                </Button>
                <Button
                  aria-label={`${userItem.displayName} ${userItem.active === false ? "aktivieren" : "deaktivieren"}`}
                  disabled={userItem._id === user._id || actionBusy}
                  iconOnly
                  onClick={() => setConfirmAction({
                    type: userItem.active === false ? "reactivate" : "deactivate",
                    targetUser: userItem,
                  })}
                  size="sm"
                  title={userItem.active === false ? "Wieder aktivieren" : "Deaktivieren (Historie erhalten)"}
                  variant="secondary"
                >
                  {userItem.active === false ? <UserCheck size={18} /> : <UserX size={18} />}
                </Button>
                {userItem.canDelete === true && (
                  <Button
                    aria-label={`${userItem.displayName} löschen`}
                    disabled={userItem._id === user._id || actionBusy}
                    iconOnly
                    onClick={() =>
                      setConfirmAction({ type: "delete", targetUser: userItem })
                    }
                    size="sm"
                    title="Unbenutztes Konto endgültig löschen"
                    variant="danger-ghost"
                  >
                    <Trash2 size={18} />
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {showCreateModal && (
        <UserCreateModal
          onClose={() => setShowCreateModal(false)}
          onSuccess={fetchUsers}
        />
      )}
      {editUser && (
        <UserEditModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onSuccess={fetchUsers}
        />
      )}
      {avatarUser && <UserAvatarModal user={avatarUser} onClose={() => setAvatarUser(null)} onSuccess={async (result, userId) => {
        if (userId === user._id) setUser((current) => ({ ...current, profileImageUrl: result.url }));
        await fetchUsers();
        setToastMessage(result.warning || "Profilbild aktualisiert", result.warning ? "warning" : "success");
      }} />}
      {passwordUser && (
        <UserPasswordResetDialog
          user={passwordUser}
          onClose={() => setPasswordUser(null)}
          onSuccess={(message) => {
            setPasswordUser(null);
            setToastMessage(message);
          }}
        />
      )}

      <ConfirmDialog
        error={dialogError}
        busy={actionBusy}
        confirmLabel={actionLabels[confirmAction?.type]?.confirm}
        danger={confirmAction?.type === "delete"}
        icon={confirmAction?.type === "avatar" ? <ImageOff size={23} /> : null}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmedAction}
        open={Boolean(confirmAction)}
        title={actionLabels[confirmAction?.type]?.title}
      >
        <p>
          {confirmAction?.type === "delete"
            ? `Das Konto von ${confirmAction.targetUser.displayName} wird dauerhaft gelöscht. Dies ist nur ohne bestehende Verknüpfungen möglich.`
            : confirmAction?.type === "deactivate"
              ? `${confirmAction.targetUser.displayName} kann sich nicht mehr anmelden und wird für neue Zuteilungen ausgeblendet. Bisherige Resultate, Ranglisten und Teilnahmen bleiben erhalten. Offene oder fixierte Abende unter dieser Leitung müssen zuerst neu zugeteilt oder abgeschlossen werden.`
            : confirmAction?.type === "reactivate"
              ? `${confirmAction.targetUser.displayName} kann sich wieder anmelden und steht für neue Zuteilungen zur Verfügung.`
            : `Das Profilbild von ${confirmAction?.targetUser.displayName || "diesem Benutzer"} wird entfernt.`}
        </p>
      </ConfirmDialog>
    </div>
  );
}

function FilterField({ label, onChange, options, value }) {
  return (
    <label className="admin-users-filter-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

function UserListSkeleton() {
  return (
    <div className="admin-users-list" aria-label="Benutzer werden geladen">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card className="admin-user-skeleton" key={index} padding="md">
          <SkeletonBlock className="admin-user-skeleton__avatar" />
          <div>
            <SkeletonBlock className="admin-user-skeleton__name" />
            <SkeletonBlock className="admin-user-skeleton__meta" />
          </div>
          <SkeletonBlock className="admin-user-skeleton__actions" />
        </Card>
      ))}
    </div>
  );
}
