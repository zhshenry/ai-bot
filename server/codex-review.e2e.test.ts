import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("persists one delegated Codex review timeout while Pi completes and preserves Ask on retry", async () => {
  const server = await launchRestartableServer({ scripted: true });
  const { request } = localFixtureClient(server.url);
  const dump = join(server.dataDir, "codex-dump.json");
  try {
    await server.stop();
    mkdirSync(join(server.dataDir, ".codex"), { recursive: true });
    writeFileSync(join(server.dataDir, ".codex", "config.toml"), 'model = "fake-codex-model"\n');
    const path = join(server.dataDir, "config.json");
    const config = JSON.parse(readFileSync(path, "utf8"));
    config.instances.codex = { driver: "codex", cliConnected: true, config: { cli: fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url)) }, environment: {
      FAKE_CODEX_MODE: "review-events", FAKE_CODEX_DUMP: dump, FAKE_CODEX_DUMP_TURNS_ONLY: "1",
      FAKE_CODEX_REVIEW_ONCE_FILE: join(server.dataDir, "review-once"),
      FAKE_CODEX_REVIEW_EVENTS: JSON.stringify([
        { method: "guardianWarning", params: { threadId: "codex-thread-1", message: "Automatic approval review timed out." } },
        { method: "item/autoApprovalReview/completed", params: { threadId: "codex-thread-1", turnId: "turn-1", reviewId: "review-1", review: { status: "timedOut" }, action: { type: "command", command: "git status --short" } } },
      ]),
    } };
    writeFileSync(path, JSON.stringify(config));
    await server.start();
    await expect.poll(async () => (await request("GET", "/api/instances?fresh=1")).instances.find((row: any) => row.instanceId === "codex")?.snapshot).toMatchObject({ state: "available" });
    const { bot } = await request("POST", "/api/bots", { name: "Codex review coordinator" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", acknowledgeLocalAuto: true });
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { steps: [{ tool: "run_cli", arguments: { application: "codex", task: "Inspect the synthetic fixture." } }], resumeSteps: [{ tool: "run_cli", arguments: { application: "codex", task: "Inspect the synthetic fixture again." } }], reply: "Codex work returned.", resumeReply: "Codex work returned." } }));
    const rows = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
    const notices = async () => (await rows()).filter(row => row.tool?.name?.startsWith("notice: Codex automatic review"));
    const nativeTurn = () => JSON.parse(readFileSync(dump, "utf8")).calls.findLast((row: any) => row.method === "turn/start");
    const withPermission = async (text: string) => {
      await request("POST", `/api/bots/${bot.id}/messages`, { text, threadId: bot.threadId }, 202);
      let card: any;
      await expect.poll(async () => {
        card = (await rows()).findLast(row => row.card?.tool === "run_cli" && !row.card.answered)?.card;
        return Boolean(card);
      }, { timeout: 15_000 }).toBe(true);
      await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" });
      expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", server.url])).toMatchObject({ status: "settled" });
    };
    await withPermission("Run the verification task.");
    expect(await notices()).toHaveLength(1);
    expect((await notices())[0].tool.name).toContain("git status --short");
    expect((await notices())[0].tool.name).toContain("Retry stays Auto");
    expect(nativeTurn().params.approvalsReviewer).toBe("auto_review");
    expect((await rows()).some(row => row.tool?.output?.includes("done from fake codex") && row.tool.output.includes("Action did not run."))).toBe(true);
    await server.stop();
    await server.start();
    expect(await notices()).toHaveLength(1);
    await request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask" });
    await withPermission("Retry with Ask.");
    expect(nativeTurn().params.approvalsReviewer).toBe("user");
    expect(await notices()).toHaveLength(1);
    expect((await rows()).filter(row => row.text === "Codex work returned.")).toHaveLength(2);
  } finally { await server.close(); }
}, 120_000);
