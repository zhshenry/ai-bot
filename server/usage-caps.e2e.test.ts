import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

let fixture: VerificationServer | undefined;
afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
});

const client = (url: string) => {
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => ({})) as any };
  };
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await call(method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  return { call, ok };
};
const deliver = async (url: string, message: string) => {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": randomUUID() }, body: JSON.stringify({ message }) });
  return { status: response.status, body: await response.json() as { runId: string; error?: string } };
};
const completed = async (ok: ReturnType<typeof client>["ok"], runId: string) => {
  let run: any;
  await expect.poll(async () => {
    run = (await ok("GET", "/api/routines")).runs.find((entry: any) => entry.id === runId);
    return run?.status;
  }, { timeout: hostTimeout(30_000) }).toBe("completed");
  return (await ok("GET", `/api/threads/${run.threadId}/messages?limit=100`)).messages as any[];
};
const newBot = async (url: string, name: string) => (await runControlAiBot(["new-bot", "--name", name, "--url", url]) as { bot: { id: string; activeTaskId: string } }).bot;
const replies = async (ok: ReturnType<typeof client>["ok"], threadId: string) =>
  ((await ok("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[]).filter((line) => line.role === "bot" && line.kind === "text").length;

it("stops unattended work at a reached cap with one line each and one notice, keeps the owner's own message running, and resumes when raised", async () => {
  fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, { scripted: true, models: ["gpt-6-sol"] });
  const { url, logPath } = fixture.info;
  const { call, ok } = client(url);
  const scout = await newBot(url, "Scout");
  const other = await newBot(url, "Other");
  const reply = "Processed the isolated event.";
  const pricedTurn = { reply, usage: { prompt_tokens: 4000, completion_tokens: 200, total_tokens: 4200 } };
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [scout.id]: pricedTurn, [other.id]: pricedTurn }));
  expect((await call("POST", `/api/bots/${scout.id}/bot-api`, { enabled: true })).status).toBe(410);
  const hook = await ok("POST", "/api/webhooks", { name: "New lead", prompt: "Handle the lead.", botId: scout.id });

  // Nothing is capped until the owner sets a cap.
  expect(await ok("GET", "/api/usage/caps")).toEqual({ stops: "unattended", savedStops: "unattended", server: {}, bots: {}, env: { stops: false, server: [], values: { server: {} } }, caps: [] });
  expect((await call("PUT", "/api/usage/caps", { server: { dailyUsd: -1 } })).status).toBe(400);
  expect((await call("PUT", "/api/usage/caps", { bots: { nobody: { dailyUsd: 1 } } })).status).toBe(404);
  const set = await ok("PUT", "/api/usage/caps", { bots: { [scout.id]: { dailyUsd: 0.01, monthlyTokens: 0 } } });
  expect(set).toMatchObject({ stops: "unattended", server: {}, bots: { [scout.id]: { dailyUsd: 0.01 } } });
  expect(set.caps).toEqual([expect.objectContaining({ id: `bot:${scout.id}:day:usd`, limit: 0.01, used: 0, reached: false })]);
  expect(JSON.parse(readFileSync(`${fixture.info.dataDir}/config.json`, "utf8")).usageCaps).toEqual({ stops: "unattended", server: {}, bots: { [scout.id]: { dailyUsd: 0.01 } } });

  const first = await deliver(hook.credential.url, "Hello");
  expect(first.status).toBe(202);
  expect((await completed(ok, first.body.runId)).some(line => line.role === "bot" && line.text === reply)).toBe(true);
  await expect.poll(async () => (await ok("GET", "/api/usage/caps")).caps[0], { timeout: hostTimeout(20_000) }).toMatchObject({ used: 0.01, percent: 100, warn: true, reached: true });

  const refused = await deliver(hook.credential.url, "Hello again");
  expect(refused.status).toBe(429);
  expect(refused.body.error).toContain("Scout’s daily usage cap ($0.01) is reached");
  const attempts = (await ok("GET", "/api/webhooks")).attempts.filter((entry: any) => entry.webhookId === hook.webhook.id);
  expect(attempts).toContainEqual(expect.objectContaining({ outcome: "rejected", statusCode: 429, reason: expect.stringContaining("Scout’s daily usage cap ($0.01) is reached") }));
  expect(attempts).toContainEqual(expect.objectContaining({ outcome: "accepted", runId: first.body.runId }));

  // A scheduled run is skipped and counted on one row; its routine stays on and nothing asks for attention.
  const { routine } = await ok("POST", "/api/routines", { name: "Hourly check", prompt: "Check.", botId: scout.id, enabled: true, timing: { type: "exact" }, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_000 } });
  expect(routine.nextRunAt).toBeLessThan(Date.now() + 10_000);
  await expect.poll(async () => (await ok("GET", "/api/routines")).runs.filter((run: any) => run.routineId === routine.id).map((run: any) => run.status), { timeout: hostTimeout(35_000), interval: 500 }).toEqual(["missed"]);
  const state = await ok("GET", "/api/routines");
  const skipped = state.runs.find((run: any) => run.routineId === routine.id);
  expect(skipped).toMatchObject({ skipped: { count: 1, behind: expect.stringMatching(new RegExp(`^cap:${routine.id}:bot:.+:day:usd:\\d{4}-\\d\\d-\\d\\d$`)) }, errorCode: "routines.server.capSkippedOne" });
  expect(skipped.error).toMatch(/^Skipped: this bot’s daily usage cap \(\$0\.01\) is reached\. Runs start again after /);
  expect(skipped.threadId).toBeUndefined();
  expect(state.routines.find((each: any) => each.id === routine.id)).toMatchObject({ enabled: true });
  expect(state.routines.find((each: any) => each.id === routine.id).nextRunAt).toBeGreaterThan(Date.now());

  // The owner's own message still runs, and so does a run they start by hand; another bot is not touched by this bot's cap.
  const before = await replies(ok, scout.activeTaskId);
  expect((await call("POST", `/api/bots/${scout.id}/messages`, { text: "Are you there?", threadId: scout.activeTaskId, sendId: randomUUID() })).status).toBeLessThan(300);
  await expect.poll(() => replies(ok, scout.activeTaskId), { timeout: hostTimeout(30_000) }).toBe(before + 1);
  const otherHook = await ok("POST", "/api/webhooks", { name: "Other events", prompt: "Handle this event.", botId: other.id });
  const otherDelivery = await deliver(otherHook.credential.url, "Hello");
  expect(otherDelivery.status).toBe(202);
  expect((await completed(ok, otherDelivery.body.runId)).some(line => line.text === reply)).toBe(true);

  // In a room too: the owner's line gets its answer from the capped bot.
  const room = (await ok("POST", "/api/groups", { name: "Desk", memberIds: [scout.id, other.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: scout.id } } })).group;
  expect((await call("POST", `/api/groups/${room.id}/messages`, { text: "Scout, are you there?" })).status).toBe(202);
  await runControlAiBot(["wait", "--channel", room.id, "--timeout", "60", "--url", url]);
  const roomLines = (await ok("GET", `/api/threads/${room.threadId}/messages?limit=50`)).messages as any[];
  expect(roomLines.filter((line) => line.role === "bot" && line.kind === "text" && line.from?.botId === scout.id)).toHaveLength(1);
  expect(roomLines.filter((line) => /usage cap/.test(line.tool?.name ?? ""))).toEqual([]);

  // One notice for the cap, however many runs it skipped, and one line in the server log; no card anywhere.
  expect((await deliver(hook.credential.url, "And again")).status).toBe(429);
  const notices = ((await ok("GET", "/api/notifications")).notifications as any[]).filter((notice) => notice.title === "Usage cap reached");
  expect(notices).toHaveLength(1);
  expect(notices[0].body).toContain("Scout’s daily usage cap ($0.01) is reached");
  expect(notices[0].body).toContain("Your own messages still run.");
  expect(readFileSync(logPath, "utf8").split("\n").filter((line) => line.startsWith("usage cap reached: "))).toHaveLength(1);
  const cards = ((await ok("GET", `/api/threads/${scout.activeTaskId}/messages?limit=200`)).messages as any[]).filter((line) => line.card);
  expect(cards).toEqual([]);

  // Under "everything" the owner's own message is refused too, in place.
  await ok("PUT", "/api/usage/caps", { stops: "everything", bots: { [scout.id]: { dailyUsd: 0.01 } } });
  const stopped = await call("POST", `/api/bots/${scout.id}/messages`, { text: "And now?", threadId: scout.activeTaskId, sendId: randomUUID() });
  expect([stopped.status, stopped.body.code]).toEqual([409, "spend_cap"]);
  expect(stopped.body.error).toContain("Scout’s daily usage cap ($0.01) is reached");

  expect((await call("POST", `/api/groups/${room.id}/messages`, { text: "And in here?" })).status).toBe(202);
  await runControlAiBot(["wait", "--channel", room.id, "--timeout", "60", "--url", url]);
  const refusedInRoom = ((await ok("GET", `/api/threads/${room.threadId}/messages?limit=50`)).messages as any[]).filter((line) => /usage cap/.test(line.tool?.name ?? ""));
  expect(refusedInRoom).toHaveLength(1);
  expect(refusedInRoom[0].tool.name).toContain("Scout’s daily usage cap ($0.01) is reached");

  // Raising the cap is all it takes: the next call is answered.
  await ok("PUT", "/api/usage/caps", { bots: { [scout.id]: { dailyUsd: 5 } } });
  const resumed = await deliver(hook.credential.url, "Back?");
  expect(resumed.status).toBe(202);
  expect((await completed(ok, resumed.body.runId)).some(line => line.text === reply)).toBe(true);

  // The Usage page's own data carries the caps for the owner, and how much of the period is unpriced or not billed.
  const today = new Date().toISOString().slice(0, 10);
  const usage = await ok("GET", `/api/usage?from=${today}&to=${today}&groupBy=bot`);
  expect(usage.caps.caps).toEqual([expect.objectContaining({ id: `bot:${scout.id}:day:usd`, limit: 5, reached: false })]);
  expect(usage.total).toMatchObject({ unpriced: 0 });
  expect(usage.notBilled).toEqual({ usd: expect.any(Number), turns: expect.any(Number) });
}, hostTimeout(300_000));

