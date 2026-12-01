import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { fixtureApi } from "../scripts/testing/preview-fixture.ts";
import { modelCredentialTarget } from "./credential-scope.ts";
import { workspaceCredentials } from "./credential-store.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { openSse } from "./testing/sse.ts";
import { isTitleCall } from "./testing/title-call.ts";

it("Mistral keys persist, rotate and clear, and a Mistral API connection sends Pi turns without leaking credentials", async () => {
  const received: string[] = [];
  const discoveryKeys: string[] = [];
  let reply = 0;
  const provider = createServer(async (req, res) => {
    if (req.url === "/v1/models") {
      discoveryKeys.push(req.headers.authorization ?? "");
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
    const frame = (delta: object, finish_reason: string | null) => ({
      id: "fixture-completion", object: "chat.completion.chunk", created: 1, model: "fixture-model", choices: [{ index: 0, delta, finish_reason }],
    });
    res.end([frame({ role: "assistant", content: `fixture reply ${++reply}` }, null), frame({}, "stop")]
      .map(value => `data: ${JSON.stringify(value)}\n\n`).join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("fixture provider has no port");
  const fixture = await launchVerificationServer();
  const api = fixtureApi(fixture.info.url);
  const sse = await openSse(`${fixture.info.url}/api/events`);
  try {
    const missing = await fetch(`${fixture.info.url}/api/keys/test`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "mistral" }),
    });
    expect(missing.status).toBe(400);
    const url = `http://127.0.0.1:${address.port}/v1`;
    const status = await api("PUT", "/api/config", {
      mistral: { key: "fixture-first-key" },
    });
    expect(status.mistral.configured).toBe(true);
    expect(JSON.stringify(status)).not.toContain("fixture-first-key");
    expect(await api("POST", "/api/keys/test", { provider: "mistral", url }))
      .toEqual({ ok: true, check: "models", models: ["fixture-model"] });
    for (const key of ["", "   ", 123]) {
      const response = await fetch(`${fixture.info.url}/api/keys/test`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "mistral", key }),
      });
      expect(response.status).toBe(400);
    }
    const connection = { displayName: "Mistral fixture", url, protocol: "openai-completions", models: ["fixture-model"] };
    const { instanceId } = await api("POST", "/api/instances/pi-agent", { ...connection, key: "fixture-first-key" });
    const { bot } = await api("POST", "/api/bots", { name: "Mistral fixture", modelSelection: { instanceId, model: "fixture-model" } });
    const updateConnection = async (key: string) => {
      await expect.poll(async () => {
        const response = await fetch(`${fixture.info.url}/api/instances/pi-agent`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...connection, instanceId, key }),
        });
        const body = await response.json();
        return response.status === 409 ? { status: 409 } : { status: response.status, body };
      }, { timeout: 10_000 }).toMatchObject({ status: 200, body: { instanceId } });
    };
    const send = async (run: string, expectedReply: string) => {
      await api("POST", `/api/bots/${bot.id}/messages`, { text: `Reply briefly for credential test ${run}.` });
      const replyFrame = await sse.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId
        && frame.message?.role === "bot" && frame.message?.text === expectedReply);
      const { bots } = await api("GET", "/api/bots?messages=10");
      const current = bots.find((candidate: { id: string }) => candidate.id === bot.id);
      // Tool cleanup may keep the turn busy after its reply: await a newer idle status before saving.
      if (current.busy) await sse.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && !frame.bot.busy
        && frame.seq > replyFrame.seq);
      expect(await runControlAiBot(["wait", "--bot", bot.id, "--url", fixture.info.url])).toMatchObject({ status: "settled" });
    };
    await send("first", "fixture reply 1");
    await api("PUT", "/api/config", { mistral: { key: "fixture-replacement-key" } });
    await updateConnection("fixture-replacement-key");
    const savedConnection = JSON.parse(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8")).instances[instanceId];
    const scope = { kind: "model" as const, owner: instanceId, target: modelCredentialTarget(url), field: "key" };
    expect(workspaceCredentials(fixture.info.dataDir).read(savedConnection.config.key, scope)).toBe("fixture-replacement-key");
    expect(await api("POST", "/api/instances/pi-agent/models", { instanceId })).toEqual({ models: ["fixture-model"] });
    expect(discoveryKeys.at(-1)).toBe("Bearer fixture-replacement-key");
    await send("replacement", "fixture reply 2");
    expect(received).toEqual(["Bearer fixture-first-key", "Bearer fixture-replacement-key"]);
    const saved = readFileSync(join(fixture.info.dataDir, "config.json"), "utf8");
    const disk = JSON.parse(saved);
    expect(disk.mistral.key).toMatch(/^credential:/);
    expect(disk.instances[instanceId].config.key).toMatch(/^credential:/);
    expect(saved).not.toMatch(/fixture-(first|replacement)-key/);
    const cleared = await api("PUT", "/api/config", { mistral: { key: "" } });
    expect(cleared.mistral.configured).toBe(false);
    await updateConnection("");
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Try the connection after clearing its key." });
    await expect.poll(() => received.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
    expect(received.slice(2).join("\n")).not.toMatch(/fixture-(first|replacement)-key/);
    await sse.until(frame => frame.threadId === bot.threadId && frame.message?.kind === "activity" && frame.message?.tool?.ok === false);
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
}, hostTimeout(60_000));
