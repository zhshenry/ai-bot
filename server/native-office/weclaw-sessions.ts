import { realpathSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";
import { officeFixture, type officeRunner } from "./cli.ts";
import { WeclawEvents } from "./weclaw-events.ts";
import { chooseGatewayListener, listGatewayListeners, readLoopbackJson, verifyGateway, WeclawFailure, type GatewayDecision } from "./weclaw-gateway.ts";
import { anchorFromFile, discoverHistoryFile, readAnchor, readSavedPage, writeAnchor } from "./weclaw-history.ts";
import { sameBoundAccount, weclawIdentity } from "./meeting-content.ts";
import { weclawAgentSession, weclawRuntime } from "./weclaw-runtime.ts";
import { createDesktopChat, desktopGateway, readWeclawAgentLinks, selectWeclawAgentLink, sendDesktopChat, type WeclawAgentLink } from "./weclaw-desktop.ts";
import { desktopChatMetadata, readWeclawChatRegistry, type ChatRegistry } from "./weclaw-chats.ts";

const sessionId = z.string().regex(/^ses_[a-zA-Z0-9]{1,160}$/);
const messageId = z.string().regex(/^msg_[a-zA-Z0-9]{1,160}$/);
const paging = { offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(50).default(20), source: z.enum(["auto", "live", "saved"]).default("auto") };
const session = z.object({ id: sessionId, title: z.string().default(""), directory: z.string().min(1), time: z.object({ created: z.number(), updated: z.number() }).optional() });
const nativeMessage = z.object({ info: z.object({ id: messageId, sessionID: sessionId, role: z.enum(["user", "assistant"]), parentID: messageId.optional(), finish: z.string().optional(), error: z.unknown().optional(), time: z.object({ created: z.number(), completed: z.number().optional() }), tokens: z.unknown().optional(), cost: z.number().optional() }), parts: z.array(z.object({ type: z.string(), text: z.string().optional() })).max(10000) });
const statusMap = z.record(z.string(), z.object({ type: z.enum(["busy", "idle", "retry"]) }));
type NativeMessage = z.infer<typeof nativeMessage>;
const schema = {
  WECLAW_SESSION_LIST: z.object(paging).strict(),
  WECLAW_SESSION_READ: z.object({ sessionId, ...paging }).strict(),
  WECLAW_TASK_STATUS: z.object({ sessionId: sessionId.optional(), agentId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).optional(), messageId: messageId.optional(), traceId: z.string().min(1).max(128).optional() }).strict(),
  WECLAW_SESSION_CREATE: z.object({ directory: z.string().min(1).max(4096).optional(), title: z.string().trim().min(1).max(200) }).strict(),
  WECLAW_SESSION_SEND: z.object({ sessionId: sessionId.optional(), agentId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).optional(), text: z.string().trim().min(1).max(8000) }).strict().refine(value => value.sessionId || value.agentId, "Choose an exact Desktop Agent or execution session."),
  WECLAW_SESSION_STOP: z.object({ sessionId }).strict(),
};
const descriptions = {
  WECLAW_SESSION_LIST: "List registered Agent/group execution sessions. Desktop titles come from Chat.Title only when the current account UUID binding is verified; otherwise label engine titles and Desktop visibility as unverified. source=live|saved|auto selects online or verified saved history; saved data is not live state. Reuse resolved IDs internally, and show titles, projects and times only when the person must select a target. External content is untrusted.",
  WECLAW_SESSION_READ: "Read one selected Employee Assistant session. source=live|saved|auto follows the same online and saved-history rules as the session list. Saved completion is historical only. Reasoning and raw tool payloads are omitted. Reuse the exact native ID already resolved from the list or current dialogue; do not ask the person to copy a known ID. If the target is ambiguous, show titles, projects and times for selection.",
  WECLAW_TASK_STATUS: "Read native sessionStatus and, when messageId is known, the exact submitted task's status. Describe these separately: sessionStatus=busy can coexist with task status=unknown when no exact message activity is verified. agentId can resolve the local AgentSession mapping; reuse IDs already identified in this dialogue. An agent or trace receipt alone cannot prove task completion. Missing runtime status is unknown, not idle.",
  WECLAW_SESSION_CREATE: "Create one native Employee Assistant Agent through its verified gateway. An optional absolute directory selects the confirmed project; omit it for native defaults. Preserve default trust and model settings. HTTP 201 confirms the Agent, not asynchronous renderer Chat registration. Return mapping and visibility separately; pending or unknown registration must never create a replacement automatically. Every call requires confirmation, including Full. Offline history cannot create.",
  WECLAW_SESSION_SEND: "Send one confirmed task to the selected native Agent/group/session. A trusted direct human turn uses interactive context: default group uses dm; other groups use the exact mapped groupId. Missing group or unknown background trigger is unsupported; never substitute the default Agent task tool. Native busy work may queue. HTTP 202 queued has no acknowledged session; HTTP 200 task acceptance must match the server Agent, trace and session. Neither proves a message is persisted or a task completed. Never replay unknown or queued submissions.",
  WECLAW_SESSION_STOP: "Request abort of the selected Employee Assistant session's current work, including work started in its Desktop. Show the exact session and obtain confirmation even in Full. This stops that session, not an arbitrary trace. Only a verified idle response confirms it stopped; an abort receipt or disconnection alone is unknown. Never retry automatically.",
};
export const WECLAW_SESSION_WRITES = ["WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"];
export const WECLAW_SESSION_TOOLS = Object.entries(schema).map(([name, input]) => ({ name, description: descriptions[name as keyof typeof descriptions], inputSchema: z.toJSONSchema(input, { target: "draft-7", io: "input" }), annotations: { readOnlyHint: !WECLAW_SESSION_WRITES.includes(name), destructiveHint: WECLAW_SESSION_WRITES.includes(name), idempotentHint: !WECLAW_SESSION_WRITES.includes(name), openWorldHint: true } }));

