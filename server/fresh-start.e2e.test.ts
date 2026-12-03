import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";

const OLD = /OLD_SECRET_ALPHA|OLD_BETA_REPLY|OLD_DELTA_REPLY|OLD_GAMMA_MORE|Earlier conversation summary/;

it.each([false, true])("keeps pre-divider history visible while excluding it from Pi after a fresh start (restart %s)", async restart => {
  const server = await launchRestartableServer({ scripted: true, models: ["fixture-model", "alternate-model"] });
  const { request, turn } = localFixtureClient(server.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Fresh probe" }, 201);
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { turns: [
      { reply: "OLD_BETA_REPLY" }, { reply: "OLD_DELTA_REPLY" }, { reply: "After one" }, { reply: "After two" }, { reply: "After a model switch" },
    ] } }));
    const sent = () => {
      const rows = readFileSync(join(server.dataDir, "fake-pi-requests.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
      return rows.findLast(row => row.stream && row.messages.some((message: any) => message.role === "user"));
    };
    const messages = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
    await turn(bot, "OLD_SECRET_ALPHA remember this");
    await turn(bot, "OLD_GAMMA_MORE and this");
    expect(JSON.stringify(sent().messages)).toContain("OLD_SECRET_ALPHA");
    expect(JSON.stringify(sent().messages)).toContain("OLD_BETA_REPLY");
    const reset = await request("POST", `/api/bots/${bot.id}/start-fresh`, { threadId: bot.threadId });
    expect(reset.message?.compaction?.fresh).toBe(true);
    expect((await messages()).some(row => row.text?.includes("OLD_SECRET_ALPHA"))).toBe(true);
    if (restart) { await server.stop(); await server.start(); }
    await turn(bot, "After the divider");
    expect(JSON.stringify(sent().messages)).not.toMatch(OLD);
    expect(JSON.stringify(sent().messages)).toContain("After the divider");
    await turn(bot, "Still fresh");
    expect(JSON.stringify(sent().messages)).not.toMatch(OLD);
    expect(JSON.stringify(sent().messages)).toContain("After the divider");
    expect(JSON.stringify(sent().messages)).toContain("Still fresh");
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { modelSelection: { instanceId: "pi-agent", model: "alternate-model" }, requireAvailableModel: true });
    await turn(bot, "Now on another model");
    expect(sent().model).toBe("alternate-model");
    expect(JSON.stringify(sent().messages)).not.toMatch(OLD);
    expect(JSON.stringify(sent().messages)).toContain("Still fresh");
    expect((await messages()).filter(row => row.compaction?.fresh)).toHaveLength(1);
    expect((await messages()).some(row => row.text === "OLD_BETA_REPLY")).toBe(true);
  } finally { await server.close(); }
}, 120_000);

it("refuses a fresh start while Pi is running and records one divider for repeated idle presses", async () => {
  const server = await launchRestartableServer({ scripted: true });
  const { request, raw } = localFixtureClient(server.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Busy fresh probe" }, 201);
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { gateFile: join(server.dataDir, "blocked-model"), reply: "Never reached." } }));
    await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Hold this turn." }, 202);
    await expect.poll(async () => (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id)?.busy).toBe(true);
    const fresh = () => raw("POST", `/api/bots/${bot.id}/start-fresh`, { threadId: bot.threadId });
    expect((await fresh()).status).toBe(409);
    await request("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
    await expect.poll(async () => (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id)?.busy).toBe(false);
    expect(await fresh()).toMatchObject({ status: 200, body: { message: { compaction: { fresh: true } } } });
    expect(await fresh()).toMatchObject({ status: 200, body: { message: null } });
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages;
    expect(rows.filter((row: any) => row.compaction?.fresh)).toHaveLength(1);
  } finally { await server.close(); }
}, 90_000);
