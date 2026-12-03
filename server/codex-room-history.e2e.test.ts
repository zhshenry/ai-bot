import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("keeps delegated Codex calls ephemeral while Pi retains independent direct and room histories", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "aibot-codex-history-"));
  const calls = join(scratch, "codex-calls.jsonl");
  const fixture = await launchVerificationServer({ FAKE_CODEX_MODE: "resume", FAKE_CODEX_CALL_LOG: calls }, undefined, undefined, undefined, undefined, { scripted: true }, ["codex"]);
  const { url, dataDir } = fixture.info, { request, turn } = localFixtureClient(url);
  try {
    mkdirSync(join(dataDir, ".codex"), { recursive: true });
    writeFileSync(join(dataDir, ".codex", "config.toml"), 'model = "fake-codex-model"\n');
    await expect.poll(async () => (await request("GET", "/api/instances?fresh=1")).instances.find((row: any) => row.instanceId === "codex")?.snapshot).toMatchObject({ state: "available" });
    await request("PATCH", "/api/instances/codex", { cliConnected: true });
    const { bot } = await request("POST", "/api/bots", { name: "Codex coordinator" }, 201);
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "run_cli", arguments: { application: "codex", task: "Inspect the synthetic fixture." } }], reply: "Codex fixture finished." } }));
    const sessions: string[] = [];
    for (const text of ["First direct request", "Second direct request"]) {
      await turn(bot, text);
      sessions.push(JSON.parse(readFileSync(fixture.turnTracePath, "utf8")).sessionId);
    }
    expect(sessions[1]).toBe(sessions[0]);
    const { group } = await request("POST", "/api/groups", { name: "Planning room", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } }, 201);
    for (const text of ["First room request", "Second room request"]) {
      await request("POST", `/api/groups/${group.id}/messages`, { text, threadId: group.threadId }, 202);
      expect(await runControlAiBot(["wait", "--channel", group.id, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
      sessions.push(JSON.parse(readFileSync(fixture.turnTracePath, "utf8")).sessionId);
    }
    expect(sessions[2]).not.toBe(sessions[0]);
    expect(sessions[3]).toBe(sessions[2]);
    const events = readFileSync(calls, "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(events.filter(row => row.method === "thread/resume")).toEqual([]);
    expect(events.filter(row => row.method === "thread/start").map(row => row.params.ephemeral)).toEqual([true, true, true, true]);
    expect(events.filter(row => row.method === "turn/start")).toHaveLength(4);
    const requests = readFileSync(join(dataDir, "fake-pi-requests.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(requests.filter(row => row.messages.some((message: any) => message.role === "tool" && JSON.stringify(message).includes("done from fake codex"))).length).toBeGreaterThanOrEqual(4);
  } finally { await fixture.close(); await removeTempDir(scratch); }
}, 120_000);
