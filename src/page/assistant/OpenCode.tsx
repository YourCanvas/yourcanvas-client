import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { Client } from "../../lib/client.ts";
import type { DefaultAssistant, HarnessSignInStatus, ModelList } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import type { Lang } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { message } from "../words.ts";
import { Rows } from "../components/Setting.tsx";
import { Technical } from "./Advanced.tsx";
import { choiceOf, given } from "./assistant.ts";
import { freeModel, KEY_PROVIDERS, type KeyProvider, PROVIDER_NAMES } from "./providers.ts";
import { Row, Segments } from "./Rows.tsx";
import { ASSISTANT_WORDS, type AssistantWords } from "./words.ts";
import { NO_FILL, NO_FILL_SECRET } from "../../lib/no-fill.ts";

const EFFORTS = ["low", "medium", "high"];
const AUTO = "";
const MOST = 6;

let pending: "key" | "model" | undefined;
export const revealNext = (what: "key" | "model") => void (pending = what);

export function OpenCodePage({ lang, d, signIn, onSignIn, onSaved }: {
  lang: Lang;
  d: DefaultAssistant;
  signIn?: HarnessSignInStatus;
  onSignIn: () => void;
  onSaved: () => void;
}) {
  const w = ASSISTANT_WORDS[lang];
  const { client } = useLive();
  const ids = useId();
  const state = signIn?.state ?? "none";
  const provider = (signIn?.provider ?? undefined) as KeyProvider | undefined;
  const [picked, setPicked] = useState<KeyProvider>("openrouter");
  const [keying, setKeying] = useState<{ provider: KeyProvider; replacing?: KeyProvider; account?: boolean }>();
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  const list = useRead((c) => c.assistant<ModelList>("models.list", { harness: "opencode" }), [state, provider], ["assistant"]);
  const a = choiceOf(d, "opencode");
  const shownProvider = keying?.provider ?? provider ?? picked;
  const isAccount = state !== "none" && signIn?.kind === "subscription";
  const goWay = shownProvider === "go";
  const name = (p: KeyProvider | undefined) => PROVIDER_NAMES[p ?? picked];
  const unread = state === "present" && list.data?.from === "the driver" ? w.oc.listUnread : null;

  useEffect(() => {
    const what = pending;
    pending = undefined;
    if (what === "key") setKeying({ provider: provider ?? picked });
    else if (what === "model") field.current?.focus({ preventScroll: true });
  }, []);

  const choose = async (next: { model: string | null; effort: string | null }) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("harness.choose", given({ harness: "opencode", ...next, typed: true }));
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      onSaved();
    }
  };
  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("sign-in.remove", { harness: "opencode" });
      setRemoving(false);
      const free = await client.assistant<ModelList>("models.list", { harness: "opencode" });
      const first = free.models.find((m) => m.model !== null)?.model;
      if (first && !free.models.some((m) => m.model === a.model)) await client.assistant("harness.choose", given({ harness: "opencode", model: first, effort: null, typed: true }));
    } catch (error) {
      setProblem(message(error));
      setRemoving(false);
    } finally {
      setBusy(false);
      onSaved();
    }
  };

  return (<>
    <Rows title={w.modelAndEffort} className="arows">
      <OpenCodeModelRows w={w} list={list.data} provider={provider} value={a} busy={busy} problem={problem} field={field} ids={ids} onChange={(next) => void choose(next)} />
      {a.model && freeModel(provider, a.model) && <p className="s-note oc-free">{w.oc.freeWarning}</p>}
      {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
    </Rows>
    <Rows title={w.signIn} className="arows">
      <Row name={w.oc.provider} id={`${ids}-provider`}>
        <Segments name={`${ids}-provider`} labelledBy={`${ids}-provider`} value={shownProvider} disabled={busy}
          options={KEY_PROVIDERS.map((p) => ({ value: p, label: PROVIDER_NAMES[p] }))}
          onPick={(v) => {
            const p = v as KeyProvider;
            if (provider && p !== provider) setKeying({ provider: p, replacing: provider, account: isAccount });
            else setPicked(p);
          }} />
      </Row>
      <Row name={isAccount || (goWay && state === "none") ? w.oc.signInRow : w.oc.key}
        sub={state === "none" ? (goWay ? w.oc.notSignedIn : w.oc.freeNoKey) : state === "refused" ? (isAccount ? w.oc.accountRefused : w.oc.keyRefused) : unread ?? (isAccount ? w.oc.signedIn : w.oc.keyAdded)}
        wrong={state === "refused" || unread !== null}>
        {state === "none" && goWay
          ? <>
            <button type="button" className="yc-link" onClick={() => setKeying({ provider: "go" })}>{w.oc.addKey}</button>
            <button type="button" className="yc-button yc-button--small yc-button--primary" onClick={onSignIn}>{w.oc.signIn}</button>
          </>
          : state === "none"
          ? <button type="button" className="yc-button yc-button--small yc-button--primary" onClick={() => setKeying({ provider: picked })}>{w.oc.addKey}</button>
          : isAccount
          ? <>
            <button type="button" className="yc-link" onClick={() => setKeying({ provider: "go", replacing: "go", account: true })}>{w.oc.useKey}</button>
            <button type="button" className={state === "refused" ? "yc-button yc-button--small yc-button--primary" : "yc-button yc-button--small"} onClick={onSignIn}>{w.oc.signInAgain}</button>
          </>
          : <>
            <button type="button" className="yc-link" onClick={() => setRemoving(true)}>{w.oc.remove}</button>
            <button type="button" className={state === "refused" ? "yc-button yc-button--small yc-button--primary" : "yc-button yc-button--small"}
              onClick={() => setKeying({ provider: provider ?? picked, replacing: provider })}>{w.oc.replace}</button>
          </>}
      </Row>
    </Rows>
    <Technical harness="opencode" />
    {keying && (
      <KeyDialog w={w} provider={keying.provider} replacing={keying.replacing} account={keying.account} onClose={() => setKeying(undefined)}
        onSignIn={() => (setKeying(undefined), onSignIn())}
        onTaken={(p) => (setPicked(p), setKeying(undefined), onSaved())} />
    )}
    {removing && provider && (
      <Dialog title={w.oc.removeTitle(name(provider))} closeLabel={w.close} onClose={() => setRemoving(false)} className="yc-trusted oc-key"
        actions={<>
          <button type="button" className="yc-button" data-autofocus onClick={() => setRemoving(false)}>{w.oc.keep}</button>
          <button type="button" className="yc-button yc-button--danger" disabled={busy} onClick={() => void remove()}>{w.oc.remove}</button>
        </>}>
        <p>{w.oc.removeBody}</p>
      </Dialog>
    )}
  </>);
}

