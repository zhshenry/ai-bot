import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

it("clears a Pi setup failure when the credential recovers and another assigned execution succeeds", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, raw, turn } = localFixtureClient(fixture.info.url);
  const tasks = piTaskFixture(fixture.info.dataDir, raw);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Quill" }, 201);
    const assigned = await tasks.assignedTask(bot.id, "Later work");
    tasks.setPlan(bot.id, { error: "Invalid API key", errorStatus: 401 });
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "Check the credential.", threadId: bot.threadId }, 202);
    expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.info.url])).toMatchObject({ status: "failed" });
    const saved = async () => (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect((await saved()).activity).toBe("dead");
    await expect.poll(async () => (await request("GET", "/api/bots?messages=0")).bots.every((row: any) => !row.busy), { timeout: 20_000 }).toBe(true);
    tasks.setPlan(bot.id, { reply: "The credential works again." });
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    const connection = (await request("GET", "/api/instances")).instances.find((row: any) => row.instanceId === "pi-agent").modelConnection;
    await request("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", displayName: "Recovered model", url: connection.url, protocol: connection.protocol, key: "recovered-fixture-key", models: [trace.model] });
    await turn(bot, "Continue the assigned work.", assigned.threadId);
    expect((await saved()).activity).not.toBe("dead");
    expect((await saved()).tasks.find((row: any) => row.threadId === bot.threadId).activity ?? "idle").toBe("idle");
  } finally { await tasks.close();await fixture.close(); }
}, 90_000);
