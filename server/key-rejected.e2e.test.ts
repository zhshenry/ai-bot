import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { fixtureApi } from "../scripts/testing/preview-fixture.ts";
import { openSse } from "./testing/sse.ts";

const BAD = "fixture-revoked-key";
const GOOD = "fixture-working-key";

it("a key the provider rejects stops showing Ready until it changes or works again", async () => {
  let chat: "limit" | "auth" = "auth";
  const accepted = new Set([`Bearer ${GOOD}`]);
  const provider = createServer((req, res) => {
    req.resume();
    const key = req.headers.authorization ?? "";
    if (req.url === "/v1/models") {
      if (!accepted.has(key)) { res.writeHead(401).end(JSON.stringify({ error: { message: "Invalid API key" } })); return; }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
      return;
    }
    if (req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
    if (!accepted.has(key)) {
      const [status, message] = chat === "limit" ? [429, "Rate limit reached"] : [401, "Incorrect API key provided"];
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: { message } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ id: "fixture-reply", object: "chat.completion.chunk", created: 1, model: "fixture-model", choices: [{ index: 0, delta: { role: "assistant", content: "fixture reply" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("fixture provider has no port");
  const fixture = await launchVerificationServer();
  const api = fixtureApi(fixture.info.url);
  const sse = await openSse(`${fixture.info.url}/api/events`);
  const control = (args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  let connectionId: string;
  const snapshot = async () => (await api("GET", "/api/instances")).instances
    .find((instance: { instanceId: string }) => instance.instanceId === connectionId).snapshot;
  try {
    const save = (key: string) => api("POST", "/api/instances/pi-agent", {
      instanceId: connectionId, displayName: "Fixture model", url: `http://127.0.0.1:${address.port}/v1`, protocol: "openai-completions", key, models: ["fixture-model"],
    });
    const check = () => api("POST", `/api/instances/${connectionId}/check`, {});
    connectionId = (await save(BAD)).instanceId;
    expect(await snapshot()).toMatchObject({ state: "available", authenticated: true });
    const { bot } = await control(["new-bot", "--name", "Rejected key fixture"]);
    await control(["set-model", "--bot", bot.id, "--instance", connectionId, "--model", "fixture-model"]);
    const turn = async () => {
      await control(["send", "--bot", bot.id, "--text", "Reply briefly."]);
      const result = await control(["wait", "--bot", bot.id, "--timeout", "30"]);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id)?.busy, { timeout: 10_000 }).toBe(false);
      return result;
    };

    chat = "limit";
    expect((await turn()).status).toBe("failed");
    expect(await snapshot()).toMatchObject({ state: "available", authenticated: true });
    const afterLimit = await control(["messages", "--bot", bot.id, "--limit", "1"]);
    expect(afterLimit.bot.tasks.map((task: { title: string }) => task.title)).toHaveLength(1);

    chat = "auth";
    const seq = sse.frames.at(-1)?.seq ?? 0;
    expect((await turn()).status).toBe("failed");
    const messages = await control(["messages", "--bot", bot.id, "--limit", "10"]);
    expect(JSON.stringify(messages)).toContain("HTTP 401");
    // The renderer refetches /api/instances on a config event.
    await sse.until((frame) => frame.kind === "config" && frame.seq > seq);
    expect(await snapshot()).toEqual(expect.objectContaining({
      state: "available", authenticated: false, reason: "The provider rejected this key. Change it in Settings → AI.",
    }));

    await save(BAD);
    expect(await snapshot()).toMatchObject({ authenticated: false });
    expect(await check()).toMatchObject({ ok: false, reason: "signed_out" });
    expect(await snapshot()).toMatchObject({ authenticated: false });

    accepted.add(`Bearer ${BAD}`);
    expect(await check()).toMatchObject({ ok: true });
    expect(await snapshot()).toMatchObject({ authenticated: true });

    accepted.delete(`Bearer ${BAD}`);
    expect((await turn()).status).toBe("failed");
    expect(await snapshot()).toMatchObject({ authenticated: false });
    accepted.add(`Bearer ${BAD}`);
    expect((await turn()).status).toBe("settled");
    expect(await snapshot()).toMatchObject({ authenticated: true });

    accepted.delete(`Bearer ${BAD}`);
    expect((await turn()).status).toBe("failed");
    expect(await snapshot()).toMatchObject({ authenticated: false });
    await save(GOOD);
    expect(await snapshot()).toMatchObject({ state: "available", authenticated: true });
    expect((await turn()).status).toBe("settled");

    const publicState = JSON.stringify([await api("GET", "/api/instances"), await api("GET", "/api/config"), sse.frames]);
    const logs = readFileSync(fixture.info.logPath, "utf8");
    for (const key of [BAD, GOOD]) {
      expect(publicState).not.toContain(key);
      expect(logs).not.toContain(key);
    }
  } finally {
    sse.close();
    await fixture.close();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
}, 120_000);
