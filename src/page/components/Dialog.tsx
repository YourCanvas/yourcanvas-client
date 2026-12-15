import { type ReactNode, useEffect, useId, useRef } from "react";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";

export function Dialog({ title, children, actions, onClose, className, closeLabel = "Close" }: {
  title: string;
  closeLabel?: string;
  children: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const node = ref.current;
    const before = document.activeElement as HTMLElement | null;
    if (node && !node.open) node.showModal?.();
    (node?.querySelector<HTMLElement>("[data-autofocus]") ?? close.current)?.focus();
    return () => {
      if (node?.open) node.close();
      before?.focus?.();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={["yc-dialog", className].filter(Boolean).join(" ")}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="yc-dialog-inner">
        <div className="yc-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button ref={close} type="button" className="yc-icon-button" aria-label={closeLabel} onClick={onClose}>
            <Mark svg={UI_ICON.close} />
          </button>
        </div>
        {children}
        {actions ? <div className="yc-actions yc-dialog-actions">{actions}</div> : null}
      </div>
    </dialog>
  );
}
