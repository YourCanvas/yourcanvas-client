import { useEffect, useId, useRef, useState } from "react";
import type { Account, Action, Operation, Reach, ReadResult, ReadSwitch, Test, TestAll, TestAllRead } from "@yourcanvas/protocol/contracts/connection-engine";
import { useApprovalCard } from "./Approval.tsx";
import { AskedLines } from "./Elicitation.tsx";
import type { NewAccount } from "../../lib/types.ts";
import { type Lang, useLanguage } from "../intro/language.ts";
import { failedOn, lastReadOf, needsYou } from "../sources/catalogue.ts";
import { SignInWindow } from "../sign-in/SignInWindow.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { MadeBy, TEAM } from "../components/MadeBy.tsx";
import { Chip, OpenRow, RowSwitch, Rows, SRow, StatusCard } from "../components/Setting.tsx";
import { Segments } from "../assistant/Rows.tsx";
import { formOf, inputOf, jsonStart, problemOf, startValues, type Field } from "../input-form.ts";
import { Mark } from "../intro/placeholders.tsx";
import { Back, Page } from "../components/Page.tsx";
import { titleOf, useLive, useRead } from "../live.tsx";
import { ago, fromGallery, message, sendsOut } from "../words.ts";
import { mcpSessionOf, sessionOf, underWay, type SessionWords } from "../session.ts";
import { hostOf } from "../mcp/Servers.tsx";
import { reasonWords } from "../code-words.ts";
import { UI_ICON } from "../shell/icons.ts";
import { FreeConfirm, NotReviewed } from "../sources/Import.tsx";
import { accountLink, Missing, PasswordControl, SiteIcon, SourceList, sourceLink } from "../sources/List.tsx";
import { SOURCES_WORDS, type SourcesWords } from "../sources/words.ts";
import { ReadQuestionsRow } from "../sources/ReadQuestions.tsx";
import { AccountSignIn, ChangeVersion, ChooseVersion, doesLine, McpSignIn, useMcpRecord, useMcpRecords } from "../sources/Versions.tsx";
import { ImapAddAccount, ImapPasswordDialog } from "../sources/ImapAccount.tsx";
import { isHeld, other, type Version } from "../sources/versions.ts";

export const SignInLayer = SignInWindow;

export function AddAccount({ w, source, lead, submit, onStart, onCancel, onAdded }: {
  w: SourcesWords; source: string; lead?: string; submit: string; onStart: (to: NewAccount) => void; onCancel?: () => void;
  onAdded?: (a: Account) => void;
}) {
  const { packages: all, operations } = useLive();
  const [lang] = useLanguage();
  const pkg = all.find((p) => p.kind !== "open" && !p.withdrawn && p.id === source);
  const versions = pkg?.versions;
  const [version, setVersion] = useState<Version | undefined>();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const fields = Object.entries((pkg?.settings as { properties?: Record<string, { title?: string; description?: string }> })?.properties ?? {});
  const started = useRef(false);
  const browser = pkg?.kind === "signed-in" && (!versions || version === "browser");
  useEffect(() => {
    if (pkg && browser && fields.length === 0 && !started.current) {
      started.current = true;
      onStart({ source: pkg.id, settings: {} });
    }
  });
  if (pkg?.kind === "imap") {
    return <ImapAddAccount pkg={pkg} lang={lang} onCancel={onCancel} onAdded={onAdded} />;
  }
  if (pkg && versions && version === undefined) {
    return <ChooseVersion w={w} source={pkg.name} versions={versions} ops={operations.filter((o) => o.source === pkg.id)} onNext={setVersion} onCancel={() => onCancel?.()} />;
  }
  if (pkg && versions && version === "mcp") {
    return <McpSignIn w={w} lang={lang} pkg={pkg} versions={versions} onBack={() => setVersion(undefined)} onClose={() => onCancel?.()} onAdded={onAdded} />;
  }
  const add = (e: { preventDefault(): void }) => {
    e.preventDefault();
    const filled = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== ""));
    setSettings({});
    onStart({ source: pkg!.id, settings: filled });
  };
  if (!pkg || fields.length === 0) return null;
  return (
    <form className="form sheet-form" onSubmit={add}>
      {lead && <p className="yc-fine">{lead}</p>}
      {fields.map(([key, f], n) => (
        <label className="yc-field" key={key}><span className="yc-field-label">{f.title ?? key}</span>
          <input className="yc-input" value={settings[key] ?? ""} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })} autoComplete="off"
            data-autofocus={onCancel && n === 0 ? true : undefined} />
          {f.description && <span className="yc-field-help">{f.description}</span>}
        </label>
      ))}
      <div className="yc-actions">
        {onCancel && <button type="button" className="yc-button" onClick={onCancel}>{w.cancel}</button>}
        <button className="yc-button yc-button--primary">{submit}</button>
      </div>
    </form>
  );
}

