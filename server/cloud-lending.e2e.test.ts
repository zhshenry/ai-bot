// A real server booted as a Cloud home with no maintainer flag, and the real outbound connector on the Mac side. No guest
// can connect, so what a guest left behind is written into the records while the server is stopped.
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createComputerSharing } from "../electron/computer-sharing.mjs";
import { cloudPairingSignature } from "./cloud-home.ts";
import { WATCHER_OPTIONS_CARD_BOT_ID } from "../shared/options-card.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const HOST = "aibot-t-0123456789ab.fly.dev";
const secret = randomBytes(32).toString("base64url");
let home = "";
let base = "";
let child: ChildProcess;
let log = "";
let owner = "";
let connector: ReturnType<typeof createComputerSharing> | undefined;
const proxies: ChildProcess[] = [];

async function api(method: string, path: string, options: { body?: unknown; token?: string } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      // What the Caddy edge adds: every network request is remote.
      host: HOST, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", origin: `https://${HOST}`,
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, body: await response.json().catch(() => null) as any };
}

async function adminPairing(): Promise<string> {
  const body = JSON.stringify({ label: "AI Bot app (Cloud)", ttlSeconds: 300 });
  const timestamp = String(Math.floor(Date.now() / 1000)), nonce = randomBytes(16).toString("base64url");
  const response = await fetch(`${base}/api/cloud/pairing`, { method: "POST", headers: {
    host: HOST, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", "content-type": "application/json",
    "x-aibot-cloud-timestamp": timestamp, "x-aibot-cloud-nonce": nonce, "x-aibot-cloud-signature": `v1=${cloudPairingSignature(secret, timestamp, nonce, body)}`,
  }, body });
  const granted = await response.json() as { code: string };
  const paired = await api("POST", "/api/auth/pair", { body: { code: granted.code } });
  expect(paired.status, JSON.stringify(paired.body)).toBe(200);
  return paired.body.token;
}

type Turn = { argv: string[]; cwd: string; systemPrompt?: string; mcpConfig: { mcpServers: { agents: { command: string; args: string[]; env: Record<string, string> } } } };
/** The latest turn `agentsFor` found, and the dump it was in. */
let turn: Turn;
let turnDump = "";
/** Ends the held turn that dumped itself there, as a model's last reply would. */
const finish = (dump: string) => writeFileSync(join(turnDumps(), dump.replace(/\.json$/u, ".finish")), "");
const turnDumps = () => join(home, "turns");
const readTurns = () => new Map(readdirSync(turnDumps()).filter((name) => name.endsWith(".json")).flatMap((name) => {
  try { return [[name, readFileSync(join(turnDumps(), name), "utf8")] as const]; } catch { return []; }
}));

/** Each engine process dumps its own turn, so the turns a restart resumes never take the place of this one. `threadId`
 * may be found only once `start` is done (a routine's run, whose conversation the scheduler makes): the wait for the
 * turn then starts from there. */
async function agentsFor(start: () => Promise<void>, botId: string, threadId?: string | (() => Promise<string>)) {
  const before = readTurns();
  await start();
  if (typeof threadId === "function") threadId = await threadId();
  await expect.poll(() => {
    for (const [name, text] of readTurns()) {
      if (before.get(name) === text) continue;
      let found: Turn;
      try { found = JSON.parse(text) as Turn; } catch { continue; }
      const env = found.mcpConfig?.mcpServers?.agents?.env;
      if (env?.AI_BOT_BOT_ID === botId && (!threadId || env.AI_BOT_THREAD_ID === threadId)) { turn = found; turnDump = name; return true; }
    }
    return false;
  }, { timeout: 15_000 }).toBe(true);
  return turn.mcpConfig.mcpServers.agents;
}

