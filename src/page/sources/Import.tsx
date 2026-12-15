import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Reach, SharedSource } from "@yourcanvas/protocol/contracts/connection-engine";
import { FrontDoorError } from "../../lib/errors.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { Chip } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { sourceLink } from "./List.tsx";
import type { SourcesWords } from "./words.ts";

export function NotReviewed({ w }: { w: SourcesWords }) {
  return <Chip plain>{w.imported.notReviewed}</Chip>;
}

export const reachWords = (w: SourcesWords, r: Reach) =>
  r.setting !== undefined ? w.imported.yourAddress(r.setting) : r.origin?.replace(/^https:\/\//, "") ?? "";

export function Reaches({ w, reaches }: { w: SourcesWords; reaches: Reach[] }) {
  return <ul className="src-reach">{reaches.map((r) => <li key={JSON.stringify(r)}>{reachWords(w, r)}</li>)}</ul>;
}

export function ImportShared({ w, lang }: { w: SourcesWords; lang: Lang }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="src-import-row">
      <button type="button" className="yc-button" onClick={() => setOpen(true)}><Mark svg={UI_ICON.plus} />{w.imported.button}</button>
      {open && <ImportDialog w={w} lang={lang} onClose={() => setOpen(false)} />}
    </div>
  );
}

interface Problem { text: string; detail?: string }

const problemOf = (error: unknown, lang: Lang): Problem => {
  const coded = error instanceof FrontDoorError ? (error.coded as { code?: string; detail?: unknown } | undefined) : undefined;
  return { text: message(error, lang), ...(coded?.code === "shared source refused" && typeof coded.detail === "string" ? { detail: coded.detail } : {}) };
};

export interface GivenSource {
  file: string;
  why: string;
}

