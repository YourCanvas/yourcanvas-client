import { createContext, type ReactNode, useContext, useEffect } from "react";
import { useLive } from "../live.tsx";
import { type ProgramUpdate, type Update, useProgramUpdate, useUpdate } from "./use-update.ts";

const UpdatesContext = createContext<{ programUpdate: ProgramUpdate; update: Update } | null>(null);

export function Updates({ children }: { children: ReactNode }) {
  const { covered } = useLive();
  const programUpdate = useProgramUpdate();
  const update = useUpdate(programUpdate);
  const kind = update.view?.kind;
  const cover = kind === "cover" || kind === "cover failed" || kind === "back";
  useEffect(() => covered(cover), [cover, covered]);
  return <UpdatesContext.Provider value={{ programUpdate, update }}>{children}</UpdatesContext.Provider>;
}

export function useUpdates() {
  const updates = useContext(UpdatesContext);
  if (!updates) throw new Error("useUpdates outside Updates");
  return updates;
}
