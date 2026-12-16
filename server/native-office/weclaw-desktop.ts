import { randomBytes } from "node:crypto";
import { modelFields, modelName, traceName, type WeclawLedger } from "./weclaw-tracking.ts";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { readLoopbackResponse, WeclawFailure, type GatewayDecision } from "./weclaw-gateway.ts";
import { officeFailure } from "./errors.ts";
import { desktopChatMetadata, type ChatRegistry } from "./weclaw-chats.ts";

const agentId = z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).refine(value => value !== "." && value !== "..");
const link = z.object({ agentId, groupId: z.string().max(512).optional(), sessionId: z.string().regex(/^ses_[a-zA-Z0-9]{1,160}$/), directory: z.string().max(4096) });
export type WeclawAgentLink = z.infer<typeof link>;

export function selectWeclawAgentLink(links: WeclawAgentLink[], input: { agentId?: string; sessionId?: string }): WeclawAgentLink {
  const matches = links.filter(row => (!input.agentId || row.agentId === input.agentId) && (!input.sessionId || row.sessionId === input.sessionId));
  const reason = matches.length > 1 ? "mapping-ambiguous" : input.agentId && input.sessionId ? "target-mismatch" : "mapping-missing";
  if ((!input.agentId && !input.sessionId) || matches.length !== 1) throw new WeclawFailure("Choose one exact registered Desktop session; the selected mapping is missing, conflicting or ambiguous.", { reason, preflight: true, stage: "mapping_check" });
  return matches[0]!;
}

export function readWeclawAgentLinks(env: string | undefined): WeclawAgentLink[] {
  if (env !== "pro") throw new WeclawFailure("Desktop AgentSession mapping is not verified for this environment.", { reason: "status-unsupported", preflight: true });
  let database: DatabaseSync | undefined;
  try {
    const user = realpathSync(process.env.USERPROFILE || homedir());
    const root = realpathSync(join(user, ".local", "share", "weclaw"));
    const file = realpathSync(join(root, "session-pro.db"));
    for (const [base, target] of [[user, root], [root, file]]) {
      const rel = relative(base!, target!);
      if (rel.startsWith("..") || isAbsolute(rel) || target!.startsWith("\\\\")) throw new WeclawFailure("Desktop mappings are outside the current profile.", { reason: "offline-source-unverified", preflight: true });
    }
    database = new DatabaseSync(file, { readOnly: true });
    database.exec("PRAGMA busy_timeout = 1000; BEGIN");
    const columns = database.prepare("PRAGMA table_info(AgentSession)").all().map(row => row.name);
    if (!["agent_id", "session_id", "directory"].every(name => columns.includes(name))) throw new WeclawFailure("Desktop AgentSession schema is unsupported.", { reason: "unsupported-schema", preflight: true });
    const grouped = columns.includes("groupId");
    const rows = database.prepare(`SELECT agent_id, session_id, directory${grouped ? ', "groupId" AS group_id' : ""} FROM AgentSession ORDER BY agent_id${grouped ? ', "groupId"' : ""} LIMIT 100001`).all();
    if (rows.length > 100000) throw new WeclawFailure("Desktop AgentSession mapping is too large.", { preflight: true });
    const links = z.array(link).parse(rows.map(row => ({ agentId: row.agent_id, sessionId: row.session_id, directory: row.directory, ...(grouped ? { groupId: z.string().parse(row.group_id) } : {}) })));
    if (new Set(links.map(row => JSON.stringify([row.agentId, row.groupId]))).size !== links.length || new Set(links.map(row => row.sessionId)).size !== links.length) throw new WeclawFailure("Desktop AgentSession keys or session ownership are ambiguous.", { reason: "unsupported-schema", preflight: true, stage: "mapping_check" });
    return links;
  } catch (error) {
    if (error instanceof WeclawFailure) throw error;
    if (/busy|locked/i.test(error instanceof Error ? error.message : "")) throw new WeclawFailure("Desktop mapping database is busy.", { reason: "database-busy", preflight: true });
    throw new WeclawFailure("Desktop mappings are unavailable or their schema is unsupported.", { reason: "unsupported-schema", preflight: true });
  } finally { database?.close(); }
}

export function desktopGateway(gateway: GatewayDecision): string {
  if (gateway.state !== "verified" || !gateway.origin || !gateway.identity || !gateway.env) throw new WeclawFailure("A verified Desktop gateway is required; no bare engine write was started.", { reason: gateway.reason ?? "gateway-unverified", preflight: true, stage: "gateway_check" });
  return gateway.origin;
}

type DesktopContext = { gateway: GatewayDecision; signal: AbortSignal; assert: () => Promise<void>; links: () => WeclawAgentLink[]; interactive?: boolean; chats?: () => ChatRegistry };

function receiptFailure(error: unknown, tool: string) {
  return officeFailure(new WeclawFailure("Desktop receipt is unverified.", { stage: "receipt", ...(error instanceof WeclawFailure ? { reason: error.reason, httpStatus: error.httpStatus, availability: error.availability } : {}) }), tool);
}

