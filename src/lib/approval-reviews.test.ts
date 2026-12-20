import { expect, it } from "vitest";
import type { Message } from "@/state/store";
import { toolApproval } from "@/testing/tool-approvals";
import { groupApprovalReviews } from "./approval-reviews";

const notice = (id: string, text = "Automatic review: allow. Authorized", extra: Partial<Message> = {}): Message =>
  ({ id, kind: "activity", role: "bot", at: 1, requestMessageId: "user-1", tool: { name: "notice: " + text, ok: true }, ...extra });
const ask = notice("ask", "Automatic review: ask. Check the session");
const card = toolApproval("read", { tool: "mcp__codeai__session_read", approvalScope: undefined, held: "Check the session" }, { turnId: undefined });

it("joins outcomes only by request, turn and call, even when the activity precedes the review", () => {
  const approved = { ...notice("gh"), turnId: "a", tool: { name: "notice: authorized", nameCode: "server.toolReview.allowed",
    nameParams: { callId: "read", service: "github", tool: "mcp__github__list_commits", reason: "read", reused: 1 } } };
  const failed = { ...notice("step"), turnId: "a", tool: { name: "github_call_tool", itemId: "read", ok: false } };
  for (const messages of [[approved, failed], [failed, approved]]) {
    expect(groupApprovalReviews(messages, false).get("gh")?.[0]).toMatchObject({ service: "github", failed: true, reused: true });
  }
  for (const other of [{ ...failed, turnId: "b" }, { ...failed, requestMessageId: "other" }, { ...failed, tool: { ...failed.tool, ok: true } }]) {
    expect(groupApprovalReviews([approved, other], false).get("gh")?.[0]?.failed).toBeFalsy();
  }
});

it("counts the approval once, retaining the real card and Chinese and English review reasons", () => {
  const rows = groupApprovalReviews([notice("a"), notice("b", "自动审核已通过。只读查询"), ask, card, notice("c")], false);
  expect(rows.get("a")?.map(row => [row.reason, row.approval?.id])).toEqual([
    ["Authorized", undefined], ["只读查询", undefined], ["Check the session", "read"], ["Authorized", undefined],
  ]);
  for (const id of ["b", "ask", "read", "c"]) expect(rows.get(id)).toBeNull();
});

it("deduplicates only a matching pending reason and never consumes the action or an unsuccessful decision", () => {
  const pending = { ...card, card: { ...card.card!, answered: undefined } };
  expect([...groupApprovalReviews([ask, pending], false)]).toEqual([["ask", null]]);
  for (const changes of [{ held: "Another reason" }, { answered: "deny" }, { stopped: true }, { expired: true }, { approvalScope: "local-computer" }, { answeredBy: { kind: "worker" } }]) {
    expect(groupApprovalReviews([ask, { ...card, card: { ...card.card!, ...changes } } as Message], false).size).toBe(0);
  }
  expect(groupApprovalReviews([ask, card], false, ["read"]).size).toBe(0);
  expect(groupApprovalReviews([ask, { ...card, requestMessageId: "other" }], false).size).toBe(0);
});

it("uses structured metadata and refuses to pair unrelated tools", () => {
  const coded = { ...ask, tool: { ...ask.tool!, nameCode: "server.toolReview.deny", nameParams: { tool: "other", reason: "Check the session" } } };
  expect(groupApprovalReviews([coded, card], false).size).toBe(0);
  coded.tool.nameParams.tool = card.card!.tool!;
  expect(groupApprovalReviews([coded, card], false).get("ask")?.[0]?.approval).toBe(card);
});

it("respects source, time, visible activity, unread and window boundaries", () => {
  const a = notice("a"), b = notice("b");
  const step = notice("s", "", { tool: { name: "read_file", ok: true } });
  expect(groupApprovalReviews([a, step, b], false).get("a")).toHaveLength(2);
  expect(groupApprovalReviews([a, step, b], true).get("a")).toHaveLength(1);
  expect(groupApprovalReviews([a, step, b], false, ["s"]).get("a")).toHaveLength(1);
  expect(groupApprovalReviews([a, notice("x", "Keep me"), b], false).get("a")).toHaveLength(1);
  for (const changed of [{ turnId: "other" }, { requestMessageId: undefined }, { at: 86400001 }, { requestMessageId: "other" }]) {
    expect(groupApprovalReviews([a, { ...b, ...changed }], false).get("a")).toHaveLength(1);
  }
  expect(groupApprovalReviews([{ ...a, role: "user" }, { ...b, kind: "text" }, { ...a, from: { botId: "x", name: "X", color: "red" } }], false).size).toBe(0);
});
