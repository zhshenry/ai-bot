import { expect, test } from "vitest";
import { pageMessage, TOOL_OUTPUT_PREVIEW } from "./message-pages.ts";

test("clipping a WeClaw preflight error preserves unsent without asserting a server session", () => {
  const output = JSON.stringify({ error: { outcome: "not_started", message: "x".repeat(4000) } });
  const row = pageMessage({ id: "item", role: "bot", kind: "activity", at: 123,
    tool: { name: "WECLAW_SESSION_SEND", input: JSON.stringify({ sessionId: "ses_a", text: "hello" }), ok: false, output } });
  expect(row.tool).toMatchObject({ clipped: true, applicationReceipt: { status: "unsent" } });
  expect(row.tool).not.toHaveProperty("applicationReceipt.sessionId", "ses_a");
});

test("CodeAI completion survives clipping without granting an unverified chat identity", () => {
  const output = JSON.stringify({ createdConversation: { scope: "native-desktop", id: "abc", execution: "completed", persisted: false }, result: "x".repeat(4000) });
  const row = pageMessage({ id: "item", role: "bot", kind: "activity", at: 123,
    tool: { name: "run_cli", input: JSON.stringify({ application: "codeai-desktop", newConversation: true, projectPath: "C:/test", task: "check" }), ok: true, output } });
  expect(row.tool).toMatchObject({ clipped: true, applicationReceipt: { status: "completed", pendingSessionId: "abc" } });
});

test("Codex writer conflicts survive output clipping", () => {
  const applicationReceipt = { status: "unsent", reason: "writerBusy", sessionId: "abc" } as const;
  const row = pageMessage({ id: "item", role: "bot", kind: "activity", at: 123,
    tool: { name: "run_cli", input: JSON.stringify({ application: "codex", threadId: "abc", task: "check" }), ok: false, output: "x".repeat(4000), applicationReceipt } });
  expect(row.tool).toMatchObject({ clipped: true, applicationReceipt });
});

test("a long session result keeps its verified identity and outcome without duplicating its body", () => {
  const output = JSON.stringify({ response: "x".repeat(4000), sessionId: "abc", status: "waiting-user" });
  const row = pageMessage({ id: "item", role: "bot", kind: "activity", at: 123,
    tool: { name: "run_cli", input: JSON.stringify({ application: "trae-cn-desktop", threadId: "abc", task: "check" }), ok: false, output } });
  expect(row.tool).toMatchObject({ clipped: true, output: output.slice(0, TOOL_OUTPUT_PREVIEW),
    applicationReceipt: { sessionId: "abc", status: "waiting" } });
  expect(JSON.stringify(row)).not.toContain("x".repeat(1500));
});