export function SourceNotes({ w, lang, only, withdrawnOnly }: { w: SourcesWords; lang: Lang; only?: string; withdrawnOnly?: boolean }) {
  const live = useLive();
  const { packages } = live;
  const [testing, setTesting] = useState<{ op: Operation; account: Account }>();
  const withdrawn = packages.filter((p) => p.withdrawn && (only === undefined || p.id === only));
  const reads = withdrawnOnly ? [] : needsYou(live).reads.filter((r) => only === undefined || r.op.source === only);
  if (!withdrawn.length && !reads.length && !testing) return null;
  const site = (id: string) => packages.find((p) => p.id === id)?.name ?? id;
  return (
    <>
      {withdrawn.map((p) => (
        <div className="src-note wrong-note" key={p.id} role="note">
          <b>{w.withdrawn(p.name)}</b>
          <p><span lang={lang === "en" ? undefined : "en"}>{p.withdrawn}</span> {w.withdrawnText}</p>
        </div>
      ))}
      {reads.map(({ op: o, account }) => (
        <div className="src-note wrong-note" key={`${o.source}/${o.id}/${account.id}`} role="note">
          <b>{w.testFailedNote(site(o.source))}</b>
          <p>{w.testFailedText(o.title, account.name, reasonOf(o.test?.[account.id]?.reason, lang, null, "read"))}</p>
          <button type="button" className="yc-button yc-button--small" onClick={() => setTesting({ op: o, account })}>{w.testAgain}</button>
        </div>
      ))}
      {testing && <TestDialog w={w} lang={lang} account={testing.account} operation={testing.op} onClose={() => setTesting(undefined)} />}
    </>
  );
}

const reasonOf = (reason: string | undefined, lang: Lang, input: string | null = null, kind: "action" | "read" = "action") => (reason ? reasonWords(reason, lang, input, kind) : "");

export function Yours({ lang, choose, said }: { lang: Lang; choose?: number; said?: string }) {
  const { packages } = useLive();
  const w = SOURCES_WORDS[lang];
  return (
    <Page title={w.yoursTitle} lead={choose ? `${w.yoursLead} ${w.toChoose(choose)}` : w.yoursLead} lang={lang} className="src-yours"
      end={<a className="yc-button yc-button--primary src-add" href="#/sources/all"><Mark svg={UI_ICON.plus} />{w.addSource}</a>}>
      {said && <p className="src-said-big" role="status">{said}</p>}
      <SourceNotes w={w} lang={lang} withdrawnOnly />
      {packages.length === 0 ? <p className="yc-pg-quiet">{w.none}</p> : <RowsOf w={w} lang={lang} />}
    </Page>
  );
}

export function NeedsYou({ lang }: { lang: Lang }) {
  const live = useLive();
  const w = SOURCES_WORDS[lang];
  const mcp = useMcpRecords();
  const needs = needsYou({ ...live, mcp });
  const mine = new Set([...needs.accounts.map((a) => a.id), ...needs.reads.map((r) => r.account.id)]);
  return (
    <Page title={w.needs} lead={w.needsLead} lang={lang}>
      <SourceNotes w={w} lang={lang} withdrawnOnly />
      <RowsOf w={w} lang={lang} only={(a) => mine.has(a.id)} />
      {needs.count === 0 && <p className="yc-pg-quiet">{w.needsNone}</p>}
    </Page>
  );
}

function RowsOf({ w, lang, only }: { w: SourcesWords; lang: Lang; only?: (a: Account) => boolean }) {
  const [signingIn, setSigningIn] = useState<Account>();
  const [testing, setTesting] = useState<{ op: Operation; account: Account }>();
  const refocus = (id: string) => requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    (document.querySelector<HTMLElement>(`.src-group a.src-open[href="${accountLink(id)}"]`) ?? document.querySelector<HTMLElement>(".yc-pg-title"))?.focus();
  });
  return (
    <>
      <SourceList w={w} lang={lang} only={only} onSignIn={setSigningIn} onTest={(op, account) => setTesting({ op, account })} />
      {signingIn && <AccountSignIn account={signingIn} onClose={() => (setSigningIn(undefined), refocus(signingIn.id))} />}
      {testing && <TestDialog w={w} lang={lang} account={testing.account} operation={testing.op} onClose={() => (setTesting(undefined), refocus(testing.account.id))} />}
    </>
  );
}

function InputField({ w, field: f, value, first, disabled, onChange }: { w: SourcesWords; field: Field; value: string; first: boolean; disabled: boolean; onChange: (v: string) => void }) {
  const problem = value === "" ? undefined : problemOf(f, value);
  const help = [f.help, f.required ? undefined : w.optional].filter(Boolean).join(" ");
  const id = `input-${f.key}`;
  const common = {
    id, className: f.kind === "choice" ? "yc-select" : "yc-input", disabled, required: f.required, "aria-invalid": problem ? true : undefined,
    "aria-describedby": [help && `${id}-help`, problem && `${id}-problem`].filter(Boolean).join(" ") || undefined, "data-autofocus": first || undefined,
  };
  return (
    <div className="yc-field">
      <label className="yc-field-label" htmlFor={id}>{f.label}</label>
      {f.kind === "choice"
        ? <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">{f.required ? w.chooseOne : w.notSet}</option>
            {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        : f.kind === "integer"
          ? <input {...common} type="number" inputMode="numeric" step={1} min={f.minimum} max={f.maximum} value={value} onChange={(e) => onChange(e.target.value)} />
          : <input {...common} value={value} autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} />}
      {help && <span className="yc-field-help" id={`${id}-help`}>{help}</span>}
      {problem && <span className="yc-field-error" id={`${id}-problem`}>{problem}</span>}
    </div>
  );
}

