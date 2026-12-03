import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { removeTempDir } from "./testing/cleanup.ts";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { openSse } from "./testing/sse.ts";

it("leaves repeated Pi tool failures alone when off, warns at five, and stops only with a stop threshold", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "aibot-loop-guard-"));
  const nativeGate = join(scratch, "native-finish");
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: nativeGate,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify(Array.from({ length: 12 }, () => ({ name: "Bash", input: { command: "git status" }, ok: false, output: "fatal: not a git repository" }))),
  }, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info, { request } = localFixtureClient(url);
  const stream = await openSse(url + "/api/events", { origin: url });
  const gate = join(dataDir, "finish-repeated-calls");
  const plans: Record<string, unknown> = {};
  const rows = async (id: string) => (await request("GET", `/api/threads/${id}/messages?limit=200`)).messages as any[];
  const logged = (thread: string) => readFileSync(fixture.info.logPath, "utf8").split("\n").filter(line => line.startsWith("[loop-guard] ") && line.includes(`thread=${thread} `));
  const calls = (thread: string) => stream.frames.filter(frame => frame.kind === "runtime" && frame.event?.threadId === thread && frame.event.type === "item.completed" && frame.event.itemType === "tool" && frame.event.itemId?.startsWith("native-"));
  const start = async (name: string, count: number) => {
    const { bot } = await request("POST", "/api/bots", { name }, 201);
    plans[bot.id] = { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Inspect the synthetic folder." } }], gateFile: gate, reply: "Finished the fixture.", echoSteered: true };
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify(plans));
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "go", threadId: bot.threadId }, 202);
    await expect.poll(() => calls(bot.threadId).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(count);
    return bot;
  };
  const finish = async (bot: { id: string }) => {
    writeFileSync(nativeGate, "finish");
    writeFileSync(gate, "finish");
    await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", url]);
    rmSync(gate);
    rmSync(nativeGate);
  };
  try {
    const quiet = await start("Quiet", 12);
    await finish(quiet);
    expect(logged(quiet.threadId)).toEqual([]);
    expect((await rows(quiet.threadId)).some(row => row.text === "Finished the fixture.")).toBe(true);
    await request("PATCH", "/api/config", { loopGuard: { enabled: true } });
    const told = await start("Told", 12);
    await expect.poll(() => logged(told.threadId).some(line => line.includes("steer sent:") && line.includes("failures-in-a-row=5"))).toBe(true);
    await finish(told);
    expect(logged(told.threadId).filter(line => line.includes("steer sent:"))).toHaveLength(1);
    expect(logged(told.threadId).some(line => line.includes("stop sent:"))).toBe(false);
    const prompts = readFileSync(join(dataDir, "fake-pi-requests.jsonl"), "utf8");
    expect(prompts).toContain("this exact call has failed the same way 5 times in a row");
    expect((await rows(told.threadId)).filter(row => row.role === "user").map(row => row.text)).toEqual(["go"]);
    await request("PATCH", "/api/config", { loopGuard: { stopAt: 10 } });
    const stopped = await start("Stopped", 10);
    await expect.poll(() => logged(stopped.threadId).some(line => line.includes("stop sent:") && line.includes("failures-in-a-row=10")), { timeout: 15_000 }).toBe(true);
    await expect.poll(async () => (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === stopped.id)?.busy).toBe(false);
    const stoppedRows = await rows(stopped.threadId);
    expect(stoppedRows.filter(row => row.tool?.ok === false && row.tool?.name?.includes("the turn was stopped"))).toHaveLength(1);
    expect(stoppedRows.some(row => row.text?.startsWith("Finished the fixture."))).toBe(false);
    expect(logged(stopped.threadId).filter(line => line.includes("steer sent:"))).toHaveLength(1);
    expect(logged(stopped.threadId).join("\n")).not.toContain("missing-fixture-file");
    expect(existsSync(gate)).toBe(false);
  } finally { stream.close();await fixture.close();await removeTempDir(scratch); }
}, 180_000);
