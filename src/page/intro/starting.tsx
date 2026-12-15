import { useEffect, useRef } from "react";
import { canvasCommands } from "../../lib/canvases.ts";
import type { Client } from "../../lib/client.ts";
import { BtnLabel } from "./parts.tsx";
import type { Words } from "./words.ts";

const ASK_MS = 1_000;
const WAIT_MS = 90_000;

export async function untilAnswers(client: Client, stopped: () => boolean, every = ASK_MS, most = WAIT_MS): Promise<boolean> {
  const end = Date.now() + most;
  const until = (ms: number) => new Promise<false>((r) => setTimeout(r, Math.max(0, ms), false));
  for (;;) {
    if (stopped()) return false;
    const asked = canvasCommands(client).list().then(() => true, () => false);
    if (await Promise.race([asked, until(end - Date.now())])) return true;
    if (Date.now() >= end) return false;
    await until(Math.min(every, end - Date.now()));
  }
}

export function Starting({ w, late, onAgain }: { w: Words; late: boolean; onAgain: () => void }) {
  const again = useRef<HTMLButtonElement>(null);
  useEffect(() => void (late && again.current?.focus()), [late]);
  return (
    <section className="pairing solid-card yc-trusted">
      {!late ? (
        <p className="pair-state" role="status"><span className="dot" aria-hidden="true" />{w.restart.waiting}</p>
      ) : (
        <>
          <p className="pair-state" role="status">{w.restart.late}</p>
          <div className="starting-acts">
            <button type="button" className="yc-btn yc-btn--light" ref={again} onClick={onAgain}><BtnLabel>{w.restart.again}</BtnLabel></button>
          </div>
        </>
      )}
    </section>
  );
}
