import { createServer } from "node:http";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

it("runs a scheduled Pi checkpoint without file approvals and reads it in the next run", async () => {
  const calls: string[] = [], replies: string[] = [], available: string[][] = [];
  const model = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}'); return; }
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    const names: string[] = body.tools?.map((t: any) => t.function.name) ?? [];
    const step = body.messages.filter((m: any) => m.role === "tool").length;
    if (!step) available.push(names);
    if (step) replies.push(JSON.stringify(body.messages.at(-1).content));
    const wanted = ["routine_state_read", "routine_log_append", "routine_state_update"][step];
    const direct = names.find(n => n.endsWith(wanted));
    const tool = wanted && (direct ?? names.find(n => n === "agents_use_tool"));
    if (tool) calls.push(wanted);
    const args = [{}, { key: "task-42", entry_json: '{"id":42}' }, { state_json: '{"cursor":"checkpoint-42"}' }][step];
    const delta = tool ? { tool_calls: [{ index: 0, id: "checkpoint-call-" + step, type: "function", function: { name: tool, arguments: JSON.stringify(direct ? args : { name: wanted, arguments: args }) } }] } : { content: "Check complete." };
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
    const { routine } = await api("POST", "/api/routines", { name: "Monitor", prompt: "Check tasks and remember progress.", botId: bot.id,
      schedule: { type: "once", at: Date.now() + 4000 }, timing: { type: "exact" } }, 201);
    const path = "/api/routines/" + routine.id;
    const count = async () => (await api("GET", "/api/routines")).runs.filter((run: any) => run.routineId === routine.id && run.status === "completed").length;
    await expect.poll(count, { timeout: hostTimeout(35000) }).toBe(1);
    expect(calls, JSON.stringify({ available, replies })).toEqual(["routine_state_read", "routine_log_append", "routine_state_update"]);
    const first = (await api("GET", path + "/state")).checkpoint;
    expect(first, JSON.stringify(replies)).toMatchObject({ state: { cursor: "checkpoint-42" }, log: [{ key: "task-42" }] });
    await api("PATCH", "/api/bots/" + bot.id, { approvalMode: "ask" });
    await api("POST", path + "/run", undefined, 201);
    await expect.poll(count, { timeout: hostTimeout(30000) }).toBe(2);
    expect(replies[3]).toContain("checkpoint-42");
    expect(replies[4]).toContain("duplicate");
    const second = (await api("GET", path + "/state")).checkpoint;
    expect(second.log).toHaveLength(1);
    expect(JSON.stringify(await api("GET", "/api/routines"))).not.toContain("checkpoint-42");
    await api("POST", path + "/state", { action: "reset", revision: first.revision }, 400);
    expect((await api("POST", path + "/state", { action: "reset", revision: second.revision })).checkpoint).toBeNull();
    const imported = await api("POST", path + "/state", { action: "import", state: '{"cursor":"legacy"}', alerts: '{"key":"prior"}', revision: null });
    expect(imported.checkpoint).toMatchObject({ state: { cursor: "legacy" }, log: [{ key: "prior" }] });
  } finally {
    await fixture.close();
    model.closeAllConnections();
    await new Promise<void>(resolve => model.close(() => resolve()));
  }
}, hostTimeout(110000));
