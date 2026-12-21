import { Gamepad2 } from "lucide-react";

export default function GameThumbnail({ imageUrl, alt = "", iconSize = 22 }) {
  return <>
    <Gamepad2 size={iconSize} aria-hidden="true" />
    {imageUrl && <img
      key={imageUrl}
      src={imageUrl}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(event) => { event.currentTarget.style.display = "none"; }}
    />}
  </>;
}
