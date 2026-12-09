import { useEffect, useState } from "react";
import Dialog from "./Dialog";
import { X } from "lucide-react";
import "../../styles/components/ProfileImagePreview.css";

export default function ProfileImagePreview({
  className = "",
  fallbackSrc,
  name = "Profil",
  src,
}) {
  const [displaySrc, setDisplaySrc] = useState(src || fallbackSrc || "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setDisplaySrc(src || fallbackSrc || "");
  }, [fallbackSrc, src]);

  if (!displaySrc) return null;

  const label = name ? `${name}: Profilbild` : "Profilbild";

  const handleImageError = () => {
    if (fallbackSrc && displaySrc !== fallbackSrc) {
      setDisplaySrc(fallbackSrc);
      return;
    }

    setOpen(false);
    setDisplaySrc("");
  };

  return (
    <>
      <button
        type="button"
        className={`profile-image-preview-trigger ${className}`.trim()}
        aria-label={`${label} vergrössern`}
        title="Profilbild vergrössern"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <img
          src={displaySrc}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={handleImageError}
        />
      </button>

      {open && (
        <Dialog overlayClassName="profile-image-preview-lightbox" className="profile-image-preview-panel"
          aria-label={`${label} in grosser Ansicht`} closeOnBackdrop onClose={() => setOpen(false)}>
          <button
            type="button"
            className="profile-image-preview-close"
            onClick={(event) => {
              event.stopPropagation();
              setOpen(false);
            }}
            aria-label="Bildvorschau schliessen"
          >
            <X size={24} aria-hidden="true" />
          </button>
          <figure className="profile-image-preview-figure">
            <img
              src={displaySrc}
              alt={`${label} in grosser Ansicht`}
              referrerPolicy="no-referrer"
              onError={handleImageError}
            />
            {name && <figcaption>{name}</figcaption>}
          </figure>
        </Dialog>
      )}
    </>
  );
}
