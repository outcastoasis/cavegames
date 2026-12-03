import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ImagePlus,
  LoaderCircle,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import defaultAvatar from "../../assets/images/avatar.jpg";
import API from "../../services/api";
import Button from "../ui/Button";
import { ModalError, ModalHeader } from "./UserCreateModal";
import useModalFocus from "../../hooks/useModalFocus";
import "../../styles/components/AdminUserModal.css";
import "../../styles/components/UserAvatarModal.css";

export default function UserAvatarModal({ user, onClose, onSuccess }) {
  const [current, setCurrent] = useState(user);
  const [images, setImages] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [choice, setChoice] = useState(
    user.profileImageUrl ? "keep" : "standard",
  );
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [galleryError, setGalleryError] = useState("");
  const dialog = useRef(null);
  const fileInput = useRef(null);
  useModalFocus(dialog, onClose, busy);

  const loadImages = useCallback(async (nextCursor = null, signal) => {
    setLoading(true);
    setGalleryError("");
    try {
      const response = await API.get("/users/profile-images", {
        params: nextCursor ? { cursor: nextCursor } : {},
        signal,
      });
      setImages((existing) =>
        nextCursor
          ? [
              ...existing,
              ...response.data.images.filter(
                (entry) =>
                  !existing.some((item) => item.publicId === entry.publicId),
              ),
            ]
          : response.data.images,
      );
      setCursor(response.data.nextCursor);
    } catch (failure) {
      if (failure.code !== "ERR_CANCELED")
        setGalleryError(
          failure.response?.data?.error ||
            "Vorhandene Bilder konnten nicht geladen werden.",
        );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    loadImages(null, controller.signal);
    return () => controller.abort();
  }, [loadImages]);
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const chooseFile = (event) => {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    if (selected.size > 8 * 1024 * 1024) {
      setError("Das Bild darf höchstens 8 MB gross sein.");
      return;
    }
    setError("");
    setFile(selected);
    setChoice("upload");
  };
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      let response;
      if (choice === "upload") {
        const body = new FormData();
        body.append("file", file);
        body.append("expectedImage", current.imageKey);
        response = await API.patch(`/users/${current._id}/avatar`, body);
      } else if (choice === "standard") {
        response = await API.delete(`/users/${current._id}/avatar`, {
          data: { expectedImage: current.imageKey },
        });
      } else {
        response = await API.patch(`/users/${current._id}/avatar/selection`, {
          publicId: choice,
          expectedImage: current.imageKey,
        });
      }
      await onSuccess(response.data, current._id);
      onClose();
    } catch (failure) {
      setError(
        failure.response?.data?.error ||
          "Profilbild konnte nicht gespeichert werden.",
      );
      if (failure.response?.status === 409) {
        const refreshed = await API.get(`/users/${current._id}`).catch(
          () => null,
        );
        if (refreshed) {
          setCurrent(refreshed.data);
          setChoice(refreshed.data.profileImageUrl ? "keep" : "standard");
          setFile(null);
        }
        await loadImages();
      }
    } finally {
      setBusy(false);
    }
  };
  const unchanged =
    choice === "keep" || (choice === "standard" && !current.profileImageUrl);
  const tile = (value, url, label) => (
    <label
      className={`avatar-choice ${choice === value ? "is-selected" : ""}`}
      key={value}
    >
      <input
        type="radio"
        name="profile-image"
        value={value}
        checked={choice === value}
        onChange={() => setChoice(value)}
        disabled={busy}
        aria-label={label}
      />
      <img
        src={url}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={(event) => {
          event.currentTarget.src = defaultAvatar;
        }}
      />
      {choice === value && (
        <Check className="avatar-choice-check" size={22} aria-hidden="true" />
      )}
      <span>{label}</span>
    </label>
  );

  return createPortal(
    <div
      className="admin-user-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="admin-user-modal avatar-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-modal-title"
        ref={dialog}
        aria-busy={busy}
      >
        <Button
          className="avatar-modal-close"
          iconOnly
          variant="ghost"
          aria-label="Profilbild-Dialog schliessen"
          onClick={onClose}
          disabled={busy}
        >
          <X />
        </Button>
        <ModalHeader
          icon={<ImagePlus size={23} />}
          id="avatar-modal-title"
          title="Profilbild"
          subtitle={current.displayName}
        />
        <form onSubmit={save}>
          <input
            hidden
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif,.heic,.heif"
            onChange={chooseFile}
            aria-label="Neues Profilbild auswählen"
          />
          <Button
            fullWidth
            leadingIcon={<Upload />}
            variant="secondary"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            Bild hochladen
          </Button>
          <fieldset className="avatar-choices" disabled={busy}>
            <legend className="avatar-choices-legend">
              <UserRound size={17} aria-hidden="true" /> Bild auswählen
            </legend>
            <div className="avatar-grid">
              {current.profileImageUrl &&
                tile("keep", current.profileImageUrl, "Aktuell")}
              {tile("standard", defaultAvatar, "Standardbild")}
              {file && preview && tile("upload", preview, "Neues Bild")}
              {images.map((image, index) =>
                tile(
                  image.publicId,
                  image.thumbnail || image.url,
                  `Freies Bild ${index + 1}`,
                ),
              )}
            </div>
          </fieldset>
          {loading && (
            <span className="avatar-loading" role="status">
              <LoaderCircle size={20} className="avatar-spinner" /> Bilder
              werden geladen
            </span>
          )}
          {!loading && !images.length && !galleryError && !cursor && (
            <p className="avatar-empty">Keine freien Profilbilder vorhanden.</p>
          )}
          <ModalError message={galleryError} />
          {cursor && (
            <Button
              fullWidth
              variant="ghost"
              disabled={loading || busy}
              onClick={() => loadImages(cursor)}
            >
              Weitere Bilder
            </Button>
          )}
          <ModalError message={error} />
          <div className="admin-user-modal-actions">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Abbrechen
            </Button>
            <Button
              leadingIcon={
                busy ? <LoaderCircle className="avatar-spinner" /> : <Check />
              }
              type="submit"
              disabled={busy || unchanged}
            >
              {busy ? "Wird gespeichert …" : "Speichern"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
