import type { Lang } from "./language.ts";
import { BtnLabel, leaveFirst } from "./parts.tsx";
import { ROWS, RowTileView, useRefreshing } from "./placeholders.tsx";
import type { Words } from "./words.ts";

export function Welcome({ w, lang, go, next, connect, phone }: {
  w: Words; lang: Lang; go: (hash: string, o?: { ms?: number }) => void;
  next: string; connect: boolean;
  phone?: { scan: boolean };
}) {
  const steps = useRefreshing(true);
  const row = (k: "up" | "down") => (
    <div className={`belt ${k}`} aria-hidden="true">
      <div className="row">
        {[...ROWS[k], ...ROWS[k]].map((t, i) => (
          <RowTileView key={i} tile={t} lang={lang} i={i < ROWS[k].length ? i : 7} step={steps[t.key] ?? 0} />
        ))}
      </div>
    </div>
  );
  return (
    <main className="welcome">
      {row("up")}
      <div className="mid">
        <h1>{(phone ? w.welcome.phone.title : w.welcome.title).map((line, i) => <span className="line" key={i}>{i > 0 && " "}<span>{line}</span></span>)}</h1>
        <p>{phone ? w.welcome.phone.sub : w.welcome.sub}</p>
        {phone ? (
          <div className="actions">
            {phone.scan && (
              <a className="yc-btn yc-btn--light" href="#/welcome/scan" onClick={leaveFirst(go)}>
                <BtnLabel>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9V6.5a2 2 0 0 1 2-2H9M15 4.5h2.5a2 2 0 0 1 2 2V9M19.5 15v2.5a2 2 0 0 1-2 2H15M9 19.5H6.5a2 2 0 0 1-2-2V15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><rect x="9" y="9" width="6" height="6" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
                  {w.welcome.phone.scan}
                </BtnLabel>
              </a>
            )}
            <a className="quiet" href="#/welcome/pair" onClick={leaveFirst(go)}>{w.welcome.phone.paste}</a>
            <p className="where-code">{w.welcome.phone.where[0]}<br />{w.welcome.phone.where[1]} <b>{w.welcome.phone.where[2]}</b>.</p>
          </div>
        ) : (
        <div className="actions">
          <a className="yc-btn yc-btn--light" href={next} onClick={leaveFirst(go)}>
            <BtnLabel>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><path d="M17.6 4.1a1.9 1.9 0 0 1 2.7 2.7L13 14.1l-3.3.6.6-3.3z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>
              {w.welcome.create}
            </BtnLabel>
          </a>
          {connect && <a className="quiet" href="#/welcome/pair" onClick={leaveFirst(go)}>{w.welcome.connect}</a>}
        </div>
        )}
      </div>
      {row("down")}
    </main>
  );
}
