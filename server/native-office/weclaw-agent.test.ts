import { describe, expect, test, vi } from "vitest";
import { OfficeCommandError } from "./cli.ts";
import { callWeclawAgent, WECLAW_AGENT_TOOLS } from "./weclaw-agent.ts";
import { isNativeOfficeWrite } from "../../shared/native-office.ts";
import { autoVerdict } from "../auto-approve.ts";
import { sameBoundAccount, weclawAccount, weclawIdentity } from "./meeting-content.ts";

const account = "z00123456", signal = () => new AbortController().signal;
function fixture() {
  let owner = account, receipt = "✓ Task accepted — agent: agent-1, trace: trace-1\n", fail: unknown;
  let afterTask = () => {}, afterModels = () => {};
  const models = { providers: [{ id: "fixture", name: "Fixture", models: ["fixture:tiny"], secret: "not-for-tools" }], accessToken: "not-for-tools" };
  const runner = { run: vi.fn(async (args: string[]) => {
    if (args[0] === "whoami") return JSON.stringify({ status: "success", answer: JSON.stringify({ account: owner }) });
    if (args[1] === "models") { afterModels(); return JSON.stringify(models); }
    afterTask(); if (fail) throw fail; return receipt;
  }), login: vi.fn() };
  return { runner, models, owner(value: string) { owner = value; }, receipt(value: string) { receipt = value; }, fail(value: unknown) { fail = value; }, afterTask(value: typeof afterTask) { afterTask = value; }, afterModels(value: typeof afterModels) { afterModels = value; }, submissions: () => runner.run.mock.calls.filter(([args]) => args[0] === "agent" && args[1] === "task") };
}

