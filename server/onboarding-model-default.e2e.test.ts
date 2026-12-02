import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { startPiFixture } from "../scripts/testing/pi-fixture.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const EMPTY = { instanceId: "pi-agent", model: "" };
const DEFAULT = { instanceId: "pi-agent", model: "fixture-first" };
const CHOSEN = { instanceId: "pi-agent", model: "fixture-chosen" };
const models = [DEFAULT.model, CHOSEN.model];
const root = fileURLToPath(new URL("..", import.meta.url));

async function withStarter(run: (fixture: {
  api: (method: string, path: string, body?: unknown) => Promise<any>;
  connect: () => Promise<any>;
  send: (botId: string, text: string) => Promise<void>;
  restart: () => Promise<void>;
  url: string;
  home: string;
}) => Promise<void>, cli: "connected" | "disabled" | "signed-out" = "connected") {
  const home = mkdtempSync(join(tmpdir(), "aibot-onboarding-"));
  const port = await freePortBlock([0, 1]), url = `http://127.0.0.1:${port}`;
  mkdirSync(join(home, "tmp"));
  writeFileSync(join(home, "config.json"), JSON.stringify({ instances: {
    claude: { driver: "claudeAgent", displayName: "Local CLI", cliConnected: true, enabled: cli !== "disabled",
      config: { cli: join(root, "server/testing/fake-claude-cli.ts") }, environment: { FAKE_CLAUDE_AUTH: cli === "signed-out" ? "out" : "in" } },
  } }));
  const pi = await startPiFixture({ dataDir: home, harnessOrigin: url, scripted: true, models, defaultPlan: { reply: "Ready." } });
  let child: ChildProcess | undefined;
  const restart = async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    const env = verificationServerEnvironment(process.env, home, port);
    child = spawn(process.execPath, verificationServerArgs(env), { cwd: root, env, stdio: ["ignore", "ignore", "pipe"] });
    let errors = "";
    child.stderr?.on("data", chunk => { errors += chunk; });
    await expect.poll(async () => {
      if (child?.exitCode !== null) throw new Error(errors);
      try { return (await fetch(url + "/api/health", { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 20_000 }).toBe(true);
  };
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const value = await response.json() as any;
    expect(response.ok, method + " " + path + ": " + JSON.stringify(value)).toBe(true);
    return value;
  };
  const connect = () => api("POST", "/api/instances/pi-agent", { instanceId: DEFAULT.instanceId,
    displayName: "Local fixture model", url: pi.url, key: "fixture-only", protocol: "openai-completions", models });
  const send = async (botId: string, text: string) => {
    const control = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
    await control("send", "--bot", botId, "--text", text);
    expect((await control("wait", "--bot", botId, "--timeout", "20")).status).toBe("settled");
    const requests = readFileSync(join(home, "fake-pi-requests.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(requests.some(row => JSON.stringify(row.messages).includes(text) && row.model === DEFAULT.model)).toBe(true);
  };
  try { await restart(); await run({ api, connect, send, restart, url, home }); }
  finally { await waitForExit(child, { signal: "SIGTERM" }); await pi.close(); await removeTempDir(home); }
}

it.each(["connected", "disabled", "signed-out"] as const)("keeps the new starter unconfigured with a %s native CLI and uses the first Pi model after connection", async cli => {
  await withStarter(async ({ api, connect, send }) => {
    const [starter] = (await api("GET", "/api/bots")).bots;
    expect(starter.modelSelection).toEqual(EMPTY);
    expect((await api("GET", "/api/bot-defaults")).modelSelection).toEqual(EMPTY);
    await connect();
    const [ready] = (await api("GET", "/api/bots")).bots;
    expect(ready.modelSelection).toEqual(DEFAULT);
    expect((await api("POST", "/api/bots", { name: "Later bot" })).bot.modelSelection).toEqual(DEFAULT);
    await send(starter.id, "FIRST_CHAT_AFTER_MODEL_CONNECTION");
  }, cli);
}, 90_000);

it("preserves a chosen bot model and a pinned conversation across editing the connection and restarting", () => withStarter(async ({ api, connect, send, restart }) => {
  await connect();
  const [starter] = (await api("GET", "/api/bots")).bots;
  const { bot: chosen } = await api("POST", "/api/bots", { name: "Writer", modelSelection: CHOSEN });
  await api("PATCH", `/api/bots/${starter.id}/tasks/${starter.threadId}`, { modelSelection: CHOSEN });
  await connect();
  await restart();
  const bots = (await api("GET", "/api/bots")).bots;
  expect(bots.find((bot: any) => bot.id === chosen.id).modelSelection).toEqual(CHOSEN);
  const restored = bots.find((bot: any) => bot.id === starter.id);
  expect(restored.modelSelection).toEqual(DEFAULT);
  expect(restored.tasks.find((task: any) => task.threadId === starter.threadId)).toMatchObject({ modelSelection: CHOSEN, followsBotModel: false });
  const next = (await api("POST", "/api/bots", { name: "New default" })).bot;
  expect(next.modelSelection).toEqual(DEFAULT);
  await send(next.id, "FIRST_CHAT_AFTER_RESTART");
}), 90_000);

it.each(["permissions", "branch"] as const)("rechecks %s on a guarded first-run send whose request is still arriving", change => withStarter(async ({ api, connect, send, url, home }) => {
  await connect();
  const [bot] = (await api("GET", "/api/bots")).bots;
  const page = () => api("GET", `/api/threads/${bot.threadId}/messages?limit=100`);
  let previousLeaf: string | undefined;
  if (change === "branch") {
    await send(bot.id, "BEFORE_BRANCH_EDIT");
    const original = await page();
    previousLeaf = original.activeLeafId;
    const user = original.messages.find((message: any) => message.role === "user");
    await api("POST", `/api/bots/${bot.id}/messages/${user.id}/edit`, { threadId: bot.threadId, text: "EDITED_BRANCH" });
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id).busy, { timeout: 20_000 }).toBe(false);
  }
  await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "ask" });
  const before = await page(), marker = "STALE_GUARDED_SEND";
  const request = httpRequest(url + `/api/bots/${bot.id}/messages/guarded`, { method: "POST", headers: { origin: url, "content-type": "application/json" } });
  const response = new Promise<{ status?: number; body: any }>((resolve, reject) => {
    request.on("error", reject).once("response", res => {
      let data = ""; res.setEncoding("utf8"); res.on("data", chunk => { data += chunk; });
      res.once("end", () => { try { resolve({ status: res.statusCode, body: JSON.parse(data) }); } catch (error) { reject(error); } });
    });
  });
  const body = JSON.stringify({ threadId: bot.threadId, sendId: randomUUID(), text: marker, expectedActiveLeafId: before.activeLeafId, expectedApprovalMode: "ask" });
  request.write(body.slice(0, -1));
  try {
    if (change === "branch") await api("POST", `/api/bots/${bot.id}/active-branch`, { threadId: bot.threadId, messageId: previousLeaf });
    else await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "auto" });
    const current = await page();
    if (change === "branch") expect(current.activeLeafId).not.toBe(before.activeLeafId);
    request.end(body.slice(-1));
    expect(await response).toMatchObject({ status: 409, body: { code: `guarded_${change}` } });
    expect((await page()).messages).toEqual(current.messages);
    expect((await api("GET", "/api/bots?messages=0")).botQueuedMessages?.[bot.threadId] ?? []).toEqual([]);
    const sent = join(home, "fake-pi-requests.jsonl");
    expect(existsSync(sent) && readFileSync(sent, "utf8").includes(marker)).toBe(false);
  } finally { request.destroy(); await response.catch(() => {}); }
}), 90_000);