function TestDialog({ w, lang, account: given, operation, onClose }: { w: SourcesWords; lang: Lang; account: Account; operation: Operation; onClose: () => void }) {
  const { client, accounts, packages, refresh, zone } = useLive();
  const choices = accounts.filter((a) => a.source === operation.source);
  const [chosen, setChosen] = useState(given.id);
  const account = choices.find((a) => a.id === chosen) ?? given;
  const [fields] = useState(() => formOf(operation.input));
  const [values, setValues] = useState(() => fields && startValues(fields));
  const form = fields && values ? { fields, values } : undefined;
  const [text, setText] = useState(() => (form ? "" : jsonStart(operation.input)));
  const ready = !form || form.fields.every((f) => !problemOf(f, form.values[f.key]!));
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ result: ReadResult; test: Test; account: string } | string>();
  const go = async () => {
    setBusy(true);
    setAnswer(undefined);
    try {
      const body = { account: account.id, operation: operation.id, input: form ? inputOf(form.fields, form.values) : JSON.parse(text || "{}"), timeZone: zone };
      setAnswer({ ...await client.engine<{ result: ReadResult; test: Test }>("POST", "/tryouts", body), account: account.name });
      refresh();
    } catch (error) {
      setAnswer(error instanceof SyntaxError ? w.notJson : message(error));
    } finally {
      setBusy(false);
    }
  };
  const english = lang === "en" ? undefined : "en";
  return (
    <Dialog title={w.testTitle(operation.title)} className="wide" closeLabel={w.close} onClose={onClose}
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{answer ? w.close : w.cancel}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={busy || !ready} onClick={go}>{busy ? w.testing : answer ? w.testAgain : w.test}</button>
      </>}>
      {choices.length > 1 && (
        <label className="yc-field"><span className="yc-field-label">{w.account}</span>
          <select className="yc-select" value={account.id} disabled={busy} onChange={(e) => (setChosen(e.target.value), setAnswer(undefined))}>
            {choices.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      )}
      <p className="yc-fine">{w.testLead(account.name)}</p>
      {form
        ? form.fields.map((f, i) => (
          <InputField key={f.key} w={w} field={f} value={form.values[f.key]!} first={i === 0} disabled={busy}
            onChange={(v) => (setValues({ ...form.values, [f.key]: v }), setAnswer(undefined))} />
        ))
        : <label className="yc-field"><span className="yc-field-label">{w.input}</span>
          <textarea className="yc-input text" rows={4} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} data-autofocus />
        </label>}
      {typeof answer === "string" && <p className="wrong" role="alert" lang={english}>{answer}</p>}
      {typeof answer === "object" && (answer.result.outcome === "verified"
        ? <><p role="status">{w.itWorked(answer.account)}</p>
          {answer.result.partial && <p className="yc-fine read-partial">{w.leftOut(packages.find((p) => p.id === operation.source)?.name ?? operation.source)}</p>}
          <pre className="log">{JSON.stringify(answer.result.output, null, 2)}</pre></>
        : <>
          <p className="wrong" role="alert">{w.itFailed} {reasonOf(answer.result.reason, lang, null, "read")}</p>
          {answer.result.detail && <p className="yc-fine read-detail" lang={english}>{answer.result.detail}</p>}
        </>)}
      {typeof answer === "object" && !!answer.result.unlisted?.length && <>
        <p className="yc-fine">{w.unlisted}</p>
        <ul className="yc-fine read-detail read-unlisted">{answer.result.unlisted.map((o) => <li key={o}>{o}</li>)}</ul>
      </>}
    </Dialog>
  );
}

const day = (t: string, lang: Lang) => new Date(t).toLocaleDateString(lang, { day: "numeric", month: "long" });

const markOf = (o: Pick<Operation, "language">, lang: Lang) => (o.language && o.language !== lang ? o.language : undefined);

const QUIET: ReadonlySet<string> = new Set(["skipped", "nothing-to-test-with", "needs-a-value"]);

function runOf(job: TestAll, op: Operation, account: string, stopping = false): TestAllRead | undefined {
  const read = job.reads.find((r) => r.operation === op.id);
  if (!read) return undefined;
  if (QUIET.has(read.state)) {
    const tested = op.test?.[account]?.at;
    return tested && job.startedAt && tested > job.startedAt ? undefined : read;
  }
  if (job.state !== "running") return undefined;
  if (read.state === "running") return read;
  return read.state === "waiting" && !job.stopping && !stopping ? read : undefined;
}

export const readLink = (account: string, op: string) => `${accountLink(account)}/read/${encodeURIComponent(op)}`;
export const actionLink = (account: string, op: string) => `${accountLink(account)}/action/${encodeURIComponent(op)}`;
export const paceLink = (account: string) => `${accountLink(account)}/pace`;

function readState(w: SourcesWords, lang: Lang, op: Operation, account: Account, run: TestAllRead | undefined, needs: (read: string) => string) {
  const test = op.test?.[account.id];
  const quiet = run && QUIET.has(run.state)
    ? run.state === "needs-a-value" ? w.needsAValue : (run.state === "skipped" ? w.skipped : w.nothingToTestWith)(needs(run.needs ?? ""))
    : undefined;
  const why = quiet || test?.outcome !== "failed" ? undefined : reasonOf(test.reason, lang, null, "read");
  const chip = run?.state === "waiting" ? <Chip>{w.waiting}</Chip>
    : run?.state === "running" ? <Chip tone="wait">{w.testingNow}</Chip>
    : test ? <Chip tone={test.outcome === "verified" ? "ok" : "bad"}>{test.outcome === "verified" ? w.verified : w.failed}</Chip>
    : <Chip>{w.notTested}</Chip>;
  return { test, quiet, why, chip };
}

