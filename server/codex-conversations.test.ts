import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { InstanceConfigMap, SendTurnInput } from "./contracts.ts";
import { codexConversation, readCodexConversations } from "./codex-conversations.ts";
import { CodexDriver } from "./drivers/codex.ts";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const cli = fileURLToPath(new URL("./testing/fake-codex-conversations.ts", import.meta.url));
let scratch: string, environment: Record<string, string>, configs: InstanceConfigMap, parent: SendTurnInput;
const signal = () => new AbortController().signal;
const apps = () => createNativeCliApps(() => configs, kind => kind === "codex" ? CodexDriver : undefined);
const state = () => JSON.parse(readFileSync(environment.FAKE_CODEX_CONVERSATIONS, "utf8"));
const save = (value: object) => writeFileSync(environment.FAKE_CODEX_CONVERSATIONS, JSON.stringify(value));
const calls = (): any[] => {
  try { return readFileSync(environment.FAKE_CODEX_CALL_LOG, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)); } catch { return []; }
};
const query = (action: "list" | "read" | "bind" | "unbind" | "bindings", threadId?: string, turn = parent) => apps().conversations!({ application: "codex", action, threadId }, turn, signal());

it("does not manufacture notLoaded when native runtime status is missing", () => {
  expect(codexConversation({ id: "missing-status", cwd: "C:/fixture", modelProvider: "fixture" }).status).toBe("unknown");
});

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "aibot-codex-conversations-"));
  const home = join(scratch, ".codex"); mkdirSync(home);
  writeFileSync(join(home, "config.toml"), 'model = "native-model"\nmodel_provider = "fixture"\n');
  chmodSync(cli, 0o755);
  environment = { HOME: scratch, USERPROFILE: scratch, CODEX_HOME: home, CODEX_SQLITE_HOME: home,
    FAKE_CODEX_CONVERSATIONS: join(scratch, "history.json"), FAKE_CODEX_CALL_LOG: join(scratch, "calls.jsonl") };
  configs = { codex: { driver: "codex", cliConnected: true, config: { cli }, environment } };
  parent = { botId: crypto.randomUUID(), threadId: crypto.randomUUID(), text: "Manage Codex", approvalMode: "full", system: "Do not inject the manager persona", model: "pi-model" };
  save({ instructions: "original persona", threads: ["alpha", "beta"].map(id => ({ id, cwd: scratch, modelProvider: "fixture", model: "native-model", name: `${id} project`, status: { type: "notLoaded" }, ephemeral: false })),
    turns: { alpha: [{ id: "seed-1", status: "completed", items: [{ type: "userMessage", content: [{ type: "text", text: "remember blue orchid" }] }] },
      { id: "seed-2", status: "completed", items: [{ type: "agentMessage", text: "seed answer" }] }], beta: [] } });
});
afterEach(() => removeTempDir(scratch));

