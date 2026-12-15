import { useEffect, useState } from "react";
import type { Lang } from "./language.ts";
import { ICON, Mark } from "./placeholders.tsx";
import { reducedMotion } from "./motion.ts";
import type { Words } from "./words.ts";

const RAYS = [[0, 12], [30, 9.5], [60, 12.5], [90, 10], [120, 12], [150, 9], [180, 12.5], [210, 10], [240, 12], [270, 9.5], [300, 12.5], [330, 10]];
const ray = ([a, l]: number[]) => `<line x1="17" y1="17" x2="${(17 + l! * Math.cos((a! * Math.PI) / 180)).toFixed(1)}" y2="${(17 + l! * Math.sin((a! * Math.PI) / 180)).toFixed(1)}"/>`;

/**
 * OpenCode's own logo as its brand page gives it and its rules ask: the version for a dark ground, unchanged, 4:5 at a
 * whole-pixel 16 by 20 with clear space around it, no wordmark.
 */
export const PROVIDER_MARK = {
  claude: `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="#f4f1ea"/><g stroke="#d97757" stroke-width="2.6" stroke-linecap="round">${RAYS.map(ray).join("")}</g></svg>`,
  chatgpt: `<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="#0d0d0d"/><g fill="none" stroke="#fff" stroke-width="1.9" transform="translate(17 17)">${[0, 60, 120, 180, 240, 300].map((a) => `<rect x="-3.3" y="-10.5" width="6.6" height="11.5" rx="3.3" transform="rotate(${a}) translate(2.2 0)"/>`).join("")}</g></svg>`,
  opencode: '<svg viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="#0d0d0d"/><svg x="9" y="7" width="16" height="20" viewBox="0 0 240 300" fill="none"><path d="M180 240H60V120H180V240Z" fill="#4B4B4B"/><path d="M180 60H60V240H180V60ZM240 300H0V0H240V300Z" fill="#EEEEEE"/></svg></svg>',
};
export type Provider = Exclude<keyof typeof PROVIDER_MARK, "opencode">;

const SURF = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#0e7490"/><path d="M4 15c2.2 0 2.2-2 4.4-2s2.2 2 4.4 2 2.2-2 4.4-2 1.6 1.1 2.8 1.6M4 18.5c2.2 0 2.2-1.6 4.4-1.6s2.2 1.6 4.4 1.6 2.2-1.6 4.4-1.6 1.6.9 2.8 1.3" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="16.5" cy="8" r="2.6" fill="#ffd84a"/></svg>';

