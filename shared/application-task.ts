import { DESKTOP_APPS } from "./desktop-apps.ts";
import { nativeApp } from "./native-cli.ts";
import { WORKBUDDY_CONTROL_PROBLEMS, type WorkBuddyControlProblem } from "./workbuddy-local.ts";

export type TaskStatus = "created" | "pending" | "accepted" | "queued" | "waiting" | "completed" | "failed" | "stopped" | "unsent" | "unknown";
export interface ApplicationReceipt {
  status: TaskStatus;
  reason?: "invalidArgs" | "writerBusy" | "busy";
  workbuddyProblem?: WorkBuddyControlProblem;
  sessionId?: string;
  pendingSessionId?: string;
}
type Step = { name: string; input?: string; output?: string; ok?: boolean; partial?: boolean; clipped?: boolean; applicationReceipt?: ApplicationReceipt };
type Row = { kind?: string; tool?: Step; relay?: unknown; comm?: unknown; threadRef?: unknown; roomRequest?: unknown; checkBack?: unknown; dataResult?: unknown };
type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | undefined {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return; }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Fields;
}

function identifier(value: unknown) {
  return typeof value === "string" && /^[^\s<>[\]*]{1,256}$/u.test(value) ? value : undefined;
}

export function applicationRequest(row: Row) {
  const tool = row.tool;
  if (row.kind !== "activity" || !tool || row.comm || row.relay || row.threadRef || row.roomRequest || row.checkBack || row.dataResult) return;
  if (!/^(?:run_cli|call_tool|(?:mcp__weclaw__)?WECLAW_(?:SESSION_CREATE|SESSION_SEND|AGENT_TASK)|weclaw_(?:weclaw_)?(?:session_create|session_send|agent_task))$/.test(tool.name)) return;
  const raw = fields(tool.input);
  const call = tool.name === "call_tool" ? raw?.name : tool.name;
  const args = tool.name === "call_tool" ? fields(raw?.arguments) : raw;
  if (!args || typeof call !== "string") return;
  const name = call.replace(/^(?:mcp__weclaw__|weclaw_(?=weclaw_))/, "").toUpperCase();
  const createAgent = name === "WECLAW_SESSION_CREATE";
  const employee = createAgent || name === "WECLAW_SESSION_SEND" || name === "WECLAW_AGENT_TASK";
  const app = employee ? "weclaw" : name === "RUN_CLI" && typeof args.application === "string" ? args.application : "";
  const label = nativeApp(app)?.name ?? DESKTOP_APPS.find(item => item.id === app)?.name;
  const task = createAgent ? args.title : name === "WECLAW_SESSION_SEND" ? args.text : args.task;
  if ((!employee && !label) || typeof task !== "string" || !task.trim()) return;
  const project = createAgent ? args.directory : args.projectPath;
  return { app, label, task: task.trim(), name, creating: args.newConversation === true,
    target: identifier(employee ? args.sessionId : args.threadId), project: typeof project === "string" ? project : undefined };
}

