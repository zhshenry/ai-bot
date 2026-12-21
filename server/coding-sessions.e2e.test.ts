import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

const sessionId = "claude-background-original";
const jobId = "0a1b2c3d";
const grokSession = "grok-active-original";
const cli = (file: string) => fileURLToPath(new URL("./testing/" + file, import.meta.url));

async function fixture(includeGrok = false) {
  const app = await nativeAppFixture("claude", dataDir => {
    const home = join(dataDir, ".claude");
    const job = { kind: "background", id: jobId, sessionId, cwd: dataDir, startedAt: 1770000000000,
      name: "Same title", state: "working", status: "busy" };
    writeFileSync(join(home, "jobs.json"), JSON.stringify([job, { ...job, id: "0a1b2c3e", kind: "interactive" }]));
    return { HOME: dataDir, USERPROFILE: dataDir, CLAUDE_CONFIG_DIR: home };
  }, { cli: cli("fake-claude-background.ts") });
  try {
    const { dataDir, request } = app;
    const grokFile = join(dataDir, "grok-control.json");
    await app.stop();
    const path = join(dataDir, "config.json"), config = JSON.parse(readFileSync(path, "utf8"));
    if (includeGrok) {
      const home = join(dataDir, ".grok");
      mkdirSync(home, { recursive: true });
      writeFileSync(join(home, "config.toml"), 'model = "fixture-model"\n');
      writeFileSync(grokFile, JSON.stringify({
        sessions: [{ sessionId: grokSession, cwd: dataDir, title: "Same title", modelId: "fixture-model", activity: "working", resident: true, origin: { kind: "local" } }],
        summaries: { [grokSession]: { info: { id: grokSession, cwd: dataDir }, grok_home: home,
          created_at: "2026-12-14T00:00:00Z", request_id: "grok-prompt", attempt_id: "grok-attempt", next_trace_turn: 1 } },
      }));
      config.instances.grok = { driver: "grokAgent", cliConnected: true, config: { cli: cli("fake-grok-control.ts") },
        environment: { HOME: dataDir, USERPROFILE: dataDir, GROK_HOME: home, FAKE_GROK_CONTROL_FILE: grokFile } };
    } else {
      const home = join(dataDir, ".claude"), project = join(dataDir, "fixture-project");
      const transcript = join(home, "projects", "fixture", sessionId + ".jsonl");
      mkdirSync(join(home, "projects", "fixture"), { recursive: true });
      mkdirSync(project);
      const jobs = JSON.parse(readFileSync(join(home, "jobs.json"), "utf8"));
      jobs[0].cwd = project;
      writeFileSync(join(home, "jobs.json"), JSON.stringify(jobs));
      writeFileSync(transcript, [
        { type: "user", sessionId, cwd: project, uuid: "u1", message: { content: "Original task" } },
        { type: "assistant", sessionId, cwd: project, uuid: "a1", message: { model: "native-model", content: "Original reply" } },
      ].map(row => JSON.stringify(row)).join("\n") + "\n");
      const store = join(dataDir, "native-history.json");
      writeFileSync(store, JSON.stringify({ id: sessionId, model: "native-model", cwd: project, transcript, turns: [] }));
      const executable = join(dataDir, "stable-background.mjs");
      writeFileSync(executable, `#!/usr/bin/env node
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
const home = process.env.CLAUDE_CONFIG_DIR;
if (["agents", "stop", "logs"].includes(args[0])) {
  appendFileSync(join(home, "calls.jsonl"), JSON.stringify(args) + "\\n");
  if (args.join(" ") !== "agents --json --all") process.exit(1);
  console.log(readFileSync(join(home, "jobs.json"), "utf8"));
} else {
  await import(${JSON.stringify(new URL("./testing/fake-native-conversations.ts", import.meta.url).href)});
}
`, { mode: 0o755 });
      config.instances.claude.config.cli = executable;
      Object.assign(config.instances.claude.environment, { FAKE_NATIVE_KIND: "claude", FAKE_NATIVE_STORE: store });
    }
    writeFileSync(path, JSON.stringify(config));
    await app.start();
    const { bot } = await request("POST", "/api/bots", { name: "Coding sessions fixture" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    const messages = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
    const evidence = app.planPath + ".evidence.jsonl";
    const traces = () => existsSync(evidence) ? readFileSync(evidence, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
    async function call(args: Record<string, string>, decision?: "allow" | "deny") {
      const before = traces().length;
      app.plan(bot.id, { steps: [{ tool: "coding_threads", arguments: args, expectError: decision === "deny" }], reply: "Fixture finished." });
      await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: `Please ${args.action} on ${args.application}.` }, 202);
      if (decision) {
        const pending = async () => (await messages()).find(row => row.card?.requestId && !row.card.answered)?.card;
        await expect.poll(pending, { timeout: 20000 }).toBeTruthy();
        await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await pending()).requestId, behavior: decision });
      }
      const settled = await runControlAiBot(["wait", "--url", app.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
      expect(settled).toMatchObject({ status: "settled" });
      const entry = traces().slice(before).findLast(trace => trace.botId === bot.id)?.evidence?.findLast((item: any) => item.step.tool === "coding_threads");
      expect(entry?.event, JSON.stringify(settled).slice(-2000)).toMatchObject({ ok: decision !== "deny" });
      return entry.message.content as string;
    }
    const calls = () => readFileSync(join(dataDir, ".claude", "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as string[]);
    return { ...app, bot, call, calls, messages, grokFile };
  } catch (error) { await app.close(); throw error; }
}

test("Pi queries two connected sources separately without merging equal titles or writing either runtime", async () => {
  const app = await fixture(true);
  try {
    const overview = JSON.parse(await app.call({ action: "overview", application: "all" }));
    expect(overview.sources).toHaveLength(2);
    expect(overview.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ application: "claude", scope: "background-jobs-only",
        sessions: expect.arrayContaining([expect.objectContaining({ threadId: sessionId, jobId, state: "running", evidence: "original-runtime" })]) }),
      expect.objectContaining({ application: "grok", scope: "shared-leader",
        sessions: expect.arrayContaining([expect.objectContaining({ threadId: grokSession, state: "running", evidence: "original-runtime" })]) }),
    ]));
    expect(overview).toMatchObject({ coverage: { possibleOverlap: true }, totals: null });
    expect(JSON.stringify(overview)).not.toContain("jobKey");
    expect(app.calls()).toContainEqual(["agents", "--json", "--all"]);
    expect(JSON.parse(readFileSync(app.grokFile, "utf8")).writes).toBeUndefined();
  } finally { await app.close(); }
}, 120000);

