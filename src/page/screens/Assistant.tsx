import { useId, useState } from "react";
import type { Assistant as AnAssistant, Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant, HarnessSignInStatus, ModelList } from "../../lib/types.ts";
import { asksFirst, choiceLine, choiceOf, clock, defaultOf, given, HARNESSES, MARKS, needsModel, pageOf, standing, vendorOf } from "../assistant/assistant.ts";
import { OpenCodePage, revealNext } from "../assistant/OpenCode.tsx";
import type { KeyProvider } from "../assistant/providers.ts";
import { ChangeDialog, Choice, ModelRows, Row, Segments } from "../assistant/Rows.tsx";
import { ASSISTANT_WORDS, NOT_HERE, type AssistantWords } from "../assistant/words.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Back, Page } from "../components/Page.tsx";
import { Rows } from "../components/Setting.tsx";
import { Mark } from "../intro/placeholders.tsx";
import type { Lang } from "../intro/language.ts";
import { useLanguage } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { UNDER_WAY, useSignInFlow } from "../sign-in-flow.ts";
import { useLeft } from "./Approval.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { capital, HARNESS_NAMES, message } from "../words.ts";
import { codeWords } from "../code-words.ts";
import { McpRow } from "../mcp/Servers.tsx";
import { Technical, useLessShielded } from "../assistant/Advanced.tsx";

function useAssistants() {
  const status = useRead((c) => c.harnessSignIns(), [], ["assistant"]);
  const read = useRead((c) => c.assistant<DefaultAssistant>("default.get"), [], ["assistant"]);
  const addresses = useRead((c) => c.assistant<{ settings: { harness: Harness; model: string | null }[] }>("settings.get"), [], ["assistant", "home"]).data?.settings;
  const d = read.data;
  const signInOf = (h: Harness) => status.data?.find((s) => s.harness === h);
  const ownAddress = (h: Harness) => addresses?.find((k) => k.harness === h)?.model ?? null;
  const runsOn = (h: Harness, state: HarnessSignInStatus["state"]) => (h === "opencode" && state === "refused" && ownAddress(h) ? "present" : state);
  return { status, read, d, signInOf, ownAddress, runsOn, harnesses: HARNESSES.filter((h) => d?.harnesses[h]) };
}

