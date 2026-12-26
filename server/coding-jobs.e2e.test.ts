import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";

it.each([
  ["trae-cn", ["--permission-mode", "default", "acp", "serve"]],
  ["qoder-cn", ["--acp"]],
  ["workbuddy-code", ["--acp"]],
] as const)("dispatches an approved %s background job and reports only this Bot's result", async (application, args) => {
  const app = await nativeAppFixture(application, dir => {
    const project = join(dir, "project");
    mkdirSync(project);
    writeFileSync(join(dir, "store.json"), JSON.stringify({ id: "fixture-only", createFixture: true, model: "native-model",
      defaultModel: "native-model", cwd: project, turns: [] }));
    return { HOME: dir, USERPROFILE: dir, FAKE_NATIVE_KIND: application, FAKE_NATIVE_STORE: join(dir, "store.json"),
      QODERCN_CONFIG_DIR: join(dir, ".qoder-cn"), TRAECLI_HOME: join(dir, ".trae"), CODEBUDDY_CONFIG_DIR: join(dir, ".codebuddy") };
  }, { cli: fileURLToPath(new URL("./testing/fake-native-conversations.ts", import.meta.url)) });
  try {
    const { bot } = await app.request("POST", "/api/bots", { name: "Fixture manager" }, 201);
    await app.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    const messages = async () => (await app.request("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[];
    const projectPath = join(app.dataDir, "project");
    app.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application, task: "fixture task", newConversation: true, projectPath, background: true } }], reply: "Requested." });
    await app.request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Start the fixture in the background." }, 202);
    const pending = async () => (await messages()).find(row => row.card?.requestId && !row.card.answered)?.card;
    await expect.poll(pending, { timeout: 18000 }).toBeTruthy();
    const store = () => JSON.parse(readFileSync(join(app.dataDir, "store.json"), "utf8"));
    expect(store().turns).toEqual([]);
    await app.request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await pending()).requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", app.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
    const tool = (await messages()).find(row => row.tool?.name === "run_cli")?.tool;
    expect(tool?.output).toContain("accepted");
    await expect.poll(async () => (await messages()).some(row => row.kind === "text" && row.text.includes("fixture-only")), { timeout: 15000 }).toBe(true);
    expect(store().turns).toEqual([expect.objectContaining({ cwd: projectPath, args, text: "fixture task" })]);
    app.plan(bot.id, { steps: [{ tool: "coding_threads", arguments: { action: "jobs", application } }], reply: "Checked." });
    await app.turn(bot, "Check the background job.");
    const result = (await messages()).findLast(row => row.tool?.name === "coding_threads")?.tool;
    expect(result?.output).toContain("completed");
    expect(result?.output).not.toContain("original blue orchid");
  } finally { await app.close(); }
}, 90000);
