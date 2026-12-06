import { describe, expect, it } from "vitest";
import { toolApproval } from "@/testing/tool-approvals";
import type { Message } from "@/state/store";
import { fileApprovalTargets, groupToolApprovals, isToolApproval, toolApprovalState } from "./tool-approvals";

it("extracts confirmed file paths only for the trusted computer tools", () => {
  const detail = JSON.stringify({ files: [{ path: "C:\\reports\\a.txt" }, { path: "C:\\reports\\b.txt" }] });
  expect(fileApprovalTargets("mcp__computer__trash_files", detail)).toEqual(["C:\\reports\\a.txt", "C:\\reports\\b.txt"]);
  expect(fileApprovalTargets("mcp__custom__trash_files", detail)).toEqual([]);
  expect(fileApprovalTargets("mcp__computer__restore_file_revision", '{"path":"C:/a.txt","destination_path":"C:/copy.txt"}')).toEqual(["C:/a.txt", "C:/copy.txt"]);
  expect(fileApprovalTargets("mcp__computer__trash_files", "invalid")).toEqual([]);
});

const group = (messages: Message[], boundaries: string[] = [], showTools = false, source = messages) => groupToolApprovals(messages, showTools, boundaries, source);
const ids = (rows: Map<string, Message[] | null>) => [...rows].map(([id, messages]) => [id, messages?.map((m) => m.id) ?? null]);

it("groups one recorded computer grant with three independent local tool approvals, retaining repeated actions", () => {
  const rows = [toolApproval("windows-1"), toolApproval("computer", { yourComputer: {} }), toolApproval("windows-2"), toolApproval("state", { tool: "get_window_state", answered: "deny" })];
  expect(ids(group(rows))).toEqual([["windows-1", rows.map((m) => m.id)], ["computer", null], ["windows-2", null], ["state", null]]);
});

it.each(["turn", "scope", "inbox", "relay", "from", "automation", "day"])("does not merge across %s boundaries", (kind) => {
  const other = toolApproval("other");
  if (kind === "turn") other.turnId = "turn-2";
  if (kind === "scope") delete other.card!.approvalScope;
  if (kind === "inbox") other.inbox = {} as Message["inbox"];
  if (kind === "relay") other.relay = {} as Message["relay"];
  if (kind === "from") other.from = {} as Message["from"];
  if (kind === "automation") other.automation = {} as Message["automation"];
  if (kind === "day") other.at = 172800001;
  expect(ids(group([toolApproval("one"), other]))).toEqual([["one", ["one"]], ["other", ["other"]]]);
});

it("keeps pending requests visible and does not group them into settled history", () => {
  const pending = toolApproval("pending", { answered: undefined });
  expect(ids(group([toolApproval("one"), pending, toolApproval("two")]))).toEqual([["one", ["one"]], ["pending", ["pending"]], ["two", ["two"]]]);
});

it("does not hide another normal reply, unread boundary or visible tool step", () => {
  const one = toolApproval("one"), two = toolApproval("two");
  const text: Message = { id: "reply", role: "bot", kind: "text", at: 1, text: "Could not read the project." };
  expect(ids(group([one, text, two]))).toEqual([["one", ["one"]], ["two", ["two"]]]);
  expect(ids(group([one, two], ["two"]))).toEqual([["one", ["one"]], ["two", ["two"]]]);
  const step: Message = { id: "step", role: "bot", kind: "activity", at: 1, tool: { name: "list_windows" } };
  expect(ids(group([one, step, two], [], true))).toEqual([["one", ["one"]], ["two", ["two"]]]);
  expect(group([one, step, two]).get("one")).toHaveLength(2);
});

it("uses a complete parent chain when old records lack explicit request provenance, never the nearest user by time", () => {
  const user: Message = { id: "user-1", role: "user", kind: "text", at: 1, text: "Check Codex" };
  const one = toolApproval("one", {}, { turnId: undefined, requestMessageId: undefined, parentId: user.id });
  const two = toolApproval("two", {}, { turnId: undefined, requestMessageId: undefined, parentId: one.id });
  expect(group([one, two], [], false, [user, one, two]).get(one.id)).toHaveLength(2);
  expect(group([one, two]).get(one.id)).toHaveLength(1);
});

it("does not count a repeated request ID twice, but retains different requests with identical parameters", () => {
  const one = toolApproval("one"), duplicate = toolApproval("duplicate", { requestId: "one" }), two = toolApproval("two");
  expect(group([one, duplicate, two]).get(one.id)?.map((m) => m.id)).toEqual(["one", "two"]);
  expect(group([one, duplicate, two]).get(duplicate.id)).toBeNull();
});

it("keeps a second computer grant as its own approval, preserving both scopes", () => {
  const one = toolApproval("one", { yourComputer: { app: "Codex" } });
  const two = toolApproval("two", { yourComputer: { app: "Chrome", site: "example.com" } });
  expect(ids(group([one, two]))).toEqual([["one", ["one"]], ["two", ["two"]]]);
});

describe("approval presentation scope", () => {
  it("keeps specialized business proposals, outbound actions and questions on their existing path", () => {
    for (const card of [{ profileRequest: {} }, { computerAsk: {} }, { mcpRequest: {} }, { teamSetupRequest: {} }, { outboundRequest: {} }, { autoApplied: true }, { requestType: "question" }]) {
      expect(isToolApproval(toolApproval("one", card as never))).toBe(false);
    }
  });
  it("derives permission status from the real record, independently of any tool execution result", () => {
    expect(toolApprovalState(toolApproval("one", { stopped: true, expired: true }).card!)).toBe("cancelled");
    expect(toolApprovalState(toolApproval("one", { expired: true }).card!)).toBe("expired");
    expect(toolApprovalState(toolApproval("one", { answered: undefined }).card!)).toBe("pending");
    expect(toolApprovalState(toolApproval("one").card!)).toBe("allowed");
    expect(toolApprovalState(toolApproval("one", { answered: "deny" }).card!)).toBe("denied");
    expect(toolApprovalState(toolApproval("one", { answered: "unavailable" }).card!)).toBe("expired");
    expect(toolApprovalState(toolApproval("one", { answered: "deny", dismissed: true }).card!)).toBe("cancelled");
  });
});
