export type HomePlace =
  | { here: true; mac: boolean; restart?: () => Promise<void>; logs?: () => Promise<void> }
  | { here: false; host?: string; mac: boolean; anew?: () => Promise<void>; logs?: () => Promise<void> };

let place: HomePlace = { here: false, mac: false };

export const homePlace = (): HomePlace => place;

const loopback = (host: string) => host === "localhost" || host === "::1" || host === "[::1]" || /^127\./.test(host);

const onMac = () => /Mac/.test(globalThis.navigator?.userAgent ?? "");

export function setHomePlace(address: string | undefined, { here = false, phone = false, restart, logs, anew }: { here?: boolean; phone?: boolean; restart?: () => Promise<void>; logs?: () => Promise<void>; anew?: () => Promise<void> } = {}): void {
  let host: string | undefined;
  try {
    host = address ? new URL(address).hostname : undefined;
  } catch {}
  place = here || (!phone && !anew && host !== undefined && loopback(host)) ? { here: true, mac: onMac(), restart, logs } : { here: false, host, mac: onMac(), anew, logs: anew && logs };
}
