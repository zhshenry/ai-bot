import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { noticeFailure, runtimeNoticeTool } from "../../server/chat-notices";
import type { Message } from "../state/store";
import { RelayLabel } from "../components/InboxLine";
import { acpStopFailure } from "../../server/drivers/acp/failure-words";
import { stopCause, stopFailure } from "../../server/drivers/engine-errors";
import { unsupportedCallsFailure, unsupportedCallsNotice } from "../../server/drivers/codex-unsupported-calls";
import { unaskedStopFailure, unaskedStopMessage } from "../../server/harness/unasked-stop";
import "../../server/server-line-packs";
import { droppedLine, fullLine, laterLine, notYetLine, refusedLine, sentLine } from "../../server/host/devs-report-words";
import { sentRow } from "../../server/host/handoff-sent";
import { userError } from "../../server/user-errors";
import { EngineCheckLine } from "../components/EngineLiveCheck";
import { activityText, noticeText } from "./activity-text";
import { setLocale } from "./i18n";
import { serverErrorText } from "./server-error";

afterEach(() => setLocale("en"));
const secret = `sk-ant-${"Ab1c".repeat(9)}`;

describe("fixed runtime notices", () => {
  it.each([
    ["refusal", "chat.notice.stop.refusal", "Grok refused to go on with this request (stop reason: refusal). Try again, reword the request, or switch this bot to another AI.", "拒绝继续处理"],
    ["max_tokens", "chat.notice.stop.maxTokens", "Grok's reply reached its maximum length before it finished (stop reason: max_tokens). Ask it to continue, or ask for a shorter answer.", "达到了最大长度"],
    ["max_turn_requests", "chat.notice.stop.maxRequests", "The turn made as many model requests as one turn may before it finished (stop reason: max_turn_requests). Ask it to carry on from where it stopped, or split the task.", "模型请求次数"],
  ])("keeps the complete English and codes ACP stop %s", (reason, key, english, chinese) => {
    const failed = acpStopFailure({ stopReason: reason }, "Grok");
    expect(failed.message).toBe(english);
    expect(failed.text?.key).toBe(key);
    expect(stopCause(reason, "Grok")).toBe(english);
    const tool = runtimeNoticeTool(failed);
    expect(tool.name).toBe(`notice: ${english.slice(0, 240)}`);
    expect(activityText(tool, tool.name)).toBe(tool.name);
    setLocale("zh");
    expect(activityText(tool, tool.name)).toContain(chinese);
    expect(activityText(tool, tool.name)).toContain(reason);
  });

  it("uses generic complete sentences, while unknown diagnostics and vendor messages stay untouched", () => {
    expect(stopFailure("refusal")?.text?.key).toBe("chat.notice.stop.refusalGeneric");
    expect(stopCause("max_tokens")).toBe("The AI's reply reached its maximum length before it finished (stop reason: max_tokens). Ask it to continue, or ask for a shorter answer.");
    expect(acpStopFailure({}, "Grok")).toEqual(noticeFailure("chat.notice.acpNoReason", { provider: "Grok" }));
    expect(acpStopFailure({ error: "vendor detail", stopReason: "refusal" }, "Grok")).toEqual({ message: "vendor detail" });
    expect(acpStopFailure({ message: "vendor message" }, "Grok")).toEqual({ message: "vendor message" });
    expect(stopCause("rpc_error")).toBe("The engine stopped without saying why (stop reason: rpc_error).");
    expect(stopFailure(" ")).toBeUndefined();
    setLocale("zh");
    expect(noticeText("chat.notice.future", "Future English")).toBe("Future English");
    expect(noticeText("native.update.installing", "Wrong namespace")).toBe("Wrong namespace");
    expect(noticeText("chat.notice.cutOffByRestart", "Missing params")).toBe("Missing params");
    expect(runtimeNoticeTool({ message: "Old engine" })).toEqual({ name: "notice: Old engine", ok: true });
  });

  it.each([1, 2, 7])("preserves Codex's exact plural and six-name cap for %s tools", (count) => {
    const tools = Array.from({ length: count }, (_, i) => `app.TOOL_${i}`);
    const named = tools.slice(0, 6).join(", ") + (count > 6 ? ` and ${count - 6} more` : "");
    const english = `Codex could not run ${count === 1 ? "the tool" : "the tools"} ${named} ("unsupported call"): the AI provider sent the call back without the tool's app name, so it never reached the tool. Pick a model for this bot whose provider handles tool calls fully.`;
    const failed = unsupportedCallsFailure(tools);
    expect(failed.message).toBe(english);
    expect(unsupportedCallsNotice(tools)).toBe(english);
    expect(failed.text.key).toBe(count > 6 ? "chat.notice.codexUnsupportedMore" : count === 1 ? "chat.notice.codexUnsupportedOne" : "chat.notice.codexUnsupportedMany");
    setLocale("zh");
    const tool = runtimeNoticeTool(failed);
    expect(activityText(tool, tool.name)).toContain("工具 app.TOOL_0");
    expect(activityText(tool, tool.name)).not.toContain("app.TOOL_6");
    if (count > 6) expect(activityText(tool, tool.name)).toContain("以及其他 1 个");
  });

  it("keeps cancellation quotes and redacts parameters before they reach the transcript", () => {
    expect(unaskedStopMessage('  Request\nwas "aborted".  ')).toBe('The AI\'s request was cut off before it finished, and nobody stopped it (it said only "Request was \'aborted\'."). Send the message again to try once more.');
    const failed = unaskedStopFailure(`Request was aborted. ${secret}`);
    expect(JSON.stringify(failed)).not.toContain(secret);
    setLocale("zh");
    expect(noticeText(failed.text.key, failed.message, failed.text.params)).toContain("而且没有人停止它");
    expect(JSON.stringify(runtimeNoticeTool(noticeFailure("chat.notice.acpEmpty", { provider: secret })))).not.toContain(secret);
  });

  it.each([
    ["chat.notice.acpEmpty", { provider: "Grok" }, "Grok finished without replying.", "Grok 结束了，但没有回复。"],
    ["chat.notice.piSessionSlow", undefined, "Pi is taking longer than usual to start this conversation's session. The turn goes on when Pi answers. Press Stop to cancel it.", "按“停止”可以取消。"],
    ["chat.notice.unreadMessage", undefined, "This turn ended before the model read a message sent while it ran. Send that message again.", "请重新发送那条消息。"],
  ] as const)("persists and renders %s", (key, params, english, chinese) => {
    const failed = noticeFailure(key, params);
    expect(failed.message).toBe(english);
    setLocale("zh");
    const tool = runtimeNoticeTool(failed);
    expect(activityText(tool, tool.name)).toContain(chinese);
  });
});

