import type { Message } from "@/state/store";
import { isToolStep } from "./activity-runs";
import { communicationDraft } from "./communication-card-data";
import { isToolApproval } from "./tool-approvals";
import { localDay } from "./transcript-derivations";

export type ApprovalReview = {
  id: string; reason: string; tool?: string;
  service?: "github" | "browser"; reused?: boolean; failed?: boolean;
};

function direct(message: Message) {
  return message.role === "bot" && !message.inbox && !message.relay && !message.automation && !message.from &&
    !message.peerAsk && !message.botExchange && !("workThreadId" in message);
}

function reviewNotice(message: Message) {
  const activity = message.kind === "activity" && message.role === "bot" ? message.tool : undefined;
  if (!activity?.name.startsWith("notice: ") || activity.ok === false || activity.gitReceipt || message.dataResult) return;
  const { nameCode, nameParams } = activity;
  if (nameCode) {
    if (!["server.toolReview.allowed", "server.toolReview.ask", "server.toolReview.deny"].includes(nameCode) ||
      typeof nameParams?.reason !== "string" || typeof nameParams.tool !== "string") return;
    return { automatic: nameCode === "server.toolReview.allowed", reason: nameParams.reason, tool: nameParams.tool };
  }
  const legacy = /^notice: (Automatic review: (?:allow|ask|deny)\. |自动审核已通过。|自动审核需要你确认。|自动审核未通过，请你决定。)(.+)$/su.exec(activity.name);
  if (legacy) return { automatic: legacy[1] === "Automatic review: allow. " || legacy[1] === "自动审核已通过。", reason: legacy[2]!, tool: undefined };
}

export function automaticReview(message: Message) {
  return reviewNotice(message)?.automatic === true;
}

function source(message: Message) {
  if (message.requestMessageId || message.turnId) return JSON.stringify([message.requestMessageId, message.turnId, localDay(message.at)]);
}

export function groupApprovalReviews(messages: readonly Message[], showTools: boolean, boundaries: readonly (string | undefined | null)[] = []) {
  const groups = new Map<string, ApprovalReview[] | null>();
  const failures = new Set<string>();
  const execution = (message: Message, id: string) => JSON.stringify([message.requestMessageId, message.turnId, id]);
  for (const message of messages) {
    if (message.tool?.ok === false && message.tool.itemId && direct(message) && isToolStep(message)) {
      failures.add(execution(message, message.tool.itemId));
    }
  }
  let previous: { key: string; records: ApprovalReview[] } | undefined;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (boundaries.includes(message.id)) previous = undefined;
    const review = reviewNotice(message);
    if (review?.automatic && !showTools) {
      groups.set(message.id, null);
      continue;
    }
    if (!review || !direct(message)) {
      if (showTools || !isToolStep(message)) previous = undefined;
      continue;
    }
    const key = source(message);
    if (!review.automatic) {
      previous = undefined;
      const next = messages[i + 1], card = next?.card;
      if (next && card && key && source(next) === key && !boundaries.includes(next.id) && direct(next) &&
        isToolApproval(next) && !card.yourComputer && !card.approvalScope && !communicationDraft(next) &&
        card.held && card.held === review.reason && (review.tool === undefined || card.tool === review.tool) &&
        card.answeredBy?.kind !== "worker" && card.answeredBy?.kind !== "bot") {
        groups.set(message.id, null);
      }
      continue;
    }
    const record: ApprovalReview = { id: message.id, reason: review.reason, tool: review.tool };
    const params = message.tool?.nameParams;
    if (key && typeof params?.callId === "string" && failures.has(execution(message, params.callId))) record.failed = true;
    if (review.tool) {
      if (params?.service === "github" || params?.service === "browser") record.service = params.service;
      if (record.service === "github" && params?.reused === 1) record.reused = true;
    }
    if (key && previous?.key === key) {
      previous.records.push(record);
      groups.set(message.id, null);
    } else {
      const records = [record];
      groups.set(message.id, records);
      previous = key ? { key, records } : undefined;
    }
  }
  return groups;
}
