import { useId, useState } from "react";
import type { Account } from "@yourcanvas/protocol/contracts/connection-engine";
import { Dialog } from "../components/Dialog.tsx";
import { useLive } from "../live.tsx";
import { message } from "../words.ts";
import type { SourcesWords } from "./words.ts";

export function PasswordDialog({ w, how, site, account, onClose, onDone }: {
  w: SourcesWords; how: "save" | "replace"; site: string; account: Account; onClose: () => void; onDone: () => void;
}) {
  const { client } = useLive();
  const id = useId();
  const [username, setUsername] = useState(account.name);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const ready = username.trim() !== "" && password !== "";
  const send = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!ready || busy) return;
    const given = password;
    setPassword("");
    setBusy(true);
    setProblem(undefined);
    try {
      await client.saveLogin(how, { account: account.id, username: username.trim(), password: given });
      onDone();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  };
  return (
    <Dialog title={how === "save" ? w.saveTitle(site) : w.replaceTitle(site)} closeLabel={w.close} onClose={onClose} className="yc-trusted src-pw-dialog"
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
        <button type="submit" form={`${id}-form`} className="yc-button yc-button--primary" disabled={busy || !ready}>{busy ? w.saving : how === "save" ? w.save : w.replace}</button>
      </>}>
      <form id={`${id}-form`} className="src-pw-form" onSubmit={(e) => void send(e)} autoComplete="off">
        <p>{w.saveText(site)}</p>
        <div className="yc-field">
          <label className="yc-field-label" htmlFor={`${id}-user`}>{w.username}</label>
          <input id={`${id}-user`} className="yc-input" autoComplete="off" spellCheck={false} maxLength={1000} value={username}
            onChange={(e) => setUsername(e.target.value)} disabled={busy} />
        </div>
        <div className="yc-field">
          <label className="yc-field-label" htmlFor={`${id}-password`}>{w.password}</label>
          <input id={`${id}-password`} className="yc-input" type="password" autoComplete="off" spellCheck={false} maxLength={1000} value={password}
            onChange={(e) => setPassword(e.target.value)} disabled={busy} aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${id}-said` : undefined} data-autofocus />
        </div>
        {problem && <p className="yc-field-error" id={`${id}-said`} role="alert">{problem}</p>}
      </form>
    </Dialog>
  );
}

export function RemoveDialog({ w, site, account, onClose, onDone }: { w: SourcesWords; site: string; account: Account; onClose: () => void; onDone: () => void }) {
  const { client } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.removeLogin(account.id);
      onDone();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.removeTitle} closeLabel={w.close} onClose={onClose} className="yc-trusted src-pw-dialog"
      actions={<>
        <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.keep}</button>
        <button type="button" className="yc-button yc-button--danger" disabled={busy} onClick={() => void remove()}>{busy ? w.removing : w.remove}</button>
      </>}>
      <p>{w.removeText(site)}</p>
      {problem && <p className="yc-field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
