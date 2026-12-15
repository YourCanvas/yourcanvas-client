import { useId } from "react";

export function Switch({
  label,
  checked,
  onChange,
  description,
  onText,
  offText,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: string;
  onText: string;
  offText: string;
}) {
  const id = useId();
  return (
    <div className="yc-field yc-field--row">
      <div className="yc-field-text">
        <label htmlFor={id} className="yc-field-label">
          {label}
        </label>
        {description ? (
          <p id={`${id}-d`} className="yc-field-help">
            {description}
          </p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={description ? `${id}-d` : undefined}
        className="yc-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="yc-switch-track" aria-hidden="true">
          <span className="yc-switch-thumb" />
        </span>
        <span className="yc-switch-text">{checked ? onText : offText}</span>
      </button>
    </div>
  );
}
