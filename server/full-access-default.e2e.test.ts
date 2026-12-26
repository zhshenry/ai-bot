import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

it("starts at Ask, delegates native apps after Full is chosen, and preserves Ask across restart", async () => {
  const fixture = await launchRestartableServer({ scripted: true, botMode: "product" });
  const { request, raw } = localFixtureClient(fixture.url);
  const tasks = piTaskFixture(fixture.dataDir, raw);
  const codexDump = join(fixture.dataDir, "codex-turn.json");
  const claudeDump = join(fixture.dataDir, "fake-claude-dump.json");
  const stored = (id: string) => JSON.parse(readFileSync(join(fixture.dataDir, "bots.json"), "utf8")).find((bot: any) => bot.id === id);
  try {
    await fixture.stop();
    mkdirSync(join(fixture.dataDir, ".claude"), { recursive: true });
    writeFileSync(join(fixture.dataDir, ".claude", "settings.json"), JSON.stringify({ model: "fixture-model" }));
    mkdirSync(join(fixture.dataDir, ".codex"), { recursive: true });
    writeFileSync(join(fixture.dataDir, ".codex", "config.toml"), 'model = "fake-codex-model"\n');
    const configPath = join(fixture.dataDir, "config.json"), config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.claude.cliConnected = true;
    delete config.instances.claude.environment;
    config.instances.codex = { driver: "codex", cliConnected: true, config: { cli: fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url)) },
      environment: { FAKE_CODEX_DUMP: codexDump } };
    writeFileSync(configPath, JSON.stringify(config));
    await fixture.start();
    await request("GET", "/api/instances?fresh=1");
    const { bot } = await request("POST", "/api/bots", { name: "Native app coordinator" }, 201);
    expect(bot.approvalMode).toBe("ask");
    expect(stored(bot.id).approvalMode).toBe("ask");
    await request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    for (const app of ["claude", "codex"]) {
      tasks.setPlan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: app, task: "Inspect the synthetic fixture." } }], reply: "Native work finished." });
      await request("POST", `/api/bots/${bot.id}/messages`, { text: "Run " + app + ".", threadId: bot.threadId }, 202);
      const outcome = await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.url]);
      expect(outcome, JSON.stringify((await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages)).toMatchObject({ status: "settled" });
      if (app === "claude") {
        const argv = JSON.parse(readFileSync(claudeDump, "utf8")).argv;
        expect(argv[argv.indexOf("--permission-mode") + 1]).toBe("bypassPermissions");
      } else {
        const calls = JSON.parse(readFileSync(codexDump, "utf8")).calls;
        const thread = calls.findLast((call: any) => call.method === "thread/start").params;
        const turn = calls.findLast((call: any) => call.method === "turn/start").params;
        expect(thread).toMatchObject({ approvalPolicy: "never", sandbox: "danger-full-access" });
        expect(turn).toMatchObject({ approvalPolicy: "never", sandboxPolicy: { type: "dangerFullAccess" } });
        expect(thread).not.toHaveProperty("approvalsReviewer");
        expect(turn).not.toHaveProperty("approvalsReviewer");
      }
    }
    const assigned = await tasks.assignedTask(bot.id, "Full assignment");
    expect(assigned.approvalMode).toBe("full");
    await request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask", applyToAllThreads: true });
    await fixture.stop();await fixture.start();
    expect(stored(bot.id).approvalMode).toBe("ask");
    const profile = (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect(profile.approvalMode).toBe("ask");
    expect(profile.tasks.every((row: any) => row.approvalMode === "ask")).toBe(true);
    tasks.setPlan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "codex", task: "Do not execute without approval." }, expectError: true }], reply: "The person declined." });
    const before = readFileSync(codexDump, "utf8");
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "Try Codex.", threadId: bot.threadId }, 202);
    let card: any;
    await expect.poll(async () => {
      card = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages.findLast((row: any) => row.card?.tool === "run_cli" && !row.card.answered)?.card;
      return Boolean(card);
    }, { timeout: 15_000 }).toBe(true);
    await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "deny" });
    expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.url])).toMatchObject({ status: "settled" });
    expect(readFileSync(codexDump, "utf8")).toBe(before);
    await request("POST", "/api/bots", { name: "Rejected legacy primary", modelSelection: { instanceId: "codex", model: "fake-codex-model" } }, 400);
  } finally { await tasks.close();await fixture.close(); }
}, 120_000);