function ReadRow({ w, lang, op, account, run, needs }: {
  w: SourcesWords; lang: Lang; op: Operation; account: Account; run?: TestAllRead; needs: (read: string) => string;
}) {
  const on = op.on?.includes(account.id) ?? false;
  const { quiet, why, chip } = readState(w, lang, op, account, run, needs);
  if (isHeld(op, account)) return <HeldRow w={w} lang={lang} op={op} account={account} />;
  return (
    <OpenRow className="src-read" dim={!on} href={readLink(account.id, op.id)} name={<span lang={markOf(op, lang)}>{op.title}</span>}
      sub={why ?? quiet ?? (!on ? w.off : undefined)} wrong={why !== undefined} end={!quiet && chip} />
  );
}

function ReadPage({ w, lang, op, account, name, run, needs, onTest }: {
  w: SourcesWords; lang: Lang; op: Operation; account: Account; name: string; run?: TestAllRead; needs: (read: string) => string; onTest: () => void;
}) {
  const { client, refresh } = useLive();
  const id = useId();
  const latest = useRef(op);
  latest.current = op;
  const [answered, setAnswered] = useState<{ op: Operation; on: boolean }>();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{ text: string; at?: string }>();
  const { test, quiet, why, chip } = readState(w, lang, op, account, run, needs);
  const on = answered?.op === op ? answered.on : op.on?.includes(account.id) ?? false;
  const flip = async (want: boolean) => {
    const tested = latest.current.test?.[account.id]?.at;
    setBusy(true);
    setRefused(undefined);
    try {
      const done = await client.engine<{ on: boolean }>("PUT", `/accounts/${encodeURIComponent(account.id)}/operations/${encodeURIComponent(op.id)}`, { on: want });
      setAnswered({ op: latest.current, on: done.on });
      refresh();
    } catch (error) {
      setRefused({ text: message(error), at: tested });
    } finally {
      setBusy(false);
    }
  };
  const refusal = refused && refused.at === test?.at ? refused.text : undefined;
  if (isHeld(op, account)) return <HeldPage w={w} lang={lang} op={op} account={account} name={name} />;
  return (
    <Page title={op.title} lang={markOf(op, lang)} className="src-op-page" crumb={<Back href={accountLink(account.id)} label={name} />} lead={op.description}
      end={!quiet && <span id={`${id}-chip`}>{chip}</span>}>
      <Rows label={op.title} className="src-op-rows" lang={lang}>
        <SRow name={w.use} nameId={`${id}-name`} sub={refusal ? <span role="alert">{refusal}</span> : w.useRead} wrong={refusal !== undefined}
          end={<RowSwitch labelledBy={`${id}-name`} describedBy={quiet ? undefined : `${id}-chip`} checked={on} disabled={busy} onChange={(v) => void flip(v)} />} />
        <SRow name={w.testRow} sub={why ?? quiet ?? (test?.outcome === "verified" ? w.tested(ago(test.at, Date.now(), lang)) : w.notTested)} wrong={why !== undefined}
          end={<button type="button" className="yc-button yc-button--small" onClick={onTest}>{w.test}</button>} />
      </Rows>
      <p className="s-note" lang={lang}>{w.readsOnlyLook}</p>
    </Page>
  );
}

function HeldPage({ w, lang, op, account, name }: { w: SourcesWords; lang: Lang; op: Operation; account: Account; name: string }) {
  const has = w.versions.name[other(account.version!)];
  return (
    <Page title={op.title} lang={markOf(op, lang)} className="src-op-page" crumb={<Back href={accountLink(account.id)} label={name} />} lead={op.description}>
      <Rows label={op.title} className="src-op-rows" lang={lang}>
        <SRow name={w.versions.only(has)} sub={w.versions.heldText(has)} dim />
      </Rows>
    </Page>
  );
}

const lastOf = (w: SourcesWords, op: Operation, account: Account) => {
  const last = op.last?.[account.id];
  return !last ? <Chip>{w.act.notRun}</Chip>
    : last.status === "done" ? <Chip tone="ok">{w.act.done}</Chip>
    : <Chip tone="bad">{last.status === "failed" ? w.act.failed : w.act.unsure}</Chip>;
};

function HeldRow({ w, lang, op, account }: { w: SourcesWords; lang: Lang; op: Operation; account: Account }) {
  const { packages } = useLive();
  const href = op.effect === "read" ? readLink(account.id, op.id) : actionLink(account.id, op.id);
  return (
    <OpenRow className="src-read tv-held" dim href={href} name={<span lang={markOf(op, lang)}>{op.title}</span>}
      sub={op.effect === "action" ? (sendsOut(op, fromGallery(packages, op.source)) ? w.reachesOthers : w.inYourAccount) : undefined}
      end={<span className="s-value src-mode tv-only">{w.versions.only(w.versions.name[other(account.version!)])}</span>} />
  );
}

function ActionRow({ w, lang, op, account }: { w: SourcesWords; lang: Lang; op: Operation; account: Account }) {
  const { packages } = useLive();
  const on = op.on?.includes(account.id) ?? false;
  const free = op.free?.includes(account.id) ?? false;
  if (isHeld(op, account)) return <HeldRow w={w} lang={lang} op={op} account={account} />;
  return (
    <OpenRow className="src-read" dim={!on} href={actionLink(account.id, op.id)} name={<span lang={markOf(op, lang)}>{op.title}</span>}
      sub={sendsOut(op, fromGallery(packages, op.source)) ? w.reachesOthers : w.inYourAccount}
      end={<span className={`s-value src-mode${on && free ? " free" : ""}`}>{!on ? w.off : free ? w.act.free : w.act.ask}</span>} />
  );
}

