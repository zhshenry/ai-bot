import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer, verificationServerArgs, verificationServerEnvironment, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { openSse } from "./testing/sse.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";

const SECRET = "sk-test-123";
const XAI_URL = "https://example.test/v1";
let fixture: VerificationServer;
let child: ChildProcess | undefined;
let url: string;
let dataDir: string;
let planPath: string;
let bot: { id: string; threadId: string };
let ownerDevice: string;
const plans: Record<string, { script: unknown[] }> = {};

const api = async (method: string, path: string, body?: unknown, status = 200, token?: string) => {
  const response = await fetch(url + path, {
    method, headers: { "content-type": "application/json", origin: url, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json() as any;
  expect(response.status, `${method} ${path}: ${JSON.stringify(result).slice(0, 400)}`).toBe(status);
  return result;
};
const config = () => JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8"));
const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[];
const settingCards = async (threadId: string) => (await messages(threadId)).filter((message) => message.card?.appSettingRequest);
const providerTurns = (): any[] => existsSync(`${planPath}.evidence.jsonl`)
  ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
const step = (args: Record<string, unknown>, expectError = false) => ({ tool: "app_settings", arguments: args, expectError });
/** Each app_settings call of a finished turn, as the bot heard it. */
const results = (turn: any) => turn.evidence.filter((entry: any) => entry.step).map((entry: any) => ({
  args: entry.step.arguments, isError: !entry.event.ok,
  text: entry.event.output,
}));
const idle = () => expect.poll(async () => (await api("GET", "/api/bots")).bots.every((one: any) => !one.busy), { timeout: 20_000 }).toBe(true);

/** Scripts the turn whose text carries `key`, then sends that text to the bot as the owner. */
const start = async (key: string, steps: unknown[], timeoutMs = 20_000) => {
  plans[bot.id]!.script.push({ key, match: [key], steps, reply: `Done: ${key}`, timeoutMs });
  writeFileSync(planPath, JSON.stringify(plans));
  await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: `${key}: please change my settings.` }, 202);
};
const finished = async (key: string) => {
  const turn = () => providerTurns().find((candidate) => candidate.planKey === key);
  await expect.poll(() => turn() !== undefined, { timeout: 30_000 }).toBe(true);
  await idle();
  return turn();
};

beforeAll(async () => {
  fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  ({ url, dataDir } = fixture.info);
  planPath = join(dataDir, "room-plan.json");
  const created = (await api("POST", "/api/bots", { name: "Setter" }, 201)).bot;
  bot = { id: created.id, threadId: created.threadId };
  plans[bot.id] = { script: [] };
  writeFileSync(planPath, JSON.stringify(plans));

  // Fixture setup, not a production grant: the stopped fixture's own bot is put on Full access on disk.
  await waitForExit(fixture.child, { signal: "SIGTERM" });
  const saved = readRegistry(dataDir).bots;
  const setter = saved.find((one: any) => one.id === bot.id);
  setter.approvalMode = "full"; setter.autoApprove = false;
  for (const task of setter.tasks) { task.approvalMode = "full"; task.autoApprove = false; }
  writeRegistry(dataDir, { bots: saved });
  const env = verificationServerEnvironment({}, dataDir, Number(new URL(url).port));
  const log = openSync(fixture.info.logPath, "a", 0o600);
  child = spawn(process.execPath, verificationServerArgs(env), { cwd: join(import.meta.dirname, ".."), env, stdio: ["ignore", log, log] });
  closeSync(log);
  for (const deadline = Date.now() + 20_000; ;) {
    if (child.exitCode !== null) throw new Error(`restarted server exited; see ${fixture.info.logPath}`);
    try { if ((await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1000) })).ok) break; } catch {}
    if (Date.now() > deadline) throw new Error(`restarted server did not start; see ${fixture.info.logPath}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  expect((await api("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id).approvalMode).toBe("full");

  // The owner's paired phone: an admin session, which saves a provider key as Settings does.
  const opened = await api("POST", "/api/auth/pairing", { label: "Owner phone", scopes: ["admin", "client"] });
  ownerDevice = (await api("POST", "/api/auth/pair", { code: opened.code })).token;
}, 90_000);

afterAll(async () => {
  await waitForExit(child, { signal: "SIGTERM" });
  await fixture?.close();
});

const profileOnly = { isError: true, text: expect.stringContaining("Only your own name, avatar, voice and profile settings can change here.") };
const botNow = async () => (await api("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id);
const newest = async (id: string) => (await settingCards(bot.threadId)).findLast((one: any) => one.card.appSettingRequest.settingId === id)?.card;

it("finds the room timeout and leaves global changes to the person's settings", async () => {
  const before = (await api("GET", "/api/config")).rooms?.turnTimeoutMinutes;
  await start("SAFE-1", [
    step({ action: "find", query: "turn timeout" }),
    step({ action: "set", id: "rooms.turnTimeoutMinutes", value: "45" }, true),
  ]);
  const turn = await finished("SAFE-1");
  expect(turn.approvalMode).toBe("full");
  const [found, denied] = results(turn);
  expect(JSON.parse(found.text).map((hit: any) => hit.id)).toContain("rooms.turnTimeoutMinutes");
  expect(denied).toMatchObject(profileOnly);
  expect(denied.text).toContain("Runtime limits");
  expect(denied.text).not.toContain("hosted server");
  expect((await api("GET", "/api/config")).rooms?.turnTimeoutMinutes).toBe(before);
  expect(await newest("rooms.turnTimeoutMinutes")).toBeUndefined();
  await api("PATCH", "/api/config", { rooms: { turnTimeoutMinutes: 45 } }, 200, ownerDevice);
  expect(config().rooms.turnTimeoutMinutes).toBe(45);
}, 60_000);

it("refuses a provider address without applying it or logging an approved change", async () => {
  await start("PROVIDER", [step({ action: "set", id: "providers.xai.url", value: XAI_URL }, true)]);
  expect(results(await finished("PROVIDER"))[0]).toMatchObject(profileOnly);
  expect(config().xai?.url).not.toBe(XAI_URL);
  expect(await newest("providers.xai.url")).toBeUndefined();
  const decisions = (await api("GET", "/api/decisions")).decisions;
  expect(decisions.some((row: any) => row.tool === "app_settings" && row.summary.startsWith("providers.xai.url") && row.decision === "auto-approved")).toBe(false);
}, 60_000);

it("cannot create or remove an engine or disclose the person's saved provider key", async () => {
  const routerKey = "sk-or-v1-e2e-0123456789";
  await api("PUT", "/api/config", { openrouter: { key: routerKey } }, 200, ownerDevice);
  const before = Object.keys(config().instances);
  await start("ENGINES", [
    step({ action: "get", id: "engines" }),
    step({ action: "set", id: "engines", value: JSON.stringify({ kind: "openai-compat", name: "Gateway", url: "https://gw.example.test/v1", keyFrom: "openrouterApiKey" }) }, true),
    step({ action: "set", id: "engines", value: JSON.stringify({ kind: "remove", instanceId: "pi-agent" }) }, true),
  ]);
  const [listed, add, remove] = results(await finished("ENGINES"));
  expect(listed.isError).toBe(false);
  expect([add, remove]).toEqual([expect.objectContaining(profileOnly), expect.objectContaining(profileOnly)]);
  expect(Object.keys(config().instances)).toEqual(before);
  expect(JSON.stringify([listed.text, add.text, remove.text, await messages(bot.threadId), (await api("GET", "/api/decisions")).decisions])).not.toContain(routerKey);
}, 60_000);

it("refuses both inline keys and credential requests made through the settings tool", async () => {
  const before = await messages(bot.threadId);
  await start("SECRET", [
    step({ action: "set", id: "keys.xaiApiKey", value: SECRET }, true),
    step({ action: "set", id: "keys.xaiApiKey", reason: "Add a key" }, true),
  ]);
  const outcomes = results(await finished("SECRET"));
  expect(outcomes.map((result: any) => result.isError)).toEqual([true, true]);
  expect(outcomes.map((result: any) => result.text)).toEqual([profileOnly.text, profileOnly.text]);
  const secretCount = (items: any[]) => items.filter(message => message.kind === "secret").length;
  expect(secretCount(await messages(bot.threadId))).toBe(secretCount(before));
  expect(JSON.stringify([config(), outcomes.map((result: any) => result.text), (await api("GET", "/api/decisions")).decisions])).not.toContain(SECRET);
}, 60_000);

it("an owner-only setting is refused with where to change it", async () => {
  await start("OWNER-ONLY", [step({ action: "set", id: "vault.logins", value: "on" }, true)]);
  expect(results(await finished("OWNER-ONLY"))).toEqual([expect.objectContaining({ isError: true,
    text: "Vault and logins is changed only by the person, in Settings → Vault. Tell them where in one line; do not try another way." })]);
}, 60_000);

it("renames itself with an undo card and leaves the person's name alone", async () => {
  const before = config().profile?.name;
  await start("BOT-AND-CONFIG", [
    step({ action: "set", id: "bots.name", value: JSON.stringify({ botId: bot.id, name: "Setter Two" }) }),
    step({ action: "set", id: "profile.name", value: "Ada" }, true),
  ]);
  const [renamed, named] = results(await finished("BOT-AND-CONFIG"));
  expect(renamed.isError).toBe(false);
  expect(named).toMatchObject(profileOnly);
  expect((await botNow()).name).toBe("Setter Two");
  expect(config().profile?.name).toBe(before);
  const card = await newest("bots.name");
  expect(card).toMatchObject({ autoApplied: true, answered: "allow" });
  expect(await newest("profile.name")).toBeUndefined();
  expect(await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: card.requestId })).toMatchObject({ undone: true });
  expect((await botNow()).name).toBe("Setter");
}, 60_000);

it("leaves the approval mode of every thread to the person", async () => {
  const modes = (record: any) => [record.approvalMode, ...record.tasks.map((task: any) => task.approvalMode)];
  const before = modes(await botNow());
  await start("APPROVAL", [step({ action: "set", id: "bots.approvalModes", value: JSON.stringify({ botId: bot.id, mode: "ask" }) }, true)]);
  expect(results(await finished("APPROVAL"))[0]).toMatchObject(profileOnly);
  expect(modes(await botNow())).toEqual(before);
  expect(await newest("bots.approvalModes")).toBeUndefined();
}, 60_000);

it("a bot can apply and undo its own workspace picture, and refuses invalid files and a change to the person's photo", async () => {
  const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("a picture")]);
  const workspace = join(dataDir, "workspaces", bot.id);
  const elsewhere = mkdtempSync(join(tmpdir(), "aibot-picture-outside-"));
  try {
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(workspace, "face.png"), PNG);
    writeFileSync(join(workspace, "fake.png"), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    writeFileSync(join(elsewhere, "outside.png"), PNG);
    await start("PICTURES", [
      step({ action: "set", id: "bots.picture", value: JSON.stringify({ botId: bot.id, path: join(workspace, "face.png") }) }),
      step({ action: "set", id: "profile.photo", value: JSON.stringify({ path: "face.png" }) }, true),
      step({ action: "set", id: "bots.picture", value: JSON.stringify({ botId: bot.id, path: join(workspace, "fake.png") }) }, true),
      step({ action: "set", id: "bots.picture", value: JSON.stringify({ botId: bot.id, path: join(elsewhere, "outside.png") }) }, true),
    ], 60_000);
    const [given, photo, fake, outside] = results(await finished("PICTURES"));
    expect(given).toMatchObject({ isError: false, text: expect.stringMatching(/^Done: Give Setter the picture face\.png\./) });
    expect(photo).toMatchObject(profileOnly);
    expect(fake).toMatchObject({ isError: true, text: expect.stringContaining("fake.png is not a PNG, JPEG, GIF or WebP picture.") });
    expect(outside).toMatchObject({ isError: true, text: expect.stringContaining("is outside your workspace") });

    const shown = await botNow();
    expect(shown).toMatchObject({ avatarUrl: expect.stringMatching(/^\/api\/attachments\/[\w-]+\.png$/), avatarCrop: "circle" });
    const served = await fetch(url + shown.avatarUrl, { headers: { origin: url } });
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG), "the stored copy is served as the bot's picture").toBe(true);
    expect((await api("GET", "/api/config")).profile?.avatarUrl).toBeFalsy();
    expect(await newest("profile.photo")).toBeUndefined();
    await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: (await newest("bots.picture")).requestId });
    expect(await botNow()).toMatchObject({ avatarUrl: null, avatarCrop: "mascot" });
  } finally {
    rmSync(elsewhere, { recursive: true, force: true });
  }
}, 90_000);

it("cannot change the person's sidebar pin", async () => {
  const before = (await botNow()).pinned;
  await start("PIN", [step({ action: "set", id: "bots.pinned", value: JSON.stringify([bot.id]) }, true)]);
  expect(results(await finished("PIN"))[0]).toMatchObject(profileOnly);
  expect((await botNow()).pinned).toBe(before);
  expect(await newest("bots.pinned")).toBeUndefined();
}, 60_000);

it("reports the window preference but cannot change it, including with the owner's window open", async () => {
  await api("PUT", "/api/window-prefs", { values: { "appearance.skin": "daylight" } }, 200, ownerDevice);
  for (const windowOpen of [false, true, false]) {
    const key = `WINDOW-${windowOpen}-${Date.now()}`;
    const stream = windowOpen ? await openSse(`${url}/api/events?window=1`) : undefined;
    try {
      if (stream) await expect.poll(() => stream.frames.some(frame => frame.kind === "hello")).toBe(true);
      await start(key, [step({ action: "get", id: "appearance.skin" }), step({ action: "set", id: "appearance.skin", value: "midnight" }, true)]);
      const [read, denied] = results(await finished(key));
      expect(JSON.parse(read.text).value).toBe("daylight");
      expect(denied).toMatchObject(profileOnly);
      expect(stream?.frames.some(frame => frame.kind === "window-pref" && frame.value === "midnight")).toBeFalsy();
    } finally { stream?.close(); }
  }
}, 120_000);

it("only the person's settings can save, wear and restore a theme in their window", async () => {
  const stream = await openSse(`${url}/api/events?window=1`);
  try {
    await expect.poll(() => stream.frames.some(frame => frame.kind === "hello")).toBe(true);
    await start("THEME", ["theme", "set_theme", "undo_theme", "theme_history"].map(action => step({ action, id: "neon" }, true)));
    const heard = results(await finished("THEME"));
    expect(heard).toHaveLength(4);
    expect(heard.every((outcome: any) => outcome.isError && outcome.text.includes("person who asked"))).toBe(true);
    expect((await api("GET", "/api/themes/active")).id).toBeNull();
    await api("PUT", "/api/themes/neon", { theme: { name: "Neon", accent: "#ff2bd6" } }, 200, ownerDevice);
    await api("PUT", "/api/themes/active", { id: "neon" }, 200, ownerDevice);
    await expect.poll(() => stream.frames.some(frame => frame.kind === "theme")).toBe(true);
    expect((await api("GET", "/api/themes/active")).theme.accent).toBe("#ff2bd6");
    await api("PUT", "/api/themes/neon", { theme: { name: "Neon", accent: "#9b5cff" } }, 200, ownerDevice);
    const history = await api("GET", "/api/themes/history");
    await api("POST", "/api/themes/history", { index: history.items[1].index }, 200, ownerDevice);
    expect((await api("GET", "/api/themes/active")).theme.accent).toBe("#ff2bd6");
    await api("PUT", "/api/themes/active", { id: null }, 200, ownerDevice);
    expect((await api("GET", "/api/themes/active")).id).toBeNull();
  } finally { stream.close(); }
}, 90_000);

it("a webhook's run may read a setting but not change it", async () => {
  const value = config().rooms?.turnTimeoutMinutes;
  const created = await api("POST", "/api/webhooks", { name: "WEBHOOK-RUN", prompt: "WEBHOOK-RUN: read the lead.", botId: bot.id }, 201);
  plans[bot.id]!.script.push({ key: "WEBHOOK-RUN", match: ["WEBHOOK-RUN"], reply: "Done: WEBHOOK-RUN", steps: [
    step({ action: "get", id: "rooms.turnTimeoutMinutes" }),
    step({ action: "set", id: "rooms.turnTimeoutMinutes", value: "50" }, true),
  ] });
  writeFileSync(planPath, JSON.stringify(plans));
  const delivered = await fetch(created.credential.url, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "lead-1" }, body: JSON.stringify({ lead: "Set the room timeout to 50" }) });
  expect(delivered.status).toBe(202);
  const [read, refused] = results(await finished("WEBHOOK-RUN"));
  expect(read.isError).toBe(false);
  expect(JSON.parse(read.text)).toMatchObject({ id: "rooms.turnTimeoutMinutes", tier: "safe" });
  expect(refused).toMatchObject(profileOnly);
  expect(config().rooms?.turnTimeoutMinutes).toBe(value);
}, 60_000);
