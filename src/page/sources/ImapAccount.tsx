import { useEffect, useMemo, useRef, useState } from "react";
import type { Account, MailPreset, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import { FrontDoorError } from "../../lib/errors.ts";
import { Dialog } from "../components/Dialog.tsx";
import type { Lang } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { inApp, onAppLink } from "../mcp/app-link.ts";
import { message } from "../words.ts";
import { ownMailSignIn, stateOf } from "./mail-sign-in.ts";

const WORDS = {
  en: {
    provider: "Mail provider",
    other: "Other server",
    email: "Email address",
    emailPlaceholder: "you@example.com",
    password: "Password",
    appPassword: "App password",
    appPasswordHelp: (name: string) => `${name} requires an app password for IMAP.`,
    howToGet: "How to get one",
    serverDetails: "Server settings",
    imapHost: "IMAP server",
    imapPort: "IMAP port",
    smtpHost: "SMTP server",
    smtpPort: "SMTP port",
    username: "Login username",
    usernameHelp: "Leave empty when your server uses your email address.",
    archiveFolder: "Archive folder",
    archiveHelp: "Optional. Only needed if your server has no advertised Archive folder.",
    connect: "Connect",
    connecting: "Checking and connecting…",
    cancel: "Cancel",
    fillEmail: "Enter your email address.",
    fillServers: "Enter both the IMAP and SMTP server names.",
    fillPassword: "Enter your password.",
    saveNote: "Your password stays on your home and is never shown again, not even to your assistant.",
    changeTitle: (name: string) => `Password for ${name}`,
    changeLead: (host: string) => `Enter a working password or app password for ${host}. Your home checks it and keeps it sealed.`,
    save: "Save and check",
    saving: "Checking…",
    close: "Close",
    signInWith: (name: string) => `Sign in with ${name}`,
    oauthNote: (name: string) => `${name} signs you in on its own page. Your home keeps the sign-in sealed and never sees your password.`,
    opened: (name: string) => `We opened the sign-in page of ${name} in your browser. Sign in there and allow Your Canvas.`,
    openAgain: "Open it again",
    appComesBack: "When you are done, Your Canvas takes over by itself.",
    pasteSteps: "Then copy the code the page shows, and paste it here.",
    pasteCode: "Code from the sign-in page",
    finish: "Finish",
    finishing: "Checking your mailbox…",
    ownClient: "Client ID of your own app",
    ownClientHelp: "Optional. Only if you registered your own app with this provider.",
    signInAgain: (name: string) => `Sign in to ${name} again`,
  },
  nl: {
    provider: "E-mailaanbieder",
    other: "Andere server",
    email: "E-mailadres",
    emailPlaceholder: "jij@voorbeeld.nl",
    password: "Wachtwoord",
    appPassword: "App-wachtwoord",
    appPasswordHelp: (name: string) => `${name} vraagt een app-wachtwoord voor IMAP.`,
    howToGet: "Zo maak je er een",
    serverDetails: "Serverinstellingen",
    imapHost: "IMAP-server",
    imapPort: "IMAP-poort",
    smtpHost: "SMTP-server",
    smtpPort: "SMTP-poort",
    username: "Gebruikersnaam",
    usernameHelp: "Laat leeg als je server je e-mailadres gebruikt.",
    archiveFolder: "Archiefmap",
    archiveHelp: "Optioneel. Alleen nodig als je server geen Archiefmap opgeeft.",
    connect: "Verbinden",
    connecting: "Controleren en verbinden…",
    cancel: "Annuleren",
    fillEmail: "Vul je e-mailadres in.",
    fillServers: "Vul zowel de IMAP- als de SMTP-server in.",
    fillPassword: "Vul je wachtwoord in.",
    saveNote: "Je wachtwoord blijft op je thuis en wordt nooit meer getoond, ook niet aan je assistent.",
    changeTitle: (name: string) => `Wachtwoord voor ${name}`,
    changeLead: (host: string) => `Vul een werkend wachtwoord of app-wachtwoord in voor ${host}. Je thuis controleert het en bewaart het versleuteld.`,
    save: "Bewaren en testen",
    saving: "Controleren…",
    close: "Sluiten",
    signInWith: (name: string) => `Inloggen met ${name}`,
    oauthNote: (name: string) => `${name} laat je inloggen op een eigen pagina. Je thuis bewaart het inloggen versleuteld en ziet je wachtwoord nooit.`,
    opened: (name: string) => `De inlogpagina van ${name} staat open in je browser. Log daar in en sta Your Canvas toe.`,
    openAgain: "Opnieuw openen",
    appComesBack: "Als je klaar bent, neemt Your Canvas het vanzelf over.",
    pasteSteps: "Kopieer daarna de code die de pagina toont en plak hem hier.",
    pasteCode: "Code van de inlogpagina",
    finish: "Afronden",
    finishing: "Je mailbox controleren…",
    ownClient: "Client-id van je eigen app",
    ownClientHelp: "Optioneel. Alleen als je zelf een app registreerde bij deze aanbieder.",
    signInAgain: (name: string) => `Opnieuw inloggen bij ${name}`,
  },
} as const;

function matchPreset(presets: MailPreset[], email: string): MailPreset | undefined {
  const at = email.trim().toLowerCase().lastIndexOf("@");
  if (at < 1) return undefined;
  const domain = email.trim().toLowerCase().slice(at + 1);
  return presets.find((p) => p.domains.some((d) => d.toLowerCase() === domain));
}

type OAuthPreset = MailPreset & { auth: Extract<MailPreset["auth"], { kind: "oauth" }> };
const oauthOf = (p: MailPreset | undefined): OAuthPreset | undefined => (p?.auth.kind === "oauth" ? (p as OAuthPreset) : undefined);

function MailOAuthSignIn({ account, preset, clientId, lang, onDone, onProblem }: {
  account: Account;
  preset: OAuthPreset;
  clientId?: string;
  lang: Lang;
  onDone: (account: Account) => void;
  onProblem?: (problem: string | undefined) => void;
}) {
  const { client, refresh } = useLive();
  const w = WORDS[lang];
  const app = inApp();
  const [start, setStart] = useState<{ authorize: string }>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const said = useRef(onProblem);
  said.current = onProblem;
  useEffect(() => said.current?.(problem), [problem]);
  const s = account.settings as Record<string, unknown>;

  const live = useRef(true);
  useEffect(() => () => void (live.current = false), []);
  const finish = async (text: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.mailOAuthFinish(text);
      const verified = await client.verifyAccount(account.id);
      if (!live.current) return;
      refresh();
      onDone(verified);
    } catch (error) {
      if (live.current) setProblem(message(error, lang));
    } finally {
      if (live.current) setBusy(false);
    }
  };
  const finishNow = useRef(finish);
  finishNow.current = finish;

  useEffect(() => {
    let gone = false;
    client.mailOAuthStart({
      account: account.id, address: account.name,
      imapHost: String(s.imapHost ?? preset.imap.host), imapPort: 993, smtpHost: String(s.smtpHost ?? preset.smtp.host), smtpPort: Number(s.smtpPort ?? preset.smtp.port),
      authorize: preset.auth.authorize, token: preset.auth.token, scopes: preset.auth.scopes, clientId: clientId || preset.auth.clientId || "",
      ...(app ? { app } : {}),
    }).then((started) => {
      if (gone) return;
      ownMailSignIn(started.authorize);
      setStart(started);
      window.open(started.authorize, "_blank", "noopener,noreferrer");
    }, (error) => gone || setProblem(message(error, lang)));
    return () => void (gone = true);
  }, [client, account.id]);

  useEffect(() => {
    if (!start) return;
    const mineState = stateOf(start.authorize);
    return onAppLink("oauth", ({ link }) => {
      if (stateOf(link) === mineState) void finishNow.current(link);
    });
  }, [start]);

  return (
    <>
      {start && (
        <form className="form" onSubmit={(e) => (e.preventDefault(), void finish(code.trim()))}>
          <p>{w.opened(preset.name)} <a className="yc-link" href={start.authorize} target="_blank" rel="noopener noreferrer">{w.openAgain}</a></p>
          {app && <p className="yc-fine">{w.appComesBack}</p>}
          <p>{w.pasteSteps}</p>
          <div className="mcp-paste">
            <label className="yc-field"><span className="yc-field-label">{w.pasteCode}</span>
              <input className="yc-input yc-input--code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} data-autofocus required disabled={busy} /></label>
            <button className="yc-button yc-button--primary" disabled={busy || !code.trim()}>{busy ? w.finishing : w.finish}</button>
          </div>
        </form>
      )}
      {!start && !problem && <p className="yc-fine" role="status">…</p>}
      {!onProblem && problem && <p className="wrong" role="alert">{problem}</p>}
    </>
  );
}