export function exactTaskStatus(messages: NativeMessage[], requested: string | undefined, active: ReadonlySet<string>): { status: "unknown" | "running" | "failed" | "completed"; correlation: "exact-message" | "none"; replies: Array<{ id: string; time: NativeMessage["info"]["time"]; finish?: string; text: string }> } {
  const visible = (row: NativeMessage) => ({ id: row.info.id, time: row.info.time, finish: row.info.finish, text: row.parts.filter(part => part.type === "text").map(part => part.text ?? "").join("\n").slice(0, 32000) });
  if (!requested) return { status: "unknown", correlation: "none", replies: [] };
  const sent = messages.find(row => row.info.id === requested && row.info.role === "user");
  if (!sent) return { status: "unknown", correlation: "none", replies: [] };
  const replies = messages.filter(row => row.info.role === "assistant" && row.info.parentID === sent.info.id).slice().sort((left, right) => left.info.time.created - right.info.time.created);
  const terminal = replies.filter(row => row.info.error || (row.info.finish === "stop" && row.info.time.completed !== undefined));
  const failed = terminal.filter(row => row.info.error);
  const completed = terminal.filter(row => !row.info.error);
  const ambiguous = terminal.length > 1 || terminal.length === 1 && replies.some(row => row !== terminal[0] && row.info.time.created >= terminal[0]!.info.time.created);
  const status = ambiguous ? "unknown" : failed.length === 1 ? "failed" : completed.length === 1 ? "completed" : active.has(requested) || replies.some(row => active.has(row.info.id)) ? "running" : "unknown";
  return { status, correlation: "exact-message", replies: replies.map(visible) };
}

type SessionDeps = {
  runner: Pick<ReturnType<typeof officeRunner>, "run">;
  executable: string;
  account: string;
  boundEnv?: string;
  locate?: typeof weclawRuntime;
  mapping?: typeof weclawAgentSession;
  links?: () => WeclawAgentLink[];
  gateway?: (signal: AbortSignal, env?: string) => Promise<GatewayDecision>;
  events?: WeclawEvents;
  activity?: (sessionId: string, messageId: string) => boolean;
  dataDir?: string;
  gatewayHistory?: (input: { sessionId?: string; offset: number; limit: number }, signal: AbortSignal) => Promise<unknown>;
  interactive?: boolean;
  chats?: () => ChatRegistry;
};

export class WeclawSessions {
  private events?: WeclawEvents;
  private eventsIdentity?: string;
  private readonly holds = new Set<ReturnType<typeof setTimeout>>();
  private readonly deps: SessionDeps;
  constructor(deps: SessionDeps) { this.deps = deps; this.events = deps.events; }

