import { useId, useState } from "react";
import { Dialog } from "../components/Dialog.tsx";
import { Rows, SRow } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { message } from "../words.ts";

const en = {
  row: "Remove Your Canvas from this Mac",
  sub: "Stops Your Canvas here and removes what it set up.",
  remove: "Remove",
  title: "Remove Your Canvas from this Mac?",
  text: "This stops Your Canvas on this Mac and removes what it set up here. Your data stays unless you tick the box below.",
  data: "Also remove my data",
  dataText: "Your site sessions, canvases, tasks and conversations. You can't get them back.",
  keep: "Keep it",
  removing: "Removing…",
  close: "Close",
};
const nl: typeof en = {
  row: "Verwijder Your Canvas van deze Mac",
  sub: "Stopt Your Canvas hier en verwijdert wat het klaarzette.",
  remove: "Verwijderen",
  title: "Wil je Your Canvas van deze Mac verwijderen?",
  text: "Dit stopt Your Canvas op deze Mac en verwijdert wat het hier klaarzette. Je gegevens blijven, tenzij je het vakje hieronder aanvinkt.",
  data: "Verwijder ook mijn gegevens",
  dataText: "Je sessies op sites, je canvassen, taken en gesprekken. Je kunt ze niet terughalen.",
  keep: "Houden",
  removing: "Bezig met verwijderen…",
  close: "Sluiten",
};

export function RemoveThisMac({ lang, remove }: { lang: Lang; remove: (data: boolean) => Promise<void> }) {
  const w = lang === "nl" ? nl : en;
  const [asking, setAsking] = useState(false);
  const [data, setData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const id = useId();
  const go = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await remove(data);
      location.replace("#/welcome");
      location.reload();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  };
  const close = () => void (busy || (setAsking(false), setData(false), setProblem(undefined)));
  return (
    <>
      <Rows className="devices-remove">
        <SRow name={w.row} sub={w.sub}
          end={<button type="button" className="yc-button yc-button--small" onClick={() => setAsking(true)}>{w.remove}</button>} />
      </Rows>
      {asking && (
        <Dialog title={w.title} closeLabel={w.close} className="yc-trusted enc" onClose={close} actions={<>
          <button type="button" className="yc-button" data-autofocus onClick={close} disabled={busy}>{w.keep}</button>
          <button type="button" className="yc-button yc-button--danger" onClick={() => void go()} disabled={busy}>{busy ? w.removing : w.remove}</button>
        </>}>
          <p>{w.text}</p>
          <div className="enc-check">
            <input id={id} type="checkbox" checked={data} onChange={(e) => setData(e.target.checked)} disabled={busy} aria-describedby={`${id}-text`} />
            <label htmlFor={id}>{w.data}</label>
            <span id={`${id}-text`}>{w.dataText}</span>
          </div>
          {problem && <p className="wrong" role="alert">{problem}</p>}
        </Dialog>
      )}
    </>
  );
}
