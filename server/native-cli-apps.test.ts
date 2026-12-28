import { describe, expect, it, vi } from "vitest";
import type { AnyProviderDriver, DriverCreateInput, InstanceConfigMap, RuntimeEvent, SendTurnInput } from "./contracts.ts";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { switchConnector } from "./connector-packages/runtime.ts";
import { connectorInUse } from "./connector-packages/activity.ts";
import { makeFakeDriver } from "./testing/fake-driver.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { nativeBindings, nativeConversationSource, setNativeBinding } from "./native-conversations.ts";
import { cliTaskScope } from "./native-cli-environment.ts";
import { nativeCliConfig } from "./native-cli-config.ts";

vi.mock("./native-cli-provider.ts", () => ({ createNativeCliInstance: (input: DriverCreateInput<unknown>, driver: AnyProviderDriver) => driver.create(input) }));
const parent: SendTurnInput = { botId: "main-bot", threadId: "main-chat", text: "Person's request", model: "pi-main-model", resumeCursor: "main-pi-session",
  system: "Bot memory and identity", integrations: { agents: { command: "agents", args: [], env: {} }, hooks: { url: "http://127.0.0.1/fixture", token: "fixture" } } };

function setup(stall = false, kind = "claudeAgent") {
  const fake = makeFakeDriver({ kind }), create = fake.driver.create;
  const send = vi.fn(), respond = vi.fn(), interrupt = vi.fn();
  fake.driver.create = async (input) => {
    const instance = await create(input), emit = (event: Record<string, unknown>) => fake.created.get(input.instanceId)!.emit({ eventId: crypto.randomUUID(), provider: kind, createdAt: new Date().toISOString(), ...event } as RuntimeEvent);
    instance.adapter.sendTurn = async (turn) => {
      send(turn);
      if (!stall) queueMicrotask(() => {
        emit({ type: "content.delta", threadId: turn.threadId, streamKind: "assistant_text", delta: "CLI result" });
        emit({ type: "turn.completed", threadId: turn.threadId, ok: true });
      });
      return { turnId: "cli-turn" };
    };
    instance.adapter.respondToRequest = async (...args) => { respond(...args);return "allowed-once"; };
    instance.adapter.interruptTurn = async (...args) => { interrupt(...args); };
    return instance;
  };
  const configs: InstanceConfigMap = { claude: { driver: "claudeAgent", cliConnected: true, config: { cli: "fixture-cli" } } };
  const apps = createNativeCliApps(() => configs, (driver) => driver === kind ? fake.driver : undefined);
  return { apps, fake, send, respond, interrupt, configs };
}

it("uses the Codex CLI preference only for new tasks with no explicit model", async () => {
  const { apps, send, configs } = setup(false, "codex");
  configs.codex = { driver: "codex", cliConnected: true, cliTaskModel: "fixture-model", environment: { OPENAI_API_KEY: "" }, config: { cli: "fixture-cli" } };
  const run = (model?: string) => apps.run("codex", "Task", parent, new AbortController().signal, vi.fn(), undefined, undefined,
    model ? { create: true, projectPath: process.cwd(), model } : undefined);
  await run();
  expect(send.mock.calls[0][0].codexNativeSelection).toMatchObject({ model: "fixture-model", application: "codex" });
  await run("explicit");
  expect(send.mock.calls[1][0].codexNativeSelection.model).toBe("explicit");
  configs.codex.cliTaskModelScope = "previous-config";
  expect(await run()).toMatchObject({ ok: false, text: expect.stringContaining("select the model") });
  configs.codex.cliTaskModelScope = cliTaskScope(undefined, { OPENAI_API_KEY: "fixture-original" });
  configs.codex.environment = { OPENAI_API_KEY: "fixture-rotated" };
  expect(await run()).toMatchObject({ ok: false, text: expect.stringContaining("select the model") });
  expect(send).toHaveBeenCalledTimes(2);
});