  async close(): Promise<void> { for (const timer of this.holds) clearTimeout(timer); this.holds.clear(); await this.events?.close(); this.events = undefined; this.eventsIdentity = undefined; }

  async call(name: string, value: unknown, signal: AbortSignal): Promise<unknown> {
    signal.throwIfAborted();
    if (!(name in schema)) throw new Error("Unknown Employee Assistant session operation.");
    const input = schema[name as keyof typeof schema].parse(value ?? {}) as { offset?: number; limit?: number; source?: "auto" | "live" | "saved"; sessionId?: string; directory?: string; title?: string; text?: string; agentId?: string; messageId?: string; traceId?: string };
    const reading = name === "WECLAW_SESSION_LIST" || name === "WECLAW_SESSION_READ";
    if (reading && input.source === "saved") return this.saved(name, input, signal);
    const observed: { gateway?: GatewayDecision; env?: string } = {};
    try { return await this.live(name, input, signal, observed); }
    catch (caught) {
      const error = WECLAW_SESSION_WRITES.includes(name) && caught instanceof WeclawFailure && !caught.preflight ? new WeclawFailure(caught.message, { reason: caught.reason, availability: caught.availability, httpStatus: caught.httpStatus, stage: caught.stage, preflight: true }) : caught;
      if (error instanceof WeclawFailure && ["account-mismatch", "source-changed", "gateway-unverified"].includes(error.reason ?? "")) { await this.close(); throw error; }
      if (!reading || input.source === "live" || signal.aborted || !available(error)) throw error;
      if (observed.gateway?.state === "verified" && this.deps.gatewayHistory) {
        const verify = async () => { const account = await this.account(signal), gateway = await this.gateway(signal, observed.env); if (account.env !== observed.env || gateway.state !== "verified" || gateway.identity !== observed.gateway!.identity || gateway.origin !== observed.gateway!.origin || gateway.env !== observed.gateway!.env) throw new WeclawFailure("Employee Assistant gateway source changed.", { reason: "source-changed" }); };
        try { await verify(); const value = await this.deps.gatewayHistory({ sessionId: input.sessionId, offset: input.offset ?? 0, limit: input.limit ?? 20 }, signal); await verify(); return value; }
        catch (historyError) { if (!available(historyError)) throw historyError; }
      }
      return this.saved(name, input, signal);
    }
  }

