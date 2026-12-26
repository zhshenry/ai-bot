import { expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withClaudeSdk } from "./claude-native-sdk.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { ProviderInstance, RuntimeEvent, SendTurnInput } from "../contracts.ts";
import { outwardActions } from "../turn-outcome.ts";
import type { Options } from "@anthropic-ai/claude-agent-sdk";

function fixture(step: (options: Options) => Promise<void>, updates: unknown[] = []) {
  const close = vi.fn(), sendTurn = vi.fn();
  const instance = { adapter: { provider: "claude", onEvent: () => () => {}, sendTurn } } as unknown as ProviderInstance;
  const launch = vi.fn(({ options }: { options: Options }) => Object.assign((async function* () {
    yield { type: "system", subtype: "init", permissionMode: "default", session_id: "fixture" };
    await step(options);
    yield* updates;
    yield { type: "result", subtype: "success", is_error: false };
  })(), { close }));
  const adapter = withClaudeSdk(instance, "fixture", {}, launch as unknown as NonNullable<Parameters<typeof withClaudeSdk>[3]>).adapter;
  const events: RuntimeEvent[] = [];
  adapter.onEvent(event => events.push(event));
  const turn = { threadId: "thread", botId: "bot-a", cwd: process.cwd(), ephemeral: true, text: "test" } as SendTurnInput;
  return { adapter, events, close, sendTurn, launch, turn };
}

it.each(["ask", "auto", "full"] as const)("preserves the host MCP and permission broker for %s delegation", async approvalMode => {
  const { adapter, turn, launch, sendTurn } = fixture(async () => {});
  const delegated = { ...turn, approvalMode, integrations: approvalMode === "ask" ? {}
    : { browser: { command: "fixture", args: [], env: {} } } };
  await adapter.sendTurn(delegated);
  expect(sendTurn).toHaveBeenCalledExactlyOnceWith(delegated);
  expect(launch).not.toHaveBeenCalled();
});

it.each([false, true])("preserves redacted evidence of SDK tool effects for restart decisions (resume=%s)", async resume => {
  const { adapter, events, close, turn, launch } = fixture(async () => {}, [
    { type: "assistant", message: { content: [{ type: "tool_use", id: "tool-1", name: "Bash",
      input: { command: "git push origin release", token: "hidden-fixture-value" } }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tool-1",
      content: { result: "pushed", password: "hidden-fixture-value" } }] } },
  ]);
  await adapter.sendTurn({ ...turn, ephemeral: false, ...(resume ? { nativeExistingThread: { id: "fixture" } } : {}) });
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(launch.mock.calls[0][0].options.resume).toBe(resume ? "fixture" : undefined);
  const started = events.find(e => e.type === "item.started");
  expect(started).toMatchObject({ itemId: "tool-1", title: "Bash", summary: "git push origin release", input: expect.stringContaining("git push") });
  expect(events.find(e => e.type === "item.completed")).toMatchObject({ itemId: "tool-1", ok: true, output: expect.stringContaining("pushed") });
  expect(JSON.stringify(events)).not.toContain("hidden-fixture-value");
  expect(outwardActions([{ id: "row", role: "bot", kind: "activity", at: 1, parentId: null,
    tool: { name: started!.title!, input: started!.input, summary: started!.summary, itemId: "tool-1", ok: true } }])).toEqual(["git push"]);
});

it("uses the SDK without session persistence and never lets another thread resolve an approval", async () => {
  let approved = false;
  const { adapter, events, close, turn, launch } = fixture(async options => {
    const result = await options.canUseTool!("Bash", { command: "echo fixture" }, { signal: new AbortController().signal, toolUseID: "id", requestId: "request" });
    approved = result?.behavior === "allow";
  });
  await adapter.sendTurn(turn);
  await vi.waitFor(() => expect(events.some(e => e.type === "request.opened")).toBe(true));
  const open = events.find(e => e.type === "request.opened")!;
  expect(await adapter.respondToRequest("other", open.requestId!, { behavior: "allow" })).toBe("unavailable");
  expect(await adapter.respondToRequest("thread", open.requestId!, { behavior: "allow" })).toBe("allowed-once");
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(launch.mock.calls[0][0].options).toMatchObject({ persistSession: false, settingSources: ["user", "project", "local"] });
  expect(approved).toBe(true);
  expect(events.at(-1)).toMatchObject({ type: "turn.completed", ok: true });
});

