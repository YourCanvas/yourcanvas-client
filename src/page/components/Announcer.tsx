import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";

const AnnounceContext = createContext<(message: string) => void>(() => {});

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const toggle = useRef(false);
  const announce = useCallback((text: string) => {
    // Alternate a zero-width suffix so repeating the same text is announced again.
    toggle.current = !toggle.current;
    setMessage(text + (toggle.current ? "\u200b" : ""));
  }, []);
  const value = useMemo(() => announce, [announce]);
  return (
    <AnnounceContext.Provider value={value}>
      {children}
      <div id="yc-status" className="yc-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {message}
      </div>
    </AnnounceContext.Provider>
  );
}

export function useAnnounce(): (message: string) => void {
  return useContext(AnnounceContext);
}
