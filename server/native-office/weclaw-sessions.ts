import { desktopProfile, desktopRows } from "./weclaw-profile.ts";
import { runAdapter } from "../connector-packages/adapter.ts";
import { officeToolAllowed } from "./enterprise.ts";
import { trustedGateway } from "./weclaw-monitor.ts";
import { WeclawLedger, modelName, traceName } from "./weclaw-tracking.ts";
import { isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { officeFixture, type officeRunner } from "./cli.ts";
import { WeclawEvents } from "./weclaw-events.ts";
import { readLoopbackJson, verifyGateway, WeclawFailure, type GatewayDecision } from "./weclaw-gateway.ts";
import { anchorFromFile, discoverHistoryFile, readAnchor, readSavedPage, readSharedHistory, sharedHistoryFile, writeAnchor } from "./weclaw-history.ts";
import { sameBoundAccount, weclawIdentity } from "./meeting-content.ts";
import { weclawAgentSession, weclawRuntime } from "./weclaw-runtime.ts";
import { createDesktopChat, desktopQueue, desktopModels, desktopGateway, readWeclawAgentLinks, selectWeclawAgentLink, sendDesktopChat, type WeclawAgentLink } from "./weclaw-desktop.ts";
import { desktopChatMetadata, hasSharedHome, homeHistory, homeTraceEvidence, readWeclawChatRegistry, type ChatRegistry, type DesktopChatIdentity } from "./weclaw-chats.ts";

const sessionId = z.string().regex(/^ses_[a-zA-Z0-9]{1,160}$/);
const messageId = z.string().regex(/^msg_[a-zA-Z0-9]{1,160}$/);
const paging = { offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(50).default(20), source: z.enum(["auto", "live", "saved"]).default("auto") };
const session = z.object({ id: sessionId, title: z.string().default(""), directory: z.string().min(1), time: z.object({ created: z.number(), updated: z.number() }).optional() });
const nativeMessage = z.object({ info: z.object({ id: messageId, sessionID: sessionId, role: z.enum(["user", "assistant"]), parentID: messageId.optional(), providerID: z.string().max(512).optional(), modelID: z.string().max(512).optional(), model: z.object({ providerID: z.string(), modelID: z.string() }).nullish(), finish: z.string().optional(), error: z.unknown().optional(), time: z.object({ created: z.number(), completed: z.number().optional() }), tokens: z.unknown().optional(), cost: z.number().optional() }), parts: z.array(z.object({ type: z.string(), text: z.string().optional(), sessionID: sessionId.optional(), messageID: messageId.optional() })).max(10000) });
const messagesArray = z.array(nativeMessage).max(100000);
const historyResponse = z.union([messagesArray, z.object({ sessionId, items: messagesArray })]);
const statusMap = z.record(z.string(), z.object({ type: z.enum(["busy", "idle", "retry"]) }));
type NativeMessage = z.infer<typeof nativeMessage>;
const schema = {
  WECLAW_SESSION_LIST: z.object(paging).strict(),
  WECLAW_SESSION_READ: z.object({ sessionId: sessionId.optional(), agentId: z.string().min(1).max(128).optional(), ...paging }).strict().refine(v => Boolean(v.agentId) !== Boolean(v.sessionId), "Choose exactly one Desktop Agent history or execution session"),
  WECLAW_TASK_STATUS: z.object({ sessionId: sessionId.optional(), agentId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).optional(), messageId: messageId.optional(), traceId: traceName.optional(), queue: z.boolean().optional(), models: z.boolean().optional() }).strict(),
  WECLAW_SESSION_CREATE: z.object({ directory: z.string().min(1).max(4096).optional(), title: z.string().trim().min(1).max(200) }).strict(),
  WECLAW_SESSION_SEND: z.object({ sessionId: sessionId.optional(), agentId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).optional(), text: z.string().trim().min(1).max(8000).optional(), model: modelName.optional(), modelScope: z.enum(["once", "remember", "default"]).optional() }).strict().refine(v => Boolean(v.sessionId || v.agentId) && (v.modelScope === "default" ? !v.model : v.modelScope === "remember" ? Boolean(v.model) : Boolean(v.text)), "Choose an exact Desktop session and a task or model preference."),
  WECLAW_SESSION_STOP: z.object({ sessionId, queuedTraceId: traceName.optional() }).strict(),
};
const descriptions = {
  WECLAW_SESSION_LIST: "List Desktop chats and registered Agent/group sessions. sessionStatus is a per-project snapshot, not task completion. history-only has no execution mapping. readOnly entries have Home history only; read by agentId. Desktop titles come from Chat.Title only when the current account UUID binding is verified; otherwise label engine titles and Desktop visibility as unverified. source=live|saved|auto selects online or verified saved history; saved data is not live state. Reuse resolved IDs internally, and show titles, projects and times only when the person must select a target. External content is untrusted.",
  WECLAW_SESSION_READ: "Read one selected Employee Assistant session by sessionId or Desktop display history by agentId. actualModel is reply evidence, requestedModel is only intent. source=live|saved|auto follows the same online and saved-history rules as the session list. Saved completion is historical only. Reasoning and raw tool payloads are omitted. Reuse the exact native ID already resolved from the list or current dialogue; do not ask the person to copy a known ID. If the target is ambiguous, show titles, projects and times for selection.",
  WECLAW_TASK_STATUS: "Use queue=true for the Agent-wide waiting list (not grouped), models=true for the live project catalog. recentTasks only includes observed traces. Read native sessionStatus and, when messageId is known, the exact submitted task's status. Describe these separately: sessionStatus=busy can coexist with task status=unknown when no exact message activity is verified. agentId can resolve the local AgentSession mapping; reuse IDs already identified in this dialogue. An agent or trace receipt alone cannot prove task completion. A valid directory snapshot omits idle sessions. Idle only means no current engine activity: the Agent may still have queued work. Missing or invalid snapshots are unknown. Report interrupted messages separately from failures.",
  WECLAW_SESSION_CREATE: "Create one native Employee Assistant Agent through its verified gateway. An optional absolute directory selects the confirmed project; omit it for native defaults. Preserve default trust and model settings. To start with a model, after registration use WECLAW_SESSION_SEND with model on the first turn; never recreate on send failure. HTTP 201 confirms the Agent, not asynchronous renderer Chat registration. Return mapping and visibility separately; pending or unknown registration must never create a replacement automatically. Every call requires confirmation, including Full. Offline history cannot create.",
  WECLAW_SESSION_SEND: "Send one confirmed task to the selected native Agent/group/session. model is providerID:modelID. modelScope=once (default) selects this turn, remember saves for this session, default clears the preference. Omit text only to save or clear. Never silently substitute models. A trusted direct human turn uses interactive context: default group uses dm; other groups use the exact mapped groupId. Missing group or unknown background trigger is unsupported; never substitute the default Agent task tool. Native busy work may queue. HTTP 202 queued has no acknowledged session; HTTP 200 task acceptance must match the server Agent, trace and session. Neither proves a message is persisted or a task completed. outcome=not_started means nothing was sent. Never replay unknown or queued submissions.",
  WECLAW_SESSION_STOP: "For a waiting item provide queuedTraceId from queue=true to remove only that exact queued item; never fall back to abort. Otherwise request abort of the selected Employee Assistant session's current work, including work started in its Desktop. Show the exact session and obtain confirmation even in Full. This stops that session, not an arbitrary trace. session-idle only reports inactivity. Only stopVerified=true corroborates interruption of current session work, never a specific trace. An abort receipt or disconnection alone is unknown. Never retry automatically.",
};
export const WECLAW_SESSION_WRITES = ["WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"];
export const WECLAW_SESSION_TOOLS = Object.entries(schema).map(([name, input]) => ({ name, description: descriptions[name as keyof typeof descriptions], inputSchema: z.toJSONSchema(input, { target: "draft-7", io: "input" }), annotations: { readOnlyHint: !WECLAW_SESSION_WRITES.includes(name), destructiveHint: WECLAW_SESSION_WRITES.includes(name), idempotentHint: !WECLAW_SESSION_WRITES.includes(name), openWorldHint: true } }));