describe("report receipts", () => {
  it.each([false, true])("keeps contact variants and English parity (later=%s)", (later) => {
    for (const contact of [undefined, "reply@example.test"]) {
      const make = later ? laterLine : sentLine;
      expect(make("report-42", contact, "en")).toBe(`Sent to the MausBot team (report report-42)${later ? " after an earlier try did not go through" : ""}. Milind and Omkar get it by email${contact ? ` and will reply to ${contact}` : ""}.`);
      expect(make("report-42", contact, "zh")).toContain("发送给 MausBot 团队（报告 report-42）");
      if (contact) expect(make("report-42", contact, "zh")).toContain(contact);
    }
  });

  it.each([undefined, 1, 120_000])("keeps complete wait lines and singular/plural minutes (%s)", (retryAfterMs) => {
    const outcome = { ok: false as const, retry: true as const, why: "limited" as const, ...(retryAfterMs ? { retryAfterMs } : {}) };
    const minutes = retryAfterMs ? Math.ceil(retryAfterMs / 60_000) : 0;
    expect(notYetLine(outcome, "en")).toBe(`Not sent yet: the MausBot team takes only a few reports an hour from each app. The report is saved and goes on its own${minutes ? ` in about ${minutes} minute${minutes === 1 ? "" : "s"}` : " as soon as it can"}, so there is no need to send it again.`);
    expect(notYetLine(outcome, "zh")).toContain(minutes ? `在大约 ${minutes} 分钟后` : "尽快");
  });

  it("localizes offline and refusal lines, with the diagnostic kept as data", () => {
    expect(notYetLine({ ok: false, retry: true, why: "offline" }, "zh")).toContain("无法连接到 MausBot 团队的服务器");
    expect(notYetLine({ ok: false, retry: true, why: "server" }, "zh")).toContain("MausBot 团队的服务器暂时无法接收");
    expect(refusedLine("too large. \n", "en")).toBe("The MausBot team's server refused this bug report, so nothing was sent: too large.");
    expect(refusedLine("too large. \n", "zh")).toBe("MausBot 团队的服务器拒绝了这份错误报告，因此没有发送任何内容：too large。");
    expect(fullLine(40, "zh")).toBe("未发送：已有 40 份错误报告在等待发送给 MausBot 团队。等它们发送后，再输入一次 @devs。");
    expect(droppedLine("zh")).toBe("此对话中的一份错误报告一周内都无法送达 MausBot 团队，因此已被丢弃。如需发送新的报告，请再输入一次 @devs。");
  });
});

