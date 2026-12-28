import { allowsTool, canUseMcpServer, parseToolScope } from "../shared/tool-scope.ts";
import { localConnectorAllows } from "./desktop-apps/connector.ts";
import { nativeOfficeApp } from "../shared/native-office.ts";
import { isWorkBuddyServer } from "../shared/workbuddy.ts";
import { isCodeAIServer } from "../shared/codeai.ts";
import { isDesktopPeerServer } from "../shared/desktop-peer.ts";
import { hostedReadTools, hostedToolAllowed, managedHostedMcpId } from "../shared/hosted-mcp.ts";
import { EMAIL_READ_TOOL_NAMES } from "../shared/email.ts";
import { activeConnector, connectorAllows } from "./connector-packages/runtime.ts";
import { officeToolAllowed } from "./native-office/enterprise.ts";
import { permitsCliControl, permitsCliSessionRead } from "./native-cli-control.ts";

type State = "available" | "bot-denied" | "connection-disabled" | "authorization-needed" | "confirmation-required" | "verification-needed" | "mode-unavailable" | "model-tools-unavailable";
interface Operation { operation: string; tool?: string; state: State; reason?: string }
export function connectorCapabilities(input: {
  servers: Record<string, unknown>; bot: { id?: string; mcpServers?: string[]; toolScope?: unknown; computer?: string | null };
  desktopState?(name: string): { history: boolean; live: boolean; onDemand?: boolean; checkin?: boolean };
  directUser: boolean; workbuddyRoutine?: boolean; desktopRoutines?: string[]; modelTools?: boolean; nativeApps?: Array<{ id: string; name: string }>;
}) {
  const connections: Array<{ connection: string; family: string; operations: Operation[] }> = [];
  for (const [name, raw] of Object.entries(input.servers)) {
    if (!raw || typeof raw !== "object") continue;
    if ("bot" in raw && typeof raw.bot === "string" && raw.bot !== input.bot.id) continue;
    if (input.bot.mcpServers && !input.bot.mcpServers.includes(name)) continue;
    const server = raw as { type?: string; enabled?: boolean; url?: string; args?: unknown[]; command?: string };
    const desktop = isWorkBuddyServer(server) ? "workbuddy-desktop" : isCodeAIServer(server) ? "codeai-desktop"
      : isDesktopPeerServer(server) ? name : undefined;
    const office = nativeOfficeApp(server);
    const hosted = managedHostedMcpId(server);
    const tools = hosted ? activeConnector(hosted)?.tools ?? [] : [];
    const reads = hosted ? hostedReadTools(hosted, tools) : [];
    const writes = hosted !== "amap" && tools.includes("read") && tools.includes("write");
    const scope = hosted && parseToolScope(input.bot.toolScope);
    const allow = scope?.ok && scope.scope?.allow;
    const prefix = `mcp:${name}:`;
    const named = allow && !allow.includes(prefix + "*") ? allow.filter(value => value.startsWith(prefix)).map(value => value.slice(prefix.length)) : undefined;
    const mail = name === "email" && server.args?.some(value => typeof value === "string" && /(?:^|[/\\])harness-mcp-proxy\.(?:ts|js)$/.test(value));
    const gate = (operation: string, tool: string | undefined, state: State, reason?: string): Operation => {
      const transaction = operation === "transaction" || hosted === "mcd" || hosted === "luckin";
      const candidates = !hosted ? undefined : transaction ? named?.filter(op => !reads.includes(op))
        : operation === "query" || !writes ? reads : named?.filter(op => hostedToolAllowed(hosted, tools, op));
      const disabled = desktop ? !localConnectorAllows(desktop, tool?.startsWith("APP_CHECKIN_") ? "checkin" : "session")
        : office === "tmeet" ? !connectorAllows(office, "read") || tool === "TMEET_WRITE" && !connectorAllows(office, "write")
        : office && tool ? !officeToolAllowed(office, tool)
        : hosted ? transaction ? !writes : !reads.length && !writes
        : mail && (!connectorAllows("email", "read") || tool === "EMAIL_SEND_MESSAGE" && !connectorAllows("email", "send"));
      const available = input.modelTools === false ? "model-tools-unavailable" : server.enabled === false || disabled ? "connection-disabled"
        : !canUseMcpServer(input.bot.toolScope, name, candidates) || tool && !allowsTool(input.bot.toolScope, { kind: "mcp", server: name, name: tool }) ? "bot-denied" : state;
      return { operation, ...(tool ? { tool } : {}), state: available, ...(available === state && reason ? { reason } : {}) };
    };
    let family = "mcp", operations: Operation[];
    const sessions = (state: ReturnType<NonNullable<typeof input.desktopState>> | undefined) => {
      const read = !state ? "verification-needed" : state.history ? "available" : "authorization-needed";
      const detail = !state ? "Verify the desktop connection." : !state.history ? "Enable conversations in Apps. Check-in alone cannot read chats." : state.onDemand && !state.live ? "Desktop starts when needed. WorkBuddy saved history reads do not launch it." : "Saved history does not establish live status.";
      return [gate("list-sessions", "DESKTOP_SESSION_LIST", read, detail), gate("read-sessions", "DESKTOP_SESSION_READ", read, detail),
        gate("read-live-session", "DESKTOP_SESSION_READ", state && !state.live && !state.onDemand ? "authorization-needed" : "verification-needed", "Use the original Desktop service for live status. No execution grant or binding is required."),
        gate("native-session-control", undefined, !allowsTool(input.bot.toolScope, { kind: "native", name: "run_cli" }) ? "bot-denied" : state && !state.live && !state.onDemand ? "authorization-needed" : "verification-needed", "Resolve the exact chat and project. Native approvals remain in the app. Confirm rename/delete/stop. Never replay unknown writes.")];
    };
    if (name === "workbuddy-desktop" && isWorkBuddyServer(server)) {
      family = "workbuddy"; operations = sessions(input.desktopState?.(name));
    } else if (isWorkBuddyServer(server)) {
      family = "workbuddy";
      const canClaim = input.directUser || input.workbuddyRoutine;
      operations = [gate("checkin-status", "APP_CHECKIN_STATUS", "available", "Check-in only. For chats look for workbuddy-desktop or request_workbuddy_history. Respect explicit role restrictions."), gate("claim-checkin", "APP_CHECKIN_CLAIM", canClaim ? "available" : "authorization-needed", canClaim ? undefined : "Ask the person in a direct chat to schedule WorkBuddy check-in. The app binds the request to the Bot and connected account.")];
    } else if (isDesktopPeerServer(server)) {
      family = name; const claim = input.directUser || input.desktopRoutines?.includes(name);
      const state = input.desktopState?.(name);
      operations = sessions(state);
      if (name !== "officeace-desktop") operations.push(gate("checkin-status", "APP_CHECKIN_STATUS", state?.checkin === false ? "authorization-needed" : "available"), gate("claim-checkin", "APP_CHECKIN_CLAIM", state?.checkin !== false && claim ? "available" : "authorization-needed", "Independent check-in does not open Desktop. A direct automatic check-in request binds this Bot, app, account and schedule."));
    } else if (office) {
      family = office;
      operations = family === "tmeet"
        ? [gate("read-meetings", "TMEET_READ", "available", "Tencent Meeting 腾讯会议 schedules, recordings, minutes, todos, transcripts, reports and events. Use scheduled reads for reminders and recaps."),
          gate("manage-meetings", "TMEET_WRITE", input.directUser ? "confirmation-required" : "mode-unavailable", "Each booking, update or cancellation requires explicit confirmation in a direct chat.")]
        : family === "welink"
        ? [gate("read-office", "WELINK_READ", "available"), gate("write-office", "WELINK_WRITE", "confirmation-required", "Every write needs confirmation, including Full. Recovery retries reads only."),
          gate("send-mail", "WELINK_MAIL_SEND_MESSAGE", "confirmation-required", "Check the mailbox and recipients. Sending requires a separate grant and confirmation.")]
        : [gate("list-models", "WECLAW_AGENT_MODELS", "available"),
          gate("read-materials", "WECLAW_MEETING_CONTENT", "available"),
          gate("read-transcript", "WECLAW_TRANSCRIPT", "verification-needed", "Verify the exact meeting and available transcript."),
          gate("submit-task", "WECLAW_AGENT_TASK", "confirmation-required", "Keep the original agent, session and trace. Acceptance alone leaves the task pending."),
          gate("task-status", "WECLAW_TASK_STATUS", "verification-needed", "Use the original trace. Session idle or another task's result cannot establish completion."),
          gate("list-sessions", "WECLAW_SESSION_LIST", "verification-needed", "Keep agent and session identity together."),
          gate("read-sessions", "WECLAW_SESSION_READ", "verification-needed", "Verify live status separately from saved history."),
          gate("create-session", "WECLAW_SESSION_CREATE", "confirmation-required", "Requires the live native service. The project is optional."),
          gate("continue-session", "WECLAW_SESSION_SEND", "confirmation-required", "Continue only the exact agent and session. Never resend an unknown submission."),
          gate("stop-session", "WECLAW_SESSION_STOP", "confirmation-required", "Check the exact task after cancellation. An abort receipt alone leaves the outcome unknown.")];
    } else if (isCodeAIServer(server)) {
      family = "codeai"; operations = [gate("read-sessions", "DESKTOP_SESSION_READ", "available", "Saved history is readable. This adapter does not expose a verified live foreground-status query; binding does not add it."), gate("continue-session", undefined, "verification-needed", "Resolve the original chat and project; the app prepares its internal association and uses the app default unless model/effort is requested."), gate("create-session", undefined, allowsTool(input.bot.toolScope, { kind: "native", name: "run_cli" }) ? "available" : "bot-denied", "Explicit newConversation and an existing projectPath create a native chat with optional model/effort.")];
    } else {
      family = hosted ?? (mail ? "email" : "mcp");
      if (family === "email") operations = [
        ...EMAIL_READ_TOOL_NAMES.map(tool => gate("read-mail", tool, "available")),
        gate("send-mail", "EMAIL_SEND_MESSAGE", "verification-needed", "SMTP availability is separate from IMAP. Accepted, rejected, sent-copy and final delivery are different facts.")];
      else if (family === "amap") operations = [gate("query", undefined, "verification-needed", "Discover available map and route queries. Ride booking uses a separate connection.")];
      else if (family === "gmail") operations = [gate("mail-operations", undefined, "verification-needed", "Discover actual tools and OAuth scope. Provider confirmation, when requested, requires Allow once; Full does not replace it.")];
      else if (family === "github") operations = [gate("repository-operations", undefined, "verification-needed", "Discover actual tools and verify PAT/repository scope; no blanket background grant is implied.")];
      else if (["amap-ride", "didi", "mcd", "luckin"].includes(family)) operations = [
        reads.length ? gate("query", undefined, "verification-needed", "Discover the service's actual query tools.")
          : gate("query", undefined, "confirmation-required", "No verified read-only actions. Confirm the exact operation before use."),
        gate("transaction", undefined, "confirmation-required", "Query, claim, order, cancel, payment and fulfillment are separate. Preserve native and AI Bot confirmations; unknown writes must not be replayed.")];
      else operations = [gate("tools", undefined, "verification-needed", "Use MCP directory discovery. A hidden, budgeted or starting tool is not proof it is unsupported. Connection configuration and health do not prove a business action succeeded.")];
    }
    connections.push({ connection: name, family, operations });
  }
  const native: typeof connections = (input.nativeApps ?? []).map(app => ({ connection: app.id, family: "coding-agent", operations: [
    { operation: "read-sessions", tool: (app.id === "codex" || app.id === "codex-desktop") && allowsTool(input.bot.toolScope, { kind: "native", name: "codex_threads" }) ? "codex_threads" : "coding_threads", state: input.modelTools === false ? "model-tools-unavailable" : permitsCliSessionRead(input.bot.toolScope, app.id) ? "available" : "bot-denied", reason: "Saved history does not prove live execution. Reuse the exact target already resolved in the dialogue; reading needs no binding." },
    { operation: "create-session", tool: "run_cli", state: input.modelTools === false ? "model-tools-unavailable" : allowsTool(input.bot.toolScope, { kind: "native", name: "run_cli" }) ? "available" : "bot-denied", reason: "A new persistent native-engine session requires explicit projectPath and its first task; this does not prove Desktop-window visibility." },
    { operation: "continue-session", tool: "run_cli", state: input.modelTools === false ? "model-tools-unavailable" : allowsTool(input.bot.toolScope, { kind: "native", name: "run_cli" }) && permitsCliSessionRead(input.bot.toolScope, app.id) ? "verification-needed" : "bot-denied", reason: app.id === "codex" || app.id === "codex-desktop" ? "Use models for Codex options. run_cli accepts explicit model/effort on creation or next idle turn. Keep project, provider and approvals. Otherwise retain native defaults or resume the saved model." : app.id === "codeai-desktop" ? "Use models for the current CodeAI provider. Request model/effort with the first task or next idle turn only. Otherwise use the app default. Check fallback notices." : "The app prepares the internal association for the unambiguous target. Original project/model, native approval and version capabilities still apply. Accepted, completed and stopped are distinct." },
    ...cliSessionOperations(app.id, input.bot.toolScope, input.modelTools !== false),
  ] }));
  return { scope: "current-bot-and-turn", purpose: "diagnostic-only", connections: [...connections, ...native], files: {
    state: input.bot.computer === "browser" ? "mode-unavailable" : "verification-needed",
    reason: "Local files need the computer bridge and file scope. Full cannot add a missing tool. data_export creates a new file on conflict; use the managed action ledger for recurring logs.",
  }, instruction: "Report the known reason. Unknown is unknown: never invent startup jitter, self-healing, or successful business completion. This snapshot does not grant permissions or prove remote business health." };
}