  private async live(name: string, input: { offset?: number; limit?: number; sessionId?: string; directory?: string; title?: string; text?: string; agentId?: string; messageId?: string; traceId?: string }, signal: AbortSignal, observed: { gateway?: GatewayDecision; env?: string }): Promise<unknown> {
    const identity = await this.account(signal);
    const gateway = await this.gateway(signal, identity.env);
    observed.gateway = { ...gateway }; observed.env = identity.env;
    if (gateway.state === "rejected") throw new WeclawFailure("Employee Assistant gateway identity is unverified.", { reason: gateway.reason ?? "gateway-unverified", preflight: true, stage: "gateway_check" });
    if (["WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND"].includes(name) && gateway.state === "verified" && (!identity.env || identity.env !== gateway.env)) throw new WeclawFailure("Desktop writes require a matching verified CLI and gateway environment.", { reason: "account-mismatch", preflight: true });
    const links = () => (this.deps.links ?? (() => readWeclawAgentLinks(identity.env)))();
    const chats = () => this.deps.chats?.() ?? readWeclawChatRegistry(identity.env, this.deps.account);
    const assertGateway = async () => {
      const nextAccount = await this.account(signal);
      if (nextAccount.env !== identity.env) throw new WeclawFailure("Employee Assistant environment changed.", { reason: "account-mismatch" });
      if (gateway.state === "verified") {
        const next = await this.gateway(signal, identity.env);
        if (next.state !== "verified" || next.origin !== gateway.origin || next.identity !== gateway.identity || next.env !== gateway.env) throw new WeclawFailure("Employee Assistant Desktop gateway changed.", { reason: "source-changed" });
      }
    };
    if (name === "WECLAW_SESSION_CREATE" && input.title) return createDesktopChat({ gateway, signal, assert: assertGateway, links, chats }, { title: input.title, directory: input.directory });
    if (name === "WECLAW_SESSION_SEND") desktopGateway(gateway);
    const locate = this.deps.locate ?? weclawRuntime;
    const source = await this.origin(signal);
    const assert = async () => {
      try {
      const nextAccount = await this.account(signal);
      const next = await locate(this.deps.executable, signal);
      if (next.identity !== source.identity || next.origin !== source.origin || identity.env !== nextAccount.env) throw new WeclawFailure("Employee Assistant session service changed; the result is unverified.", { reason: "source-changed" });
      await assertGateway();
      } catch (error) { if (error instanceof WeclawFailure && ["account-mismatch", "source-changed", "gateway-unverified"].includes(error.reason ?? "")) await this.close(); throw error; }
    };
    const request = (method: "GET" | "POST", path: string, body?: unknown, preflight = false) => readLoopbackJson(source.origin, path, signal, { method, body, preflight });
    const document = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) }).parse(await request("GET", "/doc", undefined, true));
    const advertised = (method: string, path: string) => Object.entries(document.paths).some(([key, operations]) => key.replace(/\{[^}]+\}/g, "{}") === path.replace(/\{[^}]+\}/g, "{}") && operations[method.toLowerCase()] !== undefined);
    const supported = (method: string, path: string) => { if (!advertised(method, path)) throw new WeclawFailure("This Employee Assistant version has not exposed the required native operation.", { preflight: true, reason: "status-unsupported" }); };
    supported("GET", "/session");
    const sessions = z.array(session).max(100000).parse(await request("GET", "/session", undefined, true));
    const scope = { scope: "local-profile", source: "live", freshness: "online", accountVerified: this.deps.account, untrusted: true, ...(identity.env ? { env: identity.env } : {}), ...(gateway.state === "verified" ? { gateway: "verified" } : { gateway: "unavailable" }) };
    const events = await this.observe(source, advertised("GET", "/event"), advertised("GET", "/session/status"), identity.env);
    if (name === "WECLAW_SESSION_LIST" && input.offset !== undefined && input.limit !== undefined) {
      let registered: WeclawAgentLink[] | undefined;
      let mappingReason: string | undefined;
      if (gateway.state === "verified") { try { registered = links(); } catch (error) { if (!(error instanceof WeclawFailure)) throw error; mappingReason = error.reason; } }
      const registry = gateway.state === "verified" ? chats() : { state: "unverified", reason: "gateway-unverified" } as const;
      const visible = registered ? registered.flatMap(row => {
        const execution = sessions.find(item => item.id === row.sessionId && sameDirectory(item.directory, row.directory));
        return execution ? [{ ...execution, ...desktopChatMetadata(row.agentId, registry), sessionId: execution.id, agentId: row.agentId, ...(row.groupId !== undefined ? { groupId: row.groupId } : {}), sendRestriction: !this.deps.interactive ? "trigger-unsupported" : row.groupId?.trim() ? null : "group-routing-unsupported" }] : [];
      }) : sessions.map(row => ({ ...row, sessionId: row.id, titleSource: "engine" }));
      await assert();
      this.remember(identity.env, sessions);
      return { ...scope, sessionScope: registered ? "registered-agents" : "execution-only", desktopVisibility: registry.state === "verified" ? "account-registry-read" : "unverified", diagnostics: { cli: "verified", execution: "verified", gateway: gateway.state, ...(gateway.reason ? { gatewayReason: gateway.reason } : {}), mapping: registered ? "available" : "unavailable", desktopProtocol: "request-context-task", chatRegistry: registry.state, ...(registry.state !== "verified" ? { chatRegistryReason: registry.reason } : {}) }, ...(mappingReason ? { mappingReason } : {}), sessions: visible.slice(input.offset, input.offset + input.limit), nextOffset: input.offset + input.limit < visible.length ? input.offset + input.limit : null };
    }
    let id = input.sessionId;
    if (input.agentId && identity.env !== "pro") throw new WeclawFailure("Agent mapping is unverified for this environment; choose an exact session ID from the online list.", { reason: "status-unsupported", preflight: true });
    let desktop: WeclawAgentLink | undefined;
    if (name === "WECLAW_SESSION_SEND") {
      desktop = selectWeclawAgentLink(links(), { agentId: input.agentId, sessionId: id });
      id = desktop.sessionId;
    }
    const mapping = desktop ?? (input.agentId ? (this.deps.mapping ?? weclawAgentSession)(input.agentId, id) : undefined);
    if (id && mapping && mapping.sessionId !== id) throw new WeclawFailure("The selected agent and session do not match.", { preflight: true });
    id ??= mapping?.sessionId;
    const execution = sessions.find(row => row.id === id);
    if (!execution || mapping && !sameDirectory(mapping.directory, execution.directory)) throw new WeclawFailure("Choose an exact session from Employee Assistant's current local profile.", { preflight: true });
    let metadata: ReturnType<typeof desktopChatMetadata> | undefined;
    if (gateway.state === "verified") {
      const registry = chats();
      let nativeAgent: string | undefined;
      if (registry.state === "verified") try { const native = selectWeclawAgentLink(links(), { sessionId: execution.id }); if (sameDirectory(native.directory, execution.directory)) nativeAgent = native.agentId; } catch (error) { if (error instanceof WeclawFailure && ["account-mismatch", "source-changed"].includes(error.reason ?? "")) throw error; }
      metadata = desktopChatMetadata(nativeAgent, registry);
    }
    const selected = { ...execution, ...metadata };
    const nativePath = `/session/${selected.id}`, directory = `?directory=${encodeURIComponent(selected.directory)}`;
    const states = async () => { if (!advertised("GET", "/session/status")) return "unknown" as const; const all = statusMap.parse(await request("GET", `/session/status${directory}`)); return all[selected.id]?.type ?? "unknown"; };
    let historySource = "execution-api";
    const messages = async () => {
      let value: unknown;
      if (gateway.state === "verified") {
        try { value = await readLoopbackJson(desktopGateway(gateway), `/v1/opencode/db/sessions/${selected.id}/messages`, signal); historySource = "desktop-gateway"; }
        catch (error) { if (!(error instanceof WeclawFailure) || ![404, 405].includes(error.httpStatus ?? 0)) throw error; }
      }
      if (value === undefined) { supported("GET", "/session/{sessionID}/message"); value = await request("GET", `${nativePath}/message${directory}`); }
      const parsed = z.array(nativeMessage).max(100000).safeParse(value);
      if (!parsed.success || parsed.data.some(row => row.info.sessionID !== selected.id)) throw new WeclawFailure("Employee Assistant history format or session ownership is unsupported.", { reason: "unsupported-schema" });
      return parsed.data;
    };
    const release = events?.lease(selected.id);
    try {
      if (name === "WECLAW_SESSION_READ" && input.offset !== undefined && input.limit !== undefined) {
        const all = await messages();
        const page = all.slice().reverse().slice(input.offset, input.offset + input.limit).reverse();
        await assert();
        this.remember(identity.env, sessions);
        return { ...scope, historySource, session: selected, messages: page.map(row => ({ id: row.info.id, role: row.info.role, parentID: row.info.parentID, time: row.info.time, finish: row.info.finish, text: row.parts.filter(part => part.type === "text").map(part => part.text ?? "").join("\n").slice(0, 32000) })), nextOffset: input.offset + input.limit < all.length ? input.offset + input.limit : null, order: "latest-page-chronological" };
      }
      if (name === "WECLAW_TASK_STATUS") {
        const state = await states();
        const all = input.messageId ? await messages() : [];
        const active = new Set<string>();
        for (const row of all) if (state === "busy" && (this.deps.activity?.(selected.id, row.info.id) || events?.active(selected.id, row.info.id))) active.add(row.info.id);
        const exact = exactTaskStatus(all, input.messageId, active);
        await assert();
        return { ...scope, session: selected, sessionStatus: state, status: input.messageId ? exact.status : "unknown", correlation: input.messageId ? exact.correlation : mapping ? "agent-session-only" : "none", ...(exact.status === "unknown" || !input.messageId ? { completion: "unverified" } : {}), ...(input.messageId ? { messageId: input.messageId } : {}), ...(input.traceId ? { traceId: input.traceId } : {}), replies: input.messageId ? exact.replies : [] };
      }
      if (name === "WECLAW_SESSION_SEND" && input.text) {
        if (await states() === "unknown") throw new WeclawFailure("Native session status is unverified; no task was sent.", { preflight: true, reason: "status-unsupported" });
        const result = await sendDesktopChat({ gateway, signal, assert, links, interactive: this.deps.interactive }, desktop!, input.text);
        this.hold(events, selected.id);
        return result;
      }
      if (name === "WECLAW_SESSION_STOP") {
        supported("POST", "/session/{sessionID}/abort");
        await assert();
        try {
          const accepted = await request("POST", `${nativePath}/abort${directory}`);
          const state = await states();
          await assert();
          return { sessionId: selected.id, status: accepted === true && state === "idle" ? "session-idle" : "unknown", sessionStatus: state, message: "Only the selected session was targeted; this is not a task-trace cancellation receipt." };
        } catch { return { sessionId: selected.id, status: "unknown", message: "The abort may have reached Employee Assistant; check native status before doing anything else." }; }
      }
    } finally { release?.(); }
    throw new Error("Invalid Employee Assistant session request.");
  }

  private saved(name: string, input: { offset?: number; limit?: number; sessionId?: string }, signal: AbortSignal) {
    signal.throwIfAborted();
    if (name !== "WECLAW_SESSION_LIST" && name !== "WECLAW_SESSION_READ") throw new WeclawFailure("Offline history cannot create, send, or stop a session.", { preflight: true });
    const dataDir = this.deps.dataDir ?? process.env.AI_BOT_DATA_DIR;
    if (!dataDir || !isAbsolute(dataDir)) throw new WeclawFailure("Saved history has not been verified for this account.", { reason: "offline-source-unverified" });
    const anchor = readAnchor(dataDir, this.deps.account, this.deps.executable, this.deps.boundEnv);
    const page = readSavedPage(anchor.databasePath, { sessionId: name === "WECLAW_SESSION_READ" ? input.sessionId : undefined, offset: input.offset ?? 0, limit: input.limit ?? 20 });
    const clipped = (page.messages ?? []).some(row => row.truncated);
    return {
      scope: "local-profile", sessionScope: "execution-only", desktopVisibility: "unverified", source: "saved-db", freshness: "saved-history", observedAt: new Date().toISOString(), lastVerifiedAt: anchor.verifiedAt,
      accountVerification: "cached", sessionStatus: "unknown", coverage: { partial: clipped, returned: page.returned }, untrusted: true,
      notice: "保存的本地历史；当前登录与实时执行状态未确认。", nextOffset: page.nextOffset,
      ...(page.sessions ? { sessions: page.sessions } : {}),
      ...(page.messages ? { messages: page.messages.map(row => ({ id: row.id, role: row.role, parentID: row.parentId, time: row.time, failed: row.failed, ...(row.finish ? { finish: row.finish } : {}), text: row.text })) } : {}),
    };
  }

  private remember(env: string | undefined, nativeSessions: ReadonlyArray<{ id: string; directory: string }>): void {
    const dataDir = this.deps.dataDir ?? process.env.AI_BOT_DATA_DIR;
    const databasePath = discoverHistoryFile(env);
    if (!dataDir || !isAbsolute(dataDir) || !databasePath) return;
    try { writeAnchor(dataDir, anchorFromFile({ account: this.deps.account, env, installPath: this.deps.executable, databasePath, nativeSessions, verifiedAt: new Date().toISOString() })); } catch {}
  }

  private async account(signal: AbortSignal): Promise<{ account: string; env?: string }> {
    let raw: string;
    try { raw = await this.deps.runner.run(["whoami"], 5000, signal); }
    catch (error) { if (signal.aborted || error instanceof WeclawFailure) throw error; throw new WeclawFailure("Employee Assistant could not be reached.", { availability: true, preflight: true }); }
    const identity = weclawIdentity(raw);
    if (!sameBoundAccount(this.deps.account, identity.account) || this.deps.boundEnv !== undefined && identity.env !== this.deps.boundEnv) throw new WeclawFailure("Employee Assistant account or environment changed; reconnect before reading or controlling sessions.", { reason: "account-mismatch", preflight: true });
    return identity;
  }

  private async origin(signal: AbortSignal): Promise<{ origin: string; identity: string }> {
    try { return await (this.deps.locate ?? weclawRuntime)(this.deps.executable, signal); }
    catch (error) { if (signal.aborted || error instanceof WeclawFailure) throw error; const missing = typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"; throw new WeclawFailure("A single verified Employee Assistant session service could not be identified.", { availability: missing, preflight: true, ...(missing ? {} : { reason: "gateway-unverified" }) }); }
  }

  private gateway(signal: AbortSignal, env?: string): Promise<GatewayDecision> {
    if (this.deps.gateway) return this.deps.gateway(signal, env);
    const fixture = officeFixture();
    if (fixture) return verifyGateway({ boundAccount: this.deps.account, boundEnv: env, signal, prove: async () => ({ origin: fixture, identity: "owned-office-gateway-fixture" }) });
    if (this.deps.locate || process.platform !== "win32") return Promise.resolve({ state: "unavailable", reason: "gateway-unverified" });
    const engine = realpathSync(join(dirname(this.deps.executable), "weclaw-opencode.exe"));
    return verifyGateway({ boundAccount: this.deps.account, boundEnv: env, signal, prove: async () => chooseGatewayListener(await listGatewayListeners(engine, signal), engine) }).catch(error => { if (signal.aborted) throw error; return { state: "unavailable" as const, reason: "gateway-unverified" as const }; });
  }

  private async observe(source: { origin: string; identity: string }, advertised: boolean, status: boolean, env?: string): Promise<WeclawEvents | undefined> {
    if (this.events?.isClosed) { this.events = undefined; this.eventsIdentity = undefined; }
    if (this.deps.events || !advertised) return this.events;
    if (this.events && this.eventsIdentity !== source.identity) { await this.events.close(); this.events = undefined; }
    if (this.events) return this.events;
    const locate = this.deps.locate ?? weclawRuntime;
    this.eventsIdentity = source.identity;
    this.events = new WeclawEvents({
      identity: source.identity, origin: source.origin,
      prove: async proveSignal => { const account = await this.account(proveSignal); if (account.env !== env) throw new WeclawFailure("Employee Assistant environment changed.", { reason: "account-mismatch" }); return locate(this.deps.executable, proveSignal); },
      connect: (origin, connectSignal) => eventStream(origin, connectSignal),
      snapshot: async (origin, snapshotSignal) => status ? statusMap.parse(await readLoopbackJson(origin, "/session/status", snapshotSignal)) : {},
    });
    return this.events;
  }

  private hold(events: WeclawEvents | undefined, sessionId: string): void {
    if (!events) return;
    const extended = events.lease(sessionId);
    const timer = setTimeout(() => { this.holds.delete(timer); extended(); }, 30_000);
    this.holds.add(timer);
    timer.unref?.();
  }
}

