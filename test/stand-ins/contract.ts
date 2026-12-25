import { appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv, type ValidateFunction } from "ajv";

const require = createRequire(import.meta.url);
const OPENAPI = require("@yourcanvas/protocol/contracts/openapi.json");
const INTERFACE = require("@yourcanvas/protocol/contracts/interface.json");
const CODES = require("@yourcanvas/protocol/contracts/codes.json");

const ajv = new Ajv({ strict: false, validateFormats: false, allErrors: true });
ajv.addSchema({ ...CODES, $id: "codes.json" });
ajv.addSchema({ ...CODES, $id: new URL("codes.json", INTERFACE.$id).href });
ajv.addSchema(require("@yourcanvas/protocol/contracts/task.schema.json"));
ajv.addSchema(require("@yourcanvas/protocol/contracts/widget.schema.json"));
ajv.addSchema(OPENAPI, "openapi");
ajv.addSchema(INTERFACE);
type Lazy = () => ValidateFunction;
const every: Lazy[] = [];
const once = (compile: Lazy): Lazy => {
  let made: ValidateFunction | undefined;
  const lazy = () => (made ??= compile());
  every.push(lazy);
  return lazy;
};
export const compileEvery = (): number => every.map((compile) => compile()).length;
const ofOpenapi = (schema: object) => once(() => ajv.compile(JSON.parse(JSON.stringify(schema).replaceAll('"#/components/', '"openapi#/components/'))));
const ofInterface = (...pointer: string[]) => once(() => ajv.compile({ $ref: `${INTERFACE.$id}#/${pointer.map(encodeURIComponent).join("/")}` }));
const why = (check: ValidateFunction, data: unknown) => (check(data) ? undefined : ajv.errorsText(check.errors));
const shown = (data: unknown) => String(JSON.stringify(data)).slice(0, 200);

export class Drift {
  readonly found: string[] = [];
  private readonly file?: string;
  constructor(file?: string) {
    this.file = file;
    everyDrift.add(this);
  }
  note(what: string | undefined): void {
    if (!what) return;
    this.found.push(what);
    if (this.file) appendFileSync(this.file, `${what}\n`);
  }
}
const everyDrift = new Set<Drift>();
process.on("exit", () => {
  const left = [...everyDrift].flatMap((d) => d.found);
  if (!left.length) return;
  console.error(`A stand-in answered what the real one could not:\n${left.join("\n")}`);
  process.exitCode = 1;
});

type Answer = Lazy | undefined | "not JSON";

const ROUTES = Object.entries(OPENAPI.paths as Record<string, Record<string, any>>).flatMap(([template, ops]) =>
  Object.entries(ops).map(([method, op]) => ({
    key: `${method.toUpperCase()} ${template}`,
    method: method.toUpperCase(),
    re: new RegExp(`^${template.replace(/\{\w+\+\}/g, ".+").replace(/\{\w+\}/g, "[^/]+")}$`),
    answers: Object.fromEntries(Object.entries(op.responses as Record<string, any>).map(([status, response]) => {
      if (response.$ref) response = OPENAPI.components.responses[response.$ref.split("/").at(-1)];
      const json = response.content?.["application/json"];
      return [status, json?.schema ? ofOpenapi(json.schema) : json || !response.content ? undefined : "not JSON"];
    })) as Record<string, Answer>,
    body: (op.requestBody?.content?.["application/json"]?.schema && ofOpenapi(op.requestBody.content["application/json"].schema)) as Lazy | undefined,
  })),
);
const ENGINE_EVENTS: Record<string, Lazy> = Object.fromEntries(
  Object.entries(OPENAPI["x-events"] as Record<string, { schema: object }>).map(([type, e]) => [type, ofOpenapi(e.schema)]),
);

const routeOf = (method: string, target: string) => {
  const pathname = new URL(target, "http://engine").pathname;
  return ROUTES.find((r) => r.method === method && r.re.test(pathname));
};