it("takes a headless server's caps from the environment, and they win over the saved ones", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.284", AI_BOT_USAGE_CAP_DAILY_TOKENS: "1", AI_BOT_USAGE_CAP_STOPS: "unattended" });
  const { url } = fixture.info;
  const { ok } = client(url);
  const scout = await newBot(url, "Scout");
  const hook = await ok("POST", "/api/webhooks", { name: "Headless events", prompt: "Handle this event.", botId: scout.id });
  expect(await ok("PUT", "/api/usage/caps", { stops: "everything", server: { dailyTokens: 1_000_000_000 } }))
    .toMatchObject({ stops: "unattended", server: { dailyTokens: 1_000_000_000 }, env: { stops: true, server: ["dailyTokens"] }, caps: [expect.objectContaining({ id: "server:day:tokens", limit: 1 })] });
  const first = await deliver(hook.credential.url, "Hello");
  expect(first.status).toBe(202);
  await completed(ok, first.body.runId);
  await expect.poll(async () => (await ok("GET", "/api/usage/caps")).caps[0].reached, { timeout: hostTimeout(20_000) }).toBe(true);
  const refused = await deliver(hook.credential.url, "Hello again");
  expect(refused.status).toBe(429);
  expect(refused.body.error).toContain("the daily usage cap for all bots (1 tokens) is reached");
}, hostTimeout(180_000));

