import { useEffect, useRef } from "react";
import type { Wall as CanvasWall } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant, HarnessSignInStatus } from "../../lib/types.ts";
import { PROVIDER_NAMES } from "../assistant/providers.ts";
import { Mark } from "../intro/placeholders.tsx";
import { HARNESS_NAMES } from "../words.ts";
import { UI_ICON } from "./icons.ts";
import type { ShellWords } from "./words.ts";
import { wallStyle } from "../wall/own.ts";

const PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8.3 7.4v5.2M11.7 7.4v5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

export function AiOut({ w, ended, d, wall, onDone }: {
  w: ShellWords["aiOut"]; ended: HarnessSignInStatus; d: DefaultAssistant; wall?: CanvasWall; onDone: (signIn: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal?.();
    node?.querySelector<HTMLElement>(".yc-btn")?.focus();
    return () => {
      if (node?.open) node.close();
    };
  }, []);
  const key = ended.kind === "key";
  const name = HARNESS_NAMES[ended.harness];
  const vendor = ended.provider ? PROVIDER_NAMES[ended.provider] : name;
  const other = d.cannotRun === "switch" && d.other && d.other.harness === d.switchTo ? HARNESS_NAMES[d.other.harness] : undefined;
  const act = key ? w.newKey : w.signIn;
  return (
    <dialog ref={ref} className="ai-out yc-base" aria-labelledby="ao-t" aria-describedby="ao-p" onCancel={(e) => (e.preventDefault(), onDone(false))}>
      <div className="ao-wall" aria-hidden="true"
        style={wall ? wallStyle(wall) : undefined} />
      <div className="ao-main">
        <h2 id="ao-t">{key ? w.titleKey(vendor) : w.title(name)}</h2>
        <p className="ao-lead" id="ao-p">{key ? w.leadKey(vendor) : w.lead}</p>
        <ul className="ao-list">
          <li className="ok"><Mark svg={UI_ICON.check} /><span>{w.ok}</span></li>
          {other
            ? <li className="wait"><Mark svg={PAUSE} /><span>{w.switched(other)}</span></li>
            : <><li className="wait"><Mark svg={PAUSE} /><span>{w.wait}</span></li><li className="wait"><Mark svg={PAUSE} /><span>{w.tasks}</span></li></>}
        </ul>
        <div className="ao-acts">
          <a className="yc-btn yc-btn--light" href="#/assistant" onClick={() => onDone(true)}>
            <span className="yc-btn__label"><span>{act}</span><span aria-hidden="true">{act}</span></span>
          </a>
          <button type="button" className="ao-later" onClick={() => onDone(false)}>{w.later}</button>
        </div>
      </div>
    </dialog>
  );
}
