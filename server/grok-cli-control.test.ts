import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import { controlGrokCli, type GrokCliControl } from "./grok-cli-control.ts";
import { parseCliControl, permitsCliControl } from "./native-cli-control.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { GrokAgentDriver } from "./drivers/acp/grok.ts";

const dirs: string[] = [], cli = fileURLToPath(new URL("./testing/fake-grok-control.ts", import.meta.url));
afterEach(async () => { for (const path of dirs.splice(0)) await removeTempDir(path); });
function fixture(activity = "idle") {
  const dir = mkdtempSync(join(tmpdir(), "aibot-grok-control-test-")); dirs.push(dir);
  const home = join(dir, ".grok"), file = join(dir, "control.json"), log = join(dir, "rpc.jsonl"); mkdirSync(home);
  writeFileSync(join(home, "config.toml"), '[ui]\nfollow_up_behavior = "steer"\n');
  const initial = { log, sessions: [{ sessionId: "original", cwd: dir, modelId: "fixture-model", title: "Original", resident: true, activity, origin: { kind: "local" } },
    { sessionId: "other", cwd: dir, modelId: "fixture-model", title: "Other", resident: true, activity: "working", origin: { kind: "local" } }],
  summaries: { original: { info: { id: "original", cwd: dir }, grok_home: home, created_at: "2026-12-14T00:00:00Z", request_id: "original-prompt", attempt_id: "attempt-original", next_trace_turn: 1 } } };
  writeFileSync(file, JSON.stringify(initial));
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const change = (edit: (state: typeof initial & Record<string, any>) => void) => { const state = read(); edit(state); writeFileSync(file, JSON.stringify(state)); };
  const source = { cli, home, signal: new AbortController().signal, environment: { HOME: dir, USERPROFILE: dir, GROK_HOME: home, FAKE_GROK_CONTROL_FILE: file }, assertCurrent() {} };
  const run = (query: Partial<GrokCliControl> = {}, approve = async () => true) => controlGrokCli(source, { application: "grok", action: "status", threadId: "original", ...query }, approve);
  const calls = () => readFileSync(log, "utf8").trim().split("\n").map(line => JSON.parse(line));
  return { home, read, change, source, run, calls };
}

test("requires native control, run and history permissions and exact write targets", () => {
  expect(permitsCliControl({}, "grok")).toBe(true);
  for (const name of ["run_cli", "coding_threads", "coding_session_control"]) expect(permitsCliControl({ deny: [`native:${name}`] }, "grok")).toBe(false);
  expect(permitsCliControl({}, "cursor-desktop")).toBe(false);
  expect(parseCliControl({ application: "grok", action: "delete", threadId: "original" })).toBeNull();
  expect(parseCliControl({ application: "cursor", action: "active_list" })).toMatchObject({ action: "active_list" });
  expect(parseCliControl({ application: "grok", action: "steer", threadId: "original", turnId: "old", message: "instruction", sessionKey: "a".repeat(64) })).toBeNull();
});

test("lists resident sessions, verifies status, and renames and deletes the exact saved chat", async () => {
  const f = fixture(), list = await f.run({ action: "active_list" });
  expect(list).toMatchObject({ sessions: [{ threadId: "original" }, { threadId: "other" }] });
  const status = await f.run() as { sessionKey: string };
  expect(await f.run({ action: "rename", title: "Renamed", sessionKey: status.sessionKey })).toMatchObject({ status: "renamed", title: "Renamed" });
  expect(await f.run({ action: "delete", sessionKey: status.sessionKey })).toMatchObject({ status: "deleted" });
  expect(f.read().sessions.map((s: any) => s.sessionId)).toEqual(["other"]);
  expect(f.calls().some(call => ["session/new", "session/load", "session/close"].includes(call.method))).toBe(false);
});

test("confirmation refusal, busy deletion and changed target make no writes", async () => {
  const f = fixture(), status = await f.run() as { sessionKey: string };
  await expect(f.run({ action: "rename", title: "Denied", sessionKey: status.sessionKey }, async () => false)).rejects.toThrow("Permission denied");
  await expect(f.run({ action: "delete", sessionKey: status.sessionKey }, async () => { f.change(s => { s.sessions[0].activity = "working"; }); return true; })).rejects.toThrow("changed during confirmation");
  await expect(f.run({ action: "delete", sessionKey: status.sessionKey })).rejects.toThrow("Finish or stop");
  expect(f.read().writes).toBeUndefined();
});