export function Assistant() {
  const [lang] = useLanguage();
  const w = ASSISTANT_WORDS[lang];
  const { client, refresh } = useLive();
  const { status, read, d, signInOf, ownAddress, runsOn, harnesses } = useAssistants();
  const less = useLessShielded();
  const [signingIn, setSigningIn] = useState<Harness>();
  const [forDefault, setForDefault] = useState(false);
  const signIn = (h: Harness | undefined, picked = false) => (setForDefault(picked), setSigningIn(h));
  const [asking, setAsking] = useState<Harness>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const signIns = status.data;
  const ready = (h: Harness) => d?.harnesses[h]?.canRun === true && !needsModel(d, h);
  const others = (harness: Harness) => harnesses.filter((h) => h !== harness && ready(h));
  const vendors = (h: Harness) => vendorOf(h, signIns, ownAddress(h));

  const switchToFor = (harness: Harness) => (d?.switchTo && d.switchTo !== harness ? d.switchTo : others(harness)[0]);
  const save = async (change: { harness?: Harness; cannotRun?: "wait" | "switch"; switchTo?: Harness }) => {
    const harness = change.harness ?? d?.harness;
    if (!d || !harness) return;
    const switchTo = change.switchTo ?? switchToFor(harness);
    const cannotRun = switchTo ? change.cannotRun ?? d.cannotRun : "wait";
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("default.set", cannotRun === "switch" ? { harness, cannotRun, switchTo } : { harness, cannotRun });
      setAsking(undefined);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      read.reload();
      refresh();
    }
  };
  const choose = (h: Harness) => {
    if (d && asksFirst(d, h)) return setAsking(h);
    void save({ harness: h });
  };
  const account = (h: Harness) => {
    const s = signInOf(h);
    return s?.kind ? w.withAccount(HARNESS_NAMES[h], w.account(s)) : HARNESS_NAMES[h];
  };
  const pickDefault = (h: Harness, given: HarnessSignInStatus["state"]) => {
    const state = runsOn(h, given);
    if (h === "opencode" && state === "refused" && signInOf(h)?.kind === "subscription") return signIn(h, true);
    if (h === "opencode" && (state === "refused" || needsModel(d!, h))) return (revealNext(state === "refused" ? "key" : "model"), void (location.hash = pageOf(h)));
    if (h !== "opencode" && state !== "present") return signIn(h, true);
    if (d!.harness !== h) choose(h);
  };
  const chosen = d && defaultOf(d);
  const stands = d && standing(d, lang, false);
  const then = d?.cannotRun === "switch" && d.switchTo ? choiceOf(d, d.switchTo) : undefined;

  return (
    <Page title={w.title} className="assistant-part">
      {(read.error || status.error) && <p className="wrong yc-pg-quiet" role="alert">{read.error ?? status.error}</p>}
      <Rows title={w.default} className="arows">
        {d && (
          <>
            <Row name={w.assistant} sub={!chosen ? w.noneChosen : stands?.text ?? w.runsOn} wrong={stands?.wrong}>
              <Choice label={w.default} disabled={busy} value={chosen ? HARNESS_NAMES[chosen.harness] : <span className="achoice-none">{w.choose}</span>}
                options={harnesses.map((h) => {
                  const state = signInOf(h)?.state ?? "none";
                  const why = h === "opencode" ? (runsOn(h, state) === "refused" ? (signInOf(h)?.kind === "subscription" ? w.state.refused : w.oc.refused) : needsModel(d, h) ? w.oc.modelFirst : null) : state !== "present" ? w.state[state] : null;
                  return {
                    key: h, mark: MARKS[h], selected: d.harness === h, name: HARNESS_NAMES[h],
                    sub: why === null ? choiceLine(choiceOf(d, h), lang) : <><i className="adot" aria-hidden="true" />{why}</>,
                    pick: () => pickDefault(h, state),
                  };
                })} />
            </Row>
            {chosen && (
              <Row name={w.cannotRun} id="cannot-run">
                <Segments name="cannot-run" labelledBy="cannot-run" value={d.cannotRun} disabled={busy} problem={problem}
                  options={[{ value: "wait", label: w.wait }, { value: "switch", label: w.switch }]}
                  onPick={(v) => {
                    if (v === "switch" && !switchToFor(d.harness!)) return (setProblem(w.thenNone), false);
                    void save({ cannotRun: v as "wait" | "switch" });
                  }} />
              </Row>
            )}
            {chosen && then && (() => {
              const can = ready(then.harness);
              const vendor = vendors(then.harness);
              const sub = !can ? (needsModel(d, then.harness) ? w.oc.modelFirst : (signInOf(then.harness)?.state ?? "none") === "none" && d.harnesses[then.harness]?.why !== NOT_HERE ? w.thenNotSignedIn : w.cannot(HARNESS_NAMES[then.harness], d.harnesses[then.harness]?.why ?? null, null))
                : vendor ? w.thenUseSub(vendor) : "";
              const options = others(d.harness!);
              return (
                <Row name={w.thenUse} sub={sub} wrong={!can}>
                  {options.length === 0 || (options.length === 1 && options[0] === then.harness)
                    ? <span className="arow-value"><Named a={then} lang={lang} /></span>
                    : <Choice label={w.thenUse} disabled={busy} value={<Named a={then} lang={lang} />}
                      options={options.map((h) => ({
                        key: h, mark: MARKS[h], selected: h === then.harness, name: HARNESS_NAMES[h], sub: [choiceLine(choiceOf(d, h), lang), signInOf(h)?.kind && w.account(signInOf(h)!)].filter(Boolean).join(" · "),
                        pick: () => h !== then.harness && void save({ switchTo: h }),
                      }))} />}
                </Row>
              );
            })()}
          </>
        )}
        {!d && !read.error && <p className="yc-pg-quiet">…</p>}
        {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
      </Rows>
      {d && harnesses.length > 0 && (
        <Rows title={w.cards} className="hcards">
          {harnesses.map((h) => <HarnessRow key={h} lang={lang} harness={h} d={d} signIn={signInOf(h)} runsOn={runsOn} less={less(h)} />)}
        </Rows>
      )}
      <McpRow lang={lang} />
      {asking && d && (
        <ChangeDialog lang={lang} from={d.harness ?? undefined} to={asking} toWho={account(asking)} vendors={vendors} following={d.following} busy={busy} problem={problem}
          onKeep={() => (setAsking(undefined), setProblem(undefined))} onChange={() => void save({ harness: asking })} />
      )}
      {signingIn && <SignInDialog key={signingIn} harness={signingIn} onClose={() => signIn(undefined)}
        onSignedIn={forDefault ? () => pickDefault(signingIn, "present") : undefined} />}
    </Page>
  );
}

