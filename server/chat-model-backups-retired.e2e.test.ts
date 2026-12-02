import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { waitForExit } from "./testing/cleanup.ts";

interface FixtureBot {
  id: string; threadId: string; hidden?: boolean; busy: boolean;
  modelSelection: { instanceId: string; model: string };
  messages: Array<{ text?: string; turnSucceeded?: boolean; card?: { quotaSwitch?: unknown }; tool?: { name: string; ok: boolean } }>;
}

it("ignores legacy backups and failovers on failure, and still permits a manual model change", async () => {
  const requests: Array<{ model: string; text: string }> = [];
  const model = createServer(async (req, res) => {
    if (req.method !== "POST") { res.writeHead(200, { "content-type": "application/json" }); res.end('{"data":[]}'); return; }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const text = JSON.stringify(body.messages?.findLast((message: { role: string }) => message.role === "user")?.content);
    requests.push({ model: body.model, text });
    const error = text.includes("FIXTURE_START") ? "FIXTURE_START_FAILURE" : text.includes("FIXTURE_LIMIT") ? "FIXTURE_LIMIT: usage limit reached" : undefined;
    if (error && body.model === "primary") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: error, type: "invalid_request_error", code: "fixture_refusal" } }));
      return;
    }
    const base = { id: "no-backup-fixture", object: "chat.completion.chunk", created: 1, model: body.model };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end([
      { ...base, choices: [{ index: 0, delta: { role: "assistant", content: "FIXTURE_MANUAL_DONE" }, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
    ].map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => model.listen(0, "127.0.0.1", resolve));
  const fixture = await launchVerificationServer(process.env);
  const { dataDir, url, logPath } = fixture.info;
  let server: ChildProcess | undefined;
  const api = async <T = Record<string, unknown>>(path: string, method = "GET", body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
    return { status: response.status, body: await response.json() as T };
  };
  const bots = async () => (await api<{ bots: FixtureBot[] }>("/api/bots?messages=100")).body.bots;
  try {
    const address = model.address();
    if (!address || typeof address === "string") throw new Error("Fixture model is unavailable");
    const endpoint = "http://127.0.0.1:" + address.port + "/v1";
    expect((await api("/api/instances/pi-agent", "POST", { instanceId: "pi-agent", key: "fixture-connection-key", displayName: "Fixture Pi", url: endpoint, models: ["primary", "backup-local"] })).status).toBe(200);
    const bot = (await bots()).find(row => !row.hidden)!;
    const primary = { instanceId: "pi-agent", model: "primary" };
    expect((await api("/api/bots/" + bot.id, "PATCH", { modelSelection: primary })).status).toBe(200);
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = join(dataDir, "config.json"), botsPath = join(dataDir, "bots.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.spare = { driver: "pi-agent", config: { url: endpoint, models: ["backup-global"] } };
    config.automaticRecovery = { enabled: true, backup: { instanceId: "spare", model: "backup-global" } };
    writeFileSync(configPath, JSON.stringify(config));
    const savedBots = JSON.parse(readFileSync(botsPath, "utf8")) as Array<Record<string, unknown>>;
    savedBots.find(row => row.id === bot.id)!.fallback = [{ instanceId: "pi-agent", model: "backup-local" }];
    writeFileSync(botsPath, JSON.stringify(savedBots));
    writeFileSync(join(dataDir, "limit-failovers.json"), JSON.stringify([{ botId: bot.id, threadId: bot.threadId, from: { instanceId: "spare", model: "backup-global" }, to: primary, resetsAt: null, at: Date.now() }]));
    const log = openSync(logPath, "a", 0o600);
    server = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env: verificationServerEnvironment(process.env, dataDir, Number(new URL(url).port)), stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(url + "/api/health", { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 25_000 }).toBe(true);
    const current = async () => (await bots()).find(row => row.id === bot.id)!;
    expect(await current()).not.toHaveProperty("fallback");
    expect((await api("/api/config")).body).not.toHaveProperty("automaticRecovery");
    expect((await api("/api/config", "PUT", { automaticRecovery: { enabled: true, backup: primary } })).status).toBe(400);
    expect((await api("/api/bots/" + bot.id, "PATCH", { fallback: [{ instanceId: "pi-agent", model: "backup-local" }] })).status).toBe(400);
    for (const text of ["FIXTURE_START", "FIXTURE_LIMIT"]) {
      const failures = (await current()).messages.filter(row => row.turnSucceeded === false).length;
      expect((await api("/api/bots/" + bot.id + "/messages", "POST", { threadId: bot.threadId, text, sendId: crypto.randomUUID() })).status).toBe(202);
      try {
        await expect.poll(async () => {
          const row = await current();
          return !row.busy && row.messages.filter(message => message.turnSucceeded === false).length > failures;
        }, { timeout: 30_000 }).toBe(true);
      } catch (error) {
        const evidence = join(mkdtempSync(join(tmpdir(), "ai-bot-no-model-backups-failed-")), "receipt.json");
        writeFileSync(evidence, JSON.stringify({ requests, bot: await current(), logPath }, null, 2));
        console.log("Chat model backup failure: " + evidence);
        throw error;
      }
      expect((await current()).modelSelection).toEqual(primary);
      const calls = requests.filter(request => request.text.includes(text));
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every(request => request.model === "primary")).toBe(true);
    }
    expect(requests.some(request => request.model.startsWith("backup"))).toBe(false);
    expect((await current()).messages.some(row => row.card?.quotaSwitch)).toBe(false);
    const manual = { instanceId: "pi-agent", model: "backup-local" };
    expect((await api("/api/bots/" + bot.id, "PATCH", { modelSelection: manual })).status).toBe(200);
    expect((await api("/api/bots/" + bot.id + "/messages", "POST", { text: "FIXTURE_MANUAL", sendId: crypto.randomUUID() })).status).toBe(202);
    await expect.poll(async () => {
      const row = await current();
      return !row.busy && row.messages.some(message => message.text?.includes("FIXTURE_MANUAL_DONE"));
    }, { timeout: 20_000 }).toBe(true);
    expect((await current()).modelSelection).toEqual(manual);
    expect((await api("/api/config", "PUT", { profile: { name: "Fixture" } })).status).toBe(200);
    expect(JSON.parse(readFileSync(configPath, "utf8"))).not.toHaveProperty("automaticRecovery");
    expect((JSON.parse(readFileSync(botsPath, "utf8")) as Array<Record<string, unknown>>).find(row => row.id === bot.id)).not.toHaveProperty("fallback");
    const evidence = join(mkdtempSync(join(tmpdir(), "ai-bot-no-model-backups-")), "receipt.json");
    writeFileSync(evidence, JSON.stringify({ passed: true, requests, modelSelection: (await current()).modelSelection, logPath }, null, 2));
    console.log("Chat model backup retirement: " + evidence);
  } finally {
    await waitForExit(server, { signal: "SIGTERM" });
    await fixture.close();
    model.closeAllConnections();
    await new Promise<void>(resolve => model.close(() => resolve()));
  }
}, 120_000);
