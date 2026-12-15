import type { Message } from "@/state/store";

export const messageBody = "项目评审材料已整理好，请查收。我们确认后再同步下一步安排。";
export const mailBody = "你好，交互设计已完成，待确认接口字段。请查阅项目进展，感谢。";
export function communicationRequest(kind: "message" | "mail"): Message {
  const input = kind === "mail" ? { to: ["li.ming@example.com"], cc: ["review@example.com"], bcc: ["archive@example.com"], subject: "项目进展同步", text: mailBody }
    : { service: "im", subcommand: "send-to-user", args: ["--receiver", "li.ming", "--text", messageBody] };
  return { id: `draft-${kind}`, role: "bot", kind: "options", at: 1, card: {
    title: "Confirm the exact operation", subtitle: JSON.stringify(input), options: ["Allow", "Deny"], requestType: "permission",
    requestId: `request-${kind}`, tool: kind === "mail" ? "mcp__welink__WELINK_MAIL_SEND_MESSAGE" : "mcp__welink__WELINK_WRITE",
  } };
}

export function communicationRecord(kind: "message" | "mail"): Message {
  const result = kind === "mail" ? {
    kind: "welink-mail-message", from: { name: "陈晨", address: "chen.chen@example.com" }, to: ["li.ming@example.com"],
    subject: "项目评审意见", text: "以下是本次评审的主要反馈，请结合文档中的标注进行确认。", offset: 0, nextOffset: null,
    attachments: [{ ref: "wm_00000000000000000000000000000001", name: "评审意见.pdf", size: 1258291 }],
  } : { kind: "welink-message", sender: "李明", conversation: "项目沟通群", time: Date.parse("2026-12-15T14:30:00+08:00"), text: "评审意见已补充到文档，请重点查看第二部分。", offset: 0, nextOffset: null };
  return { id: `received-${kind}`, role: "bot", kind: "activity", at: 1, tool: {
    name: kind === "mail" ? "mcp__welink__WELINK_MAIL_GET_MESSAGE" : "mcp__welink__WELINK_READ", ok: true,
    input: JSON.stringify(kind === "mail" ? { ref: "wm_00000000000000000000000000000002" } : { service: "im", subcommand: "query-history-message", args: ["--user-account", "li.ming"] }), output: JSON.stringify(result),
  } };
}
