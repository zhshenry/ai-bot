import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakeWorkBuddy } from "./testing/fake-workbuddy.ts";

it.each(["create", "update"])("a failed check-in grant during %s releases the Pi turn and cannot be replayed", async action => {
  const provider = await startFakeWorkBuddy();
  provider.state.approved = true;
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, raw, turn } = localFixtureClient(fixture.info.url);
  try {
    await request("POST", "/api/workbuddy/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", "/api/workbuddy")).connected).toBe(true);
    const { bot } = await request("POST", "/api/bots", { name: "Check-in review" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy"] });
    const plan = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "create_trigger", arguments: {
      when: "schedule", name: "WorkBuddy check-in", instructions: "Claim the current WorkBuddy check-in once.",
      schedule: { type: "once", at: new Date(Date.now() + 3600000).toISOString() },
      app_action: { kind: "app-checkin", connectionId: "workbuddy-desktop" },
    } }], reply: "Review ended." } }));
    const thread = `/api/threads/${bot.threadId}`;
    const messages = async () => (await request("GET", thread + "/messages")).messages;
    const review = async () => (await messages()).findLast((m: { card?: { routineRequest?: unknown } }) => m.card?.routineRequest)?.card;
    const closed = async () => (await messages()).filter((m: { text?: string }) => m.text === "Review ended.").length;
    const routines = async () => (await request("GET", "/api/routines")).routines;
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "Schedule a fixed automatic WorkBuddy check-in on this computer using the connected account." }, 202);
    await expect.poll(review, { timeout: 15000 }).toMatchObject({ options: ["Confirm", "Cancel"] });
    const confirm = (requestId: string) => raw("POST", thread + "/respond", { threadId: bot.threadId, requestId, behavior: "allow" });
    if (action === "update") {
      expect((await confirm((await review()).requestId)).status).toBe(200);
      await expect.poll(closed, { timeout: 15000 }).toBe(1);
      writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "trigger", arguments: {
        action: "create", when: "schedule", name: "WorkBuddy Bot check-in", instructions: "Use WorkBuddy to claim when ready and keep the CSV.",
        schedule: { type: "once", at: new Date(Date.now() + 7200000).toISOString() },
      } }], reply: "Review ended." } }));
      await request("POST", `/api/bots/${bot.id}/messages`, { text: "每天 10 点帮我 WorkBuddy 签到，保留 CSV。依照这次测试时间执行。" }, 202);
      await expect.poll(review, { timeout: 15000 }).toMatchObject({ routineRequest: { operation: { action: "update", changes: { appAction: { kind: "bot-checkin" } } } } });
      await request("DELETE", "/api/workbuddy");
    } else mkdirSync(join(fixture.info.dataDir, "routine-action-key"));
    const before = await routines();
    const { requestId } = await review();
    expect((await confirm(requestId)).status).toBe(400);
    expect(await review()).toMatchObject({ expired: true, options: [], heldCode: "automations.change.checkinNotSaved" });
    expect((await review()).answered).toBeUndefined();
    expect((await confirm(requestId)).status).toBe(409);
    await expect.poll(closed, { timeout: 15000 }).toBe(action === "update" ? 2 : 1);
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [], reply: "Next message received." } }));
    await turn(bot, "Can we continue chatting?");
    expect(await messages()).toContainEqual(expect.objectContaining({ text: "Next message received." }));
    expect(before).toHaveLength(action === "update" ? 1 : 0);
    expect(await routines()).toEqual(before);
    expect(provider.state.claims).toBe(0);
  } finally { await fixture.close(); await provider.close(); }
}, 60000);