export function ImapAddAccount({ pkg, lang, onCancel, onAdded }: {
  pkg: Package;
  lang: Lang;
  onCancel?: () => void;
  onAdded?: (account: Account) => void;
}) {
  const { client, refresh } = useLive();
  const w = WORDS[lang];
  const presets = pkg.presets ?? [];
  const [presetId, setPresetId] = useState<string>("");
  const [manual, setManual] = useState(false);
  const [email, setEmail] = useState("");
  const [imapHost, setImapHost] = useState("");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState<465 | 587>(465);
  const [username, setUsername] = useState("");
  const [archiveFolder, setArchiveFolder] = useState("");
  const [password, setPassword] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(presets.length === 0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [ownClient, setOwnClient] = useState("");
  const [signingIn, setSigningIn] = useState<Account>();
  const unfinished = useRef<string | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (unfinished.current) void client.engine("DELETE", `/accounts/${encodeURIComponent(unfinished.current)}`).catch(() => {});
    };
  }, [client]);

  const selectedPreset = useMemo(() => presets.find((p) => p.id === presetId), [presets, presetId]);
  const oauth = oauthOf(selectedPreset);

  const applyPreset = (id: string) => {
    setPresetId(id);
    setManual(true);
    setProblem(undefined);
    const found = presets.find((p) => p.id === id);
    if (found) {
      setImapHost(found.imap.host);
      setSmtpHost(found.smtp.host);
      setSmtpPort(found.smtp.port === 587 ? 587 : 465);
    } else {
      setImapHost("");
      setSmtpHost("");
      setSmtpPort(465);
      setShowAdvanced(true);
    }
  };

  const onEmailChange = (value: string) => {
    setEmail(value);
    setProblem(undefined);
    if (!manual && presets.length > 0) {
      const matched = matchPreset(presets, value);
      if (matched) {
        setPresetId(matched.id);
        setImapHost(matched.imap.host);
        setSmtpHost(matched.smtp.host);
        setSmtpPort(matched.smtp.port === 587 ? 587 : 465);
      } else if (value.includes("@")) {
        setPresetId("other");
        setImapHost("");
        setSmtpHost("");
        setSmtpPort(465);
        setShowAdvanced(true);
      } else {
        setPresetId("");
        setImapHost("");
        setSmtpHost("");
      }
    }
  };

  const submit = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedImap = imapHost.trim().toLowerCase();
    const trimmedSmtp = smtpHost.trim().toLowerCase();
    const loginUser = username.trim() || trimmedEmail;
    if (!trimmedEmail || !trimmedEmail.includes("@")) return setProblem(w.fillEmail);
    if (!trimmedImap || !trimmedSmtp) {
      setShowAdvanced(true);
      return setProblem(w.fillServers);
    }
    if (!oauth && !password) return setProblem(w.fillPassword);

    setBusy(true);
    setProblem(undefined);
    let created: Account | undefined;
    if (oauth) {
      try {
        const made = await client.engine<Account>("POST", "/accounts", {
          source: pkg.id,
          name: trimmedEmail,
          settings: {
            imapHost: trimmedImap, imapPort: 993, smtpHost: trimmedSmtp, smtpPort, preset: oauth.id,
            ...(archiveFolder.trim() ? { archiveFolder: archiveFolder.trim() } : {}),
          },
        });
        unfinished.current = made.id;
        if (!mounted.current) {
          unfinished.current = undefined;
          void client.engine("DELETE", `/accounts/${encodeURIComponent(made.id)}`).catch(() => {});
          return;
        }
        setSigningIn(made);
      } catch (error) {
        setProblem(message(error, lang));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      await client.mailCheck({
        address: trimmedEmail,
        imapHost: trimmedImap,
        imapPort: 993,
        smtpHost: trimmedSmtp,
        smtpPort,
        username: loginUser,
        password,
      });

      const settings: Record<string, unknown> = {
        imapHost: trimmedImap,
        imapPort: 993,
        smtpHost: trimmedSmtp,
        smtpPort,
        ...(username.trim() ? { username: username.trim() } : {}),
        ...(archiveFolder.trim() ? { archiveFolder: archiveFolder.trim() } : {}),
        ...(selectedPreset ? { preset: selectedPreset.id } : {}),
      };

      created = await client.engine<Account>("POST", "/accounts", {
        source: pkg.id,
        name: trimmedEmail,
        settings,
      });

      try {
        await client.mailSave({
          account: created.id,
          address: trimmedEmail,
          imapHost: trimmedImap,
          imapPort: 993,
          smtpHost: trimmedSmtp,
          smtpPort,
          username: loginUser,
          password,
        });
      } catch (saveError) {
        await client.engine("DELETE", `/accounts/${encodeURIComponent(created.id)}`).catch(() => {});
        throw saveError;
      }

      const verified = await client.verifyAccount(created.id);
      setPassword("");
      refresh();
      onAdded?.(verified);
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(false);
    }
  };

  const leaveSignIn = () => {
    const made = unfinished.current;
    unfinished.current = undefined;
    setSigningIn(undefined);
    setProblem(undefined);
    if (made) void client.engine("DELETE", `/accounts/${encodeURIComponent(made)}`).catch(() => {});
  };

  if (signingIn && oauth) {
    return (
      <div className="form sheet-form">
        <MailOAuthSignIn account={signingIn} preset={oauth} clientId={ownClient.trim() || undefined} lang={lang} onProblem={setProblem}
          onDone={(verified) => (unfinished.current = undefined, setSigningIn(undefined), onAdded?.(verified))} />
        {problem && <p className="wrong" role="alert">{problem}</p>}
        <div className="yc-actions">
          <button type="button" className="yc-button" onClick={leaveSignIn}>{w.cancel}</button>
        </div>
      </div>
    );
  }

  return (
    <form className="form sheet-form" onSubmit={(e) => void submit(e)}>
      {presets.length > 0 && (
        <div className="yc-field">
          <span className="yc-field-label">{w.provider}</span>
          <div className="yc-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap", gap: "6px" }}>
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`yc-button yc-button--small${presetId === p.id ? " yc-button--primary" : ""}`}
                disabled={busy}
                onClick={() => applyPreset(p.id)}
              >
                {p.name}
              </button>
            ))}
            <button
              type="button"
              className={`yc-button yc-button--small${presetId === "other" ? " yc-button--primary" : ""}`}
              disabled={busy}
              onClick={() => applyPreset("other")}
            >
              {w.other}
            </button>
          </div>
        </div>
      )}

      <label className="yc-field">
        <span className="yc-field-label">{w.email}</span>
        <input
          className="yc-input"
          type="email"
          value={email}
          placeholder={w.emailPlaceholder}
          autoComplete="email"
          disabled={busy}
          data-autofocus
          onChange={(e) => onEmailChange(e.target.value)}
        />
      </label>

      {selectedPreset?.auth.kind === "password" && selectedPreset.auth.appPassword && (
        <p className="yc-fine">
          {w.appPasswordHelp(selectedPreset.name)}{" "}
          {selectedPreset.auth.help && (
            <a className="yc-link" href={selectedPreset.auth.help} target="_blank" rel="noopener noreferrer">
              {w.howToGet}
            </a>
          )}
        </p>
      )}

      {oauth ? (
        <p className="yc-fine">{w.oauthNote(oauth.name)}</p>
      ) : (
        <label className="yc-field">
          <span className="yc-field-label">{selectedPreset?.auth.kind === "password" && selectedPreset.auth.appPassword ? w.appPassword : w.password}</span>
          <input
            className="yc-input"
            type="password"
            value={password}
            autoComplete="current-password"
            disabled={busy}
            onChange={(e) => (setPassword(e.target.value), setProblem(undefined))}
          />
          <span className="yc-field-help">{w.saveNote}</span>
        </label>
      )}

      <details open={showAdvanced || presetId === "other"} onToggle={(e) => setShowAdvanced((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="yc-link" style={{ cursor: "pointer", marginBottom: "8px" }}>{w.serverDetails}</summary>
        <label className="yc-field">
          <span className="yc-field-label">{w.imapHost}</span>
          <input className="yc-input" value={imapHost} disabled={busy} autoComplete="off" spellCheck={false}
            onChange={(e) => (setImapHost(e.target.value), setManual(true), setProblem(undefined))} />
        </label>
        <label className="yc-field">
          <span className="yc-field-label">{w.smtpHost}</span>
          <input className="yc-input" value={smtpHost} disabled={busy} autoComplete="off" spellCheck={false}
            onChange={(e) => (setSmtpHost(e.target.value), setManual(true), setProblem(undefined))} />
        </label>
        <label className="yc-field">
          <span className="yc-field-label">{w.smtpPort}</span>
          <select className="yc-select" value={smtpPort} disabled={busy}
            onChange={(e) => (setSmtpPort(Number(e.target.value) === 587 ? 587 : 465), setManual(true))}>
            <option value={465}>465 (TLS)</option>
            <option value={587}>587 (STARTTLS)</option>
          </select>
        </label>
        {!oauth && (
          <label className="yc-field">
            <span className="yc-field-label">{w.username}</span>
            <input className="yc-input" value={username} disabled={busy} autoComplete="username" spellCheck={false}
              onChange={(e) => setUsername(e.target.value)} />
            <span className="yc-field-help">{w.usernameHelp}</span>
          </label>
        )}
        {oauth && (
          <label className="yc-field">
            <span className="yc-field-label">{w.ownClient}</span>
            <input className="yc-input" value={ownClient} disabled={busy} autoComplete="off" spellCheck={false} placeholder={oauth.auth.clientId}
              onChange={(e) => setOwnClient(e.target.value)} />
            <span className="yc-field-help">{w.ownClientHelp}</span>
          </label>
        )}
        <label className="yc-field">
          <span className="yc-field-label">{w.archiveFolder}</span>
          <input className="yc-input" value={archiveFolder} disabled={busy} autoComplete="off" spellCheck={false}
            onChange={(e) => setArchiveFolder(e.target.value)} />
          <span className="yc-field-help">{w.archiveHelp}</span>
        </label>
      </details>

      {problem && <p className="wrong" role="alert">{problem}</p>}

      <div className="yc-actions">
        {onCancel && <button type="button" className="yc-button" disabled={busy} onClick={onCancel}>{w.cancel}</button>}
        <button className="yc-button yc-button--primary" disabled={busy}>{busy ? w.connecting : oauth ? w.signInWith(oauth.name) : w.connect}</button>
      </div>
    </form>
  );
}

export function ImapPasswordDialog({ account, pkg, lang, onClose, onDone }: {
  account: Account;
  pkg?: Package;
  lang: Lang;
  onClose: () => void;
  onDone?: (account: Account) => void;
}) {
  const { client, refresh } = useLive();
  const w = WORDS[lang];
  const s = account.settings as Record<string, unknown>;
  const imapHost = String(s.imapHost ?? "").trim().toLowerCase();
  const imapPort = Number(s.imapPort ?? 993);
  const smtpHost = String(s.smtpHost ?? "").trim().toLowerCase();
  const smtpPort = Number(s.smtpPort ?? 465);
  const username = typeof s.username === "string" && s.username ? s.username : account.name;
  const preset = pkg?.presets?.find((p) => p.id === s.preset);
  const oauth = oauthOf(preset);
  const [kept, setKept] = useState<{ clientId?: string }>();
  useEffect(() => {
    if (!oauth) return;
    let gone = false;
    client.mailHost().then(
      (host) => gone || setKept({ clientId: host.accounts.find((a) => a.account === account.id)?.clientId }),
      () => gone || setKept({}),
    );
    return () => void (gone = true);
  }, [client, account.id, !!oauth]);

  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const save = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!password) return setProblem(w.fillPassword);
    setBusy(true);
    setProblem(undefined);
    try {
      await client.mailCheck({ address: account.name, imapHost, imapPort, smtpHost, smtpPort, username, password });
      try {
        await client.mailReplace({ account: account.id, address: account.name, imapHost, imapPort, smtpHost, smtpPort, username, password });
      } catch (err) {
        if (err instanceof FrontDoorError && err.coded?.code === "no mail saved") {
          await client.mailSave({ account: account.id, address: account.name, imapHost, imapPort, smtpHost, smtpPort, username, password });
        } else {
          throw err;
        }
      }
      const verified = await client.verifyAccount(account.id);
      setPassword("");
      refresh();
      onDone?.(verified);
      onClose();
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(false);
    }
  };

  if (oauth) {
    return (
      <Dialog title={w.signInAgain(account.name)} closeLabel={w.close} onClose={onClose} className="yc-trusted mcp-dialog mcp-sign-in">
        {kept ? <MailOAuthSignIn account={account} preset={oauth} clientId={kept.clientId} lang={lang} onDone={(verified) => (onDone?.(verified), onClose())} />
          : <p className="yc-fine" role="status">…</p>}
      </Dialog>
    );
  }

  return (
    <Dialog
      title={w.changeTitle(account.name)}
      closeLabel={w.close}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="yc-button" disabled={busy} onClick={onClose}>{w.cancel}</button>
          <button type="button" className="yc-button yc-button--primary" disabled={busy} onClick={(e) => void save(e)}>
            {busy ? w.saving : w.save}
          </button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void save(e)}>
        <p className="yc-fine">{w.changeLead(imapHost)}</p>
        {preset?.auth.kind === "password" && preset.auth.appPassword && (
          <p className="yc-fine">
            {w.appPasswordHelp(preset.name)}{" "}
            {preset.auth.help && (
              <a className="yc-link" href={preset.auth.help} target="_blank" rel="noopener noreferrer">
                {w.howToGet}
              </a>
            )}
          </p>
        )}
        <label className="yc-field">
          <span className="yc-field-label">{preset?.auth.kind === "password" && preset.auth.appPassword ? w.appPassword : w.password}</span>
          <input
            className="yc-input"
            type="password"
            value={password}
            autoComplete="current-password"
            disabled={busy}
            data-autofocus
            onChange={(e) => (setPassword(e.target.value), setProblem(undefined))}
          />
        </label>
        {problem && <p className="wrong" role="alert">{problem}</p>}
      </form>
    </Dialog>
  );
}