it("lets a run that already started carry on when its hand-off comes back after the cap is reached, and the owner's webhook test run", async () => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.284" }, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info;
  const { ok } = client(url);
  const pepper = await newBot(url, "Pepper");
  const sam = await newBot(url, "Sam");
  const samGate = join(dataDir, "sam-counts");
  writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
    [pepper.id]: { script: [
      { key: "run", match: ["Do the stock check."], steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [sam.id], message: "Count the boxes in stock." } }], reply: "Asked Sam to count the stock." },
      { key: "resume", match: ["42 boxes"], reply: "We have 42 boxes in stock." },
      { key: "test", match: ["Do the stock check."], reply: "Test run done." },
    ] },
    [sam.id]: { script: [{ key: "count", match: ["Count the boxes in stock."], reply: "Counted 42 boxes.", gateFile: samGate }] },
  }));
  // Pepper's cap is reached by the first turn of the webhook's run: the run's hand-off is under way by then.
  await ok("PUT", "/api/usage/caps", { bots: { [pepper.id]: { dailyTokens: 1 } } });
  const hook = await ok("POST", "/api/webhooks", { name: "Stock", prompt: "Do the stock check.", botId: pepper.id });
  const delivery = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "stock-1" }, body: JSON.stringify({ shelf: "A" }) });
  expect(delivery.status).toBeLessThan(300);
  const run = async () => ((await ok("GET", "/api/routines")).runs as any[]).find((each) => each.webhookId === hook.webhook.id);
  await expect.poll(async () => (await run())?.status, { timeout: hostTimeout(60_000), interval: 500 }).toBe("waiting");
  await expect.poll(async () => (await ok("GET", "/api/usage/caps")).caps[0]?.reached, { timeout: hostTimeout(20_000) }).toBe(true);

  // Sam answers; Pepper's run picks the result up and finishes, though new work for Pepper is refused now.
  writeFileSync(samGate, "done");
  await expect.poll(async () => (await run())?.status, { timeout: hostTimeout(60_000), interval: 500 }).toBe("completed");
  const { threadId } = await run();
  const lines = ((await ok("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[]);
  expect(lines.filter((line) => line.role === "bot" && line.kind === "text").map((line) => line.text)).toContain("We have 42 boxes in stock.");
  expect(lines.filter((line) => /usage cap/.test(`${line.tool?.name ?? ""} ${line.text ?? ""}`))).toEqual([]);
  const again = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "stock-2" }, body: JSON.stringify({ shelf: "B" }) });
  expect(again.status).toBe(429);

  // The owner's own Run now of the webhook is theirs, as a routine started by hand is: it runs under the cap.
  const test = await ok("POST", `/api/webhooks/${hook.webhook.id}/test`, { shelf: "C" });
  const tested = async () => ((await ok("GET", "/api/routines")).runs as any[]).find((each) => each.id === test.runId);
  await expect.poll(async () => (await tested())?.status, { timeout: hostTimeout(60_000), interval: 500 }).toBe("completed");
  const testLines = ((await ok("GET", `/api/threads/${(await tested()).threadId}/messages?limit=200`)).messages as any[]);
  expect(testLines.filter((line) => line.role === "bot" && line.kind === "text").map((line) => line.text)).toContain("Test run done.");
}, hostTimeout(240_000));
