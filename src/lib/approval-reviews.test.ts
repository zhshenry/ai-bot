import { expect, it } from "vitest";
import type { Message } from "@/state/store";
import { toolApproval } from "@/testing/tool-approvals";
import { groupApprovalReviews } from "./approval-reviews";

const notice = (id: string, text = "Automatic review: allow. Authorized", extra: Partial<Message> = {}): Message =>
  ({ id, kind: "activity", role: "bot", at: 1, requestMessageId: "user-1", tool: { name: "notice: " + text, ok: true }, ...extra });
const ask = notice("ask", "Automatic review: ask. Check the session");
const card = toolApproval("read", { tool: "mcp__codeai__session_read", approvalScope: undefined, held: "Check the session" }, { turnId: undefined });

it("hides automatic records without losing a pending personal decision when tools are off", () => {
  const messages = [notice("auto"), ask, { ...card, card: { ...card.card!, answered: undefined } }];
  expect(groupApprovalReviews(messages, false).get("auto")).toBeNull();
  expect(groupApprovalReviews(messages, false).has(card.id)).toBe(false);
  expect(groupApprovalReviews(messages, true).get("auto")).toHaveLength(1);
});

it("joins outcomes only by request, turn and call, even when the activity precedes the review", () => {
  const approved = { ...notice("gh"), turnId: "a", tool: { name: "notice: authorized", nameCode: "server.toolReview.allowed",
    nameParams: { callId: "read", service: "github", tool: "mcp__github__list_commits", reason: "read", reused: 1 } } };
  const failed = { ...notice("step"), turnId: "a", tool: { name: "github_call_tool", itemId: "read", ok: false } };
  for (const messages of [[approved, failed], [failed, approved]]) {
    expect(groupApprovalReviews(messages, true).get("gh")?.[0]).toMatchObject({ service: "github", failed: true, reused: true });
  }
  for (const other of [{ ...failed, turnId: "b" }, { ...failed, requestMessageId: "other" }, { ...failed, tool: { ...failed.tool, ok: true } }]) {
    expect(groupApprovalReviews([approved, other], true).get("gh")?.[0]?.failed).toBeFalsy();
  }
});

it("keeps the original human card between two automatic summaries in either display mode", () => {
  const messages = [notice("a"), notice("b", "自动审核已通过。只读查询"), ask, card, notice("c")];
  const personal = groupApprovalReviews(messages, false);
  expect(personal.has("read")).toBe(false);
  for (const id of ["a", "b", "ask", "c"]) expect(personal.get(id)).toBeNull();
  const rows = groupApprovalReviews(messages, true);
  expect(rows.get("a")?.map(row => row.reason)).toEqual(["Authorized", "只读查询"]);
  expect(rows.get("c")?.map(row => row.id)).toEqual(["c"]);
  expect(rows.has("read")).toBe(false);
  for (const id of ["b", "ask"]) expect(rows.get(id)).toBeNull();
});

it("only folds a matching handoff notice, never the card or its decision", () => {
  for (const changes of [{ answered: undefined }, { answered: "deny" }, { stopped: true }, { expired: true },
    { answeredBy: { kind: "loopback", via: "call" } }, { answeredBy: { kind: "session", via: "reaction" } }]) {
    const original = { ...card, card: { ...card.card!, ...changes } } as Message;
    for (const tools of [true, false]) expect([...groupApprovalReviews([ask, original], tools)]).toEqual([["ask", null]]);
  }
  for (const changes of [{ held: "Another reason" }, { approvalScope: "local-computer" }, { answeredBy: { kind: "worker" } }, { answeredBy: { kind: "bot" } }]) {
    expect(groupApprovalReviews([ask, { ...card, card: { ...card.card!, ...changes } } as Message], false).size).toBe(0);
  }
  expect(groupApprovalReviews([ask, card], false, ["read"]).size).toBe(0);
  expect(groupApprovalReviews([ask, { ...card, requestMessageId: "other" }], false).size).toBe(0);
});

it("uses structured metadata and refuses to pair unrelated tools", () => {
  const coded = { ...ask, tool: { ...ask.tool!, nameCode: "server.toolReview.deny", nameParams: { tool: "other", reason: "Check the session" } } };
  expect(groupApprovalReviews([coded, card], false).size).toBe(0);
  coded.tool.nameParams.tool = "";
  expect(groupApprovalReviews([coded, card], false).size).toBe(0);
  coded.tool.nameParams.tool = card.card!.tool!;
  expect([...groupApprovalReviews([coded, card], false)]).toEqual([["ask", null]]);
});

it("respects source, time, visible activity, unread and window boundaries", () => {
  const a = notice("a"), b = notice("b");
  const step = notice("s", "", { tool: { name: "read_file", ok: true } });
  const personal = [ask, card, step, { ...ask, id: "other" }, { ...card, id: "second" }];
  expect([...groupApprovalReviews(personal, false)]).toEqual([["ask", null], ["other", null]]);
  expect(groupApprovalReviews([a, step, b], true).get("a")).toHaveLength(1);
  expect(groupApprovalReviews([a, b], true, ["b"]).get("a")).toHaveLength(1);
  expect([...groupApprovalReviews(personal, false, ["second"])]).toEqual([["ask", null]]);
  expect(groupApprovalReviews([a, notice("x", "Keep me"), b], true).get("a")).toHaveLength(1);
  for (const changed of [{ turnId: "other" }, { requestMessageId: undefined }, { at: 86400001 }, { requestMessageId: "other" }]) {
    expect(groupApprovalReviews([a, { ...b, ...changed }], true).get("a")).toHaveLength(1);
  }
  expect(groupApprovalReviews([{ ...a, role: "user" }, { ...b, kind: "text" }, { ...a, from: { botId: "x", name: "X", color: "red" } }], true).size).toBe(0);
});
