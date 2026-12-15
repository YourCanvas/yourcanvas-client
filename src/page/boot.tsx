import { useSyncExternalStore } from "react";

const changed = new Set<() => void>();
const shown = () => document.getElementById("yc-boot") !== null;
document.body?.toggleAttribute("data-boot", shown());

export const bootShown = shown;

export function bootDone(): void {
  const boot = document.getElementById("yc-boot");
  if (!boot) return;
  boot.remove();
  document.body?.removeAttribute("data-boot");
  for (const f of changed) f();
}

export function BootLate({ words }: { words: string }) {
  const boot = useSyncExternalStore((f) => (changed.add(f), () => void changed.delete(f)), shown);
  return boot ? <p className="boot-late">{words}</p> : null;
}
