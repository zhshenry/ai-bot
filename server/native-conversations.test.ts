import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNativeCliApps } from "./native-cli-apps.ts";
import type { AnyProviderDriver, InstanceConfigMap, SendTurnInput } from "./contracts.ts";
import { ClaudeDriver } from "./drivers/claude.ts";
import { CursorAgentDriver } from "./drivers/acp/cursor.ts";
import { GrokAgentDriver } from "./drivers/acp/grok.ts";
import { DeepSeekAgentDriver } from "./drivers/acp/deepseek.ts";
import { HermesAgentDriver } from "./drivers/acp/hermes.ts";
import { PiDriver } from "./drivers/pi.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const drivers: Record<string, AnyProviderDriver> = { claude: ClaudeDriver, cursor: CursorAgentDriver, grok: GrokAgentDriver, deepseek: DeepSeekAgentDriver, hermes: HermesAgentDriver, pi: PiDriver };
const cli = fileURLToPath(new URL("./testing/fake-native-conversations.ts", import.meta.url));
let root: string, parent: SendTurnInput;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "aibot-native-conversations-")); chmodSync(cli, 0o755);
  parent = { botId: crypto.randomUUID(), threadId: crypto.randomUUID(), text: "Manage a native project", approvalMode: "ask", system: "MANAGER_PERSONA_MUST_NOT_REPLACE_NATIVE", model: "pi-manager" };
});
afterEach(() => removeTempDir(root));
const signal = () => new AbortController().signal;

function fixture(application: string) {
  const home = join(root, application), project = join(home, "project"), file = join(home, "native.json"), log = join(home, "calls.jsonl");
  mkdirSync(project, { recursive: true });
  const folders: Record<string, string> = { claude: ".claude", cursor: ".cursor", grok: ".grok", deepseek: ".dsh", hermes: ".hermes", pi: ".pi/agent" };
  const nativeHome = join(home, folders[application]); mkdirSync(nativeHome, { recursive: true });
  const model = application === "pi" || application === "deepseek" ? "fixture/native-model" : "native-model";
  const id = "chosen-native-chat";
  let threadId = id, transcript: string | undefined;
  if (application === "claude") {
    const directory = join(nativeHome, "projects", "encoded-project"); mkdirSync(directory, { recursive: true }); transcript = join(directory, `${id}.jsonl`);
    writeFileSync(transcript, [
      { type: "user", sessionId: id, cwd: project, uuid: "original-user", message: { content: "original blue orchid" } },
      { type: "assistant", sessionId: id, cwd: project, uuid: "original-assistant", message: { model, content: "original answer" } },
    ].map(row => JSON.stringify(row)).join("\n") + "\n");
  }
  if (application === "pi") {
    const directory = join(nativeHome, "sessions", "encoded-project"); mkdirSync(directory, { recursive: true }); threadId = join(directory, `${id}.jsonl`);
    writeFileSync(threadId, [
      { type: "session", id, cwd: project }, { type: "model_change", id: "m1", parentId: null, provider: "fixture", modelId: "native-model" },
      { type: "message", id: "u1", parentId: "m1", message: { role: "user", content: "original blue orchid" } },
    ].map(row => JSON.stringify(row)).join("\n") + "\n");
    writeFileSync(join(nativeHome, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "changed-default" }));
  } else writeFileSync(join(nativeHome, application === "cursor" ? "cli-config.json" : application === "claude" ? "settings.json" : application === "grok" ? "config.toml" : "config.yaml"),
    application === "claude" || application === "cursor" ? JSON.stringify({ model: "changed-default" }) : application === "grok" ? 'model = "changed-default"\n' : 'model: changed-default\n');
  writeFileSync(file, JSON.stringify({ id, cwd: project, model, defaultModel: "changed-default", transcript, instructions: "original native persona", turns: [] }));
  const driver = drivers[application], environment = { HOME: home, USERPROFILE: home, FAKE_NATIVE_KIND: application, FAKE_NATIVE_STORE: file, FAKE_NATIVE_LOG: log };
  const executable = join(home, "native-fixture.ts"); copyFileSync(cli, executable); chmodSync(executable, 0o755);
  const configs: InstanceConfigMap = { [application]: { driver: driver.driverKind, cliConnected: true, config: { cli: executable }, environment } };
  const apps = createNativeCliApps(() => configs, kind => Object.values(drivers).find(driver => driver.driverKind === kind));
  return { apps, configs, file, log, threadId, model, project, nativeHome, application,
    calls: () => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line)) };
}