function cliSessionOperations(id: string, scope: unknown, modelTools: boolean): Operation[] {
  if (id !== "codex" && id !== "codex-desktop" && id !== "codeai-desktop" && id !== "claude" && id !== "grok" && id !== "cursor" && id !== "hermes" && id !== "pi" && id !== "deepseek") return [];
  const operation = (name: string, state: State, reason: string): Operation => ({
    operation: name, tool: (id === "codex" || id === "codex-desktop") && allowsTool(scope, { kind: "native", name: "codex_threads" }) ? "codex_threads" : "coding_threads",
    state: !modelTools ? "model-tools-unavailable" : (name.startsWith("read-") ? permitsCliSessionRead(scope, id) : permitsCliControl(scope, id)) ? state : "bot-denied", reason,
  });
  if (id === "pi" || id === "deepseek") return [
    operation("read-live-sessions", "verification-needed", "Requires the opt-in bridge loaded in the original Pi process or DSH Host. Status needs read permission, not binding or execution grants."),
    operation("control-active-turn", "confirmation-required", "Enable the verified original-process bridge, then use its current sessionKey/runtimeKey. Native approvals remain in the original app; unknown writes are not replayed."),
  ];
  if (id === "grok" || id === "cursor" || id === "hermes") return [
    operation("read-live-sessions", "verification-needed", id === "hermes" ? "Requires gateway attach to the existing local gateway with the same profile, instance and authority epoch. Older gateways may not expose it." : "Requires the connected Grok CLI shared leader. Legacy Cursor versions may not expose this protocol."),
    operation("rename-delete-session", "confirmation-required", "Use a current status sessionKey and confirm the chosen original chat. Running sessions cannot be deleted."),
    operation("control-active-turn", "confirmation-required", id === "hermes" ? "Status supplies runtimeKey and native execution generation. Instructions queue at a native safe point; interrupt holds queued work. Unknown writes are not retried." : "Status supplies runtimeKey for the selected session. Mid-turn instructions need the native steer setting and a safe point; unknown writes are not retried."),
  ];
  const rename = operation("rename-session", "confirmation-required", "Confirm the original chat and title. Verify native readback. Never replay unknown results.");
  if (id === "codex-desktop") return [rename,
    operation("read-live-sessions", "verification-needed", "Use overview for verified work and status for one session. Independent windows may be outside the shared service. Do not use active_list or assume idle."),
  ];
  if (id === "codeai-desktop") return [rename];
  return id === "codex" ? [
    rename,
    operation("queue-message", "confirmation-required", "Supports a bound original Codex CLI session on versions with a queue. Queued means accepted by the queue."),
    operation("read-active-turn", "verification-needed", "Requires access to the same default local App Server as the original CLI."),
    operation("control-active-turn", "confirmation-required", "Append or interrupt the exact active turn on the shared local service."),
  ] : [
    operation("read-background-session", "verification-needed", "Uses Claude Code Agent View after the terminal hands off the session with /bg."),
    operation("stop-background-session", "confirmation-required", "Requires a current Claude Code background session and a matching job ID."),
  ];
}