const ASKS: Record<Lang, string[]> = {
  en: ["Surf at Bondi, hour by hour", "Flights to Singapore under $600", "Only the emails that matter"],
  nl: ["Surfen bij Bondi, per uur", "Vluchten naar Singapore onder $600", "Alleen de mails die ertoe doen"],
};
const MADE = [
  { icon: SURF, src: { en: "Surf · Bondi Beach", nl: "Surf · Bondi Beach" }, fig: { en: "1.2 m", nl: "1,2 m" }, side: { en: <><em>best from 3 pm</em><br />wind NE, 12 km/h</>, nl: <><em>het best na 15:00</em><br />wind NO, 12 km/u</> }, wave: true },
  { icon: ICON.flight!, src: { en: "Flights · Amsterdam to Singapore", nl: "Vluchten · Amsterdam naar Singapore" }, fig: { en: "$548", nl: "$548" }, side: { en: <>cheapest, 12 Dec<br /><em>−$40</em> since Monday</>, nl: <>goedkoopst, 12 dec<br /><em>−$40</em> sinds maandag</> }, wave: false },
  { icon: ICON.gmail!, src: { en: "Gmail · only what matters", nl: "Gmail · alleen wat ertoe doet" }, fig: { en: "3", nl: "3" }, side: { en: <>emails worth your time<br />Kenji: Thursday works</>, nl: <>mails die ertoe doen<br />Kenji: donderdag kan ik</> }, wave: false },
];
const MADE_TAG: Record<Lang, string> = { en: "made for you,\nin about a minute", nl: "voor jou gemaakt,\nin ongeveer een minuut" };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function AskDemo({ lang }: { lang: Lang }) {
  const [n, setN] = useState(0);
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let gone = false;
    (async () => {
      if (reducedMotion()) return void (setTyped(ASKS[lang][0]!), setShown(true));
      for (let i = 0; !gone; i = (i + 1) % 3) {
        setN(i);
        setShown(false);
        await sleep(450);
        setTyped("");
        for (const ch of ASKS[lang][i]!) {
          if (gone) return;
          setTyped((t) => t + ch);
          await sleep(38);
        }
        await sleep(500);
        if (gone) return;
        setShown(true);
        await sleep(4200);
      }
    })();
    return () => {
      gone = true;
    };
  }, [lang]);
  const m = MADE[n]!;
  return (
    <div className={`cv ask-demo${shown ? "" : " hide-extra"}`}>
      <div className="bg" />
      <div className="ask"><span>{typed}</span><i className="caret" /><span className="send"><svg width="24" height="24" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 13V3M4 7l4-4 4 4" /></svg></span></div>
      <svg className="arr" width="60" height="86" viewBox="0 0 44 60" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M24 4c-10 12-10 28-2 46" /><path d="M12 42l10 9 4-13" /></svg>
      <div className={`made${shown ? "" : " hide"}`}>
        <div className={`tile${m.wave ? " has-wave" : ""}`}>
          <div className="src"><Mark svg={m.icon} />{m.src[lang]}</div>
          <div className="fig"><b>{m.fig[lang]}</b><span>{m.side[lang]}</span></div>
          {m.wave && <svg className="wave" viewBox="0 0 560 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60C50 30 90 30 140 55s90 30 140 0 90-30 140 0 90 30 140 0" fill="none" stroke="#fff" strokeWidth="2.5" opacity=".8" /></svg>}
        </div>
      </div>
      <span className="tag">{MADE_TAG[lang]}</span>
      <div className="chips">{ASKS[lang].map((s, i) => <span key={s} className={i === n ? "on" : undefined}>{s}</span>)}</div>
    </div>
  );
}

export type ProviderPage = "ask" | "code" | "done";

export function BrowserPicture({ provider, page, address, open, words }: {
  provider: Provider; page: ProviderPage; address: string; open: boolean; words: Words["signIn"];
}) {
  const p = words.page;
  const mark = <span className="plogo"><Mark svg={PROVIDER_MARK[provider]} /></span>;
  const button = (label: string, ghost = false) => <span className={`pbtn${ghost ? " ghost" : ""}`}>{label}</span>;
  return (
    <div className={`cv browser-picture ${provider}`}>
      <div className="bg" />
      <div className="where"><svg width="22" height="22" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M2.5 10h15M10 2.5c2.2 2.4 2.2 12.6 0 15M10 2.5c-2.2 2.4-2.2 12.6 0 15" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg><span>{words.inBrowser}</span></div>
      <div className={`browser${open ? "" : " closed"}`}>
        <div className="browser-bar"><i /><i /><i /><span className="url"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg><span>{address}</span></span><i className="ghost-dot" /><i className="ghost-dot" /><i className="ghost-dot" /></div>
        <div className="page">
          {provider === "claude" && page === "ask" && <div className="pane" key="ask">{mark}<h3>{p.claudeAsk[0]}</h3><p>{p.claudeAsk[1]}</p>{button(p.claudeAllow)}{button(p.claudeDecline, true)}</div>}
          {provider === "claude" && page !== "ask" && <div className="pane" key="code">{mark}<h3>{p.claudeCode}</h3><div className="pcode">•••••-•••••-••••</div>{button(p.claudeCopy)}</div>}
          {provider === "chatgpt" && page !== "done" && <div className="pane" key="code">{mark}<h3>{p.chatgptCode}</h3><span className="pin" /><br />{button(p.chatgptGo)}</div>}
          {provider === "chatgpt" && page === "done" && <div className="pane" key="done">{mark}<h3>{p.chatgptDone[0]}</h3><p>{p.chatgptDone[1]}</p></div>}
        </div>
      </div>
    </div>
  );
}