async function proxyFor(start: () => Promise<void>, botId: string, threadId?: Parameters<typeof agentsFor>[2]) {
  const agents = await agentsFor(start, botId, threadId);
  const proxy = spawn(agents.command, agents.args, { env: { PATH: process.env.PATH, HOME: home, ...agents.env }, stdio: ["pipe", "pipe", "pipe"] });
  proxies.push(proxy);
  const replies = new Map<number, (value: any) => void>();
  createInterface({ input: proxy.stdout! }).on("line", line => { const msg = JSON.parse(line); replies.get(msg.id)?.(msg.result); replies.delete(msg.id); });
  let next = 0;
  const request = (method: string, params: unknown): Promise<any> => new Promise(resolve => {
    const id = ++next; replies.set(id, resolve);
    proxy.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
  await request("initialize", { protocolVersion: "2024-11-05" });
  return (name: string, args: unknown = {}) => request("tools/call", { name, arguments: args });
}

/** The desktop app lending to My Cloud through the real connector, signed in to it with the owner's session. */
function lend(env: { id: string; name: string; origin: string }, desktop: Pick<Parameters<typeof createComputerSharing>[0], "reconnect" | "onChange"> = {}) {
  return createComputerSharing({
    file: join(home, "desktop-profile", "computer-sharing.json"), environments: () => [env], cuaConnection: async () => null, enabled: async () => false,
    cloud: () => ({ status: "connected", accountId: "acct_fixture", origin: base }), home: join(home, "mac-home"), ...desktop,
    fetch: (url: string, init: RequestInit) => fetch(url, { ...init, headers: { ...init.headers as Record<string, string>, authorization: `Bearer ${owner}`, host: HOST, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", origin: `https://${HOST}` } }),
    linkHeaders: () => ({ authorization: `Bearer ${owner}`, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" }),
  });
}

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "aibot-cloud-lending-"));
  const dataDir = join(home, ".aibot");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(turnDumps());
  const cli = join(home, "fixture-claude.mjs");
  writeFileSync(cli, `#!/usr/bin/env node
if (process.argv[2] === "auth") { console.log(JSON.stringify({ loggedIn: true, email: "person@example.test" })); process.exit(0); }
process.env.FAKE_CLAUDE_VERSION = "2.1.284";
// One-shot runs (a new chat's title) dump elsewhere, so they never take the place of the turn a test is waiting for.
// A held turn ends well once its own finish file exists (finish()).
if (process.argv[2] !== "--version") { process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(join(home, "turns"))} + "/" + process.pid + ".json"; process.env.FAKE_CLAUDE_TEXT_DUMP = ${JSON.stringify(join(home, "one-shot.json"))}; process.env.FAKE_CLAUDE_MODE = "hang"; process.env.FAKE_CLAUDE_FINISH_GATE = ${JSON.stringify(join(home, "turns"))} + "/" + process.pid + ".finish"; }
await import(${JSON.stringify(pathToFileURL(join(SERVER_DIR, "testing", "fake-claude-cli.ts")).href)});
`, { mode: 0o755 });
  // No `features` block: the maintainer flag is off, as on every Cloud home.
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({ instances: {
    ...Object.fromEntries(["codex", "cursor", "githubCopilot", "openaiCompat", "qwen", "hermes", "pi"].map((id) => [id, { driver: "not-a-real-driver" }])),
    claude: { driver: "claudeAgent", displayName: "Claude", config: { cli } },
    // A model that uses the Mac, asks a question, and uses it again once the
    // card is answered (fake-acp-cli.ts "lend-question").
    grok: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "lend-question" }, config: { cli: join(SERVER_DIR, "testing", "fake-acp-cli.ts"), fullAuto: false } },
  } }));
  chmodSync(join(SERVER_DIR, "testing", "fake-acp-cli.ts"), 0o755);
  // A Cloud home starts a new engine only while the machine has room for it, holding each new turn's share for 90 s, and
  // most turns here keep running: by the asking bot's turn they hold about 11 GB. Read from the test machine, room is
  // whatever the test files running beside this one leave, so that turn could wait for memory past every wait below.
  writeFileSync(join(dataDir, "host-memory.json"), JSON.stringify({ totalBytes: 64 * 1024 ** 3, availableBytes: 60 * 1024 ** 3, swapFreeBytes: 0, oomKills: 0, fullStall10: 0 }));
  port = await freePortBlock([0, 1]);
  base = `http://127.0.0.1:${port}`;
  await boot();
  owner = await adminPairing();
}, hostTimeout(30_000));