test("a direct Pi chat confirms Claude tracking, cancels locally and refuses unverified session controls", async () => {
  const app = await fixture();
  try {
    const { bot, request } = app;
    const target = { application: "claude", threadId: sessionId };
    const original = { botId: bot.id, threadId: bot.threadId };
    const watchFile = join(app.dataDir, "providers", "coding-watches.json");
    const subscriptions = () => existsSync(watchFile) ? JSON.parse(readFileSync(watchFile, "utf8")).entries : [];
    const overview = JSON.parse(await app.call({ application: "claude", action: "overview" }));
    expect(overview.sources).toMatchObject([{ application: "claude", sessions: [{ threadId: sessionId, jobId, state: "running" }] }]);
    expect(subscriptions()).toEqual([]);
    await app.call({ ...target, action: "track" }, "deny");
    expect(subscriptions()).toEqual([]);
    expect(JSON.parse(await app.call({ ...target, action: "track" }, "allow"))).toEqual({ ...target, tracking: true });
    expect(subscriptions()).toMatchObject([{ target: { ...original, application: "claude", sessionId } }]);
    expect(JSON.parse(await app.call({ ...target, action: "untrack" }))).toEqual({ ...target, tracking: false });
    expect(subscriptions()).toEqual([]);
    const api = "/api/coding-sessions";
    await request("POST", api, { ...original, messageId: randomUUID(), action: "inspect" }, 409);
    app.plan(bot.id, { steps: [
      { tool: "coding_threads", arguments: { ...target, action: "bind" } },
      { tool: "run_cli", arguments: { ...target, task: "Read the fixture." } },
    ], reply: "Fixture finished." });
    await app.turn(bot, "Continue my selected fixture conversation.");
    const receipt = (await app.messages()).findLast(row => row.tool?.name === "run_cli");
    expect(receipt?.tool.ok).toBe(true);
    const selection = { ...original, messageId: receipt.id };
    const view = await request("POST", api, { ...selection, action: "inspect" });
    expect(view).toMatchObject({ state: "running", actions: expect.arrayContaining(["stop", "track"]), token: expect.any(String) });
    const before = app.calls().length;
    await request("POST", api, { ...selection, action: "stop", token: randomUUID() }, 409);
    expect(app.calls()).toHaveLength(before);
    expect(await request("POST", api, { ...selection, action: "track", token: view.token })).toMatchObject({ tracking: true });
    await request("POST", api, { ...selection, action: "stop", token: view.token }, 409);
    await app.stop();
    const jobsFile = join(app.dataDir, ".claude", "jobs.json"), jobs = JSON.parse(readFileSync(jobsFile, "utf8"));
    jobs[0].state = "done";
    jobs[0].status = "idle";
    writeFileSync(jobsFile, JSON.stringify(jobs));
    await app.start();
    const notices = async () => (await app.messages()).filter(row =>
      row.role === "bot" && row.kind === "text" && row.text?.includes("completed this turn"));
    await expect.poll(notices, { timeout: 20000 }).toHaveLength(1);
    expect((await notices())[0].text).toContain(sessionId.slice(0, 12));
    expect(subscriptions()).toEqual([]);
    expect(app.calls().every(args => args.join(" ") === "agents --json --all")).toBe(true);
  } finally { await app.close(); }
}, 180000);
