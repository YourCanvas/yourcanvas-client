import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import { canvasCommands, type LibraryTile } from "../../lib/canvases.ts";
import { useLive } from "../live.tsx";
import { problemWords } from "../words.ts";

interface LibraryRead {
  tiles?: LibraryTile[];
  canvases?: Canvas[];
  error?: string;
  again(): void;
}

export function useLibrary(): LibraryRead {
  const { client, follow } = useLive();
  const cv = useMemo(() => canvasCommands(client), [client]);
  const [state, setState] = useState<{ tiles?: LibraryTile[]; canvases?: Canvas[]; error?: string }>({});
  const [at, setAt] = useState(0);
  const reads = useRef(0);
  useEffect(() => {
    let gone = false;
    const mine = ++reads.current;
    Promise.all([cv.library(), cv.list()]).then(
      ([tiles, canvases]) => gone || mine !== reads.current || setState({ tiles, canvases }),
      (error) => gone || mine !== reads.current || setState((s) => ({ ...s, error: problemWords(error) })),
    );
    return () => void (gone = true);
  }, [cv, at]);
  useEffect(() => follow(["library"], () => setAt((n) => n + 1), true), [follow]);
  return { ...state, again: useCallback(() => setAt((n) => n + 1), []) };
}