function ActionPage({ w, lang, op, account, name, imported, onTest }: {
  w: SourcesWords; lang: Lang; op: Operation; account: Account; name: string; imported?: Reach[]; onTest: () => void;
}) {
  const { client, packages, refresh } = useLive();
  const id = useId();
  const latest = useRef(op);
  latest.current = op;
  const [answered, setAnswered] = useState<{ op: Operation; on: boolean; mode: "ask" | "free" }>();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const [confirming, setConfirming] = useState(false);
  const listed = { on: op.on?.includes(account.id) ?? false, mode: op.free?.includes(account.id) ? "free" as const : "ask" as const };
  const now = answered?.op === op ? answered : listed;
  const path = `/accounts/${encodeURIComponent(account.id)}/operations/${encodeURIComponent(op.id)}`;
  const save = async (put: () => Promise<ReadSwitch>) => {
    setBusy(true);
    setRefused(undefined);
    try {
      const done = await put();
      setAnswered({ op: latest.current, on: done.on, mode: done.mode ?? "ask" });
      refresh();
    } catch (error) {
      setRefused(message(error, lang));
    } finally {
      setBusy(false);
    }
  };
  const last = op.last?.[account.id];
  const out = sendsOut(op, fromGallery(packages, op.source));
  const warns = out && now.on && now.mode === "free";
  const pick = (mode: string) => (mode === "free" && imported ? (setConfirming(true), false)
    : void save(() => (mode === "free" ? client.withoutAsking(account.id, op.id) : client.engine<ReadSwitch>("PUT", path, { mode: "ask" }))));
  if (isHeld(op, account)) return <HeldPage w={w} lang={lang} op={op} account={account} name={name} />;
  return (
    <Page title={op.title} lang={markOf(op, lang)} className="src-op-page" crumb={<Back href={accountLink(account.id)} label={name} />} lead={op.description}
      end={<span id={`${id}-chip`}>{lastOf(w, op, account)}</span>}>
      <Rows label={op.title} className="src-op-rows" lang={lang}>
        <SRow name={w.use} nameId={`${id}-name`} sub={refused ? <span role="alert">{refused}</span> : out ? `${w.reachesOthers}. ${w.useAct}` : w.useAct} wrong={refused !== undefined}
          end={<RowSwitch labelledBy={`${id}-name`} describedBy={`${id}-chip`} checked={now.on} disabled={busy} onChange={(v) => void save(() => client.engine<ReadSwitch>("PUT", path, { on: v }))} />} />
        {now.on && (
          <SRow name={w.act.before} nameId={`${id}-mode`} subId={`${id}-warn`} sub={warns ? w.act.sendsOut : undefined}
            end={<Segments name={`${id}-mode`} labelledBy={`${id}-mode`} value={now.mode} disabled={busy} problem={refused}
              options={[{ value: "ask", label: w.act.ask }, { value: "free", label: w.act.free }]} onPick={pick} />} />
        )}
        <SRow name={w.testRow} sub={last ? w.ran(ago(last.at, Date.now(), lang)) : w.act.notRun}
          end={<button type="button" className="yc-button yc-button--small" onClick={onTest}>{w.test}</button>} />
      </Rows>
      {confirming && imported && <FreeConfirm w={w} title={op.title} description={op.description} reaches={imported} onClose={() => setConfirming(false)}
        onYes={() => (setConfirming(false), void save(() => client.withoutAsking(account.id, op.id)))} />}
    </Page>
  );
}

function ActionTestDialog({ w, lang, account, operation, onClose }: { w: SourcesWords; lang: Lang; account: Account; operation: Operation; onClose: () => void }) {
  const { client } = useLive();
  const [fields] = useState(() => formOf(operation.input));
  const [values, setValues] = useState(() => fields && startValues(fields));
  const form = fields && values ? { fields, values } : undefined;
  const [text, setText] = useState(() => (form ? "" : jsonStart(operation.input)));
  const ready = !form || form.fields.every((f) => !problemOf(f, form.values[f.key]!));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState<string>();
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => void (closed.current = true);
  }, []);
  const close = () => ((closed.current = true), onClose());
  const next = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const input = form ? inputOf(form.fields, form.values) : JSON.parse(text || "{}");
      const made = await client.engine<Action>("POST", "/actions", { account: account.id, operation: operation.id, input });
      if (closed.current) return void client.deny(made.id).catch(() => {});
      setAsked(made.id);
    } catch (error) {
      setProblem(error instanceof SyntaxError ? w.notJson : message(error, lang));
    } finally {
      setBusy(false);
    }
  };
  if (asked) return <ActionTestApproval w={w} lang={lang} id={asked} onClose={onClose} />;
  return (
    <Dialog title={w.testTitle(operation.title)} className="wide" closeLabel={w.close} onClose={close}
      actions={<>
        <button type="button" className="yc-button" onClick={close}>{w.cancel}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={busy || !ready} onClick={() => void next()}>{busy ? w.act.asking : w.act.next}</button>
      </>}>
      <p className="src-test-warn" role="note"><b>{w.act.testLead(account.name)}</b></p>
      {form
        ? form.fields.map((f, i) => (
          <InputField key={f.key} w={w} field={f} value={form.values[f.key]!} first={i === 0} disabled={busy} onChange={(v) => setValues({ ...form.values, [f.key]: v })} />
        ))
        : <label className="yc-field"><span className="yc-field-label">{w.input}</span>
          <textarea className="yc-input text" rows={4} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} data-autofocus />
        </label>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}