describe("native conversation management", () => {
  it("creates Pi history in its original profile, then lists, reads, binds and continues the returned file", async () => {
    const f = fixture("pi"), settings = join(f.nativeHome, "settings.json"), before = readFileSync(settings, "utf8");
    const created = await f.apps.run("pi", "First native task", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { create: true, projectPath: f.project });
    expect(created.ok, created.text).toBe(true);
    const id = JSON.parse(created.text).createdConversation.id;
    const list = JSON.parse((await f.apps.conversations!({ application: "pi", action: "list" }, parent, signal())).text);
    expect(list.threads.some((thread: any) => thread.id === id)).toBe(true);
    expect(readFileSync(settings, "utf8")).toBe(before);
    const read = async () => JSON.parse((await f.apps.conversations!({ application: "pi", action: "read", threadId: id }, parent, signal())).text);
    expect(JSON.stringify(await read())).toContain("First native task");
    await f.apps.conversations!({ application: "pi", action: "bind", threadId: id }, parent, signal());
    writeFileSync(settings, JSON.stringify({ defaultProvider: "fixture", defaultModel: "different-default" }));
    const continued = await f.apps.run("pi", "Second native task", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: id });
    expect(continued.ok, continued.text).toBe(true);
    expect(JSON.stringify(await read())).toContain("Second native task");
    const turns = JSON.parse(readFileSync(f.file, "utf8")).turns;
    expect(turns.map((turn: any) => turn.model)).toEqual(["fixture/changed-default", "fixture/changed-default"]);
    expect(turns.every((turn: any) => turn.piHome === undefined || turn.piHome === f.nativeHome)).toBe(true);
  });

  it("does not send the first Pi prompt when the returned new session belongs to another directory", async () => {
    const f = fixture("pi"), stored = JSON.parse(readFileSync(f.file, "utf8")); stored.unexpectedPiSession = true; writeFileSync(f.file, JSON.stringify(stored));
    const result = await f.apps.run("pi", "Must not run", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { create: true, projectPath: f.project });
    expect(result.ok).toBe(false);
    expect(result.text).toContain("No prompt was sent");
    expect(JSON.parse(readFileSync(f.file, "utf8")).turns).toEqual([]);
  });

  it.each(Object.keys(drivers))("binds and continues the exact %s conversation with its original model and project", async application => {
    const f = fixture(application), inspect = (action: "list" | "read" | "bind" | "bindings" | "unbind") => f.apps.conversations!({ application, action, threadId: f.threadId }, parent, signal());
    const listed = JSON.parse((await inspect("list")).text);
    expect(listed.threads[0].id).toBe(f.threadId);
    if (application !== "deepseek") expect((await inspect("read")).text).toContain("original blue orchid");
    else { await expect(inspect("read")).rejects.toThrow("does not replay"); expect(f.calls().some(call => call.method === "session/resume")).toBe(false); }
    await inspect("bind");
    const answer = await f.apps.run(application, "continue original task", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: f.threadId });
    expect(answer, answer.text).toMatchObject({ ok: true }); expect(answer.text).toContain("original blue orchid");
    const native = JSON.parse(readFileSync(f.file, "utf8"));
    expect(native.instructions).toBe("original native persona");
    expect(native.turns).toHaveLength(1);
    expect(native.turns[0]).toMatchObject({ text: "continue original task", model: f.model, cwd: f.project });
    expect(JSON.stringify(native.turns)).not.toContain("MANAGER_PERSONA");
    expect(native.turns[0].args).not.toContain("--append-system-prompt-file");
    if (application === "pi") expect(native.turns[0].piHome || f.nativeHome).toBe(f.nativeHome);
    expect(f.calls().some(call => call.method === "session/new")).toBe(false);
    await inspect("unbind"); expect(JSON.parse((await inspect("bindings")).text).threads).toEqual([]);
  }, 35_000);

  it("refuses unbound, cross-Bot, disconnected and changed-source continuations", async () => {
    const f = fixture("claude"), run = (who = parent) => f.apps.run("claude", "do not misroute", who, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: f.threadId });
    await expect(run()).rejects.toThrow("Bind this exact");
    await f.apps.conversations!({ application: "claude", action: "bind", threadId: f.threadId }, parent, signal());
    await expect(run({ ...parent, botId: crypto.randomUUID() })).rejects.toThrow("Bind this exact");
    f.configs.claude.cliConnected = false; await expect(run()).rejects.toThrow("not connected");
    f.configs.claude.cliConnected = true; f.configs.claude.environment!.CLAUDE_CONFIG_DIR = join(root, "different-source");
    await expect(run()).rejects.toThrow("Bind this exact");
    expect(JSON.parse(readFileSync(f.file, "utf8")).turns).toEqual([]);
  });

  it("does not silently follow a Claude session to another project", async () => {
    const f = fixture("claude"), bind = () => f.apps.conversations!({ application: "claude", action: "bind", threadId: f.threadId }, parent, signal());
    await bind();
    const { transcript } = JSON.parse(readFileSync(f.file, "utf8"));
    writeFileSync(transcript, readFileSync(transcript, "utf8").replaceAll(JSON.stringify(f.project), JSON.stringify(f.nativeHome)));
    await expect(bind()).rejects.toThrow(/project changed/i);
    await expect(f.apps.run("claude", "stay here", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: f.threadId })).rejects.toThrow(/project changed/i);
    expect(JSON.parse(readFileSync(f.file, "utf8")).turns).toEqual([]);
  });

  it("pages native ACP lists without losing entries and reports engine capabilities", async () => {
    const f = fixture("cursor"), stored = JSON.parse(readFileSync(f.file, "utf8"));
    stored.extraSessions = ["second", "third"].map(sessionId => ({ sessionId, cwd: f.project, modelId: "native-model" })); writeFileSync(f.file, JSON.stringify(stored));
    const page = async (cursor?: string) => JSON.parse((await f.apps.conversations!({ application: "cursor", action: "list", limit: 1, cursor }, parent, signal())).text);
    const first = await page(), second = await page(first.nextCursor), third = await page(second.nextCursor);
    expect(first.capabilities).toEqual({ read: true, resume: true });
    expect([first, second, third].map(value => value.threads[0].id)).toEqual([f.threadId, "second", "third"]);
    expect(third.nextCursor).toBeNull(); expect(f.calls().some(call => call.method === "session/load" || call.method === "session/prompt")).toBe(false);
  });

  it("stops a mismatched native conversation and discards its subsequent successful result", async () => {
    const f = fixture("claude"); await f.apps.conversations!({ application: "claude", action: "bind", threadId: f.threadId }, parent, signal());
    const native = JSON.parse(readFileSync(f.file, "utf8")); native.mismatchedSession = true; writeFileSync(f.file, JSON.stringify(native));
    const result = await f.apps.run("claude", "continue only the bound chat", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: f.threadId });
    expect(result.ok).toBe(false); expect(result.text).toContain("different native conversation");
    expect(result.text).not.toContain("original blue orchid:");
  }, 35_000);

  it("does not load a busy session or guess a DSH model from its current default", async () => {
    const f = fixture("deepseek"), stored = JSON.parse(readFileSync(f.file, "utf8")); stored.modelInList = false; writeFileSync(f.file, JSON.stringify(stored));
    const bind = () => f.apps.conversations!({ application: "deepseek", action: "bind", threadId: f.threadId }, parent, signal());
    await expect(bind()).rejects.toThrow("original model");
    stored.modelInList = true; stored.status = { type: "running" }; writeFileSync(f.file, JSON.stringify(stored));
    await expect(bind()).rejects.toThrow("busy");
    expect(f.calls().some(call => call.method === "session/resume" || call.method === "session/new")).toBe(false);
  });

  it.each(Object.keys(drivers))("does not rebuild or replay a refused %s conversation in the execution driver", async application => {
    const f = fixture(application); await f.apps.conversations!({ application, action: "bind", threadId: f.threadId }, parent, signal());
    const native = JSON.parse(readFileSync(f.file, "utf8")); native.refuseResumeWhenSending = true; writeFileSync(f.file, JSON.stringify(native));
    const result = await f.apps.run(application, "never resend this task", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: f.threadId });
    expect(result.ok, result.text).toBe(false);
    expect(JSON.parse(readFileSync(f.file, "utf8")).turns).toEqual([]);
    const calls = f.calls(); expect(calls.some(call => call.method === "session/new" || call.method === "new_session")).toBe(false);
    if (application === "claude") {
      const launches = calls.filter(call => call.argv);
      expect(launches).toHaveLength(1);
      const argv: string[] = launches[0].argv;
      const resumed = argv.flatMap((arg, i) => arg === "--resume" ? [argv[i + 1]] : arg.startsWith("--resume=") ? [arg.slice("--resume=".length)] : []);
      expect(resumed).toEqual([f.threadId]);
      expect(calls.filter(call => call.method === "user")).toHaveLength(1);
    }
  }, 35_000);
});
