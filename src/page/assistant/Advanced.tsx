import { type ReactNode, useId, useState } from "react";
import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { HarnessSignInStatus } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Rows, SRow } from "../components/Setting.tsx";
import { useLanguage } from "../intro/language.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import { useLive, useRead } from "../live.tsx";
import { HARNESS_NAMES, message } from "../words.ts";
import { vendorOf } from "./assistant.ts";
import { ASSISTANT_WORDS, type AssistantWords } from "./words.ts";

const TAKES = ["claude code", "codex", "opencode"] as const;
type Takes = (typeof TAKES)[number];

const ADDRESS: Record<Takes, string[]> = { "claude code": ["env", "ANTHROPIC_BASE_URL"], codex: ["openai_base_url"], opencode: ["baseURL"] };
const KEY_SIGN_IN: Partial<Record<Takes, (key: string) => object>> = {
  "claude code": (key) => ({ primaryApiKey: key }),
  codex: (key) => ({ auth_mode: "apikey", OPENAI_API_KEY: key }),
};

type Settings = Record<string, unknown>;
interface Kept {
  harness: Harness;
  settings: Settings | null;
  model: string | null;
  shielding: string[];
}

const object = (v: unknown): v is Settings => v !== null && typeof v === "object" && !Array.isArray(v);

export function withAddress(harness: Takes, settings: Settings | null, address: string | null): Settings {
  const out = structuredClone(settings ?? {});
  const [first, second] = ADDRESS[harness] as [string, string | undefined];
  if (second === undefined) {
    if (address === null) delete out[first];
    else out[first] = address;
    return out;
  }
  const inner = object(out[first]) ? out[first] : {};
  if (address === null) delete inner[second];
  else inner[second] = address;
  if (Object.keys(inner).length) out[first] = inner;
  else delete out[first];
  return out;
}

const countOf = (harness: Takes, settings: Settings | null) => Object.keys(withAddress(harness, settings, null)).length;

function Refused({ error }: { error: unknown }) {
  const detail = error instanceof FrontDoorError && error.coded?.code === "settings invalid" ? (error.coded as { detail?: string }).detail : undefined;
  return (
    <div className="yc-field-error" role="alert">
      <p>{message(error)}</p>
      {detail && <p className="adv-detail">{detail}</p>}
    </div>
  );
}

export function Technical({ harness, children }: { harness: Takes; children?: ReactNode }) {
  const [lang] = useLanguage();
  const w = ASSISTANT_WORDS[lang];
  const read = useRead((c) => c.assistant<{ settings: Kept[] }>("settings.get"), [], ["assistant", "home"]);
  const status = useRead((c) => c.harnessSignIns(), [], ["assistant"]);
  const [open, setOpen] = useState<"address" | "settings" | "reset">();
  const k: Kept = read.data?.settings.find((x) => x.harness === harness) ?? { harness, settings: null, model: null, shielding: [] };
  const signIn = status.data?.find((s) => s.harness === harness);
  const keyed = harness !== "opencode" && signIn?.kind === "key";
  const done = () => (setOpen(undefined), read.reload(), status.reload());
  const n = countOf(harness, k.settings);
  const any = k.settings !== null && (n > 0 || k.model !== null);
  return (
    <Rows title={w.adv.title} note={w.adv.lead} className="adv-box"
      end={read.data && (any || keyed) ? <button type="button" className="yc-link" onClick={() => setOpen("reset")}>{w.adv.reset}</button> : undefined}>
      {children}
      {read.error && <p className="wrong" role="alert">{read.error}</p>}
      {read.data && <>
        <SRow name={w.adv.address} sub={k.model ? [k.model, keyed && w.adv.withKey].filter(Boolean).join(" · ") : harness === "opencode" ? w.adv.providerOwn : w.adv.vendorOwn(vendorOf(harness, undefined))}
          end={<button type="button" className="yc-button yc-button--small" aria-label={`${w.adv.change}: ${w.adv.address}, ${HARNESS_NAMES[harness]}`} onClick={() => setOpen("address")}>{w.adv.change}</button>} />
        <SRow name={w.adv.settings} sub={n ? w.adv.count(n) : w.adv.none}
          end={<button type="button" className="yc-button yc-button--small" aria-label={`${w.adv.edit}: ${w.adv.settings}, ${HARNESS_NAMES[harness]}`} onClick={() => setOpen("settings")}>{w.adv.edit}</button>} />
        {k.shielding.length > 0 && <SRow name={w.adv.lessShielded} className="adv-less" sub={k.shielding.join(", ")} />}
      </>}
      {open === "address" && <AddressDialog w={w} harness={harness} kept={k} signIn={signIn} onClose={() => setOpen(undefined)} onDone={done} />}
      {open === "settings" && <SettingsDialog w={w} harness={harness} kept={k} onClose={() => setOpen(undefined)} onDone={done} />}
      {open === "reset" && <ResetDialog w={w} harness={harness} keyed={keyed} onClose={() => setOpen(undefined)} onDone={done} />}
    </Rows>
  );
}

export function useLessShielded(): (h: Harness) => boolean {
  const kept = useRead((c) => c.assistant<{ settings: Kept[] }>("settings.get"), [], ["assistant", "home"]).data?.settings;
  return (h) => (kept?.find((k) => k.harness === h)?.shielding.length ?? 0) > 0;
}

