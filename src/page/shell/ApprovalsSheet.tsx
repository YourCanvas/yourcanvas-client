import { BigSheet } from "../components/BigSheet.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { Approvals, type ApprovalsPart, approvalsCounts } from "../screens/Approvals.tsx";
import { UI_ICON } from "./icons.ts";
import { SHELL_WORDS } from "./words.ts";

const PARTS: { part: ApprovalsPart; href: string }[] = [
  { part: "waiting", href: "#/approvals" }, { part: "tasks", href: "#/approvals/tasks" }, { part: "earlier", href: "#/approvals/earlier" },
];

export function ApprovalsSheet({ lang, part, onOpen, onClose }: { lang: Lang; part: ApprovalsPart; onOpen: (id: string) => void; onClose: () => void }) {
  const w = SHELL_WORDS[lang];
  const { actions, proposals } = useLive();
  const n = approvalsCounts(actions, proposals);
  return (
    <BigSheet className="sheet-approvals" labelledBy="approvals-title" onClose={onClose}>
      <aside className="srail">
        <h2 id="approvals-title">{w.approvals}</h2>
        <nav aria-label={w.approvals}>
          {PARTS.map((p) => (
            <a key={p.part} href={p.href} aria-current={p.part === part ? "page" : undefined}>
              <span>{w.inApprovals.parts[p.part]}</span>
              {p.part !== "earlier" && n[p.part] > 0 && <small>{n[p.part]}</small>}
            </a>
          ))}
        </nav>
      </aside>
      <div className="smain">
        <button type="button" className="sx" onClick={onClose}><Mark svg={UI_ICON.close} /><span className="yc-sr-only">{w.close}</span></button>
        <div className="view">
          <Approvals lang={lang} part={part} onOpen={onOpen} />
        </div>
      </div>
    </BigSheet>
  );
}