let port = 0;
async function boot() {
  const dataDir = join(home, ".aibot");
  const offlinePrelude = `data:text/javascript,${encodeURIComponent('const real = globalThis.fetch; globalThis.fetch = async (url, init) => String(url).startsWith("http://127.0.0.1:") ? real(url, init) : new Response("offline fixture", { status: 503 });')}`;
  // The memory gate's seam (testing/memory-gate-hooks.mjs): this machine's memory is host-memory.json's, on every OS.
  const memoryGate = pathToFileURL(join(SERVER_DIR, "testing", "memory-gate-hooks.mjs")).href;
  child = spawn(process.execPath, ["--import", offlinePrelude, "--import", memoryGate, join(SERVER_DIR, "index.ts")], {
    cwd: join(SERVER_DIR, ".."),
    env: {
      PATH: process.env.PATH, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      // The seam takes only a fixture whose home is its data folder.
      HOME: dataDir, USERPROFILE: dataDir, AI_BOT_DATA_DIR: dataDir, AI_BOT_TEST_MEMORY_GATE: "1", AI_BOT_PORT: String(port), AI_BOT_WEBHOOK_PORT: String(port + 1),
      AI_BOT_CLOUD_ROLE: "home", AI_BOT_CLOUD_MACHINE_ID: "3f9c2a4e-8b1d-4c6e-9a7f-2d5e8c1b0a93", AI_BOT_CLOUD_ADMIN_URL: "https://cloud.example.test",
      AI_BOT_CLOUD_BOOTSTRAP_SECRET: secret, AI_BOT_PUBLIC_URL: `https://${HOST}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk) => { log += chunk; });
  child.stderr?.on("data", (chunk) => { log += chunk; });
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`the Cloud home exited:\n${log}`);
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {}
    if (Date.now() > deadline) throw new Error(`the Cloud home did not start:\n${log}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

afterAll(async () => {
  connector?.close();
  for (const proxy of proxies) proxy.kill();
  if (child) await waitForExit(child, { signal: "SIGTERM" });
  if (home) await removeTempDir(home);
});

it("offers lending on a Cloud home with the maintainer flag still off", async () => {
  expect((await api("GET", "/.well-known/ai-bot/environment")).body.capabilities).toMatchObject({ sharedComputers: true });
  expect((await api("GET", "/api/config", { token: owner })).body.features.sharedComputers).toBe(false);
  expect(await api("GET", "/api/shared-computers", { token: owner })).toEqual({ status: 200, body: { computers: [], known: [] } });
});

it("on a Cloud home the owner's answer to an options card is recorded as the owner's", async () => {
  // Only the Watcher bot creates options cards (server/options-card.ts), so
  // give a bot the Watcher's id: create it, then restart on its data.
  const made = (await api("POST", "/api/bots", { token: owner, body: { name: "Watcher", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body.bot;
  for (const proxy of proxies.splice(0)) proxy.kill();
  await waitForExit(child, { signal: "SIGTERM" });
  const botsFile = join(home, ".aibot", "bots.json");
  writeFileSync(botsFile, readFileSync(botsFile, "utf8").replaceAll(made.id, WATCHER_OPTIONS_CARD_BOT_ID));
  await boot();
  const agents = await agentsFor(async () => {
    expect((await api("POST", `/api/bots/${WATCHER_OPTIONS_CARD_BOT_ID}/messages`, { token: owner, body: { text: "Check the build." } })).status).toBe(202);
  }, WATCHER_OPTIONS_CARD_BOT_ID);
  const posted = await fetch(`${agents.env.AI_BOT_HARNESS_URL}/api/internal/options-card`, {
    method: "POST", headers: { authorization: `Bearer ${agents.env.AI_BOT_COMMS_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ title: "Deploy now?", subtitle: "The build is green.", options: ["Yes", "No"] }),
  });
  expect(posted.status, await posted.clone().text()).toBe(201);
  const { messageId } = await posted.json() as { messageId: string };
  const answered = await api("PATCH", `/api/bots/${WATCHER_OPTIONS_CARD_BOT_ID}/cards/${messageId}`, { token: owner, body: { answered: "Yes", threadId: made.threadId } });
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  expect(answered.body.message.card).toMatchObject({ answered: "Yes", answeredBy: { kind: "session", person: expect.stringMatching(/^p_/) } });
}, hostTimeout(60_000));

// The customer's bots said his PC was not lent, called it "this Mac", and his switch read off with no reason. My Cloud now
// remembers each lent computer by name and platform across its own restarts, and its bots say which it is and since when.
it("My Cloud remembers a lent computer across its restart, says it is offline by name and platform, and that a stopped one is no longer lent", async () => {
  const device = ({ win32: "PC" } as Record<string, string>)[process.platform] ?? "computer";
  const folderPath = realpathSync(mkdtempSync(join(tmpdir(), "aibot-cloud-lent-again-")));
  writeFileSync(join(folderPath, "plan.md"), "from the computer");
  const env = { id: "my-cloud", name: "My Cloud", origin: base };
  connector?.close();
  connector = lend(env);
  await connector.saveCloud(env, { folders: [{ id: randomUUID(), name: "Plans", path: folderPath, write: false }], screen: false });
  await expect.poll(() => connector!.cloudState(env).connected, { timeout: 8000 }).toBe(true);
  // A new bot each time: the fixture engine holds every turn open, so a second message to one bot would only queue.
  let asked = 0;
  const ask = async () => {
    const bot = (await api("POST", "/api/bots", { token: owner, body: { name: `Lent checker ${++asked}`, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body.bot;
    return proxyFor(async () => {
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { token: owner, body: { text: "Read plan.md from my computer." } })).status).toBe(202);
    }, bot.id);
  };
  let call = await ask();
  const online = JSON.parse((await call("list_shared_computers")).content[0].text);
  expect(online.computers).toEqual([expect.objectContaining({ device })]);
  expect(online.say).toBeUndefined();
  const id = online.computers[0].id as string;

  // The app quits (no disconnect, as when a computer sleeps or loses its network), and My Cloud restarts.
  connector.close();
  connector = undefined;
  for (const proxy of proxies.splice(0)) proxy.kill();
  await waitForExit(child, { signal: "SIGTERM" });
  await boot();
  const known = (await api("GET", "/api/shared-computers", { token: owner })).body.known;
  expect(known).toEqual([expect.objectContaining({ id, platform: process.platform, online: false, lent: true, scopes: { folders: 1, terminal: false, screen: false, internet: false, chrome: false } })]);
  call = await ask();
  // The turn's own instructions name the computer the same way.
  expect(turn.systemPrompt).toContain(`If they ask for something on their ${device} (`);
  const away = JSON.parse((await call("list_shared_computers")).content[0].text);
  expect(away.computers).toEqual([]);
  expect(away.offline).toEqual([expect.objectContaining({ device, lent: true })]);
  expect(away.say).toMatch(new RegExp(`^Their ${device} .+ is shared with the Cloud but offline \\(last online \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC\\)`, "u"));
  expect(away.say, "on the person's own Cloud the bot asks with a card instead of explaining the fix").toContain("If the request needs it, call ask_for_computer");
  const refused = await call("shared_computer", { computer_id: id, action: "list_files", folder_id: randomUUID(), path: "." });
  expect(refused.isError).toBe(true);
  expect(JSON.stringify(refused)).toContain(`is offline: AI Bot on that ${device} is closed, or the ${device} is asleep or off.`);
  for (const text of [away.say, JSON.stringify(refused)]) if (device !== "PC") expect(text).not.toMatch(/\bMac\b/u);

  // Lent again from the same computer, then paused there: no longer lent, not merely offline.
  connector = lend(env);
  await connector.saveCloud(env, { folders: [], screen: true });
  await expect.poll(() => connector!.cloudState(env).connected, { timeout: 8000 }).toBe(true);
  connector.pause();
  await expect.poll(async () => (await api("GET", "/api/shared-computers", { token: owner })).body.known, { timeout: 5000 })
    .toEqual([expect.objectContaining({ online: false, lent: false, scopes: { folders: 0, terminal: false, screen: true, internet: false, chrome: false } })]);
  call = await ask();
  expect(JSON.parse((await call("list_shared_computers")).content[0].text).say).toMatch(new RegExp(`^Their ${device} .+ no longer shares itself with the Cloud: AI Bot on it is paused`, "u"));
  connector.close();
  connector = undefined;
  rmSync(join(home, "desktop-profile"), { recursive: true, force: true });
  rmSync(folderPath, { recursive: true, force: true });
}, hostTimeout(60_000));

// An update or a host reboot restarts My Cloud under a lending computer. That is not a sign-out: the desktop keeps its one
// sign-in a quarter hour for a session that really ended, and its switch says it is waiting rather than to open My Cloud.
it("a computer lending while My Cloud restarts waits for it, never asks to open My Cloud, and is lent again by itself", async () => {
  const folderPath = realpathSync(mkdtempSync(join(tmpdir(), "aibot-cloud-lent-restart-")));
  const env = { id: "my-cloud", name: "My Cloud", origin: base };
  const problems: string[] = [];
  let signIns = 0;
  connector?.close();
  connector = lend(env, {
    reconnect: async () => { signIns++; return false; },
    onChange: () => { const problem = connector?.cloudState(env).problem; if (problem && problems.at(-1) !== problem) problems.push(problem); },
  });
  await connector.saveCloud(env, { folders: [{ id: randomUUID(), name: "Plans", path: folderPath, write: false }], screen: false });
  await expect.poll(() => connector!.cloudState(env).connected, { timeout: 8000 }).toBe(true);
  const [lent] = (await api("GET", "/api/shared-computers", { token: owner })).body.computers;

  for (const proxy of proxies.splice(0)) proxy.kill();
  await waitForExit(child, { signal: "SIGTERM" });
  await boot();
  await expect.poll(async () => (await api("GET", "/api/shared-computers", { token: owner })).body.computers, { timeout: hostTimeout(15_000) })
    .toEqual([expect.objectContaining({ id: lent.id, online: true })]);
  expect(problems).toEqual(["waiting"]);
  expect(signIns).toBe(0);
  connector.revoke(env);
  rmSync(folderPath, { recursive: true, force: true });
}, hostTimeout(60_000));

it("paused, the PC still hears a bot that needs it: one card in the chat, the app's own prompt once, and Turn on on the card turns it on so the bot's call carries on", async () => {
  const env = { id: "my-cloud", name: "My Cloud", origin: base };
  connector?.close();
  const pcHome = realpathSync(mkdtempSync(join(tmpdir(), "aibot-asks-home-")));
  rmSync(join(home, "desktop-profile"), { recursive: true, force: true });
  const prompts: string[] = [];
  connector = createComputerSharing({
    file: join(home, "desktop-profile", "computer-sharing.json"), environments: () => [env], myCloud: () => env, ownClouds: () => [env], cuaConnection: async () => null, enabled: async () => false,
    cloud: () => ({ status: "connected", accountId: "acct_fixture", origin: base }), home: pcHome,
    screen: () => ({ ready: true, lent: true, reason: null, fix: null }),
    prompt: async (_env: unknown, ask: { id: string }) => { prompts.push(ask.id); return null; },
    fetch: (url: string, init: RequestInit) => fetch(url, { ...init, headers: { ...init.headers as Record<string, string>, authorization: `Bearer ${owner}`, host: HOST, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", origin: `https://${HOST}` } }),
    linkHeaders: () => ({ authorization: `Bearer ${owner}`, "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https" }),
  });
  const lending = connector;
  lending.start();
  const lentNow = async () => (await api("GET", "/api/shared-computers", { token: owner })).body;
  await expect.poll(async () => (await lentNow()).computers[0]?.scopes.screen, { timeout: 8000 }).toBe(true);
  lending.pause();
  await expect.poll(async () => (await lentNow()).computers.length, { timeout: 5000 }).toBe(0);

  const bot = (await api("POST", "/api/bots", { token: owner, body: { name: "Asker", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body.bot;
  const call = await proxyFor(async () => {
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { token: owner, body: { text: "Open the invoice in Excel on my computer." } })).status).toBe(202);
  }, bot.id);
  const asked = call("ask_for_computer", { need: "screen", why: "Open the invoice in Excel" });
  const card = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages`, { token: owner })).body.messages ?? [])
    .find((message: { card?: { computerAsk?: unknown } }) => message.card?.computerAsk)?.card;
  await expect.poll(async () => (await card())?.computerAsk?.reason, { timeout: 15_000 }).toBe("paused");
  expect(await card()).toMatchObject({ options: ["Turn on", "Not now"], requestType: "permission", tool: "turn_on_your_computer" });
  await expect.poll(() => prompts.length, { timeout: 8000 }).toBe(1);

  const { requestId } = await card();
  expect((await api("POST", `/api/threads/${bot.threadId}/respond`, { token: owner, body: { requestId, behavior: "allow" } })).status).toBe(200);
  const answer = await asked;
  expect(answer.content[0].text).toContain("lends what you need now: computer_id");
  expect(lending.paused()).toBe(false);
  expect(await card()).toMatchObject({ answered: "allow", answeredBy: expect.any(Object), computerAsk: { state: "on" } });
  expect(prompts, "the app's own prompt came up once").toHaveLength(1);
  rmSync(pcHome, { recursive: true, force: true });
}, hostTimeout(90_000));

it("a routine the bot changes in the owner's own chat keeps the lent computer on its next scheduled run, as does one its own run changes; one remade beside an old report is refused, and the app says why on every run until it is saved", async () => {
  const device = ({ win32: "PC" } as Record<string, string>)[process.platform] ?? "computer";
  const folderPath = realpathSync(mkdtempSync(join(tmpdir(), "aibot-cloud-lent-routines-")));
  writeFileSync(join(folderPath, "plan.md"), "from the computer");
  const env = { id: "my-cloud", name: "My Cloud", origin: base };
  connector?.close();
  rmSync(join(home, "desktop-profile"), { recursive: true, force: true });
  connector = lend(env);
  await connector.saveCloud(env, { folders: [{ id: randomUUID(), name: "Plans", path: folderPath, write: false }], screen: false });
  await expect.poll(() => connector!.cloudState(env).connected, { timeout: 8000 }).toBe(true);
  const [computer] = (await api("GET", "/api/shared-computers", { token: owner })).body.computers;
  const authors = () => JSON.parse(readFileSync(join(home, ".aibot", "lending-routines.json"), "utf8"));
  const lent = (listing: any) => JSON.parse(listing.content[0].text);
  const applied = (result: unknown) => { const text = JSON.stringify(result); expect(text).not.toContain("isError\":true"); return text; };
  const made = (result: unknown) => /trigger id ([\w-]+)/u.exec(applied(result))?.[1] ?? "";
  const bot = (await api("POST", "/api/bots", { token: owner, body: { name: "Morning reader", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body.bot;
  const chat = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`, { token: owner })).body.messages as any[];
  const ownerAsks = (text: string) => proxyFor(async () => {
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { token: owner, body: { text, threadId: bot.threadId } })).status).toBe(202);
  }, bot.id, bot.threadId);
  const stop = async () => expect((await api("POST", `/api/bots/${bot.id}/interrupt`, { token: owner, body: { threadId: bot.threadId } })).status).toBe(200);
  type Row = { id: string; routineId: string; status: string; threadId?: string; triggerSource?: string; error?: string; partial?: boolean; attention?: string };
  const runs = async () => (await api("GET", "/api/routines", { token: owner })).body.runs as Row[];
  const seen = new Set<string>();
  /** A run `start` begins (Run now by default; a schedule, after what `start` does): its tools, and its row once its turn
   * ends well. It waits for the run itself to start, however long the scheduler or a busy bot holds it, and only then for
   * that run's own turn. */
  const runOf = async (routineId: string, start = async () => { expect((await api("POST", `/api/routines/${routineId}/run`, { token: owner })).status).toBe(201); }) => {
    let started: Row | undefined;
    const call = await proxyFor(start, bot.id, async () => {
      await expect.poll(async () => {
        const mine = (await runs()).filter((run) => run.routineId === routineId && !seen.has(run.id));
        started = mine.find((run) => run.threadId && ["running", "waiting"].includes(run.status));
        return started ? "started" : JSON.stringify(mine.map(({ status, attention, error }) => ({ status, attention, error })));
      }, { timeout: hostTimeout(90_000), interval: 250 }).toBe("started");
      seen.add(started!.id);
      return started!.threadId!;
    });
    const dump = turnDump, runId = started!.id;
    return { call, runId, trigger: started!.triggerSource, ended: async () => {
      finish(dump);
      let row: Awaited<ReturnType<typeof runs>>[number] | undefined;
      await expect.poll(async () => (row = (await runs()).find((run) => run.id === runId))?.status, { timeout: hostTimeout(20_000) }).toMatch(/^(completed|failed)$/u);
      return row!;
    } };
  };
  /** What the run said in the chat it reports to. */
  const reported = async (runId: string) => {
    let line: any;
    await expect.poll(async () => (line = (await chat()).find((message) => message.automation?.runId === runId && !message.automation.copyOf)) !== undefined, { timeout: hostTimeout(15_000) }).toBe(true);
    return line as { text: string; automation: { failed?: boolean; partial?: boolean } };
  };
  const use = (call: Awaited<ReturnType<typeof proxyFor>>) => call("shared_computer", { computer_id: computer.id, folder_id: computer.scopes.folders[0].id, action: "read_file", path: "plan.md" });

  // The person asks in their own chat; the bot makes the routine, then rewrites it there and sets it to run in a moment.
  let call = await ownerAsks("Every morning, read plan.md from my computer.");
  const morning = made(await call("create_trigger", { when: "schedule", name: "Morning plan", instructions: "Read plan.md from my computer.", schedule: { type: "interval", every_minutes: 60 } }));
  expect(morning).not.toBe("");
  // Its next run starts on its schedule, with nobody pressing Run now, and has the computer. The turns already started are
  // taken before the run is set, so a fast schedule can't start it first.
  const scheduled = await runOf(morning, async () => {
    applied(await call("manage_trigger", { trigger_id: morning, action: "update", changes: { instructions: "Read plan.md from my computer, as I said it may today.", schedule: { type: "once", at: new Date(Date.now() + 8_000).toISOString() } } }));
    expect(authors().routines[morning]).toMatch(/^[a-f0-9]{64}$/u);
    await stop();
  });
  expect(scheduled.trigger).toBe("schedule");
  expect(lent(await scheduled.call("list_shared_computers")).computers).toHaveLength(1);
  expect((await scheduled.ended()).status).toBe("completed");
  await reported(scheduled.runId);

  // A run of the owner's routine that changes the routine itself keeps it theirs (cloud-personal.e2e.test.ts pins the fingerprint).
  call = await ownerAsks("Read plan.md from my computer every hour.");
  const hourly = made(await call("create_trigger", { when: "schedule", name: "Hourly plan", instructions: "Read plan.md from my computer.", schedule: { type: "interval", every_minutes: 60 } }));
  await stop();
  const first = authors().routines[hourly];
  const tuning = await runOf(hourly);
  applied(await tuning.call("manage_trigger", { trigger_id: hourly, action: "update", changes: { instructions: "Read plan.md and notes.md from my computer." } }));
  expect(authors().routines[hourly]).toMatch(/^[a-f0-9]{64}$/u);
  expect(authors().routines[hourly]).not.toBe(first);
  expect((await tuning.ended()).status).toBe("completed");
  const tuned = await runOf(hourly);
  expect(lent(await tuned.call("list_shared_computers")).computers).toHaveLength(1);
  expect((await tuned.ended()).status).toBe("completed");

  // Deleted, Morning plan's report in the chat is no longer the owner's routine's, so the chat can't be proven theirs alone
  // (cloud-routine-level.e2e.test.ts pins this): the routine the bot makes there again is not confirmed for the computer.
  call = await ownerAsks("Replace Morning plan with a new one.");
  applied(await call("delete_trigger", { trigger_id: morning }));
  const again = made(await call("create_trigger", { when: "schedule", name: "Morning plan again", instructions: "Read plan.md from my computer.", schedule: { type: "interval", every_minutes: 60 } }));
  expect(authors().routines[again]).toBeUndefined();
  await stop();
  const said = `"Morning plan again" can't use your ${device} because it isn't confirmed as yours: it was last changed or made outside your own chats. Open it and save it to make it yours again.`;

  // A run that only lists the computers ends as it would: its reply reaches the chat, with the app's sentence under it.
  const listed = await runOf(again);
  const listing = lent(await listed.call("list_shared_computers"));
  expect(listing.computers).toEqual([]);
  expect(listing.say).toBe(said);
  expect((await listed.ended()).status).toBe("completed");
  const listedLine = await reported(listed.runId);
  expect(listedLine.text).toBe(`fixture turn completed\n\n${said}`);
  expect(listedLine.automation.failed).toBeUndefined();

  // A run refused the computer it tried to use fails, whatever the bot said after: "didn't finish", on every run.
  for (const attempt of [1, 2]) {
    const used = await runOf(again);
    const refusedUse = await use(used.call);
    expect(refusedUse.isError).toBe(true);
    expect(refusedUse.content[0].text).toContain(said);
    const row = await used.ended();
    expect([row.status, row.error, row.partial], `run ${attempt}`).toEqual(["failed", said, undefined]);
    expect(await reported(used.runId), `run ${attempt}`).toMatchObject({ text: `This run didn't finish: ${said}`, automation: { failed: true } });
  }

  // Refused, then saved by the person while the run works: its next call gets the computer, and nothing is said.
  const saved = await runOf(again);
  expect((await use(saved.call)).isError).toBe(true);
  expect((await api("PATCH", `/api/routines/${again}`, { token: owner, body: { prompt: "Read plan.md from my computer." } })).status).toBe(200);
  expect(JSON.parse((await use(saved.call)).content[0].text).content).toBe("from the computer");
  expect((await saved.ended()).status).toBe("completed");
  expect((await reported(saved.runId)).text).toBe("fixture turn completed");
  connector.close();
  connector = undefined;
  rmSync(join(home, "desktop-profile"), { recursive: true, force: true });
  rmSync(folderPath, { recursive: true, force: true });
}, hostTimeout(180_000));
