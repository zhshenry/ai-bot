import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

async function setup({ hold = false, invalid = false, warm = true } = {}) {
  const calls: string[] = [];
  let release = () => {};
  const gate = hold ? new Promise<void>(resolve => { release = resolve; }) : undefined;
  const fixture = await launchVerificationServer({ AI_BOT_WARM_SUMMARY_TIME_SCALE: "0.001", ...(warm ? {} : { AI_BOT_WARM_SUMMARY: "0" }) }, undefined, undefined, undefined, undefined, {
    scripted: true, generateText: async prompt => {
      if (!prompt.includes("Summarize this conversation history")) return "Fixture upkeep";
      calls.push(prompt);await gate;
      const sources = prompt.split("\n").filter(line => line.startsWith('{"id":')).map(line => JSON.parse(line)).filter(entry => entry.role === "user").slice(0, 1).map(entry => entry.id);
      return invalid ? "" : JSON.stringify({ goals: [{ text: "WARM_SUMMARY_MOSS: the earlier report was prepared.", sources }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] });
    },
  });
  const { request, turn } = localFixtureClient(fixture.info.url);
  const { bot } = await request("POST", "/api/bots", { name: "Summary coordinator" }, 201);
  const plans: Record<string, unknown> = { [bot.id]: { reply: "Acknowledged." } };
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify(plans));
  await request("PATCH", "/api/config", { context: { compactAt: 1 } });
  const rows = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages as any[];
  const records = async () => (await rows()).filter(row => row.kind === "compaction");
  const prime = async () => { for (const text of ["FIRST earlier request", "SECOND keep verbatim", "THIRD correction -5 != 5"]) await turn(bot, text); };
  const trace = () => JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
  const settled = () => runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", fixture.info.url]);
  return { fixture, request, turn, bot, calls, release, rows, records, prime, trace, settled,
    async close() { release();await fixture.close(); } };
}

it("with idle summaries disabled, writes the required summary at the next Pi turn", async () => {
  const f = await setup({ warm: false });
  try {
    await f.prime();expect(f.calls).toHaveLength(0);expect(await f.records()).toHaveLength(0);
    await f.turn(f.bot, "FOURTH current request");
    expect(f.calls).toHaveLength(1);expect(await f.records()).toHaveLength(1);
    expect(JSON.stringify([f.trace().messages, f.trace().prompt])).toContain("FOURTH current request");
  } finally { await f.close(); }
}, 90_000);

it("writes an idle Pi summary before the next turn and keeps the two latest exchanges verbatim", async () => {
  const f = await setup();
  try {
    await f.prime();
    await expect.poll(f.records, { timeout: 15_000 }).toHaveLength(1);
    expect(f.calls).toHaveLength(1);
    await f.turn(f.bot, "FOURTH current request");
    const sent = JSON.stringify([f.trace().messages, f.trace().prompt]);
    for (const text of ["WARM_SUMMARY_MOSS", "SECOND keep verbatim", "THIRD correction -5 != 5", "FOURTH current request"]) expect(sent).toContain(text);
    expect(f.calls).toHaveLength(1);
    expect((await f.rows()).filter(row => row.role === "user").map(row => row.text)).toEqual(["FIRST earlier request", "SECOND keep verbatim", "THIRD correction -5 != 5", "FOURTH current request"]);
  } finally { await f.close(); }
}, 90_000);

it("lets a new turn replace a pending idle summary without writing the abandoned result", async () => {
  const f = await setup({ hold: true });
  try {
    await f.prime();await expect.poll(() => f.calls.length, { timeout: 15_000 }).toBe(1);
    await f.request("POST", `/api/bots/${f.bot.id}/messages`, { text: "FOURTH current request", threadId: f.bot.threadId }, 202);
    await expect.poll(() => f.calls.length, { timeout: 15_000 }).toBe(2);
    expect(await f.records()).toHaveLength(0);
    f.release();expect(await f.settled()).toMatchObject({ status: "settled" });
    expect(await f.records()).toHaveLength(1);
    expect(f.calls.every(prompt => !prompt.includes("FOURTH current request"))).toBe(true);
    expect(JSON.stringify([f.trace().messages, f.trace().prompt])).toContain("FOURTH current request");
  } finally { await f.close(); }
}, 90_000);

it("keeps exact source excerpts when the idle helper returns an empty summary", async () => {
  const f = await setup({ invalid: true });
  try {
    await f.prime();await expect.poll(f.records, { timeout: 15_000 }).toHaveLength(1);
    expect((await f.records())[0].compaction.summary).toContain("FIRST earlier request");
    await f.turn(f.bot, "FOURTH continue");
    expect(JSON.stringify([f.trace().messages, f.trace().prompt])).toContain("FIRST earlier request");
    expect((await f.rows()).some(row => row.text === "Acknowledged.")).toBe(true);
  } finally { await f.close(); }
}, 90_000);

it("Stop cancels a foreground Pi summary and never commits its late answer", async () => {
  const f = await setup({ hold: true, warm: false });
  try {
    await f.turn(f.bot, "Keep the original report.");
    await f.request("POST", `/api/bots/${f.bot.id}/compact`, { threadId: f.bot.threadId }, 202);
    await expect.poll(() => f.calls.length).toBe(1);
    await f.request("POST", `/api/bots/${f.bot.id}/interrupt`, { threadId: f.bot.threadId });
    await expect.poll(async () => (await f.request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === f.bot.id).busy).toBe(false);
    f.release();await f.turn(f.bot, "Continue without the cancelled summary.");
    expect(await f.records()).toHaveLength(0);
    expect(JSON.stringify([f.trace().messages, f.trace().prompt])).toContain("Keep the original report.");
  } finally { await f.close(); }
}, 90_000);

it("a held idle summary does not block another Bot's independent Pi conversation", async () => {
  const f = await setup({ hold: true });
  try {
    await f.prime();await expect.poll(() => f.calls.length, { timeout: 15_000 }).toBe(1);
    const { bot: other } = await f.request("POST", "/api/bots", { name: "Independent coordinator" }, 201);
    await f.turn(other, "Read the other fixture.");
    expect(await f.records()).toHaveLength(0);
    expect(f.calls).toHaveLength(1);
    f.release();await expect.poll(f.records, { timeout: 15_000 }).toHaveLength(1);
  } finally { await f.close(); }
}, 90_000);
