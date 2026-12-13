import { allowsTool, canUseMcpServer } from "../shared/tool-scope.ts";
import { nativeOfficeApp } from "../shared/native-office.ts";
import { isWorkBuddyServer } from "../shared/workbuddy.ts";
import { isCodeAIServer } from "../shared/codeai.ts";
import { hostedMcpEndpoint, HOSTED_MCP_ENDPOINTS } from "../shared/hosted-mcp.ts";
import { permitsCliControl } from "./native-cli-control.ts";

type State = "available" | "bot-denied" | "connection-disabled" | "authorization-needed" | "confirmation-required" | "verification-needed" | "mode-unavailable" | "model-tools-unavailable";
interface Operation { operation: string; tool?: string; state: State; reason?: string }
export function connectorCapabilities(input: {
  servers: Record<string, unknown>; bot: { id?: string; mcpServers?: string[]; toolScope?: unknown; computer?: string | null };
  directUser: boolean; workbuddyRoutine?: boolean; modelTools?: boolean; nativeApps?: Array<{ id: string; name: string }>;
}) {
  const connections: Array<{ connection: string; family: string; operations: Operation[] }> = [];
  for (const [name, raw] of Object.entries(input.servers)) {
    if (!raw || typeof raw !== "object") continue;
    if ("bot" in raw && typeof raw.bot === "string" && raw.bot !== input.bot.id) continue;
    if (input.bot.mcpServers && !input.bot.mcpServers.includes(name)) continue;
    const server = raw as { enabled?: boolean; url?: string; args?: unknown[]; command?: string };
    const gate = (operation: string, tool: string | undefined, state: State, reason?: string): Operation => {
      const available = input.modelTools === false ? "model-tools-unavailable" : server.enabled === false ? "connection-disabled"
        : !canUseMcpServer(input.bot.toolScope, name) || tool && !allowsTool(input.bot.toolScope, { kind: "mcp", server: name, name: tool }) ? "bot-denied" : state;
      return { operation, ...(tool ? { tool } : {}), state: available, ...(available === state && reason ? { reason } : {}) };
    };
    let family = "mcp", operations: Operation[];
    if (isWorkBuddyServer(server)) {
      family = "workbuddy";
      const canClaim = input.directUser || input.workbuddyRoutine;
      operations = [gate("checkin-status", "APP_CHECKIN_STATUS", "available"), gate("claim-checkin", "APP_CHECKIN_CLAIM", canClaim ? "available" : "authorization-needed", canClaim ? undefined : "This turn cannot claim. A Bot-run check-in needs an account-specific bot-checkin grant for this routine. Full does not grant it.")];
    } else if (nativeOfficeApp(server)) {
      family = nativeOfficeApp(server)!;
      operations = family === "welink"
        ? [gate("read-office", "WELINK_READ", "available"), gate("write-office", "WELINK_WRITE", "confirmation-required", "Every write needs confirmation, including Full. Recovery retries reads only.")]
        : [gate("read-materials", "WECLAW_MEETING_CONTENT", "available"), gate("submit-task", "WECLAW_AGENT_TASK", "confirmation-required", "Accepted is not completed."), gate("read-sessions", "WECLAW_SESSION_READ", "verification-needed", "Online reads need the verified local service. Saved history is not the current login or live status."), gate("create-session", "WECLAW_SESSION_CREATE", "confirmation-required", "Requires a supported native API and explicit project. Offline history cannot create."), gate("stop-session", "WECLAW_SESSION_STOP", "confirmation-required", "Abort receipt is not proof of idle; trace-only cancellation is not claimed.")];
    } else if (isCodeAIServer(server)) {
      family = "codeai"; operations = [gate("read-sessions", "DESKTOP_SESSION_READ", "available"), gate("continue-session", undefined, "verification-needed", "Choose and bind an original session, preserve its project, and use CodeAI current default model."), gate("create-session", undefined, allowsTool(input.bot.toolScope, { kind: "native", name: "run_cli" }) ? "available" : "bot-denied", "Explicit newConversation and an existing projectPath create a native chat with the app current default model.")];
    } else {
      let endpoint: string | undefined;
      try { if (server.url) { const url = new URL(server.url); url.search = ""; endpoint = hostedMcpEndpoint(url.href); } } catch {}
      family = Object.entries(HOSTED_MCP_ENDPOINTS).find(([, url]) => url === endpoint)?.[0] ?? (name === "email" && server.args?.some(value => typeof value === "string" && /(?:^|[/\\])harness-mcp-proxy\.(?:ts|js)$/.test(value)) ? "email" : "mcp");
      if (family === "email") operations = [gate("read-mail", "EMAIL_READ_MESSAGE", "available"), gate("send-mail", "EMAIL_SEND_MESSAGE", "verification-needed", "SMTP availability is separate from IMAP. Accepted, rejected, sent-copy and final delivery are different facts.")];
      else if (family === "gmail") operations = [gate("mail-operations", undefined, "verification-needed", "Discover actual tools and OAuth scope. Provider confirmation, when requested, requires Allow once; Full does not replace it.")];
      else if (family === "github") operations = [gate("repository-operations", undefined, "verification-needed", "Discover actual tools and verify PAT/repository scope; no blanket background grant is implied.")];
      else if (["amap-ride", "didi", "mcd", "luckin"].includes(family)) operations = [gate("query", undefined, "verification-needed", "Discover the service's actual query tools."), gate("transaction", undefined, "verification-needed", "Query, claim, order, cancel, payment and fulfillment are separate. Preserve native and AI Bot confirmations; unknown writes must not be replayed.")];
      else operations = [gate("tools", undefined, "verification-needed", "Use MCP directory discovery. A hidden, budgeted or starting tool is not proof it is unsupported. Connection configuration and health do not prove a business action succeeded.")];
    }
    connections.push({ connection: name, family, operations });
  }
  const native: typeof connections = (input.nativeApps ?? []).filter(() => allowsTool(input.bot.toolScope, { kind: "native", name: "run_cli" })).map(app => ({ connection: app.id, family: "coding-agent", operations: [
    { operation: "create-session", state: input.modelTools === false ? "model-tools-unavailable" : "available", reason: "A new persistent native-engine session requires explicit projectPath and its first task; this does not prove Desktop-window visibility." },
    { operation: "continue-session", state: "verification-needed", reason: "Original project/model, explicit binding, native approval and version capabilities still apply. Accepted, completed and stopped are distinct." },
    ...cliSessionOperations(app.id, input.bot.toolScope, input.modelTools !== false),
  ] }));
  return { scope: "current-bot-and-turn", purpose: "diagnostic-only", connections: [...connections, ...native], files: {
    state: input.bot.computer === "browser" ? "mode-unavailable" : "verification-needed",
    reason: "Local files need the computer bridge and file scope. Full cannot add a missing tool. data_export creates a new file on conflict; use the managed action ledger for recurring logs.",
  }, instruction: "Report the known reason. Unknown is unknown: never invent startup jitter, self-healing, or successful business completion. This snapshot does not grant permissions or prove remote business health." };
}

function cliSessionOperations(id: string, scope: unknown, modelTools: boolean): Operation[] {
  if (id !== "codex" && id !== "claude") return [];
  const operation = (name: string, state: State, reason: string): Operation => ({
    operation: name, tool: id === "codex" ? "codex_threads" : "coding_threads",
    state: !modelTools ? "model-tools-unavailable" : permitsCliControl(scope, id) ? state : "bot-denied", reason,
  });
  return id === "codex" ? [
    operation("queue-message", "confirmation-required", "Supports a bound original Codex CLI session on versions with a queue. Queued means accepted by the queue."),
    operation("read-active-turn", "verification-needed", "Requires access to the same default local App Server as the original CLI."),
    operation("control-active-turn", "confirmation-required", "Append or interrupt the exact active turn on the shared local service."),
  ] : [
    operation("read-background-session", "verification-needed", "Uses Claude Code Agent View after the terminal hands off the session with /bg."),
    operation("stop-background-session", "confirmation-required", "Requires a current Claude Code background session and a matching job ID."),
  ];
}
