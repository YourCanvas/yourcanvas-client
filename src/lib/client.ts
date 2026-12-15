import { displayApproval, displayStandingGrant, type ApprovalFields } from "@yourcanvas/protocol/approval";
import { utf8 } from "@yourcanvas/protocol/signing";
import { answer, ConversionLost, ConversionStopped, FrontDoorError, isCoded } from "./errors.ts";
import { type Sender, withinSender } from "./sender.ts";
import type { LocalRoutes } from "./direct.ts";
import type { OpenView } from "./sign-in.ts";
import { follow, type FollowOptions, type Handlers, readEvents } from "./streams.ts";
import type { Account, Action, McpProbe, McpServer, McpTool, ReadSwitch } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { ConnectView, Conversion, Device, DeviceList, GalleryAnswer, GalleryLikes, HarnessSignIn, HarnessSignInStatus, Lock, McpDiscovered, McpHost, McpHostRecord, McpOwnClient, McpSignInMore, McpSignInStarted, ReportReason, SavedLogin, SupervisorState, YourcanvasAccount } from "./types.ts";

export type ShownApproval =
  | { ok: false; action: Action; reason: string }
  | { ok: true; action: Action; fields: ApprovalFields; input: Record<string, unknown>; approve(): Promise<Action> };

export class Client {
  readonly sender: Sender;
  readonly view?: () => Promise<OpenView>;
  readonly localRoutes?: LocalRoutes;
  constructor(sender: Sender, { view, localRoutes }: { view?: () => Promise<OpenView>; localRoutes?: LocalRoutes } = {}) {
    this.localRoutes = localRoutes;
    this.sender = sender;
    this.view = view;
  }

  within(ms: number): Client {
    return new Client(withinSender(this.sender, ms), { view: this.view, localRoutes: this.localRoutes });
  }

