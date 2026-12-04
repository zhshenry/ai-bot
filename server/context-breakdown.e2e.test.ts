import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("does not invent a context category breakdown for Pi or expose a delegated CLI's context as the Bot's", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_CONTEXT_USAGE: JSON.stringify({ totalTokens: 6000, maxTokens: 200000 }) });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Context probe" }, 201);
    const context = () => request("POST", `/api/bots/${bot.id}/context`, { threadId: bot.threadId });
    expect(await context()).toEqual({ threadId: bot.threadId, breakdown: null });
    await turn(bot, "Check the fixture.");
    expect(await context()).toEqual({ threadId: bot.threadId, breakdown: null });
    await request("POST", `/api/bots/${bot.id}/start-fresh`, { threadId: bot.threadId });
    expect(await context()).toEqual({ threadId: bot.threadId, breakdown: null });
  } finally { await fixture.close(); }
}, 60_000);

it("summarizes Pi history without reporting stale native-engine context categories", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, generateText: prompt => {
    if (!prompt.includes("Summarize this conversation")) return "Context probe";
    const source = prompt.split("\n").filter(line => line.startsWith('{"id":')).map(line => JSON.parse(line)).find(entry => entry.role === "user");
    return JSON.stringify({ goals: [], constraints: [], decisions: [], completed: [{ text: "CONTEXT_SUMMARY_MOSS: the fixture report is ready.", sources: [source.id] }], pending: [], evidence: [] });
  } });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Summary probe" }, 201);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { reply: "The fixture report is ready." } }));
    await turn(bot, "Remember the fixture report.");
    await request("POST", `/api/bots/${bot.id}/compact`, { threadId: bot.threadId }, 202);
    expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.info.url])).toMatchObject({ status: "settled" });
    const rows = (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.filter((row: any) => row.kind === "compaction")).toHaveLength(1);
    expect(await request("POST", `/api/bots/${bot.id}/context`, { threadId: bot.threadId })).toEqual({ threadId: bot.threadId, breakdown: null });
    await turn(bot, "What did the report say?");
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(JSON.stringify([trace.messages, trace.prompt])).toContain("CONTEXT_SUMMARY_MOSS");
  } finally { await fixture.close(); }
}, 90_000);