function Named({ a, lang }: { a: AnAssistant; lang: Lang }) {
  return <>{HARNESS_NAMES[a.harness]}{((a.model ?? a.effort) !== null || a.harness === "opencode") && <small> · {choiceLine(a, lang)}</small>}</>;
}

function Badges({ lang, harness, d }: { lang: Lang; harness: Harness; d: DefaultAssistant }) {
  const w = ASSISTANT_WORDS[lang];
  return <>
    {d.harness === harness && <span className="hcard-badge">{w.isDefault}</span>}
    {d.harness !== harness && d.cannotRun === "switch" && d.switchTo === harness && <span className="hcard-badge">{w.isSwitchTo}</span>}
  </>;
}

function StateOf({ lang, harness, d, signIn, runsOn }: {
  lang: Lang; harness: Harness; d: DefaultAssistant; signIn?: HarnessSignInStatus; runsOn: (h: Harness, s: HarnessSignInStatus["state"]) => HarnessSignInStatus["state"];
}) {
  const w = ASSISTANT_WORDS[lang];
  const c = d.harnesses[harness]!;
  const state = signIn?.state ?? "none";
  const until = c.until !== null ? clock(c.until, lang) : null;
  if (harness === "opencode") {
    const isAccount = state !== "none" && signIn?.kind === "subscription";
    const provider = (signIn?.provider ?? undefined) as KeyProvider | undefined;
    const account = provider ? w.account({ harness: "opencode", kind: isAccount ? "subscription" : "key", provider }) : "";
    if (runsOn(harness, state) === "refused") return <span className="hcard-state s-chip wrong" data-tone="bad">{isAccount ? w.oc.accountRefusedShort : w.oc.refused}</span>;
    if (!c.canRun) return <span className="hcard-state s-chip wrong" data-tone="bad">{w.cannotShort(c.why, until)}</span>;
    if (!c.model) return <span className="hcard-state s-chip">{w.oc.typeModel}</span>;
    return <span className="hcard-state s-chip" data-tone="ok">{w.oc.ready(state === "none" ? w.oc.freeAccount : account)}</span>;
  }
  if (state === "none") {
    return c.why === NOT_HERE
      ? <span className="hcard-state s-chip wrong" data-tone="bad">{w.notHere}</span>
      : <span className="hcard-state s-chip">{w.state.none}</span>;
  }
  return c.canRun
    ? <span className="hcard-state s-chip" data-tone="ok">{w.state.present}</span>
    : <span className="hcard-state s-chip wrong" data-tone="bad">{w.cannotShort(c.why, until)}</span>;
}

function HarnessRow({ lang, harness, d, signIn, runsOn, less }: {
  lang: Lang; harness: Harness; d: DefaultAssistant; signIn?: HarnessSignInStatus; runsOn: (h: Harness, s: HarnessSignInStatus["state"]) => HarnessSignInStatus["state"]; less: boolean;
}) {
  const w = ASSISTANT_WORDS[lang];
  const a = choiceOf(d, harness);
  const none = harness !== "opencode" && (signIn?.state ?? "none") === "none";
  const line = harness === "opencode" ? (a.model ? choiceLine(a, lang) : null) : none ? null : [choiceLine(a, lang), signIn?.kind && w.account(signIn)].filter(Boolean).join(" · ");
  const parts = [line, less && w.adv.lessShielded].filter(Boolean);
  return (
    <div className={`s-row s-open-row hcard${none ? " hcard-none" : ""}${harness === "opencode" ? " hcard-oc" : ""}`}>
      <a className="s-open" href={pageOf(harness)}>
        <span className="s-txt">
          <span className="s-name hcard-name">{HARNESS_NAMES[harness]}<Badges lang={lang} harness={harness} d={d} /></span>
          {parts.length > 0 && <span className="s-sub hcard-line">{parts.join(" · ")}</span>}
        </span>
      </a>
      <div className="s-end"><StateOf lang={lang} harness={harness} d={d} signIn={signIn} runsOn={runsOn} /></div>
      <span className="s-chev" aria-hidden="true"><Mark svg={UI_ICON.after} /></span>
    </div>
  );
}

