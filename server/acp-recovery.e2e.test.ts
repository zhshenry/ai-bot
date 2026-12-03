import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

it.each([false, true])("recovers a failed ACP delegation inside the same Pi conversation without replaying native work (partial output: %s)", async afterOutput => {
  const fixture = await nativeAppFixture("grok", dataDir => ({
    FAKE_ACP_MODELS: "fixture-model", FAKE_ACP_DUMP: join(dataDir, "grok-dump"), FAKE_ACP_DUMP_PROMPT: "1",
    FAKE_ACP_RPC_APPEND_FILE: join(dataDir, "grok-rpc.jsonl"), FAKE_ACP_RPC_FAILURE_FILE: join(dataDir, "rpc-failure.json"),
    ...(afterOutput ? { FAKE_ACP_RPC_FAILURE_AFTER_OUTPUT: "1" } : {}),
  }));
  const { request, turn } = fixture;
  try {
    const chief = (await request("GET", "/api/bots?messages=0")).bots.find((bot: any) => bot.chiefOfStaff);
    if (chief) await request("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: false });
    const { bot } = await request("POST", "/api/bots", { name: "Recovery coordinator" }, 201);
    const plan = (expectError = false) => fixture.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "grok", task: "Perform only the current synthetic request." }, expectError }], reply: expectError ? "The delegated app failed." : "The delegated app completed." });
    plan();await turn(bot, "REMEMBER_RECOVERY_MOSS");
    const initial = JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8"));
    writeFileSync(join(fixture.dataDir, "rpc-failure.json"), JSON.stringify({ code: -32603, message: "Internal error", data: { details: "Synthetic ACP service failure" } }));
    plan(true);
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "FAILED_WORK_MOSS", threadId: bot.threadId }, 202);
    expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.url])).toMatchObject({ status: "settled" });
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.some((row: any) => row.tool?.name === "run_cli" && row.tool.ok === false)).toBe(true);
    rmSync(join(fixture.dataDir, "rpc-failure.json"));
    plan();await turn(bot, "EXPLICIT_RETRY_MOSS");
    const resumed = JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8"));
    expect(resumed.sessionId).toBe(initial.sessionId);
    expect(resumed.resumeCursor).toBe(initial.sessionId);
    expect(JSON.stringify(resumed.messages)).toContain("REMEMBER_RECOVERY_MOSS");
    expect(JSON.stringify(resumed.messages)).toContain("FAILED_WORK_MOSS");
    const calls = readFileSync(join(fixture.dataDir, "grok-rpc.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    const prompts = calls.filter((row: any) => row.method === "session/prompt");
    expect(new Set(prompts.map((row: any) => row.pid)).size).toBeGreaterThanOrEqual(3);
    expect(calls.some((row: any) => row.method === "session/load")).toBe(false);
  } finally { await fixture.close(); }
}, 120_000);