describe("handoffs and team relay bodies", () => {
  it.each([
    ["reply", "Ana replied", "Ana 回复了"],
    ["assistant", "Ana&#x27;s assistant answered", "Ana 的助理回答了"],
    ["told", "", ""],
  ] as const)("labels a %s without translating the sender's message", (kind, english, chinese) => {
    const message: Message = { id: "relay-1", role: "user", kind: "text", at: 1, text: "Keep English", relay: { kind, email: "ana@example.test", name: "Ana" } };
    const render = () => renderToStaticMarkup(createElement("div", null, createElement(RelayLabel, { message }), message.text));
    expect(render()).toContain(english);
    expect(render()).toContain("Keep English");
    setLocale("zh");
    expect(render()).toContain(chinese);
    expect(render()).toContain("Keep English");
    if (kind === "told") expect(render()).not.toContain("data-relay");
  });

  it("localizes normal handoffs on the server and retains the direct-outside-room sentinel", () => {
    const sender = { id: "a", name: "Ana", color: "blue" }, recipient = { id: "b", name: "Scout", color: "green" };
    const row = sentRow({ sender, recipient, threadId: "t", via: "room", room: { id: "r", name: "Sales", here: false } });
    expect(row.tool).toMatchObject({ name: "Sent to Scout · Sales" });
    expect(row.tool?.nameCode).toBeUndefined();
    setLocale("zh");
    const translated = sentRow({ sender, recipient, threadId: "t", via: "room", room: { id: "r", name: "Sales", here: false }, language: "zh" });
    expect(activityText(translated.tool!, translated.tool!.name)).toBe("已发送给 Scout · Sales");
    const direct = sentRow({ sender, recipient, threadId: "t", via: "direct", room: { id: "r", name: "Sales", here: false } });
    expect(direct.tool?.nameCode).toBeUndefined();
    expect(direct.sentDirectly).toEqual({ name: "Scout", room: "Sales" });
  });
});

it("rerenders an engine-check timeout and setup/approval refusals from the stored English", () => {
  const body = userError("serverError.engineCheck.timeout", { name: "Grok", seconds: "90" });
  const render = () => renderToStaticMarkup(createElement(EngineCheckLine, { name: "Grok", check: { state: "failed", ...body }, onRetry() {} }));
  expect(render()).toContain("Grok didn&#x27;t answer within 90 seconds.");
  setLocale("zh");
  expect(render()).toContain("Grok 没有在 90 秒内回应。");
  for (const key of ["serverError.setup.noTools", "serverError.setup.missingConversation", "serverError.setup.stopOwner", "serverError.setup.hasInstructions", "serverError.setup.started", "serverError.setup.someoneElse", "serverError.approval.allThreads", "serverError.approval.pending", "serverError.approval.provider"] as const) {
    const refusal = userError(key);
    expect(serverErrorText(refusal, refusal.error)).not.toBe(refusal.error);
    setLocale("en");
    expect(serverErrorText(refusal, refusal.error)).toBe(refusal.error);
    setLocale("zh");
  }
});