export function OpenCodeModelRows({ w, list, provider, value, busy, problem, field, ids, onChange }: {
  w: AssistantWords; list?: ModelList; provider?: KeyProvider; value: { model: string | null; effort: string | null }; busy: boolean; problem?: string;
  field?: RefObject<HTMLInputElement | null>; ids: string; onChange: (next: { model: string | null; effort: string | null }) => void;
}) {
  return (<>
    <Row name={w.model} sub={value.model ? w.oc.notChecked : w.oc.typeModel}>
      <ModelField w={w} list={list} provider={provider} value={value.model} busy={busy} field={field} onUse={(model) => onChange({ model, effort: value.effort })} />
    </Row>
    <Row name={w.effort} sub={w.oc.effortSub} id={`${ids}-effort`}>
      <Segments name={`${ids}-effort`} labelledBy={`${ids}-effort`} value={value.effort ?? AUTO} disabled={busy} problem={problem}
        options={[{ value: AUTO, label: w.auto, title: w.own("OpenCode") }, ...[...EFFORTS, ...(value.effort && !EFFORTS.includes(value.effort) ? [value.effort] : [])].map((e) => ({ value: e, label: e }))]}
        onPick={(v) => onChange({ model: value.model, effort: v === AUTO ? null : v })} />
    </Row>
  </>);
}

export function useKey(client: Client, onTaken: (p: KeyProvider) => void) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const send = async (provider: KeyProvider) => {
    const given = key.trim();
    if (!given) return;
    setKey("");
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("sign-in.take", { harness: "opencode", signIn: { provider, key: given } });
      onTaken(provider);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };
  return { key, setKey, busy, problem, send };
}

export function KeyInput({ id, k, className, hint }: { id: string; k: ReturnType<typeof useKey>; className?: string; hint?: string }) {
  const described = [k.problem && `${id}-said`, hint].filter(Boolean).join(" ");
  return (
    <input id={id} className={className} type="password" {...NO_FILL_SECRET} spellCheck={false} value={k.key} onChange={(e) => k.setKey(e.target.value)}
      disabled={k.busy} aria-invalid={k.problem ? true : undefined} aria-describedby={described || undefined} data-autofocus />
  );
}

