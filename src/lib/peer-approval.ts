import { en } from "@/locales";
import type { Message } from "@/state/store";
import { t } from "./i18n";
import { toolLabel } from "./tool-label";

type Tool = NonNullable<Message["tool"]>;
type Approval = NonNullable<Tool["peerApproval"]>;

export function approvalAction(tool?: string): string {
  if (!tool || !/^[\w.-]+$/.test(tool) || Object.hasOwn(Object.prototype, tool)) return t("approval.tool.useTool");
  const checkin = /^mcp__(workbuddy|qoder_cn|trae_cn)__APP_CHECKIN_(STATUS|CLAIM)$/.exec(tool);
  if (checkin) {
    const service = checkin[1] === "workbuddy" ? "WorkBuddy" : checkin[1] === "qoder_cn" ? "Qoder CN" : "Trae CN";
    return checkin[2] === "STATUS" ? t("chat.peerApproval.checkStatus", { service }) : t("chat.peerApproval.claim", { service });
  }
  return toolLabel(tool);
}

// Older receipts kept the pending notice code even after the server replaced its fallback text.
export function peerApproval(tool: Tool): Approval | undefined {
  if (tool.peerApproval) return tool.peerApproval;
  if (tool.nameCode !== "chat.notice.waitingApprovalElsewhere") return;
  if (tool.ok === undefined) return { status: "pending" };
  if (tool.ok) return { status: "approved" };
  const who = `@${tool.nameParams?.name}`;
  const matches = (key: "server.teammates.noApprovalInTime" | "server.teammates.requestDenied") =>
    tool.name === t(key, { who }) || tool.name === en[key].replace("{who}", () => who);
  return { status: matches("server.teammates.noApprovalInTime") ? "timeout" : matches("server.teammates.requestDenied") ? "denied" : "closed" };
}

export function legacyRetry(previous: Message, next: Message): Approval | undefined {
  const tool = previous.tool;
  if (!tool || tool.peerApproval || peerApproval(tool)?.status !== "timeout" || !previous.threadRef
    || previous.threadRef.threadId !== next.threadRef?.threadId || previous.threadRef.botId !== next.threadRef.botId) return;
  const who = tool.nameParams?.name;
  const question = next.tool?.nameParams?.question;
  if (typeof who !== "string" || typeof question !== "string" || next.tool?.nameParams?.name !== who) return;
  const actions = /“.*”/.exec(question)?.[0] ?? (question.length === 180 ? /“.+$/.exec(question)?.[0] : undefined);
  if (!actions) return;
  const matches = (text: string) => question === text || (question.length === 180 && text.startsWith(question));
  for (const key of ["server.teammates.approvalAsk.one", "server.teammates.approvalAsk.many"] as const) {
    if (matches(t(key, { who, actions })) || matches(en[key].replace("{who}", () => who).replace("{actions}", () => actions))) {
      return { status: "timeout", tool: /^“([\w.-]+)(?=:|”)/.exec(actions)?.[1] };
    }
  }
}