export function exactTaskStatus(messages: NativeMessage[], requested: string | undefined, active: ReadonlySet<string>): { status: "unknown" | "running" | "failed" | "interrupted" | "completed"; correlation: "exact-message" | "none"; replies: Array<{ id: string; time: NativeMessage["info"]["time"]; finish?: string; text: string }> } {
  const visible = (row: NativeMessage) => ({ ...messageModel(row), id: row.info.id, time: row.info.time, finish: row.info.finish, text: row.parts.filter(part => part.type === "text").map(part => part.text ?? "").join("\n").slice(0, 32000) });
  if (!requested) return { status: "unknown", correlation: "none", replies: [] };
  const sent = messages.find(row => row.info.id === requested && row.info.role === "user");
  if (!sent) return { status: "unknown", correlation: "none", replies: [] };
  const replies = messages.filter(row => row.info.role === "assistant" && row.info.parentID === sent.info.id).slice().sort((left, right) => left.info.time.created - right.info.time.created);
  const terminal = replies.filter(row => row.info.error || (row.info.finish === "stop" && row.info.time.completed !== undefined));
  const failed = terminal.filter(row => row.info.error);
  const completed = terminal.filter(row => !row.info.error);
  const ambiguous = terminal.length > 1 || terminal.length === 1 && replies.some(row => row !== terminal[0] && row.info.time.created >= terminal[0]!.info.time.created);
  const interrupted = z.object({ name: z.literal("MessageAbortedError") }).safeParse(failed[0]?.info.error).success;
  const status = ambiguous ? "unknown" : interrupted ? "interrupted" : failed.length === 1 ? "failed" : completed.length === 1 ? "completed" : active.has(requested) || replies.some(row => active.has(row.info.id)) ? "running" : "unknown";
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

type SessionInput = { offset?: number; limit?: number; source?: "auto" | "live" | "saved"; sessionId?: string; directory?: string; title?: string; text?: string; agentId?: string; messageId?: string; traceId?: string; queuedTraceId?: string; queue?: boolean; models?: boolean; model?: string; modelScope?: "once" | "remember" | "default" };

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
    if (!officeToolAllowed("weclaw", name)) throw new Error("Employee Assistant sessions disabled");
    const input = schema[name as keyof typeof schema].parse(value ?? {}) as SessionInput;
    const reading = name === "WECLAW_SESSION_LIST" || name === "WECLAW_SESSION_READ";
    if (reading) {
      const limit = runAdapter("weclaw", "session-page", { name, source: input.source, limit: input.limit });
      if (limit !== undefined) input.limit = z.number().int().min(1).max(input.limit!).parse(limit);
    }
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

  private async live(name: string, input: SessionInput, signal: AbortSignal, observed: { gateway?: GatewayDecision; env?: string }): Promise<unknown> {
    const identity = await this.account(signal);
    const gateway = await this.gateway(signal, identity.env);
    observed.gateway = { ...gateway }; observed.env = identity.env;
    if (gateway.state === "rejected") throw new WeclawFailure("Employee Assistant gateway identity is unverified.", { reason: gateway.reason ?? "gateway-unverified", preflight: true, stage: "gateway_check" });
    if (["WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND"].includes(name) && gateway.state === "verified" && (!identity.env || identity.env !== gateway.env)) throw new WeclawFailure("Desktop writes require a matching verified CLI and gateway environment.", { reason: "account-mismatch", preflight: true });
    const readLinks = this.deps.links ?? (() => readWeclawAgentLinks(identity.env));
    const owner = identity.uuid && identity.env === "pro" ? { account: this.deps.account, uuid: identity.uuid, env: identity.env } : undefined;
    if (!owner && (identity.uuid || sharedHistoryFile() || hasSharedHome())) throw new WeclawFailure("Desktop account UUID required for a shared profile.", { reason: "chat-identity-unverified", preflight: true });
    if (owner && gateway.state !== "verified") throw new WeclawFailure("Desktop gateway unavailable.", { availability: true, preflight: true });
    const profile = owner ? desktopProfile(owner, readLinks) : undefined;
    const links = profile?.owned ?? readLinks;
    const chats = () => this.deps.chats?.() ?? readWeclawChatRegistry(identity.env, this.deps.account, owner);
    const assertGateway = async () => {
      const nextAccount = await this.account(signal);
      if (nextAccount.env !== identity.env || nextAccount.uuid !== identity.uuid) throw new WeclawFailure("Employee Assistant environment changed.", { reason: "account-mismatch" });
      if (gateway.state === "verified") {
        const next = await this.gateway(signal, identity.env);
        if (next.state !== "verified" || next.origin !== gateway.origin || next.identity !== gateway.identity || next.env !== gateway.env) throw new WeclawFailure("Employee Assistant Desktop gateway changed.", { reason: "source-changed" });
      }
    };
    if (name === "WECLAW_SESSION_READ" && input.agentId) {
      if (!owner) throw new WeclawFailure("Desktop history needs a current account UUID.", { reason: "chat-identity-unverified" });
      const page = homeHistory(owner, input.agentId, input.offset ?? 0, input.limit ?? 20);
      await assertGateway();
      return { ...page, agentId: input.agentId, source: "live", untrusted: true };
    }
    if (name === "WECLAW_SESSION_CREATE" && input.title) return createDesktopChat({ gateway, signal, assert: assertGateway, links: readLinks, chats }, { title: input.title, directory: input.directory });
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
    const engineSessions = z.array(session).max(100000).parse(await request("GET", "/session", undefined, true));
    const owned = profile?.owned();
    const directories = owned && new Map(owned.map(link => [link.sessionId, link.directory]));
    const sessions = directories ? engineSessions.filter(item => directories.has(item.id) && sameDirectory(directories.get(item.id)!, item.directory)) : engineSessions;
    const scope = { scope: "local-profile", source: "live", freshness: "online", accountVerified: this.deps.account, untrusted: true, ...(identity.env ? { env: identity.env } : {}), ...(gateway.state === "verified" ? { gateway: "verified" } : { gateway: "unavailable" }) };
    const snapshot = async (directory: string) => {
      if (!advertised("GET", "/session/status")) return;
      try {
        return statusMap.parse(await request("GET", "/session/status?directory=" + encodeURIComponent(directory)));
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof WeclawFailure && error.reason && error.reason !== "unsupported-schema") throw error;
        return undefined;
      }
    };
    // OpenCode 1.3.14 removes idle entries. Only a successful snapshot for the verified directory has this meaning.
    const sessionState = (map: Awaited<ReturnType<typeof snapshot>>, id: string) => map ? map[id]?.type ?? "idle" : "unknown";
    const pageWithStatus = async <T extends { sessionId?: string }>(visible: T[]) => {
      const offset = input.offset ?? 0;
      const page = visible.slice(offset, offset + (input.limit ?? 20));
      const byId = new Map(sessions.map(item => [item.id, item.directory]));
      const dirs = [...new Set(page.flatMap(row => row.sessionId && byId.has(row.sessionId) ? [byId.get(row.sessionId)!] : []))];
      const maps = new Map<string, Awaited<ReturnType<typeof snapshot>>>();
      for (let i = 0; i < dirs.length; i += 4) {
        await Promise.all(dirs.slice(i, i + 4).map(async dir => maps.set(dir, await snapshot(dir))));
      }
      return page.map(row => ({ ...row, sessionStatus: row.sessionId ? sessionState(maps.get(byId.get(row.sessionId)!), row.sessionId) : "history-only" }));
    };
    const events = await this.observe(source, advertised("GET", "/event"), advertised("GET", "/session/status"), identity.env);
    if (name === "WECLAW_SESSION_LIST" && input.offset !== undefined && input.limit !== undefined) {
      if (profile && owned) {
        const ids = new Set(sessions.map(item => item.id));
        const current = owned.filter(link => ids.has(link.sessionId));
        const visible = desktopRows(profile.registry.chats, current);
        const page = (await pageWithStatus(visible)).map(row => ({
          ...row,
          ...(!row.readOnly && !this.deps.interactive ? { sendRestriction: "trigger-unsupported" } : {}),
        }));
        await assert();
        this.remember(identity.env, sessions, owner);
        return {
          ...scope, sessionScope: "desktop", desktopVisibility: "account-registry-read", sessions: page,
          nextOffset: input.offset + input.limit < visible.length ? input.offset + input.limit : null
        };
      }
      let registered: WeclawAgentLink[] | undefined;
      let mappingReason: string | undefined;
      if (gateway.state === "verified") { try { registered = links(); } catch (error) { if (!(error instanceof WeclawFailure)) throw error; mappingReason = error.reason; } }
      const registry = gateway.state === "verified" ? chats() : { state: "unverified", reason: "gateway-unverified" } as const;
      const visible = registered ? registered.flatMap(row => {
        const execution = sessions.find(item => item.id === row.sessionId && sameDirectory(item.directory, row.directory));
        return execution ? [{ ...execution, ...desktopChatMetadata(row.agentId, registry), sessionId: execution.id, agentId: row.agentId, ...(row.groupId !== undefined ? { groupId: row.groupId } : {}), sendRestriction: !this.deps.interactive ? "trigger-unsupported" : row.groupId?.trim() ? null : "group-routing-unsupported" }] : [];
      }) : sessions.map(row => ({ ...row, sessionId: row.id, titleSource: "engine" }));
      const page = await pageWithStatus(visible);
      await assert();
      this.remember(identity.env, sessions);
      return { ...scope, sessionScope: registered ? "registered-agents" : "execution-only", desktopVisibility: registry.state === "verified" ? "account-registry-read" : "unverified", diagnostics: { cli: "verified", execution: "verified", gateway: gateway.state, ...(gateway.reason ? { gatewayReason: gateway.reason } : {}), mapping: registered ? "available" : "unavailable", desktopProtocol: "request-context-task", chatRegistry: registry.state, ...(registry.state !== "verified" ? { chatRegistryReason: registry.reason } : {}) }, ...(mappingReason ? { mappingReason } : {}), sessions: page, nextOffset: input.offset + input.limit < visible.length ? input.offset + input.limit : null };
    }
    let id = input.sessionId;
    if (input.agentId && identity.env !== "pro") throw new WeclawFailure("Agent mapping is unverified for this environment; choose an exact session ID from the online list.", { reason: "status-unsupported", preflight: true });
    let desktop: WeclawAgentLink | undefined;
    if (name === "WECLAW_SESSION_SEND") {
      desktop = selectWeclawAgentLink(links(), { agentId: input.agentId, sessionId: id });
      id = desktop.sessionId;
    }
    const mapping = desktop ?? (owned ? selectWeclawAgentLink(owned, { agentId: input.agentId, sessionId: id }) : input.agentId ? (this.deps.mapping ?? weclawAgentSession)(input.agentId, id) : undefined);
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
    const states = async () => sessionState(await snapshot(selected.directory), selected.id);
    let historySource = "execution-api";
    const messages = async () => {
      let value: unknown;
      if (gateway.state === "verified") {
        try { value = await readLoopbackJson(desktopGateway(gateway), `/v1/opencode/db/sessions/${selected.id}/messages${directory}`, signal); historySource = "desktop-gateway"; }
        catch (error) { if (!(error instanceof WeclawFailure) || ![404, 405].includes(error.httpStatus ?? 0)) throw error; }
      }
      if (value === undefined) { supported("GET", "/session/{sessionID}/message"); value = await request("GET", `${nativePath}/message${directory}`); }
      if (value && typeof value === "object" && !Array.isArray(value) && "sessionId" in value) {
        const row = value as Record<string, unknown>;
        const fields = ["items", "messages"].filter(key => Array.isArray(row[key]));
        const field = runAdapter("weclaw", "history", { fields });
        if (field !== undefined) value = typeof field === "string" && fields.includes(field) ?
          { sessionId: row.sessionId, items: row[field] } : null;
      }
      const data = historyResponse.safeParse(value).data;
      const items = Array.isArray(data) ? data : data?.sessionId === selected.id ? data.items : undefined;
      if (!items || items.some(row => row.info.sessionID !== selected.id || row.parts.some(part =>
        part.sessionID !== undefined && part.sessionID !== selected.id || part.messageID !== undefined && part.messageID !== row.info.id
      ))) throw new WeclawFailure("Employee Assistant history format or session ownership is unsupported.", { reason: "unsupported-schema" });
      return items;
    };
    const release = events?.lease(selected.id);
    const dataDir = this.deps.dataDir ?? process.env.AI_BOT_DATA_DIR;
    let ledger: WeclawLedger | undefined;
    const target = owned?.find(row => row.sessionId === selected.id);
    const guard = async () => {
      await assert();
      if (target && profile) profile.verify(target);
    };
    try {
      if (owner && dataDir && isAbsolute(dataDir)) ledger = new WeclawLedger(dataDir, owner);
      if (name === "WECLAW_SESSION_READ" && input.offset !== undefined && input.limit !== undefined) {
        const all = await messages();
        const page = all.slice().reverse().slice(input.offset, input.offset + input.limit).reverse();
        await guard();
        this.remember(identity.env, sessions, owner);
        return { ...scope, historySource, session: selected, messages: page.map(row => ({ ...messageModel(row), id: row.info.id, role: row.info.role, parentID: row.info.parentID, time: row.info.time, finish: row.info.finish, text: row.parts.filter(part => part.type === "text").map(part => part.text ?? "").join("\n").slice(0, 32000) })), nextOffset: input.offset + input.limit < all.length ? input.offset + input.limit : null, order: "latest-page-chronological" };
      }
      if (name === "WECLAW_TASK_STATUS") {
        const state = await states();
        const observed = target && input.traceId ? ledger?.task(target.agentId, input.traceId) : undefined;
        if (observed && ((observed.sessionId ?? observed.requestedSessionId) !== selected.id ||
          input.messageId && input.messageId !== observed.messageId)) throw new WeclawFailure("Conflicting task identifiers.", { reason: "target-mismatch", preflight: true });
        const evidence = input.traceId && target && owner && (!observed || observed.status === "unknown")
          ? homeTraceEvidence(owner, target.agentId, selected.id, input.traceId) : undefined;
        const requested = input.traceId ? observed?.correlationLost ? undefined : observed?.messageId : input.messageId;
        if ((input.queue || input.models) && !target) throw new WeclawFailure("The current account mapping is required.", { reason: "chat-identity-unverified", preflight: true });
        const queue = target && input.queue ? await desktopQueue({ gateway, signal, assert: guard, links }, target) : undefined;
        const catalog = target && input.models ? await desktopModels(gateway, target.directory, signal) : undefined;
        const all = requested ? await messages() : [];
        const active = new Set<string>();
        for (const row of all) if (state === "busy" && (this.deps.activity?.(selected.id, row.info.id) || events?.active(selected.id, row.info.id))) active.add(row.info.id);
        const exact = exactTaskStatus(all, requested, active);
        await guard();
        if (target) {
          const queued = input.traceId && Array.isArray(queue) && queue.includes(input.traceId);
          const status = queued ? "queued" : observed && observed.status !== "unknown" ? observed.status :
            observed && exact.status === "completed" ? "unknown" : exact.status;
          return {
            ...scope, session: selected, sessionStatus: state, status, correlation: observed ? "exact-trace" : exact.correlation,
            completion: status === "completed" ? "verified" : "unverified", observed, evidence, actualModel: observed?.actualModel,
            monitoring: ledger?.stream() ? "listening" : "unavailable", recentTasks: ledger?.recent(target), preference: ledger?.preference(target),
            agentQueue: queue, queueScope: queue ? "agent" : undefined, catalog, replies: exact.replies
          };
        }
        return { ...scope, session: selected, sessionStatus: state, status: input.messageId ? exact.status : "unknown", correlation: input.messageId ? exact.correlation : mapping ? "agent-session-only" : "none", ...(exact.status === "unknown" || !input.messageId ? { completion: "unverified" } : {}), ...(input.messageId ? { messageId: input.messageId } : {}), ...(input.traceId ? { traceId: input.traceId } : {}), replies: input.messageId ? exact.replies : [] };
      }
      if (name === "WECLAW_SESSION_SEND") {
        if (!this.deps.interactive) throw new WeclawFailure("Direct chat required.", { reason: "trigger-unsupported", preflight: true });
        const setting = input.modelScope === "remember" || input.modelScope === "default";
        if (setting && (!ledger || !target)) throw new WeclawFailure("Model preference requires a verified Desktop profile.", { reason: "chat-identity-unverified", preflight: true });
        if (input.text && !profile && await states() === "unknown") throw new WeclawFailure("Legacy session status is unverified; no task was sent.", { preflight: true, reason: "status-unsupported" });
        await guard();
        const preference = target ? ledger?.preference(target, input.modelScope === "default" ? null : setting ? input.model : undefined) : undefined;
        if (!input.text) return { status: "preference-updated", sessionId: selected.id, model: preference ?? "desktop-default", submitted: false };
        const model = input.model ?? preference;
        const listening = ledger?.stream();
        const result = await sendDesktopChat({ gateway, signal, assert: guard, links, interactive: this.deps.interactive }, desktop!, input.text, model, ledger);
        this.hold(events, selected.id);
        if (!result || typeof result !== "object") return result;
        return {
          ...result, ...(model ? { requestedModel: model } : {}), ...(setting ? { preference: preference ?? "desktop-default" } : {}),
          ...(ledger ? { monitoring: listening && ledger.stream() === listening ? "listening" : "unavailable" } : {})
        };
      }
      if (name === "WECLAW_SESSION_STOP") {
        if (input.queuedTraceId) {
          if (!target) throw new WeclawFailure("Verify the queue owner.", { reason: "target-mismatch", preflight: true });
          const receipt = await desktopQueue({ gateway, signal, assert: guard, links, interactive: this.deps.interactive }, target, input.queuedTraceId);
          if (!Array.isArray(receipt) && receipt.status === "cancelled") ledger?.cancelled(target.agentId, input.queuedTraceId);
          return receipt;
        }
        supported("POST", "/session/{sessionID}/abort");
        await guard();
        try {
          const interrupted = events?.watchAbort(selected.id);
          const accepted = await request("POST", `${nativePath}/abort${directory}`);
          let state = await states();
          for (const ms of [100, 250, 500]) {
            if (accepted !== true || state === "unknown" || state === "idle" && (!interrupted || interrupted())) break;
            await delay(ms, undefined, { signal });
            state = await states();
          }
          if (state === "idle") {
            const current = z.array(session).max(100000).parse(await request("GET", "/session"));
            if (!current.some(row => row.id === selected.id && sameDirectory(row.directory, selected.directory))) state = "unknown";
          }
          await guard();
          const idle = accepted === true && state === "idle";
          return { sessionId: selected.id, status: idle ? "session-idle" : "unknown", sessionStatus: state,
            stopVerified: idle && interrupted?.() === true, message: "Only the selected session was targeted; this is not a task-trace cancellation receipt." };
        } catch { return { sessionId: selected.id, status: "unknown", message: "The abort may have reached Employee Assistant; check native status before doing anything else." }; }
      }
    } finally { ledger?.close(); release?.(); }
    throw new Error("Invalid Employee Assistant session request.");
  }

  private async saved(name: string, input: SessionInput, signal: AbortSignal) {
    signal.throwIfAborted();
    if (name !== "WECLAW_SESSION_LIST" && name !== "WECLAW_SESSION_READ") throw new WeclawFailure("Offline history cannot create, send, or stop a session.", { preflight: true });
    const dataDir = this.deps.dataDir ?? process.env.AI_BOT_DATA_DIR;
    if (!dataDir || !isAbsolute(dataDir)) throw new WeclawFailure("Saved history has not been verified for this account.", { reason: "offline-source-unverified" });
    const anchor = readAnchor(dataDir, this.deps.account, this.deps.executable, this.deps.boundEnv);
    if (anchor.userVersion === 0 && anchor.uuid) {
      try {
        const current = await this.account(signal);
        if (current.uuid !== anchor.uuid || current.env !== anchor.env) throw new WeclawFailure("Saved Desktop identity changed.", { reason: "account-mismatch", preflight: true });
      } catch (error) {
        signal.throwIfAborted();
        if (!available(error)) throw error;
      }
      const identity = { account: this.deps.account, env: "pro", uuid: anchor.uuid };
      const profile = desktopProfile(identity, this.deps.links);
      const savedScope = { source: "saved-db", freshness: "saved-history", lastVerifiedAt: anchor.verifiedAt, accountVerification: "cached", sessionStatus: "unknown", readOnly: true, untrusted: true };
      if (input.agentId) return { ...savedScope, ...homeHistory(identity, input.agentId, input.offset ?? 0, input.limit ?? 20) };
      const allowed = new Set(anchor.sessions);
      const links = profile.owned().filter(link => allowed.has(link.sessionId));
      if (input.sessionId) {
        const target = selectWeclawAgentLink(links, { sessionId: input.sessionId });
        const result = readSharedHistory(anchor, target, input.offset ?? 0, input.limit ?? 20);
        profile.verify(target);
        return { ...savedScope, ...result };
      }
      const rows = desktopRows(profile.registry.chats, links), start = input.offset ?? 0, end = start + (input.limit ?? 20);
      return { ...savedScope, sessions: rows.slice(start, end).map(row => ({ ...row, readOnly: true })), nextOffset: end < rows.length ? end : null };
    }
    if (input.agentId || sharedHistoryFile() || hasSharedHome()) throw new WeclawFailure("No verified Home registry.", { reason: "chat-identity-unverified" });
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

  private remember(env: string | undefined, nativeSessions: ReadonlyArray<{ id: string; directory: string }>, owner?: DesktopChatIdentity): void {
    const dataDir = this.deps.dataDir ?? process.env.AI_BOT_DATA_DIR;
    const databasePath = owner ? sharedHistoryFile() : discoverHistoryFile(env);
    if (!dataDir || !isAbsolute(dataDir) || !databasePath) return;
    try { writeAnchor(dataDir, anchorFromFile({ account: this.deps.account, env, installPath: this.deps.executable, databasePath, nativeSessions, uuid: owner?.uuid, verifiedAt: new Date().toISOString() })); } catch { }
  }

  private async account(signal: AbortSignal): Promise<ReturnType<typeof weclawIdentity>> {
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
    return trustedGateway(this.deps.executable, this.deps.account, env, signal).catch(error => { if (signal.aborted) throw error; return { state: "unavailable" as const, reason: "gateway-unverified" as const }; });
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

function messageModel({ info }: NativeMessage) {
  if (info.role === "assistant" && info.providerID && info.modelID) return { actualModel: info.providerID + ":" + info.modelID };
  return info.role === "user" && info.model ? { requestedModel: info.model.providerID + ":" + info.model.modelID } : {};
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
