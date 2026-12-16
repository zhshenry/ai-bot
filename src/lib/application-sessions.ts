import { applicationRequest, applicationResult } from "../../shared/application-task";
import { visibleMessages } from "@/state/snapshot-navigation";
import type { Bot, Message } from "@/state/store";

export function applicationTask(message: Message, live = false) {
  const request = applicationRequest(message);
  if (!request || !message.tool) return;
  const receipt = applicationResult(request, message.tool);
  return {
    ...request, ...receipt, message,
    status: live && message.tool.ok === undefined ? "pending" as const : receipt.status,
    key: receipt.sessionId ? JSON.stringify([request.app, message.tool.whose?.person, receipt.sessionId])
      : request.app === "weclaw" && (receipt.status === "accepted" || receipt.status === "queued") ? JSON.stringify(["request", message.id]) : undefined,
  };
}

export type ApplicationTask = NonNullable<ReturnType<typeof applicationTask>>;

export function sessionGroups(bot?: Bot) {
  const groups = new Map<string, ApplicationTask[]>();
  if (!bot?.messages?.length) return groups;
  for (const message of visibleMessages(bot)) {
    const task = applicationTask(message);
    if (!task?.key) continue;
    const rounds = groups.get(task.key);
    if (rounds) rounds.push(task);
    else groups.set(task.key, [task]);
  }
  return groups;
}
