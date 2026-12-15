import type { Client } from "./client.ts";
import type { SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { NewAccount } from "./types.ts";

export type ViewChange =
  | { state: "connected"; width: number; height: number }
  | { state: "closed" }
  | { state: "opening" }
  | { problem: "nothing to paste" }
  | { problem: "paste failed"; error: unknown };

export interface OpenSignIn {
  signIn: SignIn;
  fill(field: "username" | "password"): Promise<SignIn>;
  done(): Promise<SignIn>;
  focus(): void;
  keyboard(): void;
  paste(text: string): Promise<void>;
  close(): void;
  cancel(): Promise<void>;
}

export type OpenView = (root: HTMLElement, options: {
  socket: string; paste?: (text: string) => Promise<unknown>; pasteWithin?: HTMLElement; onChange?: (change: ViewChange) => void;
}) => { focus(): void; keyboard(): void; paste(text: string): Promise<void>; close(): void };

const ownView = () => import("./view.js").then((m) => m.openView);

export async function openSignIn(
  client: Client,
  root: HTMLElement,
  to: string | NewAccount,
  { pasteWithin, onChange }: { pasteWithin?: HTMLElement; onChange: (change: ViewChange) => void },
): Promise<OpenSignIn> {
  const started = typeof to === "string"
    ? await client.engine<SignIn>("POST", `/accounts/${encodeURIComponent(to)}/sign-in`)
    : await client.engine<SignIn>("POST", "/sign-ins", to);
  const id = encodeURIComponent(started.id);
  try {
    const openView = await (client.view ?? ownView)();
    let view: ReturnType<OpenView>;
    let gone = false;
    // A phone stops an app's connections a few seconds after the person switches away (Android 15 does at 5 s), say to
    // copy a password. The sign-in itself goes on, so its view opens again, once, when the page is back in front.
    let away = false;
    const onVisibility = () => (away ||= document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const back = () => new Promise<void>((resolve) => {
      if (document.visibilityState === "visible") return resolve();
      const on = () => document.visibilityState === "visible" && (document.removeEventListener("visibilitychange", on), resolve());
      document.addEventListener("visibilitychange", on);
    });
    let revision = 0;
    let reopening = false;
    let pending = false;
    const reopen = () => {
      if (gone) return;
      if (reopening) {
        pending = true;
        return;
      }
      reopening = true;
      revision++;
      away = false;
      view.close();
      onChange({ state: "opening" });
      void back().then(() => {
        pending = false;
        return open();
      }).catch(() => {
        if (!gone && !pending) onChange({ state: "closed" });
      }).finally(() => {
        reopening = false;
        if (pending) reopen();
      });
    };
    const open = async () => {
      if (gone) return;
      const link = await client.engine<{ socket: string; expiresAt: string }>("POST", `/sign-ins/${id}/view`);
      if (gone) return;
      const route = await client.localRoutes?.status().catch(() => undefined);
      if (gone) return;
      const turn = ++revision;
      view = openView(root, {
        // Against the front door's address: on the phone the page's own origin is the app's, not the front door's.
        socket: client.sender.address(link.socket),
        paste: (text: string) => client.engine("POST", `/sign-ins/${id}/paste`, { text }),
        pasteWithin,
        onChange: (change) => {
          if (gone || turn !== revision) return;
          if ("state" in change && change.state === "connected") away = document.visibilityState === "hidden";
          if (!("state" in change && change.state === "closed")) return onChange(change);
          if (away || document.visibilityState !== "visible") return reopen();
          if (!route || !client.localRoutes) return onChange(change);
          void client.localRoutes.status().then(({ current, generation }) => {
            if (gone || turn !== revision) return;
            if (current !== route.current || generation !== route.generation) reopen();
            else onChange(change);
          }, () => !gone && turn === revision && onChange(change));
        },
      });
    };
    let unsubscribe: (() => void) | undefined;
    const leave = () => {
      unsubscribe?.();
      gone = true;
      document.removeEventListener("visibilitychange", onVisibility);
      view.close();
    };
    try {
      await open();
      unsubscribe = client.localRoutes?.onSwitch?.(reopen);
    } catch (error) {
      document.removeEventListener("visibilitychange", onVisibility);
      throw error;
    }
    return {
      signIn: started,
      fill: (field) => client.engine<SignIn>("POST", `/sign-ins/${id}/fill`, { field, account: typeof to === "string" ? to : "" }),
      done: () => client.engine<SignIn>("POST", `/sign-ins/${id}/done`),
      focus: () => view.focus(),
      keyboard: () => view.keyboard(),
      paste: (text) => view.paste(text),
      close: leave,
      cancel: async () => {
        leave();
        await client.engine("DELETE", `/sign-ins/${id}`);
      },
    };
  } catch (error) {
    await client.engine("DELETE", `/sign-ins/${id}`).catch(() => {});
    throw error;
  }
}