async function registration(context: DesktopContext, created: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await context.assert();
    const registry = context.chats?.() ?? { state: "unverified", reason: "chat-identity-unverified" } as const;
    await context.assert();
    if (registry.state !== "verified") return { desktopVisibility: "unverified", registrationReason: registry.reason };
    const chat = registry.chats.find(row => row.agentId === created);
    if (chat) return desktopChatMetadata(created, registry);
    if (attempt < 2) await delay(100, undefined, { signal: context.signal });
  }
  return { desktopVisibility: "pending", registrationReason: "renderer-registration-pending" };
}

const sameProject = (left: string, right: string) => left.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === right.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

function defaultMapping(context: DesktopContext, created: string): WeclawAgentLink | undefined {
  try { return { ...selectWeclawAgentLink(context.links().filter(row => row.groupId === "default"), { agentId: created }) }; }
  catch (error) { if (error instanceof WeclawFailure && ["account-mismatch", "source-changed"].includes(error.reason ?? "")) throw error; return undefined; }
}

export async function createDesktopChat(context: DesktopContext, input: { title: string; directory?: string }): Promise<unknown> {
  const origin = desktopGateway(context.gateway);
  if (input.directory !== undefined && (!isAbsolute(input.directory) && !/^[a-z]:[/\\]/i.test(input.directory) || /[\0\r\n]/.test(input.directory))) throw new WeclawFailure("Choose an explicit absolute project directory.", { reason: "target-mismatch", preflight: true });
  await context.assert();
  let created: string | undefined;
  try {
    const response = await readLoopbackResponse(origin, "/v1/agents", context.signal, { method: "POST", body: { name: input.title, ...(input.directory === undefined ? {} : { directory: input.directory }) } });
    await context.assert();
    if (response.status !== 201) throw new WeclawFailure("Desktop creation status is unverified.");
    const receipt = z.object({ agent_id: agentId, project_dir: z.string().min(1).max(4096) }).parse(response.body);
    created = receipt.agent_id;
    if (input.directory !== undefined && !sameProject(input.directory, receipt.project_dir)) throw new WeclawFailure("Desktop selected another project.", { reason: "target-mismatch" });
    let mapped = defaultMapping(context, created);
    if (mapped && !sameProject(mapped.directory, receipt.project_dir)) throw new WeclawFailure("Desktop default session project changed.", { reason: "source-changed" });
    const visible = await registration(context, created);
    await context.assert();
    const current = defaultMapping(context, created);
    if (mapped && (!current || current.sessionId !== mapped.sessionId || current.directory !== mapped.directory)) throw new WeclawFailure("Created Desktop mapping changed during registration.", { reason: "source-changed" });
    mapped = current;
    if (mapped && !sameProject(mapped.directory, receipt.project_dir)) throw new WeclawFailure("Created Desktop project does not match its default mapping.", { reason: "source-changed" });
    return { status: "created", agentId: created, directory: receipt.project_dir, ...(mapped ? { sessionId: mapped.sessionId, groupId: "default", sessionBinding: "mapping-verified" } : { sessionBinding: "unverified" }), registration: "gateway-acknowledged", ...visible, message: "The gateway created this Agent. Desktop visibility is a separate asynchronous Chat registration result; pending or unverified registration must not create a replacement. No task was sent; native model and trust defaults were preserved." };
  } catch (error) {
    return { status: "unknown", ...(created ? { agentId: created } : {}), completion: "unverified", error: receiptFailure(error, "WECLAW_SESSION_CREATE"), message: "Creation may have reached Desktop. Inspect the native chat list before retrying; never create a replacement automatically." };
  }
}

