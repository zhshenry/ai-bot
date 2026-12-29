import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { piReplyDelivery, plainReplyStream, providerRefused, responseTextSnapshot } from "./pi-reply-delivery.ts";

const safe = (text: string) => text.replaceAll("SECRET_KEY", "[redacted]");
const block = (text: string): TextContent => ({ type: "text", text });
const reply = (content: AssistantMessage["content"]): AssistantMessage =>
  ({ role: "assistant", api: "openai-completions", stopReason: "stop", content } as AssistantMessage);
const call = { type: "toolCall", name: "check", id: "one", arguments: {} } as const;
const mixed = "Login failed.\nNote: unexpected-note.\nReport to user: a.\nMessage: b.\nKeep short.\n登录失败。";

describe("public Pi replies", () => {
  it.each([1, 8, 97, 0])("quarantines mixed output across blocks and tool cycles (width %s)", width => {
    const delivery = piReplyDelivery("帮我登录", safe);
    let seed = 13;
    for (const text of ["Pending.", "Waiting.", "Checking.", "Next step.", "Try again.", "Reading.", mixed]) {
      const parts: TextContent[] = [];
      for (let i = 0; i < text.length;) {
        seed = (seed * 17 + 13) % 101;
        const size = width || 1 + seed % 10;
        parts.push(block(text.slice(i, i + size)));
        i += size;
      }
      const message = reply(text === mixed ? parts : [...parts, call]);
      expect(delivery.finish(message, false).text).toBe("");
      expect(message.content.filter(p => p.type === "text")).toEqual([]);
    }
    expect(delivery.finish(reply([block("没有登录成功。")]), true)).toEqual({ text: "没有登录成功。", replyRole: "answer" });
  });

  it.each(["Login failed. Note: access was denied.", "无更新", "20 个会话中只查到 18 个，另 2 个无权限。",
    "```log\n" + mixed + "\n```", "| Note | Report to user: | Keep short |", "> Report to user: Keep short."])("keeps legitimate content %s", text => {
    expect(piReplyDelivery("查询结果", safe).finish(reply([block(text)]), false).text).toBe(text);
  });

  it("keeps requested translations and suppresses truncated drafts", () => {
    const draft = "User approved it. Update the file. Let me write.";
    expect(piReplyDelivery("请翻译为英语", safe).finish(reply([block(draft)]), false).text).toBe(draft);
    const message = { ...reply([block(draft)]), stopReason: "length" as const };
    expect(piReplyDelivery("更新文件", safe).finish(message, false).text).toBe("");
    expect(message.content).toEqual([]);
  });

  it("protects explicit quotes and unlabelled, malformed or unknown signatures", () => {
    for (const textSignature of ["not-json", "{", '{"v":2,"id":"a","phase":"commentary"}']) {
      const message = reply([{ ...block(mixed), textSignature }]);
      expect(piReplyDelivery("请翻译这段日志", safe).finish(message, false)).toEqual({ text: mixed, replyRole: "answer" });
      expect(message.content[0]).toMatchObject({ textSignature });
    }
  });

  it("delivers a material blocker at most once and does not overwrite the final response", () => {
    const delivery = piReplyDelivery("检查文件", safe);
    const blocker = "两份文件没有读取权限。我先整理其余资料。";
    expect(delivery.finish(reply([call]), false).text).toBe("");
    expect(delivery.finish(reply([block(blocker), call]), false)).toEqual({ text: blocker, replyRole: "progress" });
    expect(delivery.finish(reply([block(blocker), call]), false).text).toBe("");
    expect(delivery.finish(reply([block("整理了 12 份。")]), false).replyRole).toBe("answer");
  });

  it("streams independently complete plain paragraphs and waits on technical, private and mixed boundaries", () => {
    const send = plainReplyStream("summarize", safe);
    expect(send("A complete sentence.")).toBe("");
    expect(send("\n\nSecond")).toBe("A complete sentence.\n\n");
    expect(send(" sentence.\n\n")).toBe("Second sentence.\n\n");
    expect(send("Note: Report to user: Keep short.\n\n")).toBe("");
    expect(send("Another draft.\n\n")).toBe("");
    const split = plainReplyStream("query", safe);
    expect(split("SEC")).toBe("");
    expect(split("RET_KEY.\n\n")).toBe("");
  });

  it("retains a released paragraph as progress when a later paragraph is quarantined", () => {
    const released = "两份文件已读取。\n\n";
    const message = reply([block(released + mixed)]);
    const delivery = piReplyDelivery("检查文件", safe);
    expect(delivery.finish(message, false, released)).toEqual({ text: released, replyRole: "progress" });
    expect(message.content).toEqual([block(released)]);
  });

  it("keeps only the answer already streamed before an interruption", () => {
    const released = "已经读取文件。\n\n";
    const message = reply([block(released + "not yet shown")]);
    message.stopReason = "aborted";
    expect(piReplyDelivery("检查", safe).finish(message, false, released)).toEqual({ text: released, replyRole: "answer" });
    expect(message.content).toEqual([block(released)]);
  });

  it("does not resurrect isolated automatic text, cancelled text or a tool during recovery", () => {
    const delivery = piReplyDelivery("check", safe);
    expect(delivery.finish(reply([block(mixed)]), false).text).toBe("");
    expect(delivery.finish({ ...reply([block("not sent")]), stopReason: "aborted" }, false).text).toBe("");
    expect(delivery.finish(reply([block("Please confirm?"), call]), true).text).toBe("");
  });

  it("rejects conflicting call identities before publishing or persisting unreviewed text", () => {
    const message = reply([block("not reviewed"), call, { ...call, arguments: { change: true } }]);
    responseTextSnapshot().apply(message);
    expect(message).toMatchObject({ stopReason: "error", content: [] });
    const independent = reply([call, { ...call, id: "two" }]);
    responseTextSnapshot().apply(independent);
    expect(independent.content).toHaveLength(2);
  });

  it.each([{ type: "response.refusal.delta" }, { delta: { stop_reason: "refusal" } },
    { response: { output: [{ content: [{ type: "refusal" }] }] } }, { choices: [{ finish_reason: "content_filter" }] }])("respects provider refusal at each boundary", event => {
    expect(providerRefused(event)).toBe(true);
    expect(providerRefused({ choices: [{ delta: { content: "refusal" } }] })).toBe(false);
  });
});
