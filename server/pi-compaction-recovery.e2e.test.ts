import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { request } from "../scripts/mcp-server.ts";
import { readRegistry } from "./testing/registry.ts";

it("persists partial Pi summaries through failure and continues without replaying completed tools", async () => {
  let summaryCalls = 0, fail = true;
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true,
    generateText: prompt => {
      if (!prompt.includes("Return only JSON with these six array fields")) return "Fixture helper response";
      summaryCalls++;
      if (fail && summaryCalls === 2) return { text: "Invalid synthetic summary", usage: { prompt_tokens: 31, completion_tokens: 7, total_tokens: 38 } };
      const entries = prompt.split("\n").filter(line => line.startsWith('{"id":')).map(line => JSON.parse(line));
      const ids = [...new Set(entries.flatMap(entry => { try { return JSON.parse(entry.text).goals.flatMap((fact: any) => fact.sources); } catch { return [entry.id]; } }))];
      return { text: JSON.stringify({ goals: [{ text: "Preserve the original fixture task", sources: ids }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] }),
        usage: { prompt_tokens: 31, completion_tokens: 7, total_tokens: 38 } };
    },
  });
  const evidence: Record<string, unknown> = { fixture: fixture.info.url, realProviderCalls: false };
  try {
    const cli = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
    const bot = (await cli("new-bot", "--name", "Isolated context recovery")).bot;
    const thread = bot.activeTaskId, plan = join(fixture.info.dataDir, "room-plan.json");
    const send = async (text: string, expected = "settled") => { await cli("send", "--bot", bot.id, "--task", thread, "--text", text);expect((await cli("wait", "--bot", bot.id, "--task", thread, "--timeout", "30")).status).toBe(expected); };
    const messages = async () => ((await request(`/api/threads/${thread}/messages`, {}, fixture.info.url)) as any).messages as any[];
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "trigger_info", arguments: {} }], reply: "Warmup done." } }));
    await send("Read the fixture trigger information once. Do not create or change any automation.");
    const session = createHash("sha256").update(JSON.stringify(["pi-agent", bot.id, thread])).digest("hex");
    const sessionFile = join(fixture.info.dataDir, "pi-agent-sessions", `${session}.json`);
    const original = JSON.parse(readFileSync(sessionFile, "utf8"));
    const seeded = Array.from({ length: 8 }, (_, index) => ({ role: "user", content: `Synthetic old observation ${index}: ` + "Historical fixture data. ".repeat(2_200), timestamp: Date.now() - 1_000_000 + index }));
    writeFileSync(sessionFile, JSON.stringify([...seeded, ...original]));
    writeFileSync(plan, JSON.stringify({ [bot.id]: { reply: "Recovered original fixture task." } }));
    await send("Continue the fixture task; preserve the earlier completed tool result. I prefer short reports from now on.", "failed");
    const failed = await messages();
    expect(failed.some(message => message.tool?.nameCode === "serverError.model.contextSummaryInvalid")).toBe(true);
    const source = failed.findLast(message => message.role === "user");
    const pending = readFileSync(join(fixture.info.dataDir, "memory-capture-pending.json"), "utf8");
    expect(JSON.parse(pending).batches[0].sources).toContainEqual({ sourceId: source.id });
    expect(pending).not.toContain("short reports");
    const checkpoint = join(fixture.info.dataDir, "pi-agent-compactions", `${session}.json`);
    expect(Object.keys(JSON.parse(readFileSync(checkpoint, "utf8")).states)).toHaveLength(1);
    const beforeResume = summaryCalls;fail = false;
    await send("Explicitly continue the same fixture task from its saved context-summary progress.");
    const completed = await messages();expect(completed.some(message => message.text === "Recovered original fixture task." && message.turnTerminal)).toBe(true);
    const notices = await Promise.all(completed.filter(message => message.tool?.nameCode === "chat.notice.contextSummary").map(async message =>
      JSON.parse(((await request(`/api/threads/${thread}/messages/${message.id}/tool`, {}, fixture.info.url)) as any).output)));
    expect(notices.at(-1).fallback).toBeUndefined();expect(notices.at(-1).reused).toBeGreaterThan(0);
    expect(notices[0].requests.some((item: any) => item.responseReceived && item.outcome === "invalid")).toBe(true);
    expect(notices[0].requests.every((item: any) => item.status === 200 && item.headersMs >= 0)).toBe(true);
    expect(existsSync(checkpoint)).toBe(false);
    const turns = readFileSync(plan + ".evidence.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(turns.flatMap(turn => turn.evidence).filter((item: any) => item.step.tool === "trigger_info")).toHaveLength(1);
    const folder = join(fixture.info.dataDir, "pi-agent-compactions");
    const records = readdirSync(folder).filter(name => name.endsWith(".ndjson")).flatMap(name => readFileSync(join(folder, name), "utf8").trim().split("\n").map(line => JSON.parse(line)));
    const firstReport = records.find(row => row.kind === "compaction" && row.attemptId === notices[0].attemptId);
    const firstMain = records.filter(row => row.kind === "usage" && row.purpose === "main" && row.turnId === firstReport.turnId);
    const failedDigest = failed.filter(message => message.kind === "digest").at(-1).digest;
    expect(failedDigest.usage.input).toBe(notices[0].usage.reduce((sum: number, usage: any) => sum + usage.input, 0) + firstMain.reduce((sum: number, row: any) => sum + row.usage.input, 0));
    expect(records.some(row => row.kind === "compaction.applied" && row.attemptId === notices.at(-1).attemptId)).toBe(true);
    expect(records.some(row => row.kind === "compaction.saved" && row.attemptId === notices.at(-1).attemptId)).toBe(true);
    evidence.summaryCalls = summaryCalls;evidence.callsBeforeResume = beforeResume;evidence.reports = notices;evidence.records = records;evidence.originalToolCalls = 1;evidence.passed = true;
  } finally {
    writeFileSync(`${fixture.info.logPath}.compaction-recovery.json`, JSON.stringify(evidence, null, 2));
    console.info(`Pi recovery evidence: ${fixture.info.logPath}.compaction-recovery.json`);await fixture.close();
  }
}, 120_000);