export function engineBodyRefusal(method: string, target: string, body: Buffer): { error: string } | undefined {
  const check = routeOf(method, target)?.body?.();
  if (!check) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString("utf8"));
  } catch {
    return { error: "The request body is not valid JSON." };
  }
  return check(parsed) ? undefined : { error: `The request body does not match its schema: ${ajv.errorsText(check.errors)}.` };
}

export function engineAnswerDrift(method: string, target: string, status: number, data: unknown, json = true): string | undefined {
  const route = routeOf(method, target);
  if (!route) return status === 404 ? undefined : `${method} ${new URL(target, "http://engine").pathname} is not in the connection engine's contract`;
  const named = String(status) in route.answers ? String(status) : /^2/.test(String(status)) ? undefined : "default" in route.answers ? "default" : undefined;
  if (named === undefined) return `${route.key} answered ${status}, which its contract does not describe`;
  const check = route.answers[named];
  if (!json) return check === "not JSON" ? undefined : `${route.key} answered ${status} with something other than JSON`;
  const wrong = check === "not JSON" ? "its contract gives this answer another type than JSON" : check && why(check(), data);
  return wrong && `${route.key} answered ${status} ${shown(data)}: ${wrong}`;
}

export function engineEventDrift(type: string, data: unknown): string | undefined {
  const wrong = ENGINE_EVENTS[type] ? why(ENGINE_EVENTS[type](), data) : "no such event type";
  return wrong && `the connection engine's event ${type} ${shown(data)}: ${wrong}`;
}

const COMMANDS = INTERFACE.commands as Record<string, { input: object; output: object; "x-host"?: boolean }>;
export const DEVICE_COMMANDS: ReadonlySet<string> = new Set(Object.keys(COMMANDS).filter((name) => name !== "events" && COMMANDS[name]!["x-host"] !== true));
const INPUTS = Object.fromEntries(Object.keys(COMMANDS).map((name) => [name, ofInterface("commands", name, "input")]));
const OUTPUTS = Object.fromEntries(Object.keys(COMMANDS).map((name) => [name, ofInterface("commands", name, "output")]));
const ERROR = ofInterface("$defs", "error");
const EVENT = ofInterface("event");
const EVENT_DATA = Object.fromEntries(Object.keys(INTERFACE.events).map((type) => [type, ofInterface("events", type, "data")]));
const STATUS_OF: Record<string, number> = { "bad request": 400, invalid: 422, "not found": 404, refused: 409, unavailable: 503, internal: 500 };

export function commandRefusal(command: string, input: unknown): [number, unknown] | undefined {
  if (!DEVICE_COMMANDS.has(command)) return [404, { error: `There is no POST /assistant/${command}.` }];
  const check = INPUTS[command]!();
  if (check(input)) return undefined;
  const error = check.errors![0]!;
  return [400, { error: `The input of ${command} does not match its schema: ${error.instancePath || "the input"} ${error.message}.`, kind: "bad request" }];
}

export function commandAnswerDrift(command: string, status: number, body: unknown): string | undefined {
  let wrong: string | undefined;
  if (status === 200) wrong = OUTPUTS[command] ? why(OUTPUTS[command](), body) : "no such command";
  else {
    const b = (body ?? {}) as { error?: unknown; kind?: string; code?: string };
    const plainExtra = b.code === undefined ? Object.keys(b).filter((k) => k !== "error" && k !== "kind") : [];
    const error = b.code !== undefined ? b : { kind: b.kind, message: b.error };
    wrong = (plainExtra.length ? `a refusal without a code has only error and kind, not ${plainExtra.join(", ")}` : undefined) ?? why(ERROR(), error)
      ?? (STATUS_OF[b.kind!] === status ? undefined : `a refusal of kind ${JSON.stringify(b.kind)} comes with ${STATUS_OF[b.kind!]}`);
  }
  return wrong && `the assistant engine answered ${command} with ${status} ${shown(body)}: ${wrong}`;
}

export function commandEventDrift(event: { type: string; data: unknown }): string | undefined {
  const wrong = why(EVENT(), event) ?? (EVENT_DATA[event.type] ? why(EVENT_DATA[event.type]!(), event.data) : "no such event type");
  return wrong && `the assistant engine's event ${shown(event)}: ${wrong}`;
}
