import "../../styles/components/Button.css";
import Spinner from "./Spinner";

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
  const centerSpinner = busy && !leadingIcon && !trailingIcon;
  const spinner = busy && (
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
        <span className={`ui-button__icon${busy ? " ui-button__icon--busy" : ""}`} aria-hidden="true">
          {leadingIcon}
          {spinner}
        </span>
      )}
      {!iconOnly && <span className="ui-button__label">{children}</span>}
      {iconOnly && children}
      {trailingIcon && (
        <span className={`ui-button__icon${busy && !leadingIcon ? " ui-button__icon--busy" : ""}`} aria-hidden="true">
          {trailingIcon}
          {!leadingIcon && spinner}
        </span>
      )}
      {centerSpinner && spinner}
    </button>
  );
}