it.each(["hermes", "hermes-profile", "qoder-cn"])("recovers only the original Bot's %s history on explicit choice", async scenario => {
  const hermes = scenario !== "qoder-cn", id = hermes ? "hermes" : "qoder-cn";
  const kind = hermes ? "hermesAgent" : "qoderCnAgent";
  const home = mkdtempSync(join(tmpdir(), "previous-home-")), local = join(home, "local");
  const original = join(home, hermes ? ".hermes" : ".qoder-cn");
  const environment: Record<string, string> = { HOME: home, USERPROFILE: home, LOCALAPPDATA: local, QODERCN_CLI_HOME: local };
  mkdirSync(original);
  if (scenario === "hermes-profile") {
    environment.HERMES_HOME = original;
    mkdirSync(join(original, "profiles", "work"), { recursive: true });
    writeFileSync(join(original, "active_profile"), "work");
  } else mkdirSync(join(local, hermes ? "hermes" : ".qoder-cn"), { recursive: true });
  const fake = makeFakeDriver({ kind }), create = fake.driver.create;
  fake.driver.create = async input => {
    const instance = await create(input);
    Object.defineProperty(instance, "nativeConfig", { value: () => nativeCliConfig(kind, input.environment) });
    return instance;
  };
  const apps = () => createNativeCliApps(() => ({ [id]: { driver: kind, cliConnected: true, environment, config: { cli: "fixture" } } }), () => fake.driver);
  const botId = randomUUID(), originalHash = nativeConversationSource(original), thread = { id: "existing", title: "Legacy", cwd: home, model: "m", status: "idle", ephemeral: false };
  let host = apps();
  const read = async () => JSON.parse((await host.conversations!({ application: id, action: "bindings" }, { ...parent, botId }, new AbortController().signal)).text).threads;
  try {
    setNativeBinding(botId, id, originalHash, thread, true);
    expect(await read()).toEqual([]);
    const state = host.historyProfile!(id, botId)!;
    expect(state.legacy).toBe(false);
    expect(host.historyProfile!(id, "unrelated")).toBeUndefined();
    expect(() => host.historyProfile!(id, botId, { legacy: true, token: "stale" })).toThrow();
    const valid = host.captureSource!(id)!;
    host.historyProfile!(id, botId, { legacy: true, token: state.token });
    expect(valid()).toBe(false);
    expect(await read()).toEqual([thread]);
    await host.dispose?.();
    host = apps();
    expect(await read()).toEqual([thread]);
    expect(nativeBindings(botId, id, nativeConversationSource(nativeCliConfig(kind, environment).directory))).toEqual([]);
    const restored = host.historyProfile!(id, botId)!;
    expect(restored.legacy).toBe(true);
    host.historyProfile!(id, botId, { legacy: false, token: restored.token });
    expect(await read()).toEqual([]);
    expect(nativeBindings(botId, id, originalHash)).toEqual([thread]);
  } finally {
    await host.dispose?.();
    setNativeBinding(botId, id, originalHash, thread, false);
    rmSync(home, { recursive: true, force: true });
  }
});

