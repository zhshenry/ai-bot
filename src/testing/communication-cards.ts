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

export function communicationHistory(): Message {
  const row = communicationRecord("message");
  const lines = [
    "新版方案我看过了，首页还有两个细节想确认。", "明天例会上一起看吧。", "需要邀请开发同事吗？", "需要，把前端同事也加上。",
    "我先按原来的时间发了邀请。", "明天上午大家有培训，可能需要改时间。", "改下午怎么样？", "你看看还有哪间会议室空着。",
    "下午 3 点我有空。原来的会议室还空着吗？", "原来的会议室被订了，302 会议室还空着。", "那边能投屏吗？", "可以，有投影和白板。要我更新会议邀请吗？",
  ];
  const items = lines.map((preview, i) => {
    const isSelf = i < 8 ? i % 2 === 1 : i % 2 === 0;
    return { id: String(i), senderName: isSelf ? undefined : "林晓", sender: isSelf ? "zhang.wei" : "li.ming", isSelf, preview, time: new Date(2026, 11, 16, 10, 13 + i).getTime() };
  });
  row.tool!.output = JSON.stringify({ kind: "welink-messages", conversationName: "林晓", conversation: "user:li.ming", items: items.reverse() });
  return row;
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

export function communicationQueries(mail = false): Message[] {
  const at = (minute: number) => new Date(2026, 11, 16, 10, minute).getTime();
  const row = (id: string, output: object): Message => {
    const message = communicationRecord(mail ? "mail" : "message");
    message.tool!.output = JSON.stringify({ accountKey: "fixture", ...output });
    if (mail) message.tool!.name = "mcp__welink__WELINK_MAIL_LIST_MESSAGES";
    return { ...message, id, turnId: "office" };
  };
  if (mail) return [row("mail-list", { kind: "welink-mail-messages", coverage: { complete: false }, items: [
    { id: "reply", conversationId: "meeting", from: "林晓", time: at(30), subject: "回复：项目评审", preview: "会议邀请已更新。", bodyKey: "mail-key" },
    { id: "original", conversationId: "meeting", from: "陈晨", time: at(18), subject: "项目评审", preview: "明天下午 3 点讨论项目进展。" },
  ] })];
  const history = communicationHistory();
  return [
    row("empty", { kind: "welink-messages", conversation: "user:quiet", items: [] }),
    ...["设计讨论", "产品周会", "开发团队"].map((conversationName, index) => row("query-" + index, {
      kind: "welink-messages", conversationName, conversation: "group:" + index,
      items: [{ id: "1", sender: "陈晨", time: at(10 + index), preview: ["文档已更新。", "会议时间已确认。", "新版本已提交测试。"][index] }],
    })),
    row("history", JSON.parse(history.tool!.output!)),
    row("team", { kind: "welink-messages", conversationName: "数据使能组", conversation: "group:team", coverage: { complete: false, reason: "more-messages" }, items: [
      { id: "3", sender: "zhang.san", senderName: "张三", time: at(30), preview: "请大家在今天下班前提交绩效自评。" },
      { id: "2", sender: "zhang.wei", isSelf: true, time: at(28), preview: "好的，我会按时提交。", quotedText: "今天截止" },
      { id: "1", sender: "zhang.san", senderName: "张三", time: at(26), preview: "本周绩效安排", readRequired: true, bodyKey: "team-key" },
    ] }),
  ];
}