function ActionTestApproval({ w, lang, id, onClose }: { w: SourcesWords; lang: Lang; id: string; onClose: () => void }) {
  const { client, actions, refresh } = useLive();
  const card = useApprovalCard(id, lang);
  const record = actions?.find((a) => a.id === id);
  const status = record?.status;
  const close = () => {
    if (!card.done && (status === undefined || status === "pending")) void client.deny(id).then(refresh, () => {});
    onClose();
  };
  const outcome = status === "done" ? <><p role="status">{w.act.worked}</p><AskedLines receipt={record?.receipt} lang={lang} /></>
    : status === "failed" ? <><p className="wrong" role="alert">{w.act.didNotWork} {reasonOf(record?.reason ?? undefined, lang, record?.reasonInput)}</p>
      {record?.detail && <p className="yc-fine read-detail" lang={lang === "en" ? undefined : "en"}>{record.detail}</p>}</>
    : status === "uncertain" ? <><p className="wrong" role="alert">{w.act.unsureText}</p>
      {record?.detail && <p className="yc-fine read-detail" lang={lang === "en" ? undefined : "en"}>{record.detail}</p>}</>
    : status === "denied" || status === "expired" ? <p role="status">{w.act.nothing}</p>
    : <p role="status">{w.act.doing}</p>;
  return (
    <Dialog title={card.title} className="yc-trusted approval" closeLabel={card.closeLabel} onClose={close}
      actions={card.done ? <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={close}>{card.closeLabel}</button> : card.actions}>
      {card.done ? outcome : card.body}
    </Dialog>
  );
}

function Status({ w, lang, account, open, ops, session, onSignIn, onTest }: {
  w: SourcesWords; lang: Lang; account: Account; open: boolean; ops: Operation[]; session: SessionWords;
  onSignIn: () => void; onTest: (o: Operation) => void;
}) {
  if (!open && session.signIn !== false) {
    return <StatusCard tone={session.wrong ? "bad" : "wait"} title={session.text}
      end={<button type="button" className="yc-button yc-button--primary" onClick={onSignIn}>{session.signIn === "Sign in" ? w.signInNext : w.signInAgain}</button>} />;
  }
  const failed = failedOn(ops, account.id);
  if (!failed.length) return <p className="s-note src-status">{session.text}</p>;
  const first = failed[0]!;
  const at = first.test![account.id]!.at;
  return <StatusCard tone="bad" title={failed.length === 1 ? w.oneFailed(ago(at, Date.now(), lang)) : w.someFailed(failed.length)}
    sub={failed.map((o) => w.testFailedText(o.title, account.name, reasonOf(o.test![account.id]!.reason, lang, null, "read"))).join(" ")}
    end={<button type="button" className="yc-button" onClick={() => onTest(first)}>{w.testAgain}</button>} />;
}

type Pacing = NonNullable<Account["pacing"]>;
type Pace = "minIntervalMs" | "actionsPerDay" | "minActionIntervalMs";

const PACES: Record<Pace, { of: (p: Pacing) => [number, boolean]; min: number; max: number; whole: boolean; factor: number }> = {
  minIntervalMs: { of: (p) => [p.minIntervalMs, p.own], min: 0.5, max: 10, whole: false, factor: 1000 },
  actionsPerDay: { of: (p) => [p.actionsPerDay, p.actionsPerDayOwn], min: 0, max: 100, whole: true, factor: 1 },
  minActionIntervalMs: { of: (p) => [p.minActionIntervalMs, p.minActionIntervalOwn], min: 0, max: 3600, whole: true, factor: 1000 },
};

function usePacing(lang: Lang, account: Account) {
  const { client, refresh } = useLive();
  const read = useRead((c) => c.engine<Account[]>("GET", `/accounts?language=${encodeURIComponent(lang)}`), [lang], ["home", "accounts"]);
  const readNow = useRef(read.data);
  readNow.current = read.data;
  const [saved, setSaved] = useState<{ pacing: Account["pacing"]; before?: Account[] }>();
  const pacing: Pacing = (saved && saved.before === read.data ? saved.pacing : read.data?.find((a) => a.id === account.id)?.pacing) ?? account.pacing!;
  const save = async (field: Pace, value: number | null) => {
    const answer = await client.engine<Account>("PUT", `/accounts/${encodeURIComponent(account.id)}/pacing`, { [field]: value });
    if (answer?.pacing) setSaved({ pacing: answer.pacing, before: readNow.current });
    read.reload();
    refresh();
  };
  return { pacing, save };
}

