import type { Device } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { useLanguage } from "../intro/language.ts";
import { addDeviceWords } from "./words.ts";

export function Forget({ device, own, onKeep, onForget }: { device: Device; own: boolean; onKeep: () => void; onForget: () => void }) {
  const [lang] = useLanguage();
  const dw = addDeviceWords(lang);
  return (
    <Dialog title={dw.forgetTitle(device.name)} closeLabel={dw.close} className="yc-trusted enc" onClose={onKeep} actions={<>
      <button type="button" className="yc-button" data-autofocus onClick={onKeep}>{dw.keep}</button>
      <button type="button" className="yc-button yc-button--danger" onClick={onForget}>{dw.forget}</button>
    </>}>
      <p>{own ? dw.forgetOwnText : dw.forgetText}</p>
    </Dialog>
  );
}
