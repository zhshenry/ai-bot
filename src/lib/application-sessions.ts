import { applicationRequest, applicationResult } from "../../shared/application-task";
import type { CodingSessionView } from "../../shared/coding-sessions";
import { visibleMessages } from "@/state/snapshot-navigation";
import type { Bot, Message } from "@/state/store";

const inspectable = new Set(["codex", "codex-desktop", "claude", "grok", "cursor", "deepseek", "pi", "hermes"]);

function confirmedLater(messages: Message[], start: Message, id: string, project: string) {
  if (!start.turnId) return false;
  const index = messages.findIndex(row => row.id === start.id);
  if (index < 0) return false;
  for (let i = index + 1; i < messages.length; i++) {
    const row = messages[i], tool = row.tool;
    if (row.turnId !== start.turnId || row.kind !== "activity" || !tool?.ok || tool.clipped || tool.partial ||
        tool.whose?.person !== start.tool?.whose?.person || !tool.output ||
        !["codeai_desktop_session_read", "codeai_desktop_session_list"].includes(tool.name)) continue;
    try {
      const data = JSON.parse(tool.output);
      const rows = tool.name === "codeai_desktop_session_read" ? [data] : data?.sessions;
      if (Array.isArray(rows) && rows.some(item => item?.sessionId === id && item.projectPath === project)) return true;
    } catch { continue; }
  }
  return false;
}

export function applicationTask(message: Message, live = false, bot?: Bot) {
  const request = applicationRequest(message);
  if (!request || !message.tool) return;
  const receipt = { ...applicationResult(request, message.tool) };
  if (message.tool.ok === undefined && !request.creating && request.target && inspectable.has(request.app)) {
    receipt.sessionId = request.target;
  }
  if (request.app === "codeai-desktop" && request.creating && request.project && receipt.pendingSessionId && bot?.messages &&
      confirmedLater(visibleMessages(bot), message, receipt.pendingSessionId, request.project)) {
    receipt.sessionId = receipt.pendingSessionId;
    delete receipt.pendingSessionId;
  }
  return {
    ...request, ...receipt, message,
    status: live && message.tool.ok === undefined ? "pending" as const : receipt.status,
    key: receipt.sessionId ? JSON.stringify([request.app, message.tool.whose?.person, receipt.sessionId])
      : request.app === "weclaw" && (receipt.status === "accepted" || receipt.status === "queued") ? JSON.stringify(["request", message.id]) : undefined,
  };
}

export type ApplicationTask = NonNullable<ReturnType<typeof applicationTask>>;

export function canInspectSession(task: ApplicationTask) {
  return !!task.sessionId && inspectable.has(task.app) && task.status !== "unsent";
}

export function sessionActions(view?: CodingSessionView, now = Date.now()) {
  if (!view?.token || view.outcome === "unverified" || !["running", "waiting"].includes(view.state)
    || !Number.isFinite(view.observedAt) || view.observedAt > now + 5000 || view.observedAt + 60000 <= now) return [];
  return view.actions.filter(action => action === "track" ? !view.tracking : action === "untrack" ? view.tracking
    : action === "stop" || view.state === "running" && (action === "steer" || action === "queue"));
}

export function weclawCreations(messages: Message[]) {
  const pending = new Map<string, Message>();
  const pairs = new Map<string, Message>();
  for (const row of messages) {
    if (row.role === "user" || row.turnTerminal) pending.clear();
    if (!row.turnId || row.kind !== "activity" || !row.tool || row.reaction || !/weclaw|^call_tool$/i.test(row.tool.name)) continue;
    const request = applicationRequest(row);
    if (request?.name !== "WECLAW_SESSION_CREATE" && request?.name !== "WECLAW_SESSION_SEND") continue;
    const created = request.name === "WECLAW_SESSION_CREATE";
    const id = request.target && !created ? request.target : applicationResult(request, row.tool).sessionId;
    if (!id) continue;
    const key = JSON.stringify([row.turnId, row.role, row.from?.botId, row.tool.whose?.person, row.tool.whose?.app, id]);
    if (created) pending.set(key, row);
    else {
      const first = pending.get(key);
      if (first) pairs.set(row.id, first);
      pending.delete(key);
    }
  }
  return pairs;
}

export function sessionGroups(bot?: Bot) {
  const groups = new Map<string, ApplicationTask[]>();
  if (!bot?.messages?.length) return groups;
  const messages = visibleMessages(bot);
  const pairs = weclawCreations(messages);
  for (const message of messages) {
    const task = applicationTask(message, false, bot);
    const creation = pairs.get(message.id);
    if (task && creation) task.key = applicationTask(creation)?.key;
    if (!task?.key) continue;
    const rounds = groups.get(task.key);
    if (rounds) {
      rounds.push(task);
      groups.delete(task.key);
    }
    groups.set(task.key, rounds ?? [task]);
  }
  return groups;
}