function PaceRow({ w, lang, account, field }: { w: SourcesWords; lang: Lang; account: Account; field: Pace }) {
  const id = useId();
  const { pacing, save } = usePacing(lang, account);
  const pace = PACES[field];
  const words = field === "minIntervalMs" ? w.pace : field === "actionsPerDay" ? w.actionsPerDay : w.actionWait;
  const [value, own] = pace.of(pacing);
  const shown = String(value / pace.factor);
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const reset = useRef<HTMLButtonElement>(null);
  const [problem, setProblem] = useState<string>();
  const run = async (to: number | null) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await save(field, to);
    } catch (error) {
      setProblem(w.pace.failed(message(error, lang)));
    } finally {
      setBusy(false);
      setDraft(undefined);
    }
  };
  const commit = () => {
    if (busy) return;
    const typed = draft?.trim();
    if (typed === undefined) return;
    const n = Number(typed.replace(",", "."));
    if (!typed || !Number.isFinite(n) || n < pace.min || n > pace.max || (pace.whole && !Number.isInteger(n))) return setProblem(words.range);
    const to = Math.round(n * pace.factor);
    if (to === value) return (setDraft(undefined), setProblem(undefined));
    void run(to);
  };
  return (
    <SRow name={words.row} nameId={`${id}-name`} subId={`${id}-sub`} sub={problem ?? words.sub} wrong={problem !== undefined}
      end={
        <span className="src-pace">
          {own && (
            <button ref={reset} type="button" className="yc-link" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => (setDraft(undefined), void run(null))}>
              {w.pace.useStandard}
            </button>
          )}
          <input className="yc-input" type="number" inputMode={pace.whole ? "numeric" : "decimal"} min={pace.min} max={pace.max} step={pace.whole ? 1 : 0.5}
            aria-labelledby={`${id}-name`} aria-describedby={`${id}-sub`} aria-invalid={problem === words.range || undefined} readOnly={busy}
            value={draft ?? shown} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => (!reset.current || e.relatedTarget !== reset.current) && commit()}
            onKeyDown={(e) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />
          <span className="src-pace-unit" aria-hidden="true">{words.unit}</span>
        </span>
      } />
  );
}

