import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { readLoopbackJson, WeclawFailure, type GatewayDecision } from "./weclaw-gateway.ts";

const agentId = z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/).refine(value => value !== "." && value !== "..");
const link = z.object({ agentId, sessionId: z.string().regex(/^ses_[a-zA-Z0-9]{1,160}$/), directory: z.string().min(1).max(4096) });
export type WeclawAgentLink = z.infer<typeof link>;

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
    const rows = database.prepare("SELECT agent_id, session_id, directory FROM AgentSession ORDER BY agent_id LIMIT 100001").all();
    if (rows.length > 100000) throw new WeclawFailure("Desktop AgentSession mapping is too large.", { preflight: true });
    const links = z.array(link).parse(rows.map(row => ({ agentId: row.agent_id, sessionId: row.session_id, directory: row.directory })));
    if (new Set(links.map(row => row.agentId)).size !== links.length) throw new WeclawFailure("Desktop AgentSession mappings are ambiguous.", { reason: "unsupported-schema", preflight: true });
    return links;
  } catch (error) {
    if (error instanceof WeclawFailure) throw error;
    if (/busy|locked/i.test(error instanceof Error ? error.message : "")) throw new WeclawFailure("Desktop mapping database is busy.", { reason: "database-busy", preflight: true });
    throw new WeclawFailure("Desktop mappings are unavailable or their schema is unsupported.", { reason: "unsupported-schema", preflight: true });
  } finally { database?.close(); }
}

export function desktopGateway(gateway: GatewayDecision): string {
  if (gateway.state !== "verified" || !gateway.origin || !gateway.identity || !gateway.env) throw new WeclawFailure("A verified Desktop gateway is required; no bare engine write was started.", { reason: gateway.reason ?? "gateway-unverified", preflight: true });
  return gateway.origin;
}

type DesktopContext = { gateway: GatewayDecision; signal: AbortSignal; assert: () => Promise<void>; links: () => WeclawAgentLink[] };

function receiptAgent(value: unknown): string | undefined {
  const parsed = z.object({ agent_id: agentId }).safeParse(value);
  return parsed.success ? parsed.data.agent_id : undefined;
}

export async function createDesktopChat(context: DesktopContext, input: { title: string; directory?: string }): Promise<unknown> {
  const origin = desktopGateway(context.gateway);
  if (input.directory !== undefined) throw new WeclawFailure("This Desktop creation contract only verifies name. Omit directory to use the app's native context; an explicit project cannot be silently ignored.", { reason: "status-unsupported", preflight: true });
  await context.assert();
  try {
    const response = await readLoopbackJson(origin, "/v1/agents", context.signal, { method: "POST", body: { name: input.title } });
    await context.assert();
    const created = receiptAgent(response);
    if (!created) throw new WeclawFailure("Desktop creation receipt is unverified.");
    let mapped: WeclawAgentLink | undefined;
    try { mapped = context.links().find(row => row.agentId === created); } catch {}
    await context.assert();
    return { status: "created", agentId: created, ...(mapped ? { sessionId: mapped.sessionId, directory: mapped.directory } : {}), registration: "gateway-acknowledged", desktopVisibility: "unverified", message: "Desktop acknowledged creation. Its visible Chat registry has not been read; no task was sent. Use the returned Agent ID, not an execution ID, to select this chat." };
  } catch {
    return { status: "unknown", completion: "unverified", message: "Creation may have reached Desktop. Inspect the native chat list before retrying; never create a replacement automatically." };
  }
}

export async function sendDesktopChat(context: DesktopContext, target: WeclawAgentLink, text: string): Promise<unknown> {
  const origin = desktopGateway(context.gateway);
  await context.assert();
  const current = context.links().filter(row => row.agentId === target.agentId);
  if (current.length !== 1 || current[0]!.sessionId !== target.sessionId || current[0]!.directory !== target.directory) throw new WeclawFailure("The selected Desktop mapping changed before submission.", { reason: "source-changed", preflight: true });
  const traceId = randomBytes(16).toString("hex");
  try {
    const response = await readLoopbackJson(origin, `/v1/agents/${encodeURIComponent(target.agentId)}/chat`, context.signal, { method: "POST", body: { text, mode: "task", trace_id: traceId } });
    await context.assert();
    const receipt = z.object({ agent_id: agentId, trace_id: z.literal(traceId) }).parse(response);
    if (receipt.agent_id !== target.agentId) throw new WeclawFailure("Desktop accepted another Agent.");
    return { status: "accepted", agentId: target.agentId, sessionId: target.sessionId, traceId, completion: "unverified", correlation: "trace-receipt", message: "Desktop accepted the task. A trace receipt is not an OpenCode message ID or a completed result. Read history to obtain exact message IDs; never infer completion from session idle alone." };
  } catch {
    return { status: "unknown", agentId: target.agentId, sessionId: target.sessionId, traceId, completion: "unverified", message: "The task may have reached Desktop. Inspect the original task using this dispatch trace; never resend automatically." };
  }
}