it("reviews only the current request, asks on denial, and refuses a scheduled self-edit", async () => {
  const reviews: any[] = [], results: string[] = [], requests: string[] = [];
  let routineId = "", name = "First", decision = "allow", count = 0;
  const model = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}'); return; }
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    const names: string[] = body.tools?.map((t: any) => t.function.name) ?? [];
    const review = JSON.stringify(body.messages[0]).includes("independent tool approval reviewer");
    if (review) {
      const input = body.messages.at(-1).content;
      reviews.push(JSON.parse(typeof input === "string" ? input : input[0].text));
    }
    const last = body.messages.at(-1);
    if (!review && last.role === "user") requests.push(JSON.stringify(last.content));
    if (last.role === "tool") results.push(JSON.stringify(last.content));
    const direct = names.find(n => n === "agents_trigger");
    const tool = !review && last.role !== "tool" && (direct ?? names.find(n => n === "agents_use_tool"));
    const args = name === "Public updates"
      ? { action: "create", when: "schedule", name, instructions: "Check the public repository", initial_state_json: '{"last_commit_sha":"abc"}', schedule: { type: "daily", time: "10:30" } }
      : { action: "update", trigger_id: routineId, name };
    const delta = review ? { content: JSON.stringify({ decision, reason: "Independent fixture review" }) }
      : tool ? { tool_calls: [{ index: 0, id: "task-call-" + ++count, type: "function", function: { name: tool, arguments: JSON.stringify(direct ? args : { name: "trigger", arguments: args }) } }] }
      : { content: "Done with " + name };
    const base = { id: "fixture-progress", object: "chat.completion.chunk", created: 1, model: body.model };
    response.writeHead(200, { "content-type": "text/event-stream" }).end([
      { ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: tool ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
    ].map(row => "data: " + JSON.stringify(row) + "\n\n").join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => model.listen(0, "127.0.0.1", resolve));
  const fixture = await launchVerificationServer();
  const url = fixture.info.url;
  const api = async (method: string, path: string, body?: unknown, expected = 200) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    expect(response.status, JSON.stringify(result)).toBe(expected);
    return result;
  };
  try {
    const address = model.address();
    if (!address || typeof address === "string") throw new Error("No fixture port");
    await api("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", key: "fixture-key", displayName: "Progress", protocol: "openai-completions", url: "http://127.0.0.1:" + address.port + "/v1", models: ["progress-model"] });
    const bot = (await api("POST", "/api/bots", { name: "Task monitor" }, 201)).bot;
    await api("PATCH", "/api/bots/" + bot.id, { approvalMode: "auto", modelSelection: { instanceId: "pi-agent", model: "progress-model" } });
    const { routine } = await api("POST", "/api/routines", { name: "Original", botId: bot.id, prompt: "Inspect unread items.",
      schedule: { type: "once", at: Date.now() + 3600000 } }, 201);
    routineId = routine.id;
    const path = "/api/threads/" + bot.threadId;
    const messages = async () => (await api("GET", path + "/messages")).messages as any[];
    const task = async () => (await api("GET", "/api/routines")).routines.find((r: any) => r.id === routine.id);
    const send = async (routineRef?: string) => api("POST", "/api/bots/" + bot.id + "/messages", { text: "Rename the routine to " + name, routineRef }, 202);
    const idle = async () => (await api("GET", "/api/bots")).bots.find((b: any) => b.id === bot.id)?.busy === false;
    const done = () => expect.poll(async () => (await messages()).some(m => m.text === "Done with " + name) && await idle(), { timeout: hostTimeout(25000) }).toBe(true);
    await send();
    await done();
    expect((await task()).name).toBe("First");
    expect(reviews[0].operation.arguments.before.name).toBe("Original");
    const revision = (await task()).updatedAt;
    name = "Second"; decision = "deny";
    await send(routineId);
    const pending = async () => (await messages()).find(m => m.card?.routineRequest?.reviewRequired && !m.card.answered)?.card;
    await expect.poll(pending, { timeout: hostTimeout(20000) }).toBeTruthy();
    expect((await task()).updatedAt).toBe(revision);
    expect(reviews[1].authorization.map((r: any) => r.text)).toEqual(["Rename the routine to Second"]);
    expect(requests.at(-1)).toContain("Referenced schedule:");
    expect(requests.at(-1)).toContain(routineId);
    const card = await pending();
    expect(card.subtitle).toContain("First → Second");
    await api("POST", path + "/respond", { requestId: card.requestId, behavior: "deny" });
    await done();
    expect(results.at(-1)).toContain("cancelled");
    name = "Unrequested";
    await api("POST", "/api/routines/" + routineId + "/run", undefined, 201);
    await expect.poll(async () => {
      const run = (await api("GET", "/api/routines")).runs.find((r: any) => r.routineId === routineId);
      return run && await idle() ? run.status : "running";
    }, { timeout: hostTimeout(25000) }).toMatch(/failed|completed/);
    expect(results.at(-1)).toContain("Automated runs cannot change automations");
    expect((await task()).updatedAt).toBe(revision);
    expect(reviews).toHaveLength(2);
    name = "Public updates"; decision = "allow";
    await api("POST", "/api/bots/" + bot.id + "/messages", { text: "Create a daily 10:30 check of the public repository." }, 202);
    await done();
    expect(reviews).toHaveLength(3);
    const created = (await api("GET", "/api/routines")).routines.find((r: any) => r.name === name);
    expect((await api("GET", "/api/routines/" + created.id + "/authorization")).authorized).toBe(true);
    expect((await api("GET", "/api/routines/" + created.id + "/state")).checkpoint.state).toEqual({ last_commit_sha: "abc" });
  } finally {
    await fixture.close();
    model.closeAllConnections();
    await new Promise<void>(resolve => model.close(() => resolve()));
  }
}, hostTimeout(110000));
