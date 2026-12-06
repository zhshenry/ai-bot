import type { Message, OptionCardData } from "@/state/store";
import { isToolStep } from "./activity-runs";
import { localDay } from "./transcript-derivations";

export function fileApprovalTargets(tool: string | undefined, detail: string): string[] {
  if (!tool || !/^mcp__computer__(?:trash_files|restore_file_revision|write_file)$/u.test(tool)) return [];
  try {
    const value = JSON.parse(detail);
    const paths = tool.endsWith("__trash_files") ? value.files?.map((file: { path?: unknown }) => file?.path) : [value.path, value.destination_path];
    return Array.isArray(paths) ? [...new Set(paths.filter((path): path is string => typeof path === "string" && path.length > 0))] : [];
  } catch { return []; }
}

export function isToolApproval(message: Message): boolean {
  const card = message.kind === "options" ? message.card : undefined;
  return Boolean(card?.requestId && card.tool && card.requestType !== "question" && !card.autoApplied &&
    !card.routineRequest && !card.skillRequest && !card.profileRequest && !card.modelRequest && !card.teamSetupRequest &&
    !card.mcpRequest && !card.lendingLift && !card.computerAsk && !card.folderAccess && !card.outboundRequest &&
    !card.waitRequest && !card.webhookRequest && !card.appTriggerRequest && !card.appSettingRequest && !card.teamMemoryRequest && !card.quotaSwitch);
}

export function toolApprovalState(card: OptionCardData): "pending" | "allowed" | "denied" | "expired" | "cancelled" {
  return card.stopped ? "cancelled" : card.expired || card.answered === "unavailable" ? "expired" : card.dismissed && card.answered !== "allow" ? "cancelled" : card.answered ? card.answered === "allow" ? "allowed" : "denied" : "pending";
}

export function groupToolApprovals(messages: readonly Message[], showToolCalls: boolean, boundaries: readonly (string | null | undefined)[] = [], sourceMessages: readonly Message[] = messages): Map<string, Message[] | null> {
  const grouped = new Map<string, Message[] | null>();
  const requests = new Map<string, string | undefined>();
  for (const message of sourceMessages) {
    const person = message.role === "user" && message.kind === "text" && !message.automated && !message.automation && !message.peerAsk && !message.from && !message.inbox;
    requests.set(message.id, message.requestMessageId ?? (person ? message.id : message.parentId ? requests.get(message.parentId) : undefined));
  }
  let previous: { key: string; rows: Message[]; ids: Set<string> } | undefined;
  for (const message of messages) {
    if (!isToolApproval(message)) {
      if (showToolCalls || !isToolStep(message)) previous = undefined;
      continue;
    }
    const card = message.card!;
    const request = requests.get(message.id);
    const scoped = (card.yourComputer || card.approvalScope === "local-computer") && !message.inbox && !message.relay && !message.automation && !message.from && !message.peerAsk;
    const key = scoped && toolApprovalState(card) !== "pending" && (request || message.turnId)
      ? JSON.stringify([request, message.turnId, localDay(message.at)]) : undefined;
    const anotherGrant = card.yourComputer && previous?.rows.some((one) => one.card?.yourComputer && one.card.requestId !== card.requestId);
    if (key && previous?.key === key && !boundaries.includes(message.id) && !anotherGrant) {
      if (!previous.ids.has(card.requestId!)) previous.rows.push(message);
      previous.ids.add(card.requestId!);
      grouped.set(message.id, null);
    } else {
      const rows = [message];
      grouped.set(message.id, rows);
      previous = key ? { key, rows, ids: new Set([card.requestId!]) } : undefined;
    }
  }
  return grouped;
}

export function toolApprovalPurpose(message: Message, messages: readonly Message[]): string | undefined {
  const byId = new Map(messages.map((one) => [one.id, one]));
  let current: Message | undefined = message;
  const visited = new Set<string>();
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.role === "user") return current.kind === "text" && !current.automated && !current.automation && !current.peerAsk && !current.from && !current.inbox ? current.text : undefined;
    current = byId.get(current.requestMessageId ?? current.parentId ?? "");
  }
}