type Request = NonNullable<ReturnType<typeof applicationRequest>>;
export function applicationResult(request: Request, tool: Step): ApplicationReceipt & { response?: string } {
  const unknown = { status: "unknown" } as const;
  if (tool.partial || tool.ok === undefined) return unknown;
  if (!tool.ok && tool.applicationReceipt && (request.app === "codex" || request.app === "codex-desktop")) return tool.applicationReceipt;
  if (tool.clipped) return tool.applicationReceipt ?? unknown;
  const { app, creating, target } = request;
  const envelope = fields(tool.output);
  const body = envelope?.ok === tool.ok && typeof envelope?.result === "string" ? envelope.result : tool.output;
  const output = body === tool.output ? envelope : fields(body);
  if (tool.ok && output?.status === "accepted" && output.application === app && identifier(output.jobId) && output.scope === "this host process")
    return { status: "accepted", sessionId: identifier(output.sessionId) };
  if (app === "workbuddy-desktop" && !tool.ok) {
    const problem = WORKBUDDY_CONTROL_PROBLEMS.find(value => output?.stage === "desktop-connect" && output.status === "not-sent" && output.problem === value
      || body === "WorkBuddy desktop unavailable: " + value
      || value === "restart" && body === "Save work and quit WorkBuddy normally, then retry.");
    if (problem) return { status: "unsent", workbuddyProblem: problem };
  }
  if (app === "weclaw") {
    let receipt = output;
    let failed = !tool.ok;
    for (let i = 0; i < 4 && receipt && !receipt.status; i++) {
      if (receipt.partial) return unknown;
      failed ||= Boolean(receipt.isError) || receipt.ok === false;
      if (failed && request.name === "WECLAW_SESSION_SEND" && fields(receipt.error)?.outcome === "not_started") return { status: "unsent" };
      const content = receipt.content;
      receipt = fields(receipt.result ?? receipt.text ?? (Array.isArray(content) && content.length === 1 ? content[0]?.text : undefined));
    }
    if (failed || !receipt || receipt.partial || receipt.isError || receipt.ok === false || !identifier(receipt.agentId)) return unknown;
    if (request.name === "WECLAW_SESSION_CREATE") {
      if (receipt.status !== "created" || receipt.registration !== "gateway-acknowledged") return unknown;
      return { status: "created", sessionId: receipt.sessionBinding === "mapping-verified" ? identifier(receipt.sessionId) : undefined };
    }
    if (!identifier(receipt.traceId)) return unknown;
    if (receipt.status === "queued" && request.name === "WECLAW_SESSION_SEND") return { status: "queued" };
    if (receipt.status !== "accepted") return unknown;
    if (request.name === "WECLAW_AGENT_TASK") return { status: "accepted" };
    const sessionId = identifier(receipt.sessionId);
    if (!sessionId || sessionId !== receipt.requestedSessionId || target && target !== sessionId || receipt.targetVerification !== "server-session-receipt") return unknown;
    return { status: "accepted", sessionId };
  }

  // Only an explicit create operation wraps model text in a native session receipt.
  const created = creating ? fields(output?.createdConversation) : undefined;
  const engine = !!nativeApp(app);
  const persisted = engine ? created?.scope === "native-engine" : created?.scope === "native-desktop" && created.persisted === true;
  const id = creating ? persisted ? identifier(created?.id) : undefined : target;
  if (app === "codeai-desktop" && creating && created?.scope === "native-desktop" &&
      identifier(created.id) && typeof created.persisted === "boolean" && typeof output?.result === "string") {
    // RC7 marked native success as a tool error if the first index lookup missed the new chat.
    const suffix = "Created a native CodeAI chat with its current default model.";
    const text = output.result;
    const defaultSuccess = text === suffix || text.endsWith("\n\n" + suffix);
    const legacySuccess = !tool.ok && created.execution === undefined && !created.persisted && defaultSuccess &&
      request.project && created.projectPath === request.project &&
      output.instruction === "Native admission was received but persistence is unverified. List native chats before retrying; no replacement was created.";
    const identity = id ? { sessionId: id } : { pendingSessionId: identifier(created.id) };
    if (legacySuccess || tool.ok && created.execution === "completed") {
      const response = defaultSuccess ? text.slice(0, -suffix.length).trimEnd() : text;
      return { status: "completed", ...identity, response };
    }
    if (!tool.ok && (created.execution === "failed" || created.execution === "stopped" || created.execution === "unknown")) {
      return { status: created.execution, ...identity };
    }
    if (created.execution !== undefined) return unknown;
  }
  if (app === "codeai-desktop" && !creating && !tool.ok && target && output?.sessionId === target &&
      (output.execution === "failed" || output.execution === "stopped")) return { status: output.execution, sessionId: target };
  if (engine || app === "codeai-desktop") {
    const response = creating ? output?.result : tool.output;
    if (!tool.ok || creating && (!id || typeof response !== "string")) return unknown;
    return { status: "completed", sessionId: id, response: typeof response === "string" ? response : undefined };
  }
  const result = app === "workbuddy-desktop" && created ? fields(output?.result) : output;
  if (result?.status === "not-sent") return { status: "unsent" };
  if (!id || result?.sessionId !== id) return unknown;
  const status = result.status === "waiting-user" ? "waiting" : result.status === "completed" && tool.ok ? "completed"
    : result.status === "failed" || result.status === "stopped" ? result.status : "unknown";
  return { status, sessionId: id, response: typeof result.response === "string" ? result.response : undefined };
}