function KeyDialog({ w, provider, replacing, account, onClose, onTaken, onSignIn }: {
  w: AssistantWords; provider: KeyProvider; replacing?: KeyProvider; account?: boolean; onClose: () => void; onTaken: (p: KeyProvider) => void;
  onSignIn: () => void;
}) {
  const { client } = useLive();
  const id = useId();
  const k = useKey(client, onTaken);
  const name = PROVIDER_NAMES[provider];
  return (
    <Dialog title={replacing === provider && !account ? w.oc.replaceTitle(name) : w.oc.addTitle(name)} closeLabel={w.close} onClose={onClose} className="yc-trusted oc-key"
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.oc.cancel}</button>
        <button type="submit" form={`${id}-form`} className="yc-button yc-button--primary" disabled={k.busy || !k.key.trim()}>{k.busy ? w.oc.sending : replacing && !account ? w.oc.replaceKey : w.oc.add}</button>
      </>}>
      <form id={`${id}-form`} className="oc-key-form" onSubmit={(e) => (e.preventDefault(), void k.send(provider))} {...NO_FILL}>
        <p>{w.oc.paste}</p>
        {account ? <p className="oc-replaces">{w.oc.replacesAccount}</p>
          : replacing && replacing !== provider && <p className="oc-replaces">{w.oc.replaces(PROVIDER_NAMES[replacing])}</p>}
        <div className="yc-field">
          <label className="yc-field-label" htmlFor={`${id}-key`}>{w.oc.field}</label>
          <KeyInput id={`${id}-key`} k={k} className="yc-input" hint={provider === "go" ? `${id}-go` : undefined} />
        </div>
        {k.problem && <p className="yc-field-error" id={`${id}-key-said`} role="alert">{k.problem}</p>}
        {provider === "go" && <p className="yc-fine" id={`${id}-go`}>{w.oc.goKey}</p>}
        {provider === "go" && !account && <p className="yc-fine"><button type="button" className="yc-link" onClick={onSignIn}>{w.oc.signInWith}</button> {w.oc.noKeyNeeded}</p>}
      </form>
    </Dialog>
  );
}

export function ModelField({ w, list, provider, value, busy, field, onUse, keepTyped, labelledBy }: {
  w: AssistantWords; list?: ModelList; provider?: KeyProvider; value: string | null; busy: boolean; field?: RefObject<HTMLInputElement | null>; onUse: (model: string) => void;
  keepTyped?: boolean;
  labelledBy?: string;
}) {
  const id = useId();
  const [text, setText] = useState(value ?? "");
  const [asked, setAsked] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => setText(value ?? ""), [value]);
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) shown.current?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const all = (list?.models ?? []).filter((m) => m.model !== null);
  const q = asked.trim().toLowerCase();
  const found = (q ? all.filter((m) => m.model!.toLowerCase().includes(q) || m.label.toLowerCase().includes(q)) : all).slice(0, MOST);
  const typed = asked.trim();
  const options: { model: string; sub?: string; lead?: string }[] = [
    ...found.map((m) => ({ model: m.model!, ...(m.label !== m.model ? { sub: m.label } : {}) })),
    ...(typed && !all.some((m) => m.model === typed) ? [{ model: typed, lead: found.length ? w.oc.orTyped : w.oc.notListed }] : []),
  ];
  const note = list?.from === "the vendor" ? list.note ?? (provider ? w.oc.listFrom(PROVIDER_NAMES[provider]) : null) : null;
  const close = () => (setOpen(false), setActive(-1));
  const use = (model: string) => {
    close();
    const m = model.trim();
    if (!m) return setText(value ?? "");
    setText(m);
    if (m !== value) onUse(m);
  };
  return (
    <div className="ocm" onBlur={(e) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      if (keepTyped) return use(text);
      close();
      setText(value ?? "");
    }}>
      <input ref={field} className="yc-input ocm-input" role="combobox" aria-label={labelledBy ? undefined : w.oc.modelField} aria-labelledby={labelledBy} placeholder={w.oc.modelField} value={text} disabled={busy}
        aria-expanded={open} aria-controls={open ? `${id}-list` : undefined} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        {...NO_FILL} spellCheck={false} maxLength={100}
        onFocus={() => (setAsked(""), setOpen(true))}
        onClick={() => !open && (setAsked(""), setOpen(true))}
        onChange={(e) => (setText(e.target.value), setAsked(e.target.value), setOpen(true), setActive(-1))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setOpen(true), setActive(Math.min(options.length - 1, active + 1)));
          else if (e.key === "ArrowUp") (e.preventDefault(), setActive(Math.max(-1, active - 1)));
          else if (e.key === "Enter") (e.preventDefault(), use(open && active >= 0 ? options[active]!.model : text));
          else if (e.key === "Escape" && open) (e.preventDefault(), e.stopPropagation(), close());
        }} />
      {open && <div className="ocm-list" id={`${id}-list`} ref={shown}>
        <div role="listbox" aria-label={w.oc.models}>
          {options.map((o, i) => (
            <div key={`${o.lead ? "typed:" : ""}${o.model}`} id={`${id}-${i}`} role="option" aria-selected={i === active} className={`ocm-option${o.model === value ? " now" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onClick={() => use(o.model)}>
              {o.lead && <span className="ocm-sub">{o.lead}</span>}
              <span className="ocm-name">{o.model}</span>
              {o.sub && <span className="ocm-sub">{o.sub}</span>}
            </div>
          ))}
        </div>
        {note && <p className="ocm-note">{note}</p>}
      </div>}
    </div>
  );
}