export function AssistantPage({ harness }: { harness: Harness }) {
  const [lang] = useLanguage();
  const w = ASSISTANT_WORDS[lang];
  const { refresh } = useLive();
  const { status, read, d, signInOf, runsOn } = useAssistants();
  const [signingIn, setSigningIn] = useState(false);
  const name = HARNESS_NAMES[harness];
  const lead = d?.harness === harness ? w.isDefaultPage : d && d.cannotRun === "switch" && d.switchTo === harness ? w.isSwitchToPage : undefined;
  const onSaved = () => (read.reload(), status.reload(), refresh());
  return (
    <Page title={name} className="assistant-part assistant-page" crumb={<Back href="#/assistant" label={w.title} />} lead={lead}
      end={d?.harnesses[harness] && <StateOf lang={lang} harness={harness} d={d} signIn={signInOf(harness)} runsOn={runsOn} />}>
      {(read.error || status.error) && <p className="wrong yc-pg-quiet" role="alert">{read.error ?? status.error}</p>}
      {!d && !read.error && <p className="yc-pg-quiet">…</p>}
      {d && !d.harnesses[harness] && <p className="yc-pg-quiet">{w.notHere}</p>}
      {d?.harnesses[harness] && (harness === "opencode"
        ? <OpenCodePage lang={lang} d={d} signIn={signInOf(harness)} onSignIn={() => setSigningIn(true)} onSaved={onSaved} />
        : <HarnessParts lang={lang} harness={harness} d={d} signIn={signInOf(harness)} onSignIn={() => setSigningIn(true)} onSaved={onSaved} />)}
      {signingIn && <SignInDialog key={harness} harness={harness} onClose={() => setSigningIn(false)} />}
    </Page>
  );
}

function HarnessParts({ lang, harness, d, signIn, onSignIn, onSaved }: {
  lang: Lang; harness: Exclude<Harness, "opencode">; d: DefaultAssistant; signIn?: HarnessSignInStatus; onSignIn: () => void; onSaved: () => void;
}) {
  const w = ASSISTANT_WORDS[lang];
  const { client } = useLive();
  const ids = useId();
  const name = HARNESS_NAMES[harness];
  const state = signIn?.state ?? "none";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [typing, setTyping] = useState(false);
  const list = useRead((c) => (state === "none" ? Promise.resolve(undefined) : c.assistant<ModelList>("models.list", { harness })), [harness, state === "none"], ["assistant"]);
  const a = choiceOf(d, harness);
  const choose = async (next: AnAssistant) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("harness.choose", given(next));
      setTyping(false);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      onSaved();
    }
  };
  const notHere = d.harnesses[harness]?.why === NOT_HERE;
  return <>
    {state !== "none" && (
      <Rows title={w.modelAndEffort} className="arows">
        <ModelRows w={w} list={list.data} value={a} listProblem={list.error} problem={problem} busy={busy} onChange={(next) => void choose(next)} ids={ids} effortSub />
        {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
      </Rows>
    )}
    <Rows title={w.signIn} className="arows">
      {state === "none"
        ? <Row name={notHere ? w.notHere : w.state.none} wrong={notHere}>
          <button type="button" className="yc-button yc-button--small yc-button--primary" onClick={onSignIn} aria-label={`${w.signInFirst}: ${name}`}>{w.signInFirst}</button>
        </Row>
        : <Row name={signIn?.kind ? capital(w.account(signIn)) : w.signIn} sub={state === "present" ? w.homeSignIn : w.state.refused} wrong={state !== "present"}>
          {state === "present"
            ? <button type="button" className="yc-button yc-button--small" onClick={onSignIn}>{w.another}</button>
            : <button type="button" className="yc-button yc-button--small yc-button--primary" onClick={onSignIn}>{w.signInAgain}</button>}
        </Row>}
    </Rows>
    <Technical harness={harness}>
      {state !== "none" && (
        <Row name={w.typeModel} sub={w.typeModelSub}>
          <button type="button" className="yc-button yc-button--small" aria-haspopup="dialog" onClick={() => setTyping(true)}>{w.set}</button>
        </Row>
      )}
    </Technical>
    {typing && <TypedDialog w={w} title={w.typedTitle(name)} busy={busy} problem={problem} onClose={() => (setTyping(false), setProblem(undefined))}
      onUse={(model, effort) => void choose({ harness, model, effort: effort || null, typed: true })} />}
  </>;
}