export function ImportDialog({ w, lang, onClose, given, onImported }: {
  w: SourcesWords; lang: Lang; onClose: () => void; given?: GivenSource; onImported?: (source: SharedSource) => Promise<void> | void;
}) {
  const { client, refresh } = useLive();
  const announce = useAnnounce();
  const ids = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [found, setFound] = useState<{ source: SharedSource; file: string }>();
  useEffect(() => {
    if (given) void look({ file: given.file });
  }, []);
  const look = async (body: { file: string } | { address: string }) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const source = await client.engine<SharedSource>("POST", `/packages/shared?language=${encodeURIComponent(lang)}`, body);
      setFound({ source, file: "file" in body ? body.file : source.file ?? "" });
    } catch (error) {
      setProblem(problemOf(error, lang));
    } finally {
      setBusy(false);
    }
  };
  const pick = async (files: FileList | null) => {
    const file = files?.[0];
    if (picker.current) picker.current.value = "";
    if (file) await look({ file: await file.text() });
  };
  const byAddress = (e: FormEvent) => {
    e.preventDefault();
    if (address.trim()) void look({ address: address.trim() });
  };
  const take = async () => {
    if (!found) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await client.engine("POST", `/packages/import?language=${encodeURIComponent(lang)}`, { file: found.file });
      announce(w.imported.done(found.source.name));
      refresh();
      if (onImported) await onImported(found.source);
      else location.hash = sourceLink(found.source.id);
      onClose();
    } catch (error) {
      setProblem(problemOf(error, lang));
      setBusy(false);
    }
  };
  const said = problem && (
    <div className="wrong" role="alert">
      <p>{problem.text}</p>
      {problem.detail && <p className="yc-fine">{w.imported.detail}<br /><span lang="en">{problem.detail}</span></p>}
    </div>
  );

  if (found) {
    const s = found.source;
    const reads = s.operations.filter((o) => o.effect === "read");
    const acts = s.operations.filter((o) => o.effect === "action");
    const unknownSite = s.signsInAt !== undefined && s.signsInLike === undefined;
    return (
      <Dialog title={w.imported.ask(s.name)} closeLabel={w.close} onClose={onClose} className="mcp-dialog src-import" actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
        <button type="button" className="yc-button yc-button--primary" data-autofocus disabled={busy || s.have === "same"} onClick={() => void take()}>
          {busy ? w.imported.importing : s.have === "other" ? w.imported.replace : w.imported.import}
        </button>
      </>}>
        <p className="src-marks">{given && <Chip plain>{w.imported.byAssistant}</Chip>}<NotReviewed w={w} /></p>
        {given && (
          <section className="src-said" aria-labelledby={`${ids}-said`}>
            <h3 id={`${ids}-said`}>{w.imported.assistantSays}</h3>
            <p>{given.why}</p>
          </section>
        )}
        <div className="mcp-callout">
          <Mark svg={unknownSite ? UI_ICON.warn : UI_ICON.info} />
          <span>
            <b>{given ? w.imported.writtenWarning : w.imported.warning}</b>
            {unknownSite && w.imported.unknownSite}
          </span>
        </div>
        {s.signsInAt && <p>{w.imported.signsIn(reachWords(w, s.signsInAt))}{s.signsInLike && ` ${w.imported.signsInLike(s.signsInLike)}`}</p>}
        {s.have !== "no" && <p className="yc-fine">{s.have === "same" ? w.imported.haveSame : w.imported.haveOther}</p>}
        {s.widens && (
          <section className="src-widens" aria-labelledby={`${ids}-widens`}>
            <h3 id={`${ids}-widens`}><Mark svg={UI_ICON.warn} />{w.imported.widens}</h3>
            {s.widens.addresses && <><p>{w.imported.widensReach}</p><Reaches w={w} reaches={s.widens.addresses} /></>}
            {s.widens.requests && <p>{w.imported.widensRequests}</p>}
            {s.widens.actions && <><p>{w.imported.widensActions}</p><ul>{s.widens.actions.map((a) => <li key={a.id}>{a.title}</li>)}</ul></>}
          </section>
        )}
        <section aria-labelledby={`${ids}-reach`}>
          <h3 id={`${ids}-reach`}>{w.imported.canReach}</h3>
          <Reaches w={w} reaches={s.addresses} />
        </section>
        {reads.length > 0 && (
          <section aria-labelledby={`${ids}-reads`}>
            <h3 id={`${ids}-reads`}>{w.canRead}</h3>
            <ul>{reads.map((o) => <li key={o.id}>{o.title}{o.sends && <span className="yc-fine"> {o.sends}</span>}</li>)}</ul>
            {s.requestsChange && <p className="yc-fine">{w.imported.requestsChange}</p>}
          </section>
        )}
        {acts.length > 0 && (
          <section aria-labelledby={`${ids}-acts`}>
            <h3 id={`${ids}-acts`}>{w.canDo}</h3>
            <h4>{w.imported.mayReach}</h4>
            <ul>{acts.map((o) => <li key={o.id}>{o.title}</li>)}</ul>
            <p className="yc-fine">{w.imported.eachAsks}</p>
          </section>
        )}
        {said}
      </Dialog>
    );
  }

  if (given) {
    return (
      <Dialog title={w.imported.title} closeLabel={w.close} onClose={onClose} className="mcp-dialog src-import">
        {problem ? said : <p aria-live="polite">{w.imported.looking}</p>}
      </Dialog>
    );
  }

  return (
    <Dialog title={w.imported.title} closeLabel={w.close} onClose={onClose} className="mcp-dialog src-import">
      <p>{w.imported.lead}</p>
      <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => void pick(e.target.files)} />
      <button type="button" className="yc-button yc-button--primary" data-autofocus disabled={busy} onClick={() => picker.current?.click()}>{w.imported.chooseFile}</button>
      <form className="mcp-form" onSubmit={byAddress}>
        <label className="yc-field"><span className="yc-field-label">{w.imported.orAddress}</span>
          <input className="yc-input" type="url" inputMode="url" placeholder="https://" autoComplete="off" spellCheck={false}
            value={address} readOnly={busy} onChange={(e) => (setAddress(e.target.value), setProblem(undefined))} /></label>
        <div className="yc-actions">
          <button type="submit" className="yc-button" disabled={busy || !address.trim()}>{busy ? w.imported.looking : w.imported.look}</button>
        </div>
      </form>
      {said}
    </Dialog>
  );
}

export function FreeConfirm({ w, title, description, reaches, onYes, onClose }: {
  w: SourcesWords; title: string; description: string; reaches: Reach[]; onYes: () => void; onClose: () => void;
}) {
  return (
    <Dialog title={w.imported.freeTitle(title)} closeLabel={w.close} onClose={onClose} className="mcp-dialog src-import" actions={<>
      <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.imported.freeNo}</button>
      <button type="button" className="yc-button yc-button--primary" onClick={onYes}>{w.imported.freeYes}</button>
    </>}>
      <p><NotReviewed w={w} /></p>
      <p>{w.imported.freeText}</p>
      <blockquote className="src-maker" lang="en">{description}</blockquote>
      <section>
        <h3>{w.imported.canReach}</h3>
        <Reaches w={w} reaches={reaches} />
      </section>
    </Dialog>
  );
}
