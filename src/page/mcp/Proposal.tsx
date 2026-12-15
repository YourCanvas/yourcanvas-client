import { useRef, useState } from "react";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useRead } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { sameServer } from "./gallery.ts";
import { AddServer, hostOf } from "./Servers.tsx";
import { MCP_WORDS } from "./words.ts";

export function McpProposalCard({ lang, address, why }: { lang: Lang; address: string; why: string }) {
  const w = MCP_WORDS[lang];
  const servers = useRead((c) => c.mcpServers(), [], ["mcp"]);
  const [adding, setAdding] = useState(false);
  const card = useRef<HTMLElement>(null);
  const host = hostOf(address);
  const added = servers.data?.find((s) => sameServer(s.url, address));
  return (
    <div className="sp">
      <p className="sp-why"><span className="sp-who">{w.mpAsks}</span> <span className="sp-said">{why}</span></p>
      <section className="sp-card yc-trusted" ref={card} tabIndex={-1} aria-label={w.mpLabel(host)}>
        <div className="sp-hd">
          <span className="src-ico letter" aria-hidden="true">{[...host][0]?.toLocaleUpperCase() ?? "?"}</span>
          <div className="sp-t">
            <h3>{added ? <a className="sp-name" href={`#/assistant/mcp/${encodeURIComponent(added.account)}`}>{added.name}</a> : <span>{host}</span>}</h3>
            <p className="sp-kind">{address}</p>
          </div>
          {added && <span className="sp-state added"><Mark svg={UI_ICON.check} />{w.mpAdded}</span>}
        </div>
        {!added && <p className="sp-line">{w.mpNote}</p>}
        {!added && (
          <div className="yc-actions">
            <button type="button" className="yc-button yc-button--primary" onClick={() => setAdding(true)}>{w.mpOpen}</button>
          </div>
        )}
      </section>
      {adding && <AddServer lang={lang} given={{ address, why }} onClose={() => (setAdding(false), requestAnimationFrame(() => card.current?.focus({ preventScroll: true })))} />}
    </div>
  );
}