function TypedDialog({ w, title, busy, problem, onClose, onUse }: { w: AssistantWords; title: string; busy: boolean; problem?: string; onClose: () => void; onUse: (model: string, effort: string) => void }) {
  const id = useId();
  const [model, setModel] = useState("");
  const [effort, setEffort] = useState("");
  return (
    <Dialog title={title} closeLabel={w.close} onClose={onClose} className="typed-dialog"
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.adv.cancel}</button>
        <button type="submit" form={`${id}-form`} className="yc-button yc-button--primary" disabled={busy || !model.trim()}>{w.use}</button>
      </>}>
      <form id={`${id}-form`} className="typed" onSubmit={(e) => {
        e.preventDefault();
        if (model.trim()) onUse(model.trim(), effort.trim());
      }}>
        <label className="yc-field"><span className="yc-field-label">{w.typeName}</span>
          <input className="yc-input" value={model} onChange={(e) => setModel(e.target.value)} autoComplete="off" spellCheck={false} maxLength={100} data-autofocus /></label>
        <label className="yc-field"><span className="yc-field-label">{w.typeEffort}</span>
          <input className="yc-input" value={effort} onChange={(e) => setEffort(e.target.value)} autoComplete="off" spellCheck={false} maxLength={100} /></label>
        <p className="yc-fine">{w.typeNote}</p>
        {problem && <p className="wrong" role="alert">{problem}</p>}
      </form>
    </Dialog>
  );
}

function Copy({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="yc-button yc-button--small" onClick={() => {
      void navigator.clipboard?.writeText(text).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }, () => {});
    }}>{copied ? done : label}</button>
  );
}

export function SignInDialog({ harness, onClose, onSignedIn }: { harness: Harness; onClose: () => void; onSignedIn?: () => void }) {
  const [lang] = useLanguage();
  const t = ASSISTANT_WORDS[lang].signInDialog;
  const { client, refresh } = useLive();
  const { flow, problem, busy, underWay, answer: give, cancel, again, leave } = useSignInFlow(client, harness, refresh);
  const [code, setCode] = useState("");
  const timeLeft = useLeft(flow && UNDER_WAY.includes(flow.state) ? new Date(flow.endsAt).toISOString() : undefined, true);
  const name = HARNESS_NAMES[harness];

  const close = () => {
    leave();
    onClose();
    if (flow?.state === "done") onSignedIn?.();
  };
  const answer = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (await give(code)) setCode("");
  };

  const actions = !flow ? <button type="button" className="yc-button" onClick={close}>{t.close}</button>
    : underWay ? <button type="button" className="yc-button" disabled={busy} onClick={() => void cancel()}>{t.cancel}</button>
    : flow.state === "done" ? <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={close}>{t.close}</button>
    : <>
      <button type="button" className="yc-button" onClick={close}>{t.close}</button>
      <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={again}>{t.again}</button>
    </>;

  return (
    <Dialog title={flow?.state === "done" ? t.done(name) : t.title(name)} className="yc-trusted harness-sign-in" onClose={close} closeLabel={t.close} actions={actions}>
      {(!flow || flow.state === "starting") && !problem && <p className="yc-fine" role="status">{t.starting}</p>}
      {flow?.state === "waiting for you" && flow.link && (
        <ol className="signin-steps">
          <li>
            <p>{t.open[harness]}</p>
            <p className="signin-link"><a className="yc-link" href={flow.link} target="_blank" rel="noopener noreferrer">{flow.link}</a></p>
            <Copy text={flow.link} label={t.copyLink} done={t.copied} />
          </li>
          {flow.code && (
            <li>
              <p>{t.typeCode}</p>
              <p className="signin-code" aria-label={t.code}>{flow.code}</p>
              <Copy text={flow.code} label={t.copyCode} done={t.copied} />
            </li>
          )}
          {flow.asksForCode ? (
            <li>
              <form className="signin-answer" onSubmit={answer}>
                <label className="yc-field">
                  <span className="yc-field-label">{t.paste}</span>
                  <input className="yc-input yc-input--code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} data-autofocus required />
                </label>
                <button className="yc-button yc-button--primary" disabled={busy || !code.trim()}>{busy ? t.signingIn : t.signIn}</button>
              </form>
            </li>
          ) : (
            <li><p>{t.byItself}</p></li>
          )}
        </ol>
      )}
      {flow?.state === "signing in" && <p role="status">{t.signingIn}</p>}
      {flow?.state === "done" && <p role="status">{t.signedIn(name)}</p>}
      {flow && !underWay && flow.state !== "done" && <p className="wrong" role="alert">{flow.state === "cancelled" ? t.cancelled : flow.reason ? codeWords(flow.reason, lang) : t.failed}</p>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {underWay && <p className="yc-fine">{timeLeft === "Expired" ? t.expired : t.left(timeLeft)}.</p>}
    </Dialog>
  );
}
