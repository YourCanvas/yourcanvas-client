import { useEffect, useRef } from "react";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";

export function Lightbox({ src, label, closeLabel, onClose }: { src: string; label: string; closeLabel: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    const before = document.activeElement as HTMLElement | null;
    if (node && !node.open) node.showModal?.();
    node?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (node?.open) node.close();
      before?.focus?.();
    };
  }, []);
  return (
    <dialog ref={ref} className="op-lightbox" aria-label={label} onCancel={(e) => (e.preventDefault(), onClose())} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <img src={src} alt={label} onClick={onClose} />
      <button type="button" className="yc-icon-button op-lightbox-x" aria-label={closeLabel} onClick={onClose}>
        <Mark svg={UI_ICON.close} />
      </button>
    </dialog>
  );
}

export const largerOf = (target: Element): HTMLImageElement | undefined => {
  const img = target.closest<HTMLImageElement>(".yc-th-b img, .yc-pics img");
  return img && img.src && !img.closest("[data-tap]") ? img : undefined;
};