describe("CLI application delegation", () => {
  it("holds just the selected package while a delegated task executes and releases on failure", async () => {
    const { apps, configs } = setup();
    const run = () => apps.run("claude", "Task", parent, new AbortController().signal, vi.fn());
    const task = run();
    expect(connectorInUse("claude")).toBe(true);
    expect(connectorInUse("claude-desktop")).toBe(false);
    await task;
    expect(connectorInUse("claude")).toBe(false);
    configs.claude.cliConnected = false;
    await expect(run()).rejects.toThrow("not connected");
    expect(connectorInUse("claude")).toBe(false);
  });
  it("delegates to the selected source and rechecks each connection independently", async () => {
    const { apps, configs, fake } = setup();
    const cli = "C:/Tools/claude.cmd", desktop = "C:/Roaming/Claude/claude-code/2.1.197/claude.exe";
    configs.claude.config = { cli };
    configs["claude-desktop"] = { driver: "claudeAgent", cliConnected: true, config: { cli: desktop } };
    const create = vi.spyOn(fake.driver, "create");
    expect(apps.list().map((app) => app.id)).toEqual(["claude", "claude-desktop"]);
    await apps.run("claude", "CLI task", parent, new AbortController().signal, async () => ({ behavior: "allow" }));
    await apps.run("claude-desktop", "Desktop task", parent, new AbortController().signal, async () => ({ behavior: "allow" }));
    expect(create.mock.calls.map(([input]) => ({ id: input.instanceId, cli: (input.config as { cli: string }).cli }))).toEqual([
      { id: "claude", cli }, { id: "claude-desktop", cli: desktop },
    ]);
    configs["claude-desktop"].cliConnected = false;
    await expect(apps.run("claude-desktop", "Another task", parent, new AbortController().signal, async () => ({ behavior: "allow" }))).rejects.toThrow("not connected");
    expect(apps.list().map((app) => app.id)).toEqual(["claude"]);
  });
  it("only lists explicitly connected, configured local CLI applications", () => {
    const { apps, configs } = setup();
    expect(apps.list()).toEqual([{ id: "claude", name: "Claude Code CLI" }]);
    delete configs.claude.cliConnected;
    expect(apps.list()).toEqual([]);
    configs.claude.cliConnected = true;configs.claude.config = { endpoint: { url: "https://fixture.invalid" } };
    expect(apps.list()).toEqual([]);
  });

  it("rechecks disconnection before starting another delegated process", async () => {
    const { apps, configs, fake } = setup();
    expect(apps.list()).toHaveLength(1);
    configs.claude.cliConnected = false;
    await expect(apps.run("claude", "Task", parent, new AbortController().signal, vi.fn())).rejects.toThrow("not connected");
    expect(fake.created.size).toBe(0);
  });

  it("rechecks a connection revoked while its process is starting before sending the task", async () => {
    const { apps, configs, fake, send } = setup();
    const create = fake.driver.create;
    fake.driver.create = async input => {
      const instance = await create(input);
      instance.snapshot = async () => { configs.claude.cliConnected = false; return { state: "available" }; };
      return instance;
    };
    await expect(apps.run("claude", "Do not dispatch", parent, new AbortController().signal, vi.fn())).rejects.toThrow("not connected");
    expect(send).not.toHaveBeenCalled(); expect(fake.disposed).toEqual(["claude"]);
  });
  it("uses an independent native CLI call without inheriting Pi's model, cursor, transcript, memory prompt or agents server", async () => {
    const { apps, fake, send } = setup();
    const original = { ...parent, cwd: "C:/fixture/original-project", approvalMode: "auto" as const };
    expect(await apps.run("claude", "Inspect fixture files", original, new AbortController().signal, vi.fn())).toEqual({ ok: true, text: "CLI result" });
    const delegated = send.mock.calls[0][0] as SendTurnInput;
    expect(delegated.cwd).toBe(original.cwd);expect(delegated.approvalMode).toBe("auto");
    expect(delegated.threadId).not.toBe(parent.threadId);expect(delegated.text).toBe("Inspect fixture files");
    expect(delegated.model).toBeUndefined();expect(delegated.resumeCursor).toBeUndefined();expect(delegated.transcript).toBeUndefined();
    expect(delegated.integrations?.agents).toBeUndefined();expect(delegated.integrations?.hooks).toBeUndefined();
    expect(delegated.system).not.toContain("Bot memory and identity");expect(delegated.ephemeral).toBe(true);
    expect(fake.disposed).toEqual(["claude"]);expect(parent.threadId).toBe("main-chat");expect(parent.model).toBe("pi-main-model");
  });

  it("forwards the actual CLI permission request and its answer to the same child call", async () => {
    const { apps, fake, send, respond } = setup(true), answer = vi.fn().mockResolvedValue({ behavior: "deny" });
    const pending = apps.run("claude", "Inspect", parent, new AbortController().signal, answer);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
    child.emit({ eventId: "ask", type: "request.opened", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), requestId: "cli-approval", requestType: "permission", tool: "Bash", summary: "fixture action", command: { command: "git status", cwd: "C:/fixture" }, commandLine: "git status" });
    await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(threadId, "cli-approval", { behavior: "deny" }));
    expect(answer).toHaveBeenCalledWith(expect.objectContaining({ command: { command: "git status", cwd: "C:/fixture", providerInstanceId: "claude" }, commandLine: "git status" }));
    child.emit({ eventId: "done", type: "turn.completed", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), ok: false });
    expect((await pending).ok).toBe(false);expect(fake.disposed).toEqual(["claude"]);
  });

  it("pins the selected program and environment during approval without inheriting a sibling connection", () => {
    const { apps, configs } = setup();
    const valid = apps.captureSource?.("claude");
    if (!valid) throw new Error("Missing source guard");
    configs["claude-desktop"] = { driver: "claudeAgent", cliConnected: true, config: {} };
    expect(valid()).toBe(true);
    configs.claude.environment = { CLAUDE_CONFIG_DIR: "new-home" };
    expect(valid()).toBe(false);
    const current = apps.captureSource?.("claude");
    if (!current) throw new Error("Missing source guard");
    configs.claude.cliConnected = false;
    expect(current()).toBe(false);
    configs.claude.cliConnected = true;
    expect(current()).toBe(false);
  });

  it.each(["disconnect", "disable", "update"])("blocks late events and denies new requests after %s", async change => {
    const { apps, configs, fake, send, respond } = setup(true);
    const activity = vi.fn(), answer = vi.fn(async () => ({ behavior: "allow" as const }));
    const pending = apps.run("claude", "Inspect", parent, new AbortController().signal, answer, undefined, activity);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
    const base = { threadId, provider: "claudeAgent", createdAt: "" } as const;
    try {
      if (change === "disconnect") configs.claude.cliConnected = false;
      else switchConnector("claude", change === "disable" ? null : { instance: "next", tools: ["session"], config: { service: "claude", source: "cli" } });
      child.emit({ ...base, eventId: "item", type: "item.completed", itemType: "tool", itemId: "push", ok: true, output: "late result" });
      child.emit({ ...base, eventId: "notice", type: "runtime.notice", message: "late notice" });
      child.emit({ ...base, eventId: "ask", type: "request.opened", requestId: "approval", requestType: "permission", tool: "Bash", summary: "fixture" });
      child.emit({ ...base, eventId: "done", type: "turn.completed", ok: true });
      expect(JSON.parse((await pending).text)).toMatchObject({ status: "unverified" });
      expect(activity).not.toHaveBeenCalled();
      expect(answer).not.toHaveBeenCalled();
      expect(respond).toHaveBeenCalledWith(threadId, "approval", { behavior: "deny" });
    } finally { switchConnector("claude", undefined); }
  });

  it("marks late completion after package replacement unverified without disclosing output or replaying", async () => {
    const { apps, configs, fake, send } = setup(true);
    configs["claude-desktop"] = { driver: "claudeAgent", cliConnected: true, config: {} };
    const pending = apps.run("claude", "Inspect", parent, new AbortController().signal, vi.fn(), undefined, undefined, { create: true, projectPath: process.cwd() });
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
    const base = { threadId, provider: "claudeAgent", createdAt: new Date().toISOString() } as const;
    child.emit({ ...base, eventId: "start", type: "session.started", sessionId: "original-session" } as RuntimeEvent);
    child.emit({ ...base, eventId: "text", type: "content.delta", streamKind: "assistant_text", delta: "old contents" });
    try {
      switchConnector("claude", { instance: "next", tools: ["session"], config: { service: "claude", source: "cli" } });
      child.emit({ ...base, eventId: "done", type: "turn.completed", ok: true });
      const result = await pending;
      expect(result.ok).toBe(false);
      expect(JSON.parse(result.text)).toMatchObject({ application: "claude", threadId: "original-session", status: "unverified" });
      expect(result.text).not.toContain("old contents");
      expect(send).toHaveBeenCalledOnce();
      expect(fake.created.has("claude-desktop")).toBe(false);
    } finally { switchConnector("claude", undefined); }
  });

  it.each(["update", "pause and restore"])("does not transfer a pending CLI approval after %s", async change => {
    const { apps, fake, send, respond } = setup(true);
    const abort = new AbortController();
    const pending = apps.run("claude", "Inspect", parent, abort.signal, async () => {
      if (change === "update") switchConnector("claude", { instance: "new", tools: ["discover", "session"], config: { service: "claude", source: "cli" } });
      else { switchConnector("claude", null); switchConnector("claude", undefined); }
      return { behavior: "allow" };
    });
    try {
      await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
      const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
      child.emit({ eventId: "ask", type: "request.opened", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), requestId: "approval", requestType: "permission", tool: "Bash", summary: "fixture" });
      await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(threadId, "approval", { behavior: "deny" }));
      child.emit({ eventId: "done", type: "turn.completed", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), ok: false });
      expect((await pending).ok).toBe(false);
    } finally { abort.abort(); switchConnector("claude", undefined); }
  });

  it("interrupts and disposes a child that does not emit a completion after cancellation", async () => {
    const { apps, fake, send, interrupt } = setup(true), abort = new AbortController();
    const pending = apps.run("claude", "Wait", parent, abort.signal, vi.fn());
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());abort.abort();
    expect(await pending).toMatchObject({ ok: false });expect(interrupt).toHaveBeenCalledOnce();expect(fake.disposed).toEqual(["claude"]);
  });

  it("forwards a native approval expiry only from the captured child conversation", async () => {
    const { apps, fake, send } = setup(true), settled = vi.fn();
    const pending = apps.run("claude", "Wait for approval", parent, new AbortController().signal, vi.fn(), settled);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
    const resolution: RuntimeEvent = { eventId: "expired", type: "request.resolved", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), requestId: "cli-approval", behavior: "deny", source: "timeout" };
    child.emit({ ...resolution, threadId: "another-child" });
    expect(settled).not.toHaveBeenCalled();
    child.emit(resolution);
    expect(settled).toHaveBeenCalledExactlyOnceWith(resolution);
    child.emit({ eventId: "done", type: "turn.completed", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), ok: false });
    expect((await pending).ok).toBe(false);
  });

  it("returns the actual child failure when the CLI stops before producing text", async () => {
    const { apps, fake, send } = setup(true);
    const pending = apps.run("claude", "Inspect", parent, new AbortController().signal, vi.fn());
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
    child.emit({ eventId: "failed", type: "runtime.error", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), message: "Fixture executable stopped before initialization.", terminal: true });
    child.emit({ eventId: "done", type: "turn.completed", provider: "claudeAgent", threadId, createdAt: new Date().toISOString(), ok: false });
    expect(await pending).toEqual({ ok: false, text: "Fixture executable stopped before initialization." });
  });

  it("reports completed child tools before its final answer and excludes other child conversations", async () => {
    const { apps, fake, send } = setup(true), activity = vi.fn();
    const pending = apps.run("claude", "Push the fixture branch", parent, new AbortController().signal, vi.fn(), undefined, activity);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const child = fake.created.get("claude")!, threadId = send.mock.calls[0][0].threadId;
    const started: RuntimeEvent = { eventId: "start", type: "item.started", itemType: "tool", itemId: "push", provider: "claudeAgent", threadId, createdAt: "", title: "Bash", input: '{"command":"git push origin fixture"}' };
    const completed: RuntimeEvent = { eventId: "finish", type: "item.completed", itemType: "tool", itemId: "push", provider: "claudeAgent", threadId, createdAt: "", ok: true, output: "pushed" };
    child.emit({ ...started, threadId: "sibling" });
    child.emit(started); child.emit(completed);
    expect(activity.mock.calls.map(([event]) => event)).toEqual([started, completed]);
    child.emit({ eventId: "done", type: "turn.completed", provider: "claudeAgent", threadId, createdAt: "", ok: true });
    expect((await pending).ok).toBe(true);
    expect(activity).toHaveBeenCalledTimes(2);
  });

  it("refuses unregistered and confined calls before creating a CLI process", async () => {
    const { apps, fake } = setup();
    await expect(apps.run("unknown", "Task", parent, new AbortController().signal, vi.fn())).rejects.toThrow("registered");
    await expect(apps.run("claude", "Task", { ...parent, guestConfined: true }, new AbortController().signal, vi.fn())).rejects.toThrow("confined");
    expect(fake.created.size).toBe(0);
  });
});
