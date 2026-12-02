import { createServer, type Server } from "node:http";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let vendor: Server;
let choice = "", confidence = 0.95, refusal = 0;
const key = "jev-room-fixture-key";
const decisions: unknown[] = [], chatRequests: string[] = [];
const bots: { id: string }[] = [];
let group: { id: string };
async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
}
beforeAll(async () => {
  vendor = createServer(async (req,res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    if (req.url === "/jev/v1/systemone") {
      res.setHeader("content-type", "application/json");
      const question = body.questions?.answer;
      if (question?.type === "noul") { res.end(JSON.stringify({ answers: { answer: { type: "noul", noul: 0.9 } } })); return; }
      decisions.push(body);
      if (refusal) { res.statusCode = refusal; res.end('{}'); return; }
      const other = Object.keys(question.criteria).find(id => id !== choice)!;
      res.end(JSON.stringify({ model: "jev-pinned", answers: { answer: { type: "choice", choice, probabilities: { [choice]: confidence, [other]: 1 - confidence } } } })); return;
    }
    if (req.method !== "POST") { res.setHeader("content-type", "application/json"); res.end('{"data":[{"id":"room-model"}]}'); return; }
    chatRequests.push(raw);
    const base = { id: "room-fixture", object: "chat.completion.chunk", created: 1, model: body.model };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end([{ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "Fixture room reply." }, finish_reason: null }] }, { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } }].map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => vendor.listen(0,"127.0.0.1",resolve));
  fixture = await launchVerificationServer({});
  const address = vendor.address(); if (!address || typeof address === "string") throw new Error("Fixture vendor unavailable");
  const base = `http://127.0.0.1:${address.port}`;
  expect((await api("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", key: "fixture-connection-key", displayName: "Room fixture", protocol: "openai-completions", url: `${base}/v1`, models: ["room-model"] })).status).toBe(200);
  expect((await api("PUT", "/api/config", { decider: { provider: "jev", baseUrl: `${base}/jev`, model: "jev-pinned", key } })).status).toBe(200);
  for (const name of ["Lead fixture", "Selected fixture"]) {
    const created = await api("POST", "/api/bots", { name }); expect(created.status).toBe(201);
    bots.push(created.body.bot);
    expect((await api("PATCH", `/api/bots/${created.body.bot.id}`, { modelSelection: { instanceId: "pi-agent", model: "room-model" } })).status).toBe(200);
  }
  const created = await api("POST", "/api/groups", { name: "Jev routing fixture", memberIds: bots.map(bot => bot.id) });
  expect(created.status).toBe(201); group = created.body.group;
  expect((await api("PATCH", `/api/groups/${group.id}/setup`, { action: "complete", cwd: null, bulletin: "", defaultResponder: { kind: "auto" } })).status).toBe(200);
},90_000);
afterAll(async () => { await fixture?.close(); if(vendor) await new Promise<void>(resolve => vendor.close(()=>resolve())); });
async function sendAndReply(text: string) {
  const sent = await api("POST", `/api/groups/${group.id}/messages`, { text }); expect(sent.status).toBe(202);
  let reply: any;
  await expect.poll(async () => {
    const state = (await api("GET", "/api/bots?messages=200")).body;
    const messages = state.groups.find((one: { id: string }) => one.id === group.id)?.messages as any[];
    const after = messages.findLastIndex(message => message.role === "user" && message.text === text);
    reply = messages.slice(after + 1).find(message => message.role === "bot" && message.kind === "text");
    return Boolean(reply);
  }, { timeout: 25_000 }).toBe(true);
  await expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((bot: { busy?: boolean }) => !bot.busy), { timeout: 25_000 }).toBe(true);
  return reply;
}
describe("Jev routing with the current Pi runtime", () => {
  it("uses the separately configured decision model to choose one room member", async () => {
    choice = bots[1]!.id;
    const reply = await sendAndReply("Route this fixture message.");
    expect(reply.from.botId).toBe(choice); expect(reply.routedBy).toMatchObject({ provider: "jev" });
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ model: "jev-pinned" });
    expect(chatRequests.length).toBeGreaterThan(0); expect(chatRequests.join("")).not.toContain(key);
  });
  it("lets the lead answer when Jev is unavailable", async () => {
    refusal = 503;
    try { const reply = await sendAndReply("Use the lead for this fixture message."); expect(reply.from.botId).toBe(bots[0]!.id); expect(reply.routedBy).toBeUndefined(); }
    finally { refusal = 0; }
  });
  it("rejects retired provider saves without using that provider", async () => {
    const count = decisions.length;
    const result = await api("PUT", "/api/config", { decider: { provider: "openrouter", openrouterKey: "retired-secret" } });
    expect(result.status).toBe(400); expect(result.body.errorKey).toBe("serverError.decider.jevOnly"); expect(decisions).toHaveLength(count);
  });
});