it("keeps a Chief's repeated delegation paused until the model budget changes", async () => {
  let summaryCalls = 0;
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true,
    generateText: prompt => {
      if (!prompt.includes("Return only JSON with these six array fields")) return "Fixture helper response";
      summaryCalls++;if (summaryCalls === 2) return "Invalid synthetic summary";
      const first = JSON.parse(prompt.split("\n").find(line => line.startsWith('{"id":'))!);
      return JSON.stringify({ goals: [{ text: "Keep the delegated fixture task", sources: [first.id] }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] });
    },
  });
  const evidence: Record<string, unknown> = { fixture: fixture.info.url, realProviderCalls: false };
  try {
    const cli = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
    const chief = (await cli("new-bot", "--name", "Isolated recovery coordinator")).bot;
    const worker = (await cli("new-bot", "--name", "Isolated recovery worker")).bot;
    const plan = join(fixture.info.dataDir, "room-plan.json");
    const writePlan = (reply: string) => writeFileSync(plan, JSON.stringify({
      [chief.id]: { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [worker.id], message: "Continue the same isolated assignment.", thread: "standing", reply: "none" } }], reply: "Assignment sent." },
      [worker.id]: { reply },
    }));
    const task = () => readRegistry(fixture.info.dataDir).bots.find((bot: any) => bot.id === worker.id)!.tasks.find((item: any) => item.openedBy?.botId === chief.id);
    const rows = async () => ((await request(`/api/threads/${task()!.threadId}/messages`, {}, fixture.info.url)) as any).messages as any[];
    const delegate = async (text: string) => {
      const before = task() ? (await rows()).filter(row => row.kind === "digest").length : 0;
      await cli("send", "--bot", chief.id, "--task", chief.activeTaskId, "--text", text);
      expect((await cli("wait", "--bot", chief.id, "--task", chief.activeTaskId, "--timeout", "30")).status).toBe("settled");
      await expect.poll(async () => Boolean(task()) && !task()!.busy && (await rows()).filter(row => row.kind === "digest").length > before, { timeout: 20_000 }).toBe(true);
    };
    writePlan("Warmup worker ready.");await delegate("Assign the isolated worker a fixture task.");
    await expect.poll(async () => (await rows()).some(row => row.text === "Warmup worker ready."), { timeout: 15_000 }).toBe(true);
    const thread = task()!.threadId;
    const session = createHash("sha256").update(JSON.stringify(["pi-agent", worker.id, thread])).digest("hex");
    const file = join(fixture.info.dataDir, "pi-agent-sessions", `${session}.json`), original = JSON.parse(readFileSync(file, "utf8"));
    const seeded = Array.from({ length: 8 }, (_, index) => ({ role: "user", content: `Synthetic old observation ${index}: ` + "Historical fixture data. ".repeat(2_200), timestamp: Date.now() - 1_000_000 + index }));
    writeFileSync(file, JSON.stringify([...seeded, ...original]));writePlan("Budget-adjusted worker completed.");
    await delegate("Continue the worker's original fixture assignment.");
    await expect.poll(async () => (await rows()).some(row => row.tool?.nameCode === "serverError.model.contextSummaryInvalid"), { timeout: 15_000 }).toBe(true);
    const beforeRetry = summaryCalls;
    await delegate("Send the worker another continuation of that same fixture assignment.");
    await expect.poll(async () => (await rows()).some(row => row.tool?.nameCode === "serverError.model.contextSummaryPaused"), { timeout: 15_000 }).toBe(true);
    expect(summaryCalls).toBe(beforeRetry);
    const instances = (await request("/api/instances", {}, fixture.info.url)) as any;
    const instance = instances.instances.find((item: any) => item.instanceId === "pi-agent");
    await request("/api/instances/pi-agent", { method: "POST", body: JSON.stringify({ instanceId: "pi-agent", displayName: instance.displayName,
      url: instance.modelConnection.url, protocol: instance.modelConnection.protocol, models: instance.modelConnection.models, contextBudgets: { "fixture-model": 256_000 } }) }, fixture.info.url);
    await delegate("Continue after the person changed the fixture model's budget.");
    await expect.poll(async () => (await rows()).some(row => row.text === "Budget-adjusted worker completed." && row.turnTerminal), { timeout: 15_000 }).toBe(true);
    evidence.passed = true;evidence.callsBeforeRetry = beforeRetry;evidence.callsAfterBudgetChange = summaryCalls;evidence.threadId = thread;
  } finally {
    writeFileSync(`${fixture.info.logPath}.delegated-compaction-recovery.json`, JSON.stringify(evidence, null, 2));
    console.info(`Delegated recovery evidence: ${fixture.info.logPath}.delegated-compaction-recovery.json`);await fixture.close();
  }
}, 120_000);
