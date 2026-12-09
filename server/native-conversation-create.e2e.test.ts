import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakeCodeAI } from "./testing/fake-codeai.ts";

test("an actual Pi creates a native CodeAI chat in the chosen project and receives its persistent ID", async () => {
  const provider = await startFakeCodeAI();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_CODEAI_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const base = resolve(".aibot-scratch/verify-evidence/rel022-implementation"); mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, "native-create-")), report: Record<string, unknown> = { passed: false };
  try {
    await request("POST", "/api/codeai", {});
    const { bot } = await request("POST", "/api/bots", { name: "Native creation fixture" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["codeai"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const project = join(fixture.info.dataDir, "owned-project"); mkdirSync(project);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [
      { tool: "run_cli", arguments: { application: "codeai-desktop", task: "First native task", newConversation: true, projectPath: project } },
    ], reply: "Created the selected native chat; its ID is codeai-created-chat." } }));
    await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", `Create a new native CodeAI chat in ${project} and send First native task.`, "--wait", "turn", "--timeout", "60s"]);
    const turns = readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(turns).toHaveLength(1);
    const events = turns[0].evidence.map((entry: { event: { ok: boolean; output: string } }) => entry.event);
    expect(events).toHaveLength(1); expect(events[0].ok).toBe(true); expect(events[0].output).toContain("codeai-created-chat");
    expect(provider.actions).toEqual([{ action: "send_message", payload: { prompt: "First native task", forceNewSession: true } }]);
    expect(provider.sessions[0]).toMatchObject({ id: "codeai-created-chat", projectPath: project, model: "default-model-B" });
    Object.assign(report, { passed: true, calls: provider.actions, nativeSession: provider.sessions[0], events });
  } finally {
    writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath)); writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
    await fixture.close(); await provider.close();
  }
}, 120_000);
