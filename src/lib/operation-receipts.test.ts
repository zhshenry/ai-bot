import { describe, expect, it } from "vitest";
import type { Message } from "@/state/store";
import { botOperationReceipt, changedText, groupOperationReceipts } from "./operation-receipts";
import { profileReceipt } from "@/testing/operation-receipts";
const user: Message = { id: "request", role: "user", kind: "text", at: 0, text: "Rename and sync the role instructions" };
const rename = () => profileReceipt("rename");
const soul = () => profileReceipt("soul", { soul: "我是CODEX监管员，负责查看 Codex 状态。" });
const groups = (messages: Message[], shown = false, boundaries: string[] = []) => groupOperationReceipts(messages.map((message, index) => ({ ...message, parentId: message.parentId === undefined ? messages[index - 1]?.id : message.parentId })), "main", shown, boundaries);

describe("operation receipt grouping", () => {
  it("groups one request by target id despite the target being renamed", () => {
    const second = soul(); second.card!.profileRequest!.targetName = "CODEX监管员";
    const result = groups([user, rename(), second]);
    expect(result.get("rename")?.map((row) => row.id)).toEqual(["rename", "soul"]);
    expect(result.get("soul")).toBeNull();
  });
  it("keeps an unknown source or different turns separate", () => {
    expect(groups([rename(), soul()]).get("soul")).toHaveLength(1);
    expect(groups([user, { ...rename(), turnId: "one" }, { ...soul(), turnId: "two" }]).get("soul")).toHaveLength(1);
    expect(groups([{ ...rename(), turnId: "one" }, { ...soul(), turnId: "one" }]).get("rename")).toHaveLength(2);
  });
  it.each(["user", "reply", "approval", "target", "scope", "unread", "window"])("keeps the %s boundary intact", (kind) => {
    const next = soul();
    const middle: Message[] = kind === "user" ? [{ ...user, id: "another" }] : kind === "reply" ? [{ id: "reply", role: "bot", kind: "text", at: 1000, text: "A real reply" }]
      : kind === "approval" ? [{ id: "approval", role: "bot" as const, kind: "options", at: 1000, card: { title: "Approve", subtitle: "Approve", options: [] } }] : [];
    if (kind === "target") next.card!.profileRequest!.targetBotId = "other";
    if (kind === "scope") next.inbox = { kind: "message", from: { name: "Other", botId: "other" } };
    expect(groups([user, rename(), ...middle, next], false, ["unread", "window"].includes(kind) ? [next.id] : []).get("soul")).toHaveLength(1);
  });
  it("only crosses tool steps when they are hidden", () => {
    const step: Message = { id: "step", role: "bot", kind: "activity", at: 1000, tool: { name: "tool", ok: true } };
    expect(groups([user, rename(), step, soul()]).get("rename")).toHaveLength(2);
    expect(groups([user, rename(), step, soul()], true).get("rename")).toHaveLength(1);
  });
  it("keeps multi-field undo attached to its one original operation", () => {
    const receipt = botOperationReceipt(profileReceipt("both", { name: "New", soul: "New instructions" }))!;
    expect(receipt.requestId).toBe("both");
    expect(receipt.targets[0].fields).toHaveLength(2);
    expect(receipt.canUndo).toBe(true);
  });
  it("does not infer a request across a missing parent even when a user message is nearby", () => {
    expect(groups([user, { ...rename(), parentId: "missing" }, soul()]).get("soul")).toHaveLength(1);
  });
  it("resolves the parent chain through execution rows omitted from the visible chat", () => {
    const step: Message = { id: "step", role: "bot", kind: "activity", at: 1000, parentId: user.id, tool: { name: "tool", ok: true } };
    const first = { ...rename(), parentId: step.id }, second = { ...soul(), parentId: "rename" };
    expect(groupOperationReceipts([user, first, second], "main", false, [], [user, step, first, second]).get("rename")).toHaveLength(2);
    expect(groupOperationReceipts([user, first, second], "main", false).get("rename")).toHaveLength(1);
  });
});

it("keeps the complete old and new words in the highlighted comparison", () => {
  const diff = changedText("我是咕咕，负责查看 Codex 状态。", "我是CODEX监管员，负责查看 Codex 状态。");
  expect(diff.before).toEqual(["我是", "咕咕", "，负责查看 Codex 状态。"]);
  expect(diff.after).toEqual(["我是", "CODEX监管员", "，负责查看 Codex 状态。"]);
});

it("does not split an emoji across the comparison spans", () => {
  const diff = changedText("Bot 😀", "Bot 😁");
  expect(diff.before).toEqual(["Bot ", "😀", ""]);
  expect(diff.after).toEqual(["Bot ", "😁", ""]);
});