it("denies unresolved SDK requests when interrupted and closes the query", async () => {
  let decision = "";
  const { adapter, events, close, turn } = fixture(async options => {
    const result = await options.canUseTool!("Edit", {}, { signal: new AbortController().signal, toolUseID: "id", requestId: "request" });
    decision = result?.behavior ?? "";
  });
  const { turnId } = await adapter.sendTurn(turn);
  await vi.waitFor(() => expect(events.some(e => e.type === "request.opened")).toBe(true));
  await adapter.interruptTurn(turn.threadId, turnId);
  expect(close).toHaveBeenCalledOnce();
  expect(decision).toBe("deny");
  expect(events.at(-1)).toMatchObject({ type: "turn.completed", ok: false, stopReason: "interrupted" });
});

it.each([
  { selected: "full", effective: "bypassPermissions", requested: ["bypassPermissions"] },
  { selected: "full", effective: "auto", requested: ["bypassPermissions", "auto"] },
  { selected: "full", effective: "default", requested: ["bypassPermissions", "auto", "default"] },
  { selected: "auto", effective: "default", requested: ["auto", "default"] },
] as const)("negotiates $selected → $effective before the only prompt, preserving human decisions", async ({ selected, effective, requested }) => {
  const dir = mkdtempSync(join(tmpdir(), "claude-sdk-"));
  const cli = join(dir, "cli.mjs"), wire = join(dir, "wire.jsonl");
  writeFileSync(cli, `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const log = row => appendFileSync(process.env.WIRE, JSON.stringify(row) + "\\n");
const send = row => process.stdout.write(JSON.stringify(row) + "\\n");
let mode = "default";
log({ launch: true, full: process.argv.includes("--allow-dangerously-skip-permissions") });
for await (const line of createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line);
  if (msg.type === "control_request") {
    const answer = { request_id: msg.request_id, subtype: "success", response: {} };
    if (msg.request.subtype === "set_permission_mode") {
      log(msg.request.mode);
      if (msg.request.mode !== process.env.EFFECTIVE) Object.assign(answer, { subtype: "error", error: "Policy refused this mode." });
      else answer.response.mode = mode = msg.request.mode;
    }
    send({ type: "control_response", response: answer });
  } else if (msg.type === "user") {
    log("prompt");
    send({ type: "system", subtype: "init", session_id: "fixture", permissionMode: mode });
    send({ type: "control_request", request_id: "human", request: { subtype: "can_use_tool", tool_name: "AskUserQuestion",
      tool_use_id: "tool-1", input: { questions: [{ question: "Choose", options: [{ label: "A" }, { label: "B" }] }] } } });
  } else if (msg.type === "control_response" && msg.response.request_id === "human") {
    log(msg.response.response.behavior);
    send({ type: "assistant", message: { content: [{ type: "tool_use", id: "tool-2", name: "Bash", input: { command: "git push" } }] } });
    send({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["Policy refused this mode."] });
  }
}
`, { mode: 0o755 });
  const instance = { adapter: { provider: "claude", onEvent: () => () => {}, interruptTurn: vi.fn() } } as unknown as ProviderInstance;
  const adapter = withClaudeSdk(instance, cli, { WIRE: wire, EFFECTIVE: effective }).adapter;
  const events: RuntimeEvent[] = [];
  const off = adapter.onEvent(event => {
    events.push(event);
    if (event.type === "request.opened" && event.requestId) void adapter.respondToRequest(event.threadId, event.requestId, { behavior: "deny" });
  });
  try {
    await adapter.sendTurn({ threadId: "thread", botId: "bot-a", cwd: dir, text: "fixture", approvalMode: selected } as SendTurnInput);
    await vi.waitFor(() => expect(events.at(-1)?.type).toBe("turn.completed"), { timeout: 12_000 });
    expect(readFileSync(wire, "utf8").trim().split("\n").map(row => JSON.parse(row))).toEqual([
      { launch: true, full: selected === "full" }, ...requested, "prompt", "deny",
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: "request.opened", requestType: "question", requiresExplicitApproval: true }));
    expect(events).toContainEqual(expect.objectContaining({ type: "item.started", summary: "git push" }));
    expect(events.at(-1)).toMatchObject({ ok: false });
    if (requested.length > 1) expect(events).toContainEqual(expect.objectContaining({ type: "runtime.notice", message: expect.stringContaining(effective) }));
  } finally {
    off();
    await adapter.interruptTurn("thread");
    await removeTempDir(dir);
  }
}, 20_000);
