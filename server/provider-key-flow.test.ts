import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { fixtureApi } from "../scripts/testing/preview-fixture.ts";
import { openSse } from "./testing/sse.ts";
import { isTitleCall } from "./testing/title-call.ts";

it("saving and replacing a workspace key reaches an existing bot's next request without leaking keys", async () => {
  const received: string[] = [];
  let reply = 0;
  const provider = createServer(async (req, res) => {
    if (req.url === "/v1/models") {
      // Deliberately public: this must never be presented as authenticated.
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
      return;
    }
    if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
    let body = "";
    for await (const chunk of req) body += chunk;
    if (isTitleCall(body)) { res.writeHead(500).end(); return; }
    const key = req.headers.authorization ?? "";
    received.push(key);
    if (!["Bearer fixture-first-key", "Bearer fixture-replacement-key"].includes(key)) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid fixture credential" } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `fixture reply ${++reply}` } }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("fixture provider has no port");
  const fixture = await launchVerificationServer();
  const api = fixtureApi(fixture.info.url);
  const sse = await openSse(`${fixture.info.url}/api/events`);
  try {
    const missing = await fetch(`${fixture.info.url}/api/keys/test`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "openaiCompat" }),
    });
    expect(missing.status).toBe(400);
    for (const url of ["http://127.example.test/v1", "http://127.0.0.1.example.test/v1"]) {
      expect(await api("POST", "/api/keys/test", { provider: "openaiCompat", key: "fixture-key", url }))
        .toEqual({ ok: false, reason: "unexpected" });
    }
    const status = await api("PUT", "/api/config", {
      openaiCompat: { url: `http://127.0.0.1:${address.port}/v1`, key: "fixture-first-key" },
      instances: { openaiCompat: { driver: "openai-compat" } },
    });
    expect(status.openaiCompat.configured).toBe(true);
    expect(JSON.stringify(status)).not.toContain("fixture-first-key");
    expect(await api("POST", "/api/keys/test", { provider: "openaiCompat" }))
      .toEqual({ ok: true, check: "models", models: ["fixture-model"] });
    for (const key of ["", "   ", 123]) {
      const response = await fetch(`${fixture.info.url}/api/keys/test`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "openaiCompat", key }),
      });
      expect(response.status).toBe(400);
    }
    const { bot } = await api("POST", "/api/bots", {
      name: "Sprout fixture", modelSelection: { instanceId: "openaiCompat", model: "fixture-model" },
    });
    const send = async (expectedReply: string) => {
      await api("POST", `/api/bots/${bot.id}/messages`, { text: "Reply briefly for the credential test." });
      const replyFrame = await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId
        && frame.message?.role === "bot" && frame.message?.text === expectedReply);
      // Wait for idle after this reply before exercising the next config save.
      const { bots } = await api("GET", "/api/bots?messages=10");
      const current = bots.find((candidate: { id: string }) => candidate.id === bot.id);
      // Tool cleanup may keep the turn busy after its reply: await a newer idle status before saving.
      if (current.busy) await sse.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && !frame.bot.busy
        && frame.seq > replyFrame.seq);
    };
    await send("fixture reply 1");
    // The first save installed an env value and created the runtime; a second must replace both.
    await api("PUT", "/api/config", { openaiCompat: { key: "fixture-replacement-key" } });
    await send("fixture reply 2");
    expect(received).toEqual(["Bearer fixture-first-key", "Bearer fixture-replacement-key"]);
    const saved = readFileSync(join(fixture.info.dataDir, "config.json"), "utf8");
    const disk = JSON.parse(saved);
    expect(disk.openaiCompat.key).toMatch(/^credential:/);
    expect(saved).not.toMatch(/fixture-(first|replacement)-key/);
    const cleared = await api("PUT", "/api/config", { openaiCompat: { key: "" } });
    expect(cleared.openaiCompat.configured).toBe(false);
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Check the connection without the key." });
    await expect.poll(() => received.length, { timeout: 10_000 }).toBe(3);
    expect(received[2]).not.toMatch(/fixture-(first|replacement)-key/);
    await sse.until(frame => frame.kind === "message" && frame.threadId === bot.threadId
      && frame.message?.kind === "activity" && frame.message?.tool?.ok === false);
    const publicState = JSON.stringify([await api("GET", "/api/bots"), await api("GET", "/api/config"), sse.frames]);
    const logs = readFileSync(fixture.info.logPath, "utf8");
    for (const key of ["fixture-first-key", "fixture-replacement-key"]) {
      expect(publicState).not.toContain(key);
      expect(logs).not.toContain(key);
    }
  } finally {
    sse.close();
    await fixture.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
});

