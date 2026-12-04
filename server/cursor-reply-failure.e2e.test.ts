import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

const problem = "Cursor had a temporary server problem (HTTP 503)";
const failedCall = [
  { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "\n\nError: RetriableError: [unavailable] HTTP 503" } } },
  { update: { sessionUpdate: "tool_call", toolCallId: "watch-1", title: "Watching: wait until 06:15", kind: "other" } },
  { update: { sessionUpdate: "tool_call_update", toolCallId: "watch-1", status: "completed" } },
];
const setup = () => nativeAppFixture("cursor", dataDir => {
  const file = join(dataDir, "cursor-updates.json");
  writeFileSync(file, JSON.stringify(failedCall));
  return { FAKE_ACP_MODELS_LIST: "auto-only", FAKE_ACP_UPDATES_FILE: file };
});

it("reports a delegated Cursor failure without leaking its raw error or changing the Pi connection", async () => {
  const fixture = await setup();
  try {
    const { bot } = await fixture.request("POST", "/api/bots", {}, 201);
    fixture.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "cursor", task: "Post the synthetic queue." }, expectError: true, capture: { failure: "(Cursor had a temporary server problem[^\\\\n]+)" } }], reply: "{{failure}}" });
    await fixture.turn(bot, "Post the queue.");
    const { messages } = await fixture.request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(messages.some((row: any) => row.tool?.name === "run_cli" && row.tool.ok === false)).toBe(true);
    expect(messages.some((row: any) => row.role === "bot" && row.text?.includes(problem))).toBe(true);
    expect(JSON.stringify(messages)).not.toContain("RetriableError");
    expect((await fixture.request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id).modelSelection.instanceId).toBe("pi-agent");
    expect((await fixture.request("GET", "/api/instances")).instances.find((row: any) => row.instanceId === "pi-agent").snapshot.authenticated).toBe(true);
  } finally { await fixture.close(); }
}, 90_000);

it("retries only the requested native work inside the existing Pi conversation", async () => {
  const fixture = await setup();
  try {
    const { bot } = await fixture.request("POST", "/api/bots", {}, 201);
    fixture.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "cursor", task: "Post the queue." }, expectError: true }], reply: "The native request failed." });
    await fixture.turn(bot, "CURSOR_FIRST_MOSS");
    const { bot: other } = await fixture.request("POST", "/api/bots", { name: "Concurrent observer" }, 201);
    fixture.plan(other.id, { reply: "The unrelated turn completed." });
    await fixture.turn(other, "Complete the unrelated turn.");
    const traceFile = join(fixture.dataDir, `pi-turn.json.${createHash("sha256").update(bot.threadId).digest("hex")}`);
    const initial = JSON.parse(readFileSync(traceFile, "utf8"));
    expect(initial).toMatchObject({ botId: bot.id, threadId: bot.threadId });
    writeFileSync(join(fixture.dataDir, "cursor-updates.json"), "[]");
    fixture.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "cursor", task: "Retry posting the queue." } }], reply: "The retry completed." });
    await fixture.turn(bot, "Retry the native app now.");
    const trace = JSON.parse(readFileSync(traceFile, "utf8"));
    expect(trace).toMatchObject({ botId: bot.id, threadId: bot.threadId });
    expect(trace.sessionId).toBe(initial.sessionId);
    expect(JSON.stringify(trace.messages)).toContain("CURSOR_FIRST_MOSS");
    const { messages } = await fixture.request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(messages.filter((row: any) => row.tool?.name === "run_cli").map((row: any) => row.tool.ok)).toEqual([false, true]);
  } finally { await fixture.close(); }
}, 90_000);

it("lets a Pi routine retry a failed native operation without retrying the entire primary turn", async () => {
  const fixture = await setup();
  const gate = join(fixture.dataDir, "retry.gate");
  try {
    const { bot } = await fixture.request("POST", "/api/bots", {}, 201);
    fixture.plan(bot.id, { steps: [
      { tool: "run_cli", arguments: { application: "cursor", task: "Post the queue." }, expectError: true },
      { tool: "run_cli", arguments: { application: "cursor", task: "Retry the failed queue operation." }, gateFile: gate },
    ], reply: "The routine completed after retrying the native app." });
    const { routine } = await fixture.request("POST", "/api/routines", { name: "Synthetic queue", prompt: "Post the queue and handle a temporary native failure.", botId: bot.id, enabled: false, schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } }, 201);
    const { run } = await fixture.request("POST", `/api/routines/${routine.id}/run`, {}, 201);
    const traceFile = join(fixture.dataDir, "pi-prompts.jsonl.tools.jsonl");
    await expect.poll(() => existsSync(traceFile) && readFileSync(traceFile, "utf8").includes('"ok":false'), { timeout: 30_000 }).toBe(true);
    writeFileSync(join(fixture.dataDir, "cursor-updates.json"), "[]");writeFileSync(gate, "retry");
    await expect.poll(async () => (await fixture.request("GET", "/api/routines")).runs.find((row: any) => row.id === run.id)?.status, { timeout: 30_000 }).toBe("completed");
    const state = await fixture.request("GET", "/api/routines");
    expect(state.routines.find((row: any) => row.id === routine.id).failureStreak ?? 0).toBe(0);
    const { messages } = await fixture.request("GET", `/api/threads/${state.runs.find((row: any) => row.id === run.id).threadId}/messages`);
    expect(messages.filter((row: any) => row.tool?.name === "run_cli").map((row: any) => row.tool.ok)).toEqual([false, true]);
  } finally { writeFileSync(gate, "close");await fixture.close(); }
}, 90_000);
