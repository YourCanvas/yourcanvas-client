import type { Coded } from "@yourcanvas/protocol/codes";

export const isCoded = (value: unknown): value is Coded => typeof value === "object" && value !== null && typeof (value as { code?: unknown }).code === "string";

export class FrontDoorError extends Error {
  readonly status: number;
  readonly kind?: string;
  readonly coded?: Coded;
  constructor(message: string, status: number, kind?: string, coded?: Coded) {
    super(message);
    this.name = "FrontDoorError";
    this.status = status;
    this.kind = kind;
    this.coded = coded;
  }
  get retryAfter(): number | undefined {
    const after = (this.coded as { retryAfter?: unknown } | undefined)?.retryAfter;
    return typeof after === "number" ? after : undefined;
  }
}

export const notFound = (error: unknown): boolean => error instanceof FrontDoorError && error.kind === "not found";

export const unreachable = (error: unknown): boolean => error instanceof FrontDoorError && error.status === 0;


export class ConversionStopped extends Error {
  readonly coded: Coded;
  constructor(coded: Coded) {
    super(coded.code);
    this.name = "ConversionStopped";
    this.coded = coded;
  }
}

export class ConversionLost extends Error {
  constructor() {
    super("The connection to the front door ended on the way; the home goes on with it.");
    this.name = "ConversionLost";
  }
}

export async function answer<T = any>(res: Response): Promise<T> {
  const text = await res.text().catch(() => "");
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const coded = typeof data?.code === "string" ? (data as Coded) : undefined;
    const said = typeof data?.error === "string" ? data.error : coded ? coded.code : `The front door answered ${res.status}.`;
    throw new FrontDoorError(said, res.status, data?.kind, coded);
  }
  return data as T;
}

const NOT_LET_IN: ReadonlyArray<Coded["code"]> = ["device revoked", "device not paired", "device not on key list"];

export const notLetIn401 = (error: unknown): error is FrontDoorError =>
  error instanceof FrontDoorError && error.status === 401 && error.coded !== undefined && NOT_LET_IN.includes(error.coded.code);

export const notLetIn = (error: unknown): error is FrontDoorError =>
  notLetIn401(error) || (error instanceof FrontDoorError && error.status === 403 && error.coded === undefined);

export const protocolDiffers = (error: unknown): error is FrontDoorError => error instanceof FrontDoorError && error.coded?.code === "protocol differs";
export const appOlder = (error: unknown): boolean => {
  if (!protocolDiffers(error)) return false;
  const { sent, reads } = error.coded as { sent?: unknown; reads?: unknown };
  return !(typeof sent === "number" && typeof reads === "number" && sent > reads);
};
export const homeOlder = (error: unknown): error is FrontDoorError => error instanceof FrontDoorError && error.coded?.code === "home older";
export const LOCKED = 423;
export const isLocked = (error: unknown): error is FrontDoorError => error instanceof FrontDoorError && error.status === LOCKED;
