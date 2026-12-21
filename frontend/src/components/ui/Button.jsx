import "../../styles/components/Button.css";
import Spinner from "./Spinner";
import useLoadingPresentation from "../../hooks/useLoadingPresentation";

export default function Button({
  children,
  className = "",
  busy = false,
  disabled = false,
  fullWidth = false,
  iconOnly = false,
  leadingIcon = null,
  size = "md",
  trailingIcon = null,
  type = "button",
  variant = "primary",
  "aria-busy": ariaBusy,
  ...props
}) {
  const { showLoader } = useLoadingPresentation(Boolean(busy), Boolean(busy));
  const showSpinner = busy && showLoader;
  const centerSpinner = showSpinner && !leadingIcon && !trailingIcon;
  const spinner = showSpinner && (
    <span className="ui-button__spinner" aria-hidden="true">
      <Spinner size="small" />
    </span>
  );
  const classes = [
    "ui-button",
    `ui-button--${variant}`,
    `ui-button--${size}`,
    fullWidth ? "ui-button--full" : "",
    iconOnly ? "ui-button--icon-only" : "",
    centerSpinner ? "ui-button--busy-centered" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      {...props}
      type={type}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || ariaBusy}
    >
      {leadingIcon && (
        <span className={`ui-button__icon${showSpinner ? " ui-button__icon--busy" : ""}`} aria-hidden="true">
          {leadingIcon}
          {spinner}
        </span>
      )}
      {!iconOnly && <span className="ui-button__label">{children}</span>}
      {iconOnly && children}
      {trailingIcon && (
        <span className={`ui-button__icon${showSpinner && !leadingIcon ? " ui-button__icon--busy" : ""}`} aria-hidden="true">
          {trailingIcon}
          {!leadingIcon && spinner}
        </span>
      )}
      {centerSpinner && spinner}
    </button>
  );
}
