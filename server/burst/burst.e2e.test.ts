import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";

it("keeps one continuous chat and rejects model attempts to open retired burst chats", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Researcher" }, 201);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
      steps: [{ tool: "burst", arguments: { task: "Research companies", instructions: "Find founding dates.", items: ["Acme", "Globex"] }, unavailable: true, expectError: true }],
      reply: "I will keep this work in the current chat.",
    } }));
    await turn(bot, "Research these companies.");
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(trace.tools.some((name: string) => /(?:^|_)(?:burst|start_thread|close_thread)$/.test(name))).toBe(false);
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.some((row: any) => row.kind === "burst")).toBe(false);
    expect(rows.some((row: any) => row.tool?.ok === false)).toBe(true);
    expect(rows.some((row: any) => row.text === "I will keep this work in the current chat.")).toBe(true);
    const saved = (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect(saved.tasks).toHaveLength(1);
    expect(saved.tasks[0].threadId).toBe(bot.threadId);
  } finally { await fixture.close(); }
}, 60_000);