function AddressDialog({ w, harness, kept, signIn, onClose, onDone }: {
  w: AssistantWords; harness: Takes; kept: Kept; signIn?: HarnessSignInStatus; onClose: () => void; onDone: () => void;
}) {
  const { client } = useLive();
  const id = useId();
  const keyed = harness !== "opencode" && signIn?.kind === "key";
  const keyOf = KEY_SIGN_IN[harness];
  const [address, setAddress] = useState(kept.model ?? "");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const name = HARNESS_NAMES[harness];
  const save = async () => {
    const given = address.trim();
    const typed = key.trim();
    setKey("");
    setProblem(undefined);
    setBusy(true);
    try {
      await client.assistant("settings.take", { harness, settings: withAddress(harness, kept.settings, given || null) });
      try {
        if (given && typed && keyOf) await client.assistant("sign-in.take", { harness, signIn: keyOf(typed) });
        if (!given && keyed) await client.assistant("sign-in.remove", { harness });
      } catch (error) {
        await client.assistant("settings.take", { harness, settings: kept.settings ?? {} }).catch(() => {});
        throw error;
      }
      onDone();
    } catch (error) {
      setProblem(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.adv.addressTitle(name)} closeLabel={w.close} onClose={onClose} className="yc-trusted adv-dialog"
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.adv.cancel}</button>
        <button type="submit" form={`${id}-form`} className="yc-button yc-button--primary" disabled={busy}>{busy ? w.adv.saving : w.adv.save}</button>
      </>}>
      <form id={`${id}-form`} className="adv-form" autoComplete="off" onSubmit={(e) => (e.preventDefault(), void save())}>
        <div className="yc-field">
          <label className="yc-field-label" htmlFor={`${id}-address`}>{w.adv.addressField}</label>
          <input id={`${id}-address`} className="yc-input" type="url" inputMode="url" placeholder="https://" spellCheck={false} value={address} disabled={busy}
            aria-invalid={problem ? true : undefined}
            aria-describedby={`${id}-address-hint`} onChange={(e) => (setAddress(e.target.value), setProblem(undefined))} data-autofocus />
          <p className="yc-fine" id={`${id}-address-hint`}>{w.adv.addressHint}</p>
        </div>
        {!keyOf ? <p className="yc-fine">{w.adv.noKey}</p> : address.trim() ? (
          <div className="yc-field">
            <label className="yc-field-label" htmlFor={`${id}-key`}>{w.adv.keyField}</label>
            <input id={`${id}-key`} className="yc-input" type="password" autoComplete="off" spellCheck={false} value={key} disabled={busy}
              aria-describedby={`${id}-key-hint`} onChange={(e) => setKey(e.target.value)} />
            <p className="yc-fine" id={`${id}-key-hint`}>{keyed ? w.adv.keyKeep : w.adv.keyOptional}</p>
            {!keyed && <p className="yc-fine">{w.adv.keyReplaces}</p>}
          </div>
        ) : keyed && <p className="yc-fine">{w.adv.emptied}</p>}
        {problem !== undefined && <Refused error={problem} />}
      </form>
    </Dialog>
  );
}

function SettingsDialog({ w, harness, kept, onClose, onDone }: { w: AssistantWords; harness: Takes; kept: Kept; onClose: () => void; onDone: () => void }) {
  const { client } = useLive();
  const id = useId();
  const [text, setText] = useState(() => JSON.stringify(withAddress(harness, kept.settings, null), null, 2));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const save = async () => {
    let given: unknown;
    try {
      given = JSON.parse(text.trim() || "{}");
    } catch {
      given = undefined;
    }
    if (!object(given)) return setProblem(new Error(w.adv.notJson));
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("settings.take", { harness, settings: withAddress(harness, given, kept.model) });
      onDone();
    } catch (error) {
      setProblem(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.adv.settingsTitle(HARNESS_NAMES[harness])} closeLabel={w.close} onClose={onClose} className="adv-dialog"
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.adv.cancel}</button>
        <button type="submit" form={`${id}-form`} className="yc-button yc-button--primary" disabled={busy}>{busy ? w.adv.saving : w.adv.save}</button>
      </>}>
      <form id={`${id}-form`} className="adv-form" onSubmit={(e) => (e.preventDefault(), void save())}>
        <div className="yc-field">
          <label className="yc-field-label" htmlFor={`${id}-json`}>{w.adv.settingsField}</label>
          <textarea id={`${id}-json`} className="yc-input adv-json" rows={10} spellCheck={false} autoCapitalize="off" autoCorrect="off" value={text} disabled={busy}
            aria-describedby={`${id}-hint`} aria-invalid={problem !== undefined ? true : undefined} onChange={(e) => (setText(e.target.value), setProblem(undefined))} data-autofocus />
          <p className="yc-fine" id={`${id}-hint`}>{harness === "codex" ? w.adv.codexHint : harness === "opencode" ? w.adv.opencodeHint : w.adv.claudeHint}</p>
        </div>
        {problem !== undefined && <Refused error={problem} />}
      </form>
    </Dialog>
  );
}

function ResetDialog({ w, harness, keyed, onClose, onDone }: { w: AssistantWords; harness: Takes; keyed: boolean; onClose: () => void; onDone: () => void }) {
  const { client } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const reset = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("settings.take", { harness, settings: {} });
      if (keyed) await client.assistant("sign-in.remove", { harness });
      onDone();
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.adv.resetTitle(HARNESS_NAMES[harness])} closeLabel={w.close} onClose={onClose} className="yc-trusted adv-dialog"
      actions={<>
        <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.adv.keep}</button>
        <button type="button" className="yc-button yc-button--danger" disabled={busy} onClick={() => void reset()}>{w.adv.reset}</button>
      </>}>
      <p>{w.adv.resetBody}</p>
      {keyed && <p>{w.adv.resetKey}</p>}
      {problem && <p className="yc-field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
