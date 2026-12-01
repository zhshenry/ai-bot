import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, type VerificationServer } from "../scripts/control-ai-bot.ts";
import type { startPiFixture } from "../scripts/testing/pi-fixture.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { ORGANIZE_MARKER } from "./memory-organize.ts";
import { TIDY_MARKER } from "./memory-tidy.ts";
import { openSse } from "./testing/sse.ts";
import { readUsage } from "./usage-ledger.ts";

const TURN_TOKENS = 13;
const TOKENS = { prompt_tokens: 10, completion_tokens: 3, total_tokens: TURN_TOKENS };
const CAP_NOTICE = "Usage cap reached";

describe("usage caps through real Pi turns", () => {
  let session: VerificationServer;
  let oneShot: NonNullable<Parameters<typeof startPiFixture>[0]["generateText"]>;

  beforeEach(async () => {
    oneShot = (prompt) => {
      if (prompt.includes(CAPTURE_MARKER)) return '[{"text":"Project codename is Bluebird","kind":"fact","evidence":"project codename is Bluebird","confidence":0.9}]';
      if (prompt.includes(ORGANIZE_MARKER)) return '{"moves":[]}';
      if (prompt.includes(TIDY_MARKER)) return '{"pairs":[]}';
      return "Fixture work title";
    };
    session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, {
      scripted: true, generateText: (prompt, request) => oneShot(prompt, request),
    });
  }, 60_000);

  afterEach(async () => { await session?.close(); });

  const control = (args: string[]) => runControlAiBot([...args, "--url", session.info.url]) as Promise<any>;
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(session.info.url + path, {
      method,
      headers: { "content-type": "application/json", origin: session.info.url, ...(token ? { authorization: "Bearer " + token } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };
  const send = (botId: string, text: string) => api("POST", "/api/bots/" + botId + "/messages", { text });
  const settled = async (kind: "--bot" | "--channel", id: string) => {
    expect(await control(["wait", kind, id, "--timeout", "30"])).toMatchObject({ status: "settled" });
  };
  const setCap = async (limit: number) => {
    const response = await api("PUT", "/api/usage/caps", { stops: "everything", server: { monthlyTokens: limit } });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(response.body).toMatchObject({ stops: "everything", server: { monthlyTokens: limit } });
  };
  const rows = () => readUsage(session.info.dataDir, { from: new Date(Date.now() - 86_400_000), to: new Date() });
  const cap = async () => (await api("GET", "/api/usage/caps")).body.caps.find((row: any) => row.id === "server:month:tokens");
  const group = async (name: string, memberIds: string[], defaultResponder: { kind: "everyone" } | { kind: "member"; botId: string }) => {
    const response = await api("POST", "/api/groups", { name, memberIds, setup: { bulletin: "", defaultResponder } });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.group as { id: string; threadId: string };
  };
  const lines = async (threadId: string) => (await api("GET", "/api/threads/" + threadId + "/messages?limit=50")).body.messages as any[];

  it("books memory work and checks the cap before each model request in one upkeep pass", async () => {
    const { bot } = await control(["new-bot", "--name", "Budgeted memory"]);
    const memory = "/api/bots/" + bot.id + "/memory";
    const note = Array.from({ length: 5 }, (_, i) => "- 2026-01-01 · Project note " + i + "\n").join("");
    expect((await api("PUT", memory + "/file", {
      path: "MEMORY.md", text: note + "- 2026-01-01 · Expired appointment · until 2026-01-02\n",
    })).status).toBe(200);
    expect((await api("PUT", "/api/config", { memory: { captureQuietMs: 1_000 } })).status).toBe(200);
    await setCap(TURN_TOKENS);
    const called: string[] = [];
    const reply = oneShot;
    oneShot = (prompt, request) => { called.push(prompt); return reply(prompt, request); };

    const tidy = async () => {
      const result = await api("POST", memory + "/tidy");
      expect(result.status).toBe(200);
      return result.body.report;
    };
    expect(await tidy()).toMatchObject({ expired: 1, contradictionsChecked: false });
    await expect.poll(rows).toHaveLength(1);
    expect(called).toHaveLength(1);
    expect(called[0]).toContain(ORGANIZE_MARKER);
    expect(rows()[0]).toMatchObject({
      botId: bot.id, botName: bot.name, driverKind: "pi-agent", model: "fixture-model",
      input: TOKENS.prompt_tokens, output: TOKENS.completion_tokens, costUsd: null,
      trigger: { kind: "bot", botId: bot.id }, threadId: expect.stringMatching(/^memory-/),
    });
    expect(await cap()).toMatchObject({ reached: true, used: TURN_TOKENS });
    const notices = (await api("GET", "/api/notifications")).body.notifications.filter((notice: any) => notice.title === CAP_NOTICE);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ botId: bot.id, threadId: bot.activeTaskId });
    expect((await api("GET", memory + "/file?path=MEMORY.md")).body.text).not.toContain("Expired appointment");

    expect(await tidy()).toMatchObject({ contradictionsChecked: false });
    expect(called).toHaveLength(1);
    expect(rows()).toHaveLength(1);

    await setCap(TURN_TOKENS * 5);
    expect(await tidy()).toMatchObject({ contradictionsChecked: true });
    expect(called.some(prompt => prompt.includes(TIDY_MARKER))).toBe(true);
    await expect.poll(rows).toHaveLength(called.length);
    const usage = rows();
    expect(usage.length).toBeGreaterThan(1);
    expect(new Set(usage.map(row => row.threadId)).size).toBe(usage.length);

    const memoryText = async () => (await api("GET", memory + "/file?path=MEMORY.md")).body.text as string;
    const usedTurns = usage.length;
    await setCap(TURN_TOKENS * (usedTurns + 1));
    expect((await send(bot.id, "Project codename is Bluebird.")).status).toBe(202);
    await settled("--bot", bot.id);
    await expect.poll(async () => (await api("GET", memory + "/upkeep")).body.lastCapture,
      { timeout: 15_000 }).toMatchObject({ added: 0 });
    expect(called.some(prompt => prompt.includes(CAPTURE_MARKER))).toBe(false);
    expect(await memoryText()).not.toContain("Bluebird");

    await setCap(TURN_TOKENS * (usedTurns + 3));
    expect((await send(bot.id, "Remember the project codename is Bluebird.")).status).toBe(202);
    await settled("--bot", bot.id);
    await expect.poll(memoryText, { timeout: 15_000 }).toContain("Bluebird");
    await expect.poll(rows).toHaveLength(usedTurns + 3);
    expect(called.filter(prompt => prompt.includes(CAPTURE_MARKER))).toHaveLength(1);
    expect(await cap()).toMatchObject({ reached: true, used: TURN_TOKENS * (usedTurns + 3) });
  }, 90_000);

  it.each([
    { label: "missing token metadata", usage: null, input: 0, output: 0 },
    { label: "reported zero tokens", usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, input: 0, output: 0 },
    { label: "measured tokens", usage: { ...TOKENS, prompt_tokens_details: { cached_tokens: 2 } }, input: 10, output: 3 },
  ])("accounts for memory requests with $label", async ({ usage, input, output }) => {
    const { bot } = await control(["new-bot", "--name", "Helper usage"]);
    const prompts: string[] = [];
    oneShot = (prompt) => { prompts.push(prompt); return { text: '{"moves":[]}', usage }; };
    const memory = "/api/bots/" + bot.id + "/memory";
    expect((await api("PUT", memory + "/file", { path: "MEMORY.md", text: "- 2026-01-01 · Prefers concise replies\n" })).status).toBe(200);
    expect((await api("POST", memory + "/tidy")).status).toBe(200);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(ORGANIZE_MARKER);
    await expect.poll(rows).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ botId: bot.id, driverKind: "pi-agent", input, output, costUsd: null });
    expect(rows()[0]?.costSource).toBeUndefined();
    if (usage && "prompt_tokens_details" in usage) expect(rows()[0]?.cachedInput).toBe(2);
  }, 60_000);

  it("stops at the current monthly cap, reports only to the owner, and resumes after raising it", async () => {
    expect((await api("GET", "/api/edition")).body).toEqual({ edition: "oss", features: [] });
    expect((await api("PUT", "/api/config", {
      budgets: { monthlyUsd: 0.015 },
      billing: { currency: "USD", prices: { default: { inputPerMillion: 1000, outputPerMillion: 2000 } } },
    })).status).toBe(200);
    await setCap(TURN_TOKENS * 2);
    const { bot } = await control(["new-bot", "--name", "Cap probe"]);
    const opened = await api("POST", "/api/auth/pairing", { scopes: ["client"] });
    expect(opened.status).toBe(200);
    const paired = await api("POST", "/api/auth/pair", { code: opened.body.code, label: "Member fixture" });
    expect(paired.status).toBe(200);
    const memberToken = paired.body.token as string;
    const adminStream = await openSse(session.info.url + "/api/events");
    const memberStream = await openSse(session.info.url + "/api/events", { authorization: "Bearer " + memberToken });
    const capNotices = (frames: any[]) => frames.filter(frame => frame.kind === "notify" && frame.notification?.title === CAP_NOTICE);
    try {
      for (const text of ["first", "second"]) {
        expect((await send(bot.id, text)).status).toBeLessThan(300);
        await settled("--bot", bot.id);
      }
      await adminStream.until(frame => frame.kind === "notify" && frame.notification?.title === CAP_NOTICE, 10_000);
      expect(capNotices(adminStream.frames)).toHaveLength(1);
      expect(capNotices(memberStream.frames)).toEqual([]);
      expect((await api("GET", "/api/usage/caps", undefined, memberToken)).status).toBe(403);
      const refused = await send(bot.id, "third");
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: "spend_cap", error: expect.stringContaining("monthly usage cap") });
      const usage = (await api("GET", "/api/usage?groupBy=bot")).body;
      expect(usage.budget).toBeNull();
      expect(usage.billing).toBeFalsy();
      expect(usage.groups).toEqual([expect.objectContaining({ turns: 2, unpriced: 2, costUsd: null })]);
      expect(usage.total).toMatchObject({ turns: 2, input: 20, output: 6 });
      const csv = await fetch(session.info.url + "/api/usage.csv");
      expect(csv.headers.get("content-type")).toContain("text/csv");
      const csvLines = (await csv.text()).trim().split("\n");
      expect(csvLines).toHaveLength(3);
      expect(csvLines[0]).not.toContain("billable_usd");
      expect(await cap()).toMatchObject({ reached: true, used: TURN_TOKENS * 2 });
      await setCap(TURN_TOKENS * 5);
      expect((await send(bot.id, "after raising the cap")).status).toBeLessThan(300);
      await settled("--bot", bot.id);
      expect(await cap()).toMatchObject({ reached: false, used: TURN_TOKENS * 3 });
      expect(rows()).toHaveLength(3);
    } finally {
      adminStream.close();
      memberStream.close();
    }
  }, 90_000);

  it.each([1, 2])("blocks the next goal turn after %i model turn(s) without retrying", async (allowedTurns) => {
    await setCap(TURN_TOKENS * allowedTurns);
    const { bot: lead } = await control(["new-bot", "--name", "Lead"]);
    const { bot: worker } = await control(["new-bot", "--name", "Worker"]);
    writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({
      [lead.id]: { reply: 'Delegating the check.\n<aibot-goal>{"status":"continue","next":"Worker","instruction":"Check the draft"}</aibot-goal>' },
      [worker.id]: { reply: "The draft has been checked." },
    }));
    const room = await group("Budgeted goal", [lead.id, worker.id], { kind: "member", botId: lead.id });
    expect((await api("POST", "/api/groups/" + room.id + "/messages", { text: "Check the draft and report back", mode: "goal" })).status).toBe(202);
    await settled("--channel", room.id);
    const page = await lines(room.threadId);
    const goal = page.find(message => message.kind === "goal.run")?.goalRun;
    expect(goal).toMatchObject({ status: "blocked", turnCount: allowedTurns, detail: expect.stringContaining("monthly usage cap") });
    expect(page.filter(message => /monthly usage cap/i.test(message.tool?.name ?? ""))).toHaveLength(1);
    expect(JSON.stringify(page)).not.toContain("retrying once");
    expect(rows()).toHaveLength(allowedTurns);
    expect(await cap()).toMatchObject({ reached: true, used: TURN_TOKENS * allowedTurns });
  }, 90_000);

  it("does not make a title request for a chat or room message refused at the cap", async () => {
    await setCap(TURN_TOKENS);
    const { bot } = await control(["new-bot", "--name", "Cap title probe"]);
    expect((await send(bot.id, "Plan the spring offsite")).status).toBeLessThan(300);
    await settled("--bot", bot.id);
    const requestLog = join(session.info.dataDir, "fake-pi-requests.jsonl");
    expect(existsSync(requestLog)).toBe(true);
    const before = readFileSync(requestLog, "utf8");
    expect(before).toContain("Plan the spring offsite");
    expect((await send(bot.id, "Draft the venue shortlist")).status).toBe(409);
    const room = await group("Capped room", [bot.id], { kind: "everyone" });
    const sent = await api("POST", "/api/groups/" + room.id + "/messages", { text: "Book the venue for the team" });
    expect([202, 409]).toContain(sent.status);
    if (sent.status === 202) {
      expect(await control(["wait", "--channel", room.id, "--timeout", "30"])).toMatchObject({ status: "failed" });
      expect((await lines(room.threadId)).filter(message => /monthly usage cap/i.test(message.tool?.name ?? ""))).toHaveLength(1);
    } else expect(sent.body.error).toContain("monthly usage cap");
    expect(readFileSync(requestLog, "utf8").split("\n").length).toBe(before.split("\n").length);
    expect(await cap()).toMatchObject({ reached: true, used: TURN_TOKENS });
  }, 60_000);

  it("blocks the next room member at execution time once the monthly cap is reached", async () => {
    await setCap(TURN_TOKENS);
    const { bot: first } = await control(["new-bot", "--name", "Room A"]);
    const { bot: second } = await control(["new-bot", "--name", "Room B"]);
    const room = await group("Cap room", [first.id, second.id], { kind: "everyone" });
    expect((await api("POST", "/api/groups/" + room.id + "/messages", { text: "hello team" })).status).toBe(202);
    await settled("--channel", room.id);
    const page = await lines(room.threadId);
    expect(page.filter(message => message.role === "bot" && message.kind === "text")).toHaveLength(1);
    expect(page.filter(message => message.kind === "activity" && /monthly usage cap/i.test(message.tool?.name ?? ""))).toHaveLength(1);
    expect(await cap()).toMatchObject({ reached: true, used: TURN_TOKENS });
    expect(rows()).toHaveLength(1);
  }, 60_000);
});