test("cross-source, old backend and old turn keys cannot steer or stop", async () => {
  const f = fixture("working"), status = await f.run() as { sessionKey: string; runtimeKey: string };
  for (const changed of [{ sessionKey: "a".repeat(64) }, { runtimeKey: "b".repeat(64) }]) await expect(f.run({ action: "interrupt", ...status, ...changed })).rejects.toThrow();
  f.change(s => { s.instance = "replacement-leader"; });
  await expect(f.run({ action: "steer", ...status, message: "Stale" })).rejects.toThrow("task changed");
  f.change(s => { s.summaries.original.grok_home = join(f.home, "other-account"); });
  await expect(f.run()).rejects.toThrow("profile could not be verified");
  expect(f.read().writes).toBeUndefined();
});

test("steers and confirms stopping only the chosen original prompt", async () => {
  const f = fixture("working"), status = await f.run() as { sessionKey: string; runtimeKey: string };
  expect(await f.run({ action: "steer", ...status, message: "Use this instruction" })).toMatchObject({ status: "instructionAccepted", receiptId: expect.any(String) });
  const fresh = await f.run() as { sessionKey: string; runtimeKey: string };
  expect(f.read().summaries.original.request_id).not.toBe("original-prompt");
  expect(await f.run({ action: "interrupt", ...fresh })).toMatchObject({ status: "interrupted", cancelledPromptIds: ["original-prompt"] });
  expect(f.read().sessions[1].activity).toBe("working");
  expect(f.calls().filter(call => call.method === "session/cancel")).toHaveLength(1);
  expect(f.calls().filter(call => call.method === "session/prompt")[0].args).toContain("--leader");
});

test("lost write receipts and unconfirmed stops stay unknown and are not replayed", async () => {
  const f = fixture(), status = await f.run() as { sessionKey: string };
  f.change(s => { s.dropAck = true; });
  expect(await f.run({ action: "rename", ...status, title: "Written once" })).toMatchObject({ status: "unverified" });
  expect(f.read().writes).toBe(1);
  expect(f.read().sessions[0].title).toBe("Written once");
  f.change(s => { s.dropAck = false; s.ignoreCancel = true; s.sessions[0].activity = "working"; });
  const active = await f.run() as { sessionKey: string; runtimeKey: string };
  expect(await f.run({ action: "interrupt", ...active })).toMatchObject({ status: "unverified" });
  expect(f.read().writes).toBe(2);
});

test("unsupported protocols and a native queue setting are explicit and send no prompt", async () => {
  const f = fixture("working");
  f.change(s => { s.legacy = true; }); await expect(f.run()).rejects.toThrow("Legacy Cursor");
  f.change(s => { s.legacy = false; s.unsupported = true; }); await expect(f.run()).rejects.toThrow("does not support");
  f.change(s => { s.unsupported = false; });
  const status = await f.run() as { sessionKey: string; runtimeKey: string };
  writeFileSync(join(f.home, "config.toml"), '[ui]\nfollow_up_behavior = "queue"\n');
  await expect(f.run({ action: "steer", ...status, message: "Do not queue" })).rejects.toThrow("nothing was sent");
  expect(f.read().writes).toBeUndefined();
});

test("history replay uses its own process, and a reconnected controller cannot write", async () => {
  const f = fixture();
  const driver = await GrokAgentDriver.create({ instanceId: "history-isolation", displayName: "Grok", enabled: true,
    nativeConfig: true, environment: f.source.environment, config: { cli: f.source.cli } } as never);
  try {
    const history = await driver.nativeConversations!({ application: "grok", action: "list" }, f.source.signal);
    expect(history.threads?.map(row => row.id)).toContain("original");
    expect(f.calls().find(call => call.method === "initialize").args).toContain("--no-leader");
    expect(f.read().writes).toBeUndefined();
  } finally { await driver.dispose(); }
  const status = await f.run() as { sessionKey: string };
  await expect(f.run({ action: "rename", ...status, title: "Stale connection" }, async () => { f.change(s => { s.reconnected = true; }); return true; })).rejects.toThrow("backend changed");
  expect(f.read().writes).toBeUndefined();
});

test("an internal error after a write does not invite an automatic replay", async () => {
  const f = fixture(), status = await f.run() as { sessionKey: string };
  f.change(s => { s.writeError = true; });
  expect(await f.run({ action: "rename", ...status, title: "Write before error" })).toMatchObject({ status: "unverified" });
  expect(f.read().writes).toBe(1);
  expect(f.read().sessions[0].title).toBe("Write before error");
});