  async engine<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    return this.call<T>(method, path, body);
  }

  async assistant<T = any>(command: string, input?: unknown): Promise<T> {
    return this.call<T>("POST", `/assistant/${command}`, input);
  }

  supervisor<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    return this.call<T>(method, path, body);
  }

  state(): Promise<SupervisorState> {
    return this.call("GET", "/supervisor/state");
  }

  devices(): Promise<DeviceList> {
    return this.call("GET", "/supervisor/devices");
  }

  addDeviceCode(): Promise<{ code: string; expiresAt: string }> {
    return this.call("POST", "/supervisor/devices/code");
  }

  revoke(id: string): Promise<Device> {
    return this.call("DELETE", `/supervisor/devices/${encodeURIComponent(id)}`);
  }

  async harnessSignIns(): Promise<HarnessSignInStatus[]> {
    return (await this.assistant<{ signIns: HarnessSignInStatus[] }>("sign-in.status")).signIns;
  }

  async picture(id: string): Promise<Blob | null> {
    if (!/^[0-9a-f]{64}$/.test(id)) return null;
    const res = await this.sender.send("GET", `/pictures/${id}`);
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!res.ok || !["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm"].includes(type)) return null;
    return new Blob([await res.arrayBuffer()], { type });
  }

  galleryIndex(): Promise<GalleryAnswer> {
    return this.call("GET", "/supervisor/gallery/index");
  }

  galleryIcon(index: unknown, id: string): string | undefined {
    const sources = (index as { sources?: unknown } | null)?.sources;
    const named = Array.isArray(sources) ? sources.find((s) => s?.id === id) : undefined;
    const icon = (named as { icon?: unknown } | undefined)?.icon;
    if (typeof icon !== "string" || !/^[0-9a-f]{64}$/.test(icon)) return undefined;
    return this.sender.address(`/supervisor/gallery/icon/${encodeURIComponent(id)}?v=${icon}`);
  }

  galleryLikes(): Promise<GalleryLikes> {
    return this.call("GET", "/supervisor/gallery/likes");
  }

  like(widget: string, liked: boolean): Promise<{ widget: string; liked: boolean; count: number }> {
    return this.call("POST", "/supervisor/gallery/like", { widget, liked });
  }

  report(widget: string, reason: ReportReason): Promise<{ reported: true }> {
    return this.call("POST", "/supervisor/gallery/report", { widget, reason });
  }

  async signInFlows(): Promise<HarnessSignIn[]> {
    return (await this.assistant<{ signIns: HarnessSignIn[] }>("sign-in.list", {})).signIns;
  }

  startSignIn(harness: Harness): Promise<HarnessSignIn> {
    return this.assistant("sign-in.start", { harness });
  }

  answerSignIn(harness: Harness, code: string): Promise<HarnessSignIn> {
    return this.assistant("sign-in.answer", { harness, code });
  }

  cancelSignIn(harness: Harness): Promise<HarnessSignIn> {
    return this.assistant("sign-in.cancel", { harness });
  }

  account(): Promise<YourcanvasAccount> {
    return this.call("GET", "/supervisor/account");
  }

  accountStart(): Promise<YourcanvasAccount> {
    return this.call("POST", "/supervisor/account/start", {});
  }

  accountSignOut(): Promise<YourcanvasAccount> {
    return this.call("POST", "/supervisor/account/sign-out", {});
  }

  connect(): Promise<ConnectView> {
    return this.call("GET", "/supervisor/connect");
  }

  connectOn(): Promise<ConnectView> {
    return this.call("POST", "/supervisor/connect/on", {});
  }

  connectOff(): Promise<ConnectView> {
    return this.call("POST", "/supervisor/connect/off", {});
  }

  async logins(): Promise<SavedLogin[]> {
    return (await this.call<{ logins: SavedLogin[] }>("GET", "/supervisor/logins")).logins;
  }

  saveLogin(how: "save" | "replace", login: { account: string; username: string; password: string }): Promise<SavedLogin> {
    return this.call("POST", `/supervisor/logins/${how}`, login);
  }

  async removeLogin(account: string): Promise<void> {
    await this.call("POST", "/supervisor/logins/remove", { account });
  }

  mcpServers(): Promise<McpServer[]> {
    return this.engine("GET", "/mcp-servers");
  }

  mcpServer(id: string): Promise<McpServer> {
    return this.engine("GET", `/mcp-servers/${encodeURIComponent(id)}`);
  }

  mcpProbe(url: string): Promise<McpProbe> {
    return this.engine("POST", "/mcp-servers/probe", { url });
  }

  mcpAdd(url: string, name?: string): Promise<McpServer> {
    return this.engine("POST", "/mcp-servers", name ? { url, name } : { url });
  }

  mcpRefresh(id: string): Promise<McpServer> {
    return this.engine("POST", `/mcp-servers/${encodeURIComponent(id)}/refresh`);
  }

  mcpTool(id: string, tool: string, change: { on?: boolean; mode?: "ask" | "free"; digest?: string }): Promise<McpTool> {
    return this.engine("PUT", `/mcp-servers/${encodeURIComponent(id)}/tools/${encodeURIComponent(tool)}`, change);
  }

  mcpContext(id: string, choice: string): Promise<McpServer> {
    return this.engine("PUT", `/mcp-servers/${encodeURIComponent(id)}/context`, { choice });
  }

  async mcpRemove(id: string): Promise<void> {
    await this.engine("DELETE", `/accounts/${encodeURIComponent(id)}`);
  }

  mcpHost(): Promise<McpHost> {
    return this.call("GET", "/supervisor/mcp");
  }

  mcpHostSet(record: { account: string; url: string; key?: string | null; home?: boolean }): Promise<McpHostRecord> {
    return this.call("POST", "/supervisor/mcp/set", record);
  }

  mcpDiscover(url: string, account?: string): Promise<McpDiscovered> {
    return this.call("POST", "/supervisor/mcp/discover", account ? { url, account } : { url });
  }

  mcpSignIn(account: string, url: string, app: boolean, shareClient = false, more: McpSignInMore = {}): Promise<McpSignInStarted> {
    const { claim, name, scopes, authorize } = more;
    return this.call("POST", "/supervisor/mcp/sign-in", {
      account, url, ...(app ? { app } : {}), ...(shareClient ? { shareClient } : {}),
      ...(claim ? { claim: "email", ...(name ? { name } : {}) } : {}), ...(scopes?.length ? { scopes } : {}),
      ...(authorize && Object.keys(authorize).length ? { authorize } : {}),
    });
  }

  mcpOwnClient(o: { account: string; issuer: string; clientId: string; clientSecret?: string }): Promise<McpOwnClient> {
    return this.call("POST", "/supervisor/mcp/client", o);
  }

  mcpRemoveClient(issuer: string): Promise<{ issuer: string }> {
    return this.call("POST", "/supervisor/mcp/client/remove", { issuer });
  }

  mcpSignInFinish(text: string): Promise<McpHostRecord> {
    return this.call("POST", "/supervisor/mcp/sign-in/finish", { text });
  }

  mcpSignOut(account: string): Promise<McpHostRecord & { revoked: boolean }> {
    return this.call("POST", "/supervisor/mcp/sign-out", { account });
  }

  mailHost(): Promise<{ accounts: Array<{ account: string; address: string; imap: { host: string; port: number }; smtp: { host: string; port: number }; username: string; auth: "password" | "oauth"; clientId?: string; savedAt: string }> }> {
    return this.call("GET", "/supervisor/mail");
  }

  mailCheck(input: { address: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; username: string; password: string }): Promise<{ ok: true; imap: { capabilities: string[] }; smtp: { ehlo: string[] } }> {
    return this.call("POST", "/supervisor/mail/check", input);
  }

  mailSave(input: { account: string; address: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; username: string; password: string }): Promise<{ account: string; savedAt: string }> {
    return this.call("POST", "/supervisor/mail/save", input);
  }

  mailReplace(input: { account: string; address: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; username: string; password: string }): Promise<{ account: string; savedAt: string }> {
    return this.call("POST", "/supervisor/mail/replace", input);
  }

  mailOAuthStart(input: { account: string; address: string; username?: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; authorize: string; token: string; clientId: string; scopes: string[]; app?: boolean }): Promise<{ account: string; authorize: string; until: string }> {
    return this.call("POST", "/supervisor/mail/oauth/start", input);
  }

  mailOAuthFinish(text: string): Promise<{ account: string; savedAt: string }> {
    return this.call("POST", "/supervisor/mail/oauth/finish", { text });
  }

  mailRemove(account: string): Promise<{ removed: boolean }> {
    return this.call("POST", "/supervisor/mail/remove", { account });
  }

  verifyAccount(id: string): Promise<Account> {
    return this.engine("POST", `/accounts/${encodeURIComponent(id)}/verify`);
  }

  unlock(input: { password: string } | { phrase: string; newPassword: string }): Promise<{ lock: Lock }> {
    return this.call("POST", "/supervisor/unlock", input);
  }

  encryptionOn(password: string): Promise<{ phrase: string[]; ask: [number, number] }> {
    return this.call("POST", "/supervisor/encryption/on", { password });
  }

  encryptionConfirm(words: [string, string], onStep: (step: Conversion) => void): Promise<void> {
    return this.conversion("confirm", { words }, "on", onStep);
  }

  encryptionOff(password: string, onStep: (step: Conversion) => void): Promise<void> {
    return this.conversion("off", { password }, "off", onStep);
  }

  async changePassword(password: string, newPassword: string): Promise<void> {
    await this.call("POST", "/supervisor/encryption/password", { password, newPassword });
  }

  newRecoveryPhrase(password: string): Promise<{ phrase: string[] }> {
    return this.call("POST", "/supervisor/encryption/phrase", { password });
  }

  private async conversion(route: string, body: unknown, last: string, onStep: (step: Conversion) => void): Promise<void> {
    const res = await this.send("POST", `/supervisor/encryption/${route}`, body);
    if (!res.ok || !res.body) return void (await answer(res));
    try {
      for await (const event of readEvents(res.body)) {
        if (!event) continue;
        if (event.type === last) return;
        if (event.type === "stopped") {
          const { type: _, ...coded } = (event.data ?? {}) as Record<string, unknown>;
          throw new ConversionStopped(isCoded(coded) ? coded : { code: "internal", where: "supervisor" });
        }
        onStep(event.data as Conversion);
      }
    } catch (error) {
      if (error instanceof ConversionStopped) throw error;
    }
    throw new ConversionLost();
  }

  private async send(method: string, path: string, body?: unknown): Promise<Response> {
    try {
      return await this.sender.send(method, path, body === undefined ? undefined : JSON.stringify(body));
    } catch (error) {
      if (error instanceof FrontDoorError) throw error;
      throw new FrontDoorError("The front door cannot be reached.", 0);
    }
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    return answer<T>(await this.send(method, path, body));
  }

  connectionEvents(handlers: Handlers, options?: FollowOptions) {
    return follow((_after, signal) => this.sender.send("GET", "/events", undefined, { signal }), handlers, options);
  }

  assistantEvents(handlers: Handlers, options?: FollowOptions) {
    return follow((after, signal) => this.sender.send("GET", after === undefined ? "/assistant/events" : `/assistant/events?after=${after}`, undefined, { signal }), handlers, { ...options, replays: true });
  }

  async approval(id: string): Promise<ShownApproval> {
    const path = `/actions/${encodeURIComponent(id)}`;
    const action = await this.engine<Action>("GET", path);
    const fields = action.fields;
    const shown = await displayApproval(utf8(fields), utf8(action.input));
    if (!shown.ok) return { ok: false, action, reason: shown.reason };
    return {
      ...shown,
      action,
      approve: async () => this.engine<Action>("POST", `${path}/approve`, await this.sender.approval(fields)),
    };
  }

  async withoutAsking(account: string, operation: string): Promise<ReadSwitch> {
    const path = `/accounts/${encodeURIComponent(account)}/operations/${encodeURIComponent(operation)}`;
    const { fields } = await this.engine<{ fields: string }>("GET", `${path}/grant`);
    const shown = displayStandingGrant(utf8(fields));
    if (!shown.ok || shown.fields.account.id !== account || shown.fields.operation !== operation) throw new FrontDoorError(shown.ok ? "These are not this action's fields." : shown.reason, 409);
    return this.engine<ReadSwitch>("PUT", path, { mode: "free", ...await this.sender.approval(fields) });
  }

  deny(id: string): Promise<Action> {
    return this.engine("POST", `/actions/${encodeURIComponent(id)}/deny`);
  }
}