export async function sendDesktopChat(context: DesktopContext, selected: WeclawAgentLink, text: string, model?: string, ledger?: WeclawLedger) {
  const target = { ...selected };
  const origin = desktopGateway(context.gateway);
  if (!context.interactive) throw new WeclawFailure("Native background request context is not verified.", { reason: "trigger-unsupported", preflight: true });
  if (!target.groupId || !target.groupId.trim() || !target.directory) throw new WeclawFailure("The native group slot is unverified.", { reason: "group-routing-unsupported", preflight: true });
  await context.assert();
  const assertMapping = () => {
    const all = context.links();
    const current = selectWeclawAgentLink(all, { agentId: target.agentId, sessionId: target.sessionId });
    if (current.groupId !== target.groupId || current.directory !== target.directory) throw new WeclawFailure("The selected Desktop mapping changed before submission.", { reason: "source-changed", preflight: true, stage: "mapping_check" });
  };
  assertMapping();
  const traceId = randomBytes(16).toString("hex");
  const override = model ? { model: modelFields(model) } : {};
  ledger?.submit(target, traceId, model);
  try {
    const requestContext = target.groupId === "default" ? { trigger: "interactive", channel: "dm" } : { trigger: "interactive", channel: "group", groupId: target.groupId };
    const response = await readLoopbackResponse(origin, `/v1/agents/${encodeURIComponent(target.agentId)}/chat`, context.signal, { method: "POST", body: { text, mode: "task", trace_id: traceId, requestContext, ...override } });
    await context.assert();
    assertMapping();
    const receipt = z.object({ ok: z.literal(true), agent_id: agentId, trace_id: z.literal(traceId), status: z.string().optional(), session_id: z.string().regex(/^ses_[a-zA-Z0-9]{1,160}$/).optional() }).parse(response.body);
    if (receipt.agent_id !== target.agentId) throw new WeclawFailure("Desktop accepted another Agent.");
    if (response.status === 202 && receipt.status === "queued" && receipt.session_id === undefined) return { status: "queued", agentId: target.agentId, groupId: target.groupId, requestedSessionId: target.sessionId, traceId, targetVerification: "pending", completion: "unverified", message: "Desktop queued this dispatch; no execution session or message was acknowledged yet. Do not resend. Inspect exact native messages before reporting any task result." };
    if (response.status !== 200 || receipt.status !== undefined || receipt.session_id !== target.sessionId) throw new WeclawFailure("Desktop task receipt does not confirm the selected session.", { reason: "target-mismatch" });
    return { status: "accepted", agentId: target.agentId, groupId: target.groupId, sessionId: receipt.session_id, requestedSessionId: target.sessionId, traceId, targetVerification: "server-session-receipt", completion: "unverified", correlation: "agent-session-trace-receipt", message: "Desktop acknowledged this Agent, native group and execution session. The receipt contains no exact message ID and does not prove message persistence or task completion. Do not infer this task's result from session idle or an unrelated reply." };
  } catch (error) {
    return { status: "unknown", agentId: target.agentId, requestedSessionId: target.sessionId, traceId, targetVerification: "unverified", completion: "unverified", error: receiptFailure(error, "WECLAW_SESSION_SEND"), message: "The task may have reached Desktop. Inspect the original task using this dispatch trace; never resend automatically." };
  }
}

export async function desktopQueue(context: DesktopContext, target: WeclawAgentLink, cancel?: string) {
  const origin = desktopGateway(context.gateway);
  const path = "/v1/agents/" + encodeURIComponent(target.agentId) + "/chat/queue";
  const check = async () => {
    await context.assert();
    const found = selectWeclawAgentLink(context.links(), target);
    if (found.groupId !== target.groupId || found.directory !== target.directory) throw new WeclawFailure("Desktop queue changed.", { reason: "source-changed", preflight: true });
  };
  await check();
  const response = await readLoopbackResponse(origin, path, context.signal);
  const { queue } = z.object({ ok: z.literal(true), agent_id: z.literal(target.agentId), queue: z.array(z.object({ trace_id: traceName })).max(10000) }).parse(response.body);
  await check();
  if (!cancel) return queue.map(row => row.trace_id);
  if (!context.interactive || queue.filter(item => item.trace_id === cancel).length !== 1) throw new WeclawFailure("Choose an exact waiting trace in a direct confirmed chat.", { reason: "target-mismatch", preflight: true });
  try {
    const receipt = await readLoopbackResponse(origin, path + "/" + encodeURIComponent(cancel), context.signal, { method: "DELETE" });
    await check();
    const removed = z.object({ removed: z.literal(true), ok: z.literal(true).optional(), agent_id: z.literal(target.agentId).optional(), trace_id: z.literal(cancel).optional() }).safeParse(receipt.body);
    if (removed.success && receipt.status === 200) return { status: "cancelled", traceId: cancel, agentId: target.agentId };
  } catch { /* A dropped cancellation receipt does not authorize a second DELETE. */ }
  return { status: "unknown", traceId: cancel, retryable: false };
}

export async function desktopModels(gateway: GatewayDecision, directory: string, signal: AbortSignal) {
  const response = await readLoopbackResponse(desktopGateway(gateway), "/v1/config/opencode/global/models?directory=" + encodeURIComponent(directory), signal);
  const models = new Set<string>();
  const collect = (input: unknown, provider?: string, depth = 0) => {
    if (!input || depth > 5 || models.size >= 1000) return;
    if (typeof input === "string" && provider) {
      const id = modelName.safeParse(input.includes(":") ? input : provider + ":" + input);
      if (id.success) models.add(id.data);
    }
    if (Array.isArray(input)) { for (const item of input) collect(item, provider, depth + 1); return; }
    if (typeof input !== "object") return;
    const row = input as Record<string, unknown>;
    const p = row.providerID ?? row.providerId ?? provider;
    const m = row.modelID ?? row.modelId ?? row.id;
    if (typeof p === "string" && typeof m === "string" && !row.models) {
      const id = modelName.safeParse(p + ":" + m);
      if (id.success) models.add(id.data);
    }
    if (row.models && typeof row.models === "object") {
      const source = typeof row.id === "string" ? row.id : typeof p === "string" ? p : undefined;
      collect(Array.isArray(row.models) ? row.models : Object.values(row.models), source, depth + 1);
    }
    collect(row.providers, undefined, depth + 1);
    collect(row.data, undefined, depth + 1);
  };
  collect(response.body);
  return { models: [...models], source: "project-catalog", verifiedAvailability: false, formatVerified: models.size > 0 };
}