describe("Codex native conversation management", () => {
  it("queries every native source and pages history without loading or resuming conversations", async () => {
    const first = await readCodexConversations(cli, environment, { action: "list", limit: 1 }, signal());
    expect(first).toMatchObject({ threads: [{ id: "alpha", title: "alpha project" }], nextCursor: "1" });
    expect((await readCodexConversations(cli, environment, { action: "list", cursor: first.nextCursor, limit: 1 }, signal())).threads[0].id).toBe("beta");
    const read = await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", limit: 1 }, signal());
    expect(read.turns).toEqual([{ id: "seed-2", status: "completed", messages: [{ role: "assistant", text: "seed answer" }] }]);
    expect((await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", cursor: read.nextCursor, limit: 1 }, signal())).turns[0].messages[0].text).toBe("remember blue orchid");
    expect(calls().find(call => call.method === "thread/list").params).toMatchObject({ modelProviders: [], sourceKinds: expect.arrayContaining(["cli", "appServer"]) });
    expect(calls().some(call => ["thread/start", "thread/resume", "turn/start"].includes(call.method))).toBe(false);
  });

  it("supports older history readers and reports a truncated legacy page", async () => {
    save({ ...state(), legacy: true });
    expect(await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", limit: 1 }, signal())).toMatchObject({ truncated: true, turns: [{ id: "seed-2" }] });
    await expect(readCodexConversations(cli, environment, { action: "read", threadId: "missing" }, signal())).rejects.toMatchObject({
      message: expect.stringContaining("could not read"), code: -32600,
    });
  });

  it("reports when an unusually long history message was clipped", async () => {
    const stored = state(); stored.turns.alpha[1].items[0].text = "a".repeat(20_000); save(stored);
    const result = await readCodexConversations(cli, environment, { action: "read", threadId: "alpha" }, signal());
    expect(result.truncated).toBe(true); expect(result.turns[0].messages[0].text).toHaveLength(16_000);
  });

  it("persists multiple bindings per Bot and continues the exact native thread with its original context", async () => {
    await query("bind", "alpha"); await query("bind", "beta");
    expect(JSON.parse((await query("bindings")).text).threads.map((thread: any) => thread.id)).toEqual(["alpha", "beta"]);
    const run = (task: string) => apps().run("codex", task, parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(await run("first continuation")).toMatchObject({ ok: true, text: expect.stringContaining("context:remember blue orchid") });
    expect(await run("second continuation")).toMatchObject({ ok: true, text: expect.stringContaining("first continuation") });
    expect(state().instructions).toBe("original persona");
    expect(state().turns.beta).toEqual([]);
    const resumes = calls().filter(call => call.method === "thread/resume");
    expect(resumes).toHaveLength(2);
    for (const call of resumes) {
      expect(call.params).toMatchObject({ threadId: "alpha", modelProvider: "fixture", excludeTurns: true });
      expect(call.params).not.toHaveProperty("developerInstructions"); expect(call.params.model).toBe("native-model");
      expect(call.home).toBe(environment.CODEX_HOME);
    }
    expect(calls().some(call => ["thread/start", "thread/inject_items", "thread/unarchive"].includes(call.method))).toBe(false);
    await query("unbind", "alpha");
    expect(JSON.parse((await query("bindings")).text).threads.map((thread: any) => thread.id)).toEqual(["beta"]);
    expect(state().turns.alpha).toHaveLength(4);
    await expect(run("unbound")).rejects.toThrow("Bind this exact");
  });

  it("isolates Bot bindings, history homes and connection state before dispatch", async () => {
    await query("bind", "alpha");
    const run = (turn = parent) => apps().run("codex", "must not run", turn, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    await expect(run({ ...parent, botId: crypto.randomUUID() })).rejects.toThrow("Bind this exact");
    const original = environment.CODEX_HOME; environment.CODEX_HOME = join(scratch, "other-home");
    await expect(run()).rejects.toThrow("Bind this exact"); environment.CODEX_HOME = original;
    configs.codex.cliConnected = false; await expect(run()).rejects.toThrow("not connected"); configs.codex.cliConnected = true;
    await expect(query("list", undefined, { ...parent, guestConfined: true })).rejects.toThrow("confined");
    expect(calls().some(call => call.method === "turn/start")).toBe(false);
  });

  it("refuses busy threads and never creates a replacement when a bound native resume fails", async () => {
    const value = state(); value.threads[0].status = { type: "active" }; save(value);
    await expect(query("bind", "alpha")).rejects.toThrow("busy");
    value.threads[0].status = { type: "idle" }; save(value); await query("bind", "alpha");
    save({ ...state(), refuseResume: true });
    const result = await apps().run("codex", "must not run", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(result.ok).toBe(false);
    expect(calls().some(call => ["thread/start", "turn/start", "thread/unarchive"].includes(call.method))).toBe(false);
  });

  it("keeps history readable but refuses to guess the original model on an older Codex", async () => {
    const stored = state(); delete stored.threads[0].model; save(stored);
    expect((await query("read", "alpha")).ok).toBe(true);
    await expect(query("bind", "alpha")).rejects.toThrow("original model");
  });

  it("does not resend a native continuation whose acknowledgement was lost", async () => {
    await query("bind", "alpha"); save({ ...state(), dropAck: true });
    const result = await apps().run("codex", "accepted but not acknowledged", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(result).toMatchObject({ ok: false, text: expect.stringContaining("did not resend") });
    expect(calls().filter(call => call.method === "turn/start")).toHaveLength(1);
    expect(state().turns.alpha).toHaveLength(3);
  });

  it("locks a native conversation across Bots, interrupts it, and releases the lock", async () => {
    await query("bind", "alpha"); const other = { ...parent, botId: crypto.randomUUID() }; await query("bind", "alpha", other);
    save({ ...state(), hang: true });
    const abort = new AbortController();
    const pending = apps().run("codex", "wait", parent, abort.signal, async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    try {
      await expect.poll(() => calls().some(call => call.method === "turn/start")).toBe(true);
      await expect(apps().run("codex", "competing", other, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" })).rejects.toThrow("already running");
    } finally { abort.abort(); await pending; }
    save({ ...state(), hang: false });
    expect((await apps().run("codex", "after cancellation", other, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" })).ok).toBe(true);
  });
});