it("switching the workspace endpoint moves discovery and existing chats without changing a private connection", async () => {
  const received: Array<{ provider: string; path: string; key: string }> = [];
  const providers = ["first", "second"].map((name) => createServer((req, res) => {
    const key = req.headers.authorization ?? "";
    received.push({ provider: name, path: req.url ?? "", key });
    req.resume();
    const allowed = name === "first"
      ? ["Bearer fixture-first-key", "Bearer fixture-private-key"]
      : ["Bearer fixture-second-key"];
    if (!allowed.includes(key)) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid fixture credential" } }));
      return;
    }
    if (req.url === "/v1/models") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: [{ id: "fixture-shared-model" }, { id: `fixture-${name}-model` }] }));
      return;
    }
    if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `${name} provider reply` } }] })}\n\ndata: [DONE]\n\n`);
  }));
  const urls = await Promise.all(providers.map(async (provider) => {
    await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
    const address = provider.address();
    if (!address || typeof address === "string") throw new Error("fixture provider has no port");
    return `http://127.0.0.1:${address.port}/v1`;
  }));
  const fixture = await launchVerificationServer();
  const api = fixtureApi(fixture.info.url);
  const sse = await openSse(`${fixture.info.url}/api/events`);
  try {
    const privateId = "openai-compat-private-fixture";
    const privateConnection = {
      driver: "openai-compat", config: { url: urls[0], key: "fixture-private-key" },
    };
    const configPath = join(fixture.info.dataDir, "config.json");
    const initialConfig = JSON.parse(readFileSync(configPath, "utf8"));
    writeFileSync(configPath, JSON.stringify({
      ...initialConfig,
      openaiCompat: { url: urls[0], key: "fixture-first-key" },
      instances: {
        ...initialConfig.instances,
        // Older config writes could persist the inherited workspace URL here.
        openaiCompat: { driver: "openai-compat", config: { url: urls[0] } },
        [privateId]: privateConnection,
      },
    }));
    await api("PUT", "/api/config", { openaiCompat: { key: "fixture-first-key" } });
    const savedPrivate = JSON.parse(readFileSync(configPath, "utf8")).instances[privateId];
    expect(savedPrivate.config).toMatchObject({ url: urls[0], key: expect.stringMatching(/^credential:/) });
    await api("POST", "/api/instances/openaiCompat/refresh-models");
    const { bot } = await api("POST", "/api/bots", {
      name: "Endpoint switch fixture", modelSelection: { instanceId: "openaiCompat", model: "fixture-shared-model" },
    });
    const send = async (target: { id: string; threadId: string }, expectedReply: string) => {
      await api("POST", `/api/bots/${target.id}/messages`, { text: "Reply briefly for the endpoint test." });
      await expect.poll(async () => {
        const { messages } = await api("GET", `/api/threads/${target.threadId}/messages?limit=40`);
        return messages.findLast((message: { role: string; kind: string }) => message.role === "bot" && message.kind === "text")?.text;
      }, { timeout: 15_000 }).toBe(expectedReply);
      const { bots } = await api("GET", "/api/bots?messages=10");
      const current = bots.find((candidate: { id: string }) => candidate.id === target.id);
      if (current.busy) await expect.poll(async () => {
        const { bots } = await api("GET", "/api/bots?messages=0");
        return bots.find((candidate: { id: string }) => candidate.id === target.id)?.busy;
      }, { timeout: 10_000 }).toBe(false);
      await sse.until(frame => frame.kind === "message" && frame.threadId === target.threadId
        && frame.message?.role === "bot" && frame.message?.text === expectedReply);
    };
    await send(bot, "first provider reply");

    await api("PUT", "/api/config", { openaiCompat: { url: urls[1], key: "fixture-second-key" } });
    const { instances } = await api("POST", "/api/instances/openaiCompat/refresh-models");
    expect(received.filter((request) => request.provider === "first").map((request) => request.key))
      .not.toContain("Bearer fixture-second-key");
    expect(instances.find((instance: { instanceId: string }) => instance.instanceId === "openaiCompat").models.options)
      .toEqual(["fixture-shared-model", "fixture-second-model"].map(id => ({ id, label: id, contextWindow: 128_000, imageInput: "supported" })));
    await send(bot, "second provider reply");
    expect(received).toContainEqual({ provider: "second", path: "/v1/chat/completions", key: "Bearer fixture-second-key" });

    const { bot: privateBot } = await api("POST", "/api/bots", {
      name: "Private endpoint fixture", modelSelection: { instanceId: privateId, model: "fixture-shared-model" },
      requireAvailableModel: true,
    });
    await send(privateBot, "first provider reply");
    expect(received).toContainEqual({ provider: "first", path: "/v1/chat/completions", key: "Bearer fixture-private-key" });
    const saved = readFileSync(configPath, "utf8");
    expect(JSON.parse(saved).instances[privateId]).toEqual(savedPrivate);
    expect(saved).not.toMatch(/fixture-(first|second|private)-key/);
    expect(received.filter((request) => request.provider === "first").map((request) => request.key))
      .not.toContain("Bearer fixture-second-key");
  } finally {
    sse.close();
    await fixture.close();
    await Promise.all(providers.map((provider) => new Promise<void>((resolve) => provider.close(() => resolve()))));
  }
});
