import type { Message } from "@/state/store";
import { communicationDraft } from "./communication-card-data";
import { isToolApproval } from "./tool-approvals";

function routineTrigger(line: NonNullable<Message["automation"]>) {
  return line.trigger === "schedule" || line.trigger === "manual" || line.trigger === "startup";
}

export function isRoutineReport(message: Message) {
  const line = message.automation;
  return !!line && !line.copyOf && !message.card && message.kind === "text" && routineTrigger(line);
}

export function isRoutineApproval(message: Message) {
  const line = message.automation;
  return Boolean(line?.copyOf && line.runId && line.executionThreadId && routineTrigger(line) && !("workThreadId" in message) &&
    !message.inbox && !message.relay && !message.from && !message.peerAsk && isToolApproval(message) && !communicationDraft(message));
}

export function groupRoutineApprovals(messages: readonly Message[]) {
  const runs = new Map<string, Message[]>();
  const rows = new Map<string, Message[] | null>();
  for (const message of messages) {
    const line = message.automation;
    if (!line || message.role !== "bot" || message.inbox || message.from || message.relay) continue;
    const key = JSON.stringify([line.runId, line.routineId, line.executionThreadId]);
    const tools = runs.get(key);
    if (isRoutineApproval(message)) {
      rows.set(message.id, null);
      if (tools) tools.push(message);
      else runs.set(key, [message]);
    } else if (tools && isRoutineReport(message)) {
      rows.set(message.id, tools);
      runs.delete(key);
    }
  }
  for (const tools of runs.values()) rows.set(tools.at(-1)!.id, tools);
  return rows;
}