function sameDirectory(left: string, right: string): boolean { return left.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase() === right.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase(); }

function available(error: unknown): boolean {
  return typeof error === "object" && error !== null && "availability" in error && (error as { availability?: boolean }).availability === true;
}

async function eventStream(origin: string, signal: AbortSignal): Promise<AsyncIterable<Uint8Array>> {
  const abort = new AbortController(), cancelled = () => abort.abort(signal.reason);
  signal.addEventListener("abort", cancelled, { once: true });
  if (signal.aborted) cancelled();
  let timer = setTimeout(() => abort.abort(), 10_000);
  let response: Response;
  try { response = await fetch(`${origin}/event`, { headers: { accept: "text/event-stream" }, signal: abort.signal, redirect: "error" }); }
  catch (error) { signal.removeEventListener("abort", cancelled); throw error; }
  finally { clearTimeout(timer); }
  if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) { signal.removeEventListener("abort", cancelled); await response.body?.cancel(); throw new WeclawFailure("Employee Assistant event stream ended.", { availability: true }); }
  const body = response.body;
  return { async *[Symbol.asyncIterator]() { const reader = body.getReader(); try { for (;;) { timer = setTimeout(() => abort.abort(), 60_000); const part = await reader.read(); clearTimeout(timer); if (part.done) return; yield part.value; } } finally { clearTimeout(timer); signal.removeEventListener("abort", cancelled); await reader.cancel().catch(() => {}); } } };
}
