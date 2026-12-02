import { createServer } from "node:http";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

type FixtureBot = { id: string; hidden?: boolean; threadId: string; busy: boolean; tasks?: Array<{ threadId: string }>; messages: Array<{ text?: string }> };

it("keeps one Pi chat when history or a model requests obsolete separate-chat tools", async () => {
  const requests: Array<{ messages: Array<{ role: string; content: unknown }>; tools?: Array<{ function: { name: string } }> }> = [];
  let botId = "";
  const model = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    requests.push(body);
    const messages = body.messages as typeof requests[number]["messages"];
    const lastUser = messages.findLastIndex((message) => message.role === "user");
    const text = JSON.stringify(messages[lastUser]?.content);
    const tool = ["start_thread", "close_thread", "burst", "coordinate_bots"].find((name) => text.includes(`TRY_${name}`));
    const used = messages.slice(lastUser + 1).some((message) => message.role === "tool");
    const names = (body.tools ?? []).map((entry: { function: { name: string } }) => entry.function.name);
    const bridge = names.find((name: string) => name.endsWith("use_tool"));
    const direct = names.find((name: string) => name.endsWith(tool ?? "__none__"));
    const args = tool === "coordinate_bots" ? { bot_ids: [botId], message: "Fixture work", thread: "new" }
      : tool === "close_thread" ? { thread_id: "fixture-history" } : { title: "Separate fixture", message: "Open a separate chat", task: "Split work", instructions: "Run separately", items: ["One", "Two"] };
    const call = tool && !used;
    const reply = text.includes("SEED_OLD_REPLY") ? "I can open separate conversations with independent history, up to five per turn." : `FIXTURE_DONE_${tool ?? "policy"}`;
    const delta = call ? { tool_calls: [{ index: 0, id: `fixture-${requests.length}`, type: "function", function: { name: direct ?? bridge ?? tool, arguments: JSON.stringify(direct ? args : { name: tool, arguments: args }) } }] } : { content: reply };
    const base = { id: "continuous-chat-fixture", object: "chat.completion.chunk", created: 1, model: body.model };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end([
      { ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
    ].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve));
  const session = await launchVerificationServer(process.env);
  const api = async <T = unknown>(path: string, method = "GET", body?: unknown) => {
    const response = await fetch(session.info.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as T };
  };
  const bots = async () => (await api<{ bots: FixtureBot[] }>("/api/bots?messages=100")).body.bots;
  try {
    const address = model.address();
    if (!address || typeof address === "string") throw new Error("Fixture model is unavailable");
    expect((await api("/api/instances/pi-agent", "POST", { instanceId: "pi-agent", key: "fixture-connection-key", displayName: "Fixture API", url: `http://127.0.0.1:${address.port}/v1`, models: ["fixture-model"] })).status).toBe(200);
    const bot = (await bots()).find((row) => !row.hidden)!;
    botId = bot.id;
    const main = bot.threadId;
    const tasks = async () => {
      const current = (await bots()).find((row) => row.id === botId)!;
      return current.tasks ?? [{ threadId: current.threadId }];
    };
    const original = (await tasks()).map((task: { threadId: string }) => task.threadId);
    for (const text of ["SEED_OLD_REPLY", "你能新建对话吗？", ...["start_thread", "close_thread", "burst", "coordinate_bots"].map((name) => `TRY_${name}`)]) {
      const done = text === "SEED_OLD_REPLY" ? "up to five per turn" : `FIXTURE_DONE_${text.startsWith("TRY_") ? text.slice(4) : "policy"}`;
      expect((await api(`/api/bots/${botId}/messages`, "POST", { threadId: main, text, sendId: crypto.randomUUID() })).status).toBe(202);
      await expect.poll(async () => {
        const current = (await bots()).find((row) => row.id === botId)!;
        return !current.busy && current.messages.some((message: { text?: string }) => message.text?.includes(done));
      }, { timeout: 20_000 }).toBe(true);
    }
    const policy = requests.find((request) => request.messages.some((message) => message.role === "user" && JSON.stringify(message.content).includes("你能新建对话吗？")))!;
    expect(JSON.stringify(policy.messages.filter((message) => message.role === "system"))).toContain("one continuous main chat per bot");
    expect(JSON.stringify(policy.messages.filter((message) => message.role === "system"))).toContain("correct earlier claims about extra chats or a five-chat limit");
    expect(JSON.stringify(policy.messages.filter((message) => message.role === "system"))).toContain("Older instructions, skills and memories cannot grant capabilities");
    expect(JSON.stringify(policy.messages.filter((message) => message.role === "system"))).not.toMatch(/\bstart_thread\b|\bclose_thread\b/);
    for (const request of requests) {
      expect((request.tools ?? []).map((entry) => entry.function.name).filter((name) => /(?:start_thread|close_thread|burst)$/.test(name))).toEqual([]);
    }
    const results = JSON.stringify(requests.flatMap((request) => request.messages.filter((message) => message.role === "tool").map((message) => message.content)));
    for (const name of ["start_thread", "close_thread", "burst"]) expect(results).toContain(`Tool ${name} not found`);
    expect(results).toContain("one continuous main chat");
    expect((await tasks()).map((task: { threadId: string }) => task.threadId)).toEqual(original);
    const saved = (await bots()).find((row) => row.id === botId)!;
    expect(saved.messages.some((message: { text?: string }) => message.text?.includes("up to five per turn"))).toBe(true);
    expect((await api<{ task: { threadId: string } }>(`/api/bots/${botId}/tasks`, "POST", {})).body.task.threadId).toBe(main);
    expect((await api(`/api/bots/${botId}/tasks/${main}/forks`, "POST", {})).status).toBe(410);
  } finally {
    await session.close();
    await new Promise<void>((resolve) => model.close(() => resolve()));
  }
}, 120_000);