export function AccountPage({ w, lang, id, made, at }: { w: SourcesWords; lang: Lang; id: string; made?: boolean; at?: { view: "read" | "action" | "pace"; op?: string } }) {
  const { client, accounts, packages, operations, signIns, home } = useLive();
  const logins = useRead((c) => c.logins(), [], ["home", "accounts"]);
  const all = useRead((c) => c.engine<TestAll>("GET", `/accounts/${encodeURIComponent(id)}/test-all`), [id], ["test all"]);
  const [allBusy, setAllBusy] = useState(false);
  const [allProblem, setAllProblem] = useState<string>();
  const [signingIn, setSigningIn] = useState<Version | false>(false);
  const [changing, setChanging] = useState(false);
  const [testing, setTesting] = useState<Operation>();
  const record = useMcpRecord(id);
  const account = accounts.find((a) => a.id === id);
  if (!account) return accounts.length || packages.length ? <Missing back="#/sources" label={w.backYours} said={w.noSuchAccount} /> : <p className="quiet" role="status">…</p>;
  const pkg = packages.find((p) => p.id === account.source);
  const name = pkg?.name ?? account.source;
  const open = pkg?.kind === "open";
  const imap = pkg?.kind === "imap" || account.kind === "imap";
  const ops = operations.filter((o) => o.source === account.source);
  const versions = pkg?.versions;
  const version = versions ? account.version : undefined;
  const mcp = version === "mcp";
  const s = mcp ? mcpSessionOf(record, lastReadOf(ops, account.id), lang) : sessionOf(account, signIns[account.id], lang);
  const signedIn = { browser: account.session?.state === "signed-in", mcp: record?.signIn?.signedIn === true };
  const mcpSite = record?.signIn ? hostOf(record.signIn.issuer) : versions ? hostOf(versions.mcp.url) : "";
  const reads = ops.filter((o) => o.effect === "read");
  const acts = ops.filter((o) => o.effect === "action");
  const place = home?.thisMachine ? w.here.computer : w.here.home;
  const settings = Object.entries(account.settings);
  const saved = !open && !mcp && !imap && logins.data && !logins.error && pkg ? logins.data.some((l) => l.account === account.id) : undefined;
  const others = accounts.filter((a) => a.source === account.source).length;
  const job = all.data?.state === "none" ? undefined : all.data;
  const running = job?.state === "running";
  const stopping = running && (!!job?.stopping || allBusy);
  const needs = (r: string) => titleOf(operations, account.source, r);
  const tests = testing && (testing.effect === "action"
    ? <ActionTestDialog w={w} lang={lang} account={account} operation={testing} onClose={() => setTesting(undefined)} />
    : <TestDialog w={w} lang={lang} account={account} operation={testing} onClose={() => setTesting(undefined)} />);
  const shown = at?.op === undefined ? undefined : ops.find((o) => o.id === at.op && o.effect === (at.view === "read" ? "read" : "action"));
  if (at?.view === "read" && shown) return <>
    <ReadPage w={w} lang={lang} op={shown} account={account} name={name} run={job && runOf(job, shown, account.id, stopping)} needs={needs} onTest={() => setTesting(shown)} />
    {tests}
  </>;
  if (at?.view === "action" && shown) return <>
    <ActionPage w={w} lang={lang} op={shown} account={account} name={name} imported={pkg?.imported ? pkg.addresses ?? [] : undefined} onTest={() => setTesting(shown)} />
    {tests}
  </>;
  if (at?.view === "pace" && account.pacing && !open) return (
    <Page title={w.paceRow} className="src-op-page" crumb={<Back href={accountLink(account.id)} label={name} />}>
      <Rows label={w.paceRow}>
        <PaceRow w={w} lang={lang} account={account} field="minIntervalMs" />
        {acts.length > 0 && <PaceRow w={w} lang={lang} account={account} field="actionsPerDay" />}
        {acts.length > 0 && <PaceRow w={w} lang={lang} account={account} field="minActionIntervalMs" />}
      </Rows>
    </Page>
  );
  if (at !== undefined) return <Missing back={accountLink(account.id)} label={name} said={w.noSuch} />;
  const testAll = async () => {
    setAllBusy(true);
    setAllProblem(undefined);
    try {
      await client.engine(running ? "DELETE" : "POST", `/accounts/${encodeURIComponent(account.id)}/test-all`);
      await all.reload();
    } catch (error) {
      setAllProblem(message(error, lang));
    } finally {
      setAllBusy(false);
    }
  };
  const canTest = (open || (mcp ? signedIn.mcp : account.session?.state === "signed-in" && !underWay(account, signIns[account.id]))) && !pkg?.withdrawn;
  const allButton = all.data && reads.length > 0 && (
    <button type="button" className="yc-button yc-button--small" disabled={allBusy || stopping || (!running && !canTest)} onClick={() => void testAll()}>
      {stopping ? w.stopping : running ? w.stop : w.testAll}
    </button>
  );
  const chip = open ? undefined : s.wrong ? <Chip tone="bad">{w.notSignedInChip}</Chip>
    : s.signIn === false ? <Chip tone="ok">{w.signedInChip}</Chip>
    : <Chip>{w.notSignedInChip}</Chip>;
  const pace = account.pacing;
  const paceLine = pace && [w.paceLine.reads(w.pace.seconds(pace.minIntervalMs)), ...(acts.length ? [w.paceLine.day(pace.actionsPerDay), w.paceLine.actions(w.pace.seconds(pace.minActionIntervalMs))] : [])].join(" · ");
  return (
    <div className="src-page acct-page">
      <a className="back" href="#/sources"><Mark svg={UI_ICON.back} />{w.backYours}</a>
      <div className="dh">
        <SiteIcon source={account.source} name={name} />
        <div className="dt">
          <h1 className="src-title" id="src-view-title" tabIndex={-1}>{name}</h1>
          <p>{account.name !== name && <span>{account.name}.</span>}<span>{open ? w.readsOpen(place) : mcp ? w.versions.readsVia(name) : w.readsHere(place)}</span>{made && <MadeBy lang={lang} maker={TEAM} />}{pkg?.imported && <NotReviewed w={w} />}</p>
        </div>
        {chip && <span className="dh-state">{chip}</span>}
      </div>
      <SourceNotes w={w} lang={lang} only={account.source} withdrawnOnly />
      {!pkg?.withdrawn && <Status w={w} lang={lang} account={account} open={open} ops={ops} session={s} onSignIn={() => setSigningIn(version ?? "browser")} onTest={setTesting} />}
      {versions && version && (
        <Rows label={w.versions.version} className="tv-version-row">
          <SRow name={w.versions.name[version]} sub={doesLine(w, versions, ops, version)}
            end={<button type="button" className="yc-button yc-button--small" onClick={() => setChanging(true)}>{w.versions.change}</button>} />
        </Rows>
      )}
      <Rows title={w.canRead} note={w.readsOnlyLook} className="src-reads" end={allButton}>
        {reads.map((o) => <ReadRow key={o.id} w={w} lang={lang} op={o} account={account} run={job && runOf(job, o, account.id, stopping)} needs={needs} />)}
        {allProblem && <p className="wrong src-unread" role="alert">{allProblem}</p>}
      </Rows>
      <Rows title={w.canDo} note={acts.length ? w.canDoNote : undefined}>
        {acts.length
          ? acts.map((o) => <ActionRow key={o.id} w={w} lang={lang} op={o} account={account} />)
          : <SRow name={w.nothingYet} sub={w.onlyReadsShort} />}
      </Rows>
      {(!open || settings.length > 0) && (
        <Rows title={open ? w.settings : w.accountAndSignIn}>
          {!open && (s.signIn === false && !pkg?.withdrawn
            ? <SRow name={account.name}
              sub={mcp ? w.versions.signedInAt(mcpSite) : !signIns[account.id] && account.session?.state === "signed-in" ? w.signedInSince(day(account.session.since, lang)) : s.text}
              end={<button type="button" className="yc-button yc-button--small" onClick={() => setSigningIn(version ?? "browser")}>{w.signInAgain}</button>} />
            : <SRow name={account.name} />)}
          {!open && saved !== undefined && pkg && (
            <SRow name={w.passwordRow} sub={saved ? w.passwordKept : w.passwordNone}
              end={<PasswordControl w={w} pkg={pkg} account={account} saved={saved} onChanged={logins.reload} />} />
          )}
          {mcp && <ReadQuestionsRow lang={lang} account={account} />}
          {!open && paceLine && <OpenRow name={w.paceRow} sub={paceLine} href={paceLink(account.id)} />}
          {settings.length > 0 && <SRow name={w.settings} sub={settings.map(([k, v]) => `${k}: ${String(v)}`).join(", ")} />}
          {logins.error && !open && <p className="wrong src-unread" role="alert">{w.unread(logins.error)}</p>}
        </Rows>
      )}
      <Rows>
        <OpenRow name={w.allOf(name)} sub={open ? w.allOfOpen : w.allOfText(others)} href={sourceLink(account.source)} />
      </Rows>
      {signingIn === "browser" && (imap
        ? <ImapPasswordDialog account={account} pkg={pkg} lang={lang} onClose={() => setSigningIn(false)} />
        : <SignInLayer account={account} onClose={() => setSigningIn(false)} />)}
      {signingIn === "mcp" && pkg && versions && <McpSignIn w={w} lang={lang} pkg={pkg} versions={versions} account={account} onClose={() => setSigningIn(false)} />}
      {changing && versions && version && (
        <ChangeVersion w={w} lang={lang} account={{ ...account, version }} versions={versions} ops={ops} signedIn={signedIn} site={mcpSite}
          onClose={() => setChanging(false)} onChanged={(to) => (setChanging(false), !signedIn[to] && setSigningIn(to))} />
      )}
      {tests}
    </div>
  );
}