describe("Employee Assistant agent tools", () => {
  test.each([
    ["┌───────────┐\n│ User ID  : Z00123456       │\n│ UUID : other │\n└───────────┘", account],
    ["| User ID : z00123456 |\r\n| Env : pro |", account],
    ["User ID : z00123456\r\n", account],
    ["│ User ID :      │\n│ UUID : other │", ""],
  ])("parses a CLI identity without including table borders %s", (raw, expected) => { expect(weclawAccount(raw)).toBe(expected); });
  test("keeps account parsing and reports env without treating a UUID as the employee id", () => {
    expect(weclawIdentity("{\"account\":\"Z00123456\",\"env\":\" Pro \"}")).toEqual({ account, env: "pro" });
    expect(weclawIdentity("| User ID : z00123456 |\r\n| Env : Lab |\r\n")).toEqual({ account, env: "lab" });
    expect(weclawIdentity("User ID : z00123456\r\n")).toEqual({ account });
    expect(weclawAccount("{\"userId\":\"12345678-1234-1234-1234-123456789abc\"}")).toBe("12345678-1234-1234-1234-123456789abc");
    expect(sameBoundAccount(account, "12345678-1234-1234-1234-123456789abc")).toBe(false);
    expect(sameBoundAccount(" Z00123456 ", account)).toBe(true);
  });
  test("returns configured model IDs after checking the bound account before and after", async () => {
    const f = fixture(); const result = await callWeclawAgent(f.runner, account, "WECLAW_AGENT_MODELS", {}, signal());
    expect(result).toEqual({ providers: [{ id: "fixture", name: "Fixture", models: ["fixture:tiny"] }] });
    expect(f.runner.run.mock.calls.map(([args]) => args)).toEqual([["whoami"], ["agent", "models"], ["whoami"]]);
    expect(JSON.stringify(result)).not.toContain("not-for-tools");
  });
  test("discards a model list if the account changed during the read", async () => {
    const f = fixture(); f.afterModels(() => f.owner("other"));
    await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_MODELS", {}, signal())).rejects.toThrow("account changed");
  });
  test("rejects an unverified account before any task is dispatched", async () => {
    const f = fixture(); f.owner("other");
    await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "hello" }, signal())).rejects.toThrow("account changed"); expect(f.submissions()).toHaveLength(0);
  });
  test("submits exactly one task with a model and treats task text as a literal argv value", async () => {
    const f = fixture(), task = '--model unwanted:other\n"quoted" $HOME `text`';
    expect(await callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task, model: "fixture:tiny" }, signal())).toMatchObject({ status: "accepted", agentId: "agent-1", traceId: "trace-1", completion: "unverified" });
    expect(f.submissions().map(([args]) => args)).toEqual([["agent", "task", "--model", "fixture:tiny", "--", task]]);
    expect(f.runner.login).not.toHaveBeenCalled();
  });
  test("leaves model selection to Employee Assistant when no model was requested", async () => {
    const f = fixture(); await callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "  hello  " }, signal());
    expect(f.submissions()[0]![0]).toEqual(["agent", "task", "--", "hello"]);
  });
  test.each([{}, { task: " " }, { task: "x\0y" }, { task: "x", model: "fixture:\0tiny" }, { task: "x", model: "missing-provider" }, { task: "x", threadId: "not-supported" }, { task: "x", args: ["--host", "other"] }])("rejects invalid or unsupported task parameters %j without a command", async input => {
    const f = fixture(); await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", input, signal())).rejects.toThrow(); expect(f.runner.run).not.toHaveBeenCalled();
  });
  test("bounds task text before starting a Windows command", async () => {
    const f = fixture(); await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "x".repeat(8001) }, signal())).rejects.toThrow(); expect(f.runner.run).not.toHaveBeenCalled();
  });
  test.each(["", "Task completed", "✓ Task accepted — agent: , trace: ", "✓ Task accepted — agent: agent-1, trace: trace-1\nextra output"]) ("returns unknown without replay for an unverified receipt %j", async receipt => {
    const f = fixture(); f.receipt(receipt); const result = await callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "hello" }, signal());
    expect(result).toMatchObject({ status: "unknown", completion: "unverified", reason: "receipt-unverified" }); expect(JSON.stringify(result)).not.toContain("agent-1"); expect(f.submissions()).toHaveLength(1);
  });
  test.each([new OfficeCommandError("private-token-and-server-response"), new DOMException("timeout", "TimeoutError"), new DOMException("aborted", "AbortError")])("does not replay after an execution error %s", async error => {
    const f = fixture(); f.fail(error); const result = await callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "hello" }, signal());
    expect(result).toMatchObject({ status: "unknown", completion: "unverified" }); expect(f.submissions()).toHaveLength(1); expect(JSON.stringify(result)).not.toContain("private-token");
  });
  test("does not report acceptance for a different account after submission", async () => {
    const f = fixture(); f.afterTask(() => f.owner("other"));
    const result = await callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "hello" }, signal());
    expect(result).toMatchObject({ status: "unknown", reason: "account-unverified" }); expect(result).not.toHaveProperty("traceId"); expect(f.submissions()).toHaveLength(1);
  });
  test("a canceled call before preflight cannot send a task", async () => {
    const f = fixture(), abort = new AbortController(); abort.abort();
    await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_TASK", { task: "hello" }, abort.signal)).rejects.toThrow(); expect(f.runner.run).not.toHaveBeenCalled();
  });
  test("rejects malformed model output or arbitrary model arguments", async () => {
    const f = fixture(); f.models.providers[0]!.models = ["invalid"];
    await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_MODELS", {}, signal())).rejects.toThrow();
    f.runner.run.mockClear(); await expect(callWeclawAgent(f.runner, account, "WECLAW_AGENT_MODELS", { host: "other" }, signal())).rejects.toThrow(); expect(f.runner.run).not.toHaveBeenCalled();
  });
  test("the task is non-idempotent and cannot inherit a Full or session-wide approval", () => {
    expect(WECLAW_AGENT_TOOLS.find(tool => tool.name === "WECLAW_AGENT_TASK")?.annotations).toMatchObject({ readOnlyHint: false, idempotentHint: false, destructiveHint: true });
    expect(isNativeOfficeWrite("mcp__weclaw__WECLAW_AGENT_TASK")).toBe(true); expect(isNativeOfficeWrite("mcp__weclaw__WECLAW_AGENT_MODELS")).toBe(false);
    for (const mode of ["ask", "auto", "full", "edits", "custom"] as const) expect(autoVerdict(mode, "mcp__weclaw__WECLAW_AGENT_TASK", { commandAllowed: true, toolAllowed: true, ownFilesRead: true })).toMatchObject({ approve: null, source: "transaction-guard" });
  });
});
