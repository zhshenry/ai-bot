import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { dshPersistenceConfig, readDshConversations } from "./dsh-conversations.ts";
import { dshHistoryFixture } from "./testing/dsh-history-fixture.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { DeepSeekAgentDriver } from "./drivers/acp/deepseek.ts";
import type { InstanceConfigMap, SendTurnInput } from "./contracts.ts";

const directories: string[] = [];
afterEach(async () => { for (const path of directories.splice(0)) await removeTempDir(path); });
const fixture = () => { const f = dshHistoryFixture(); directories.push(f.home); return f; };
const query = (f: ReturnType<typeof fixture>, action: "list" | "inspect" | "read", extra = {}) => readDshConversations(f.cli, f.environment, f.home,
  { application: "deepseek", action, ...(action === "list" ? {} : { threadId: "dsh-original" }), ...extra }, AbortSignal.timeout(15_000));

test("DSH resolves only the composed native JSONL source without evaluating profile expressions", () => {
  const f = fixture(), name = '"@deepseek-ai/dsh-session-persistence-jsonl"';
  expect(dshPersistenceConfig(`- name: ${name}\n  config:\n    root: !!js dshHomePath('sessions')`, f.home)).toEqual({ root: join(f.home, "sessions"), compression: "zstd" });
  expect(dshPersistenceConfig(`- name: ${name}\n  config:\n    root: ${JSON.stringify(f.home)}\n    compression: none`, f.home)).toEqual({ root: f.home, compression: "none" });
  for (const config of [
    `- name: ${name}\n  config:\n    root: !!js process.exit(99)`,
    `- name: ${name}\n  disabled: !!js true\n  config:\n    root: ${JSON.stringify(f.home)}`,
    `- name: ${name}\n  config:\n    root: relative-root`,
    `- name: @deepseek-ai/dsh-session-persistence-sqlite`,
    `- name: ${name}\n- name: ${name}`,
  ]) expect(() => dshPersistenceConfig(config, f.home)).toThrow(/DSH/);
});

test("DSH worker reads local logs without loading vendor modules, returns renamed title/original model and preserves the source bytes", async () => {
  const f = fixture(), before = readFileSync(f.file);
  expect(await query(f, "list")).toMatchObject({ capabilities: { read: true, resume: true }, threads: [{ id: "dsh-original", title: "Renamed DSH chat", model: "original-provider/original-model" }] });
  expect(await query(f, "inspect")).toMatchObject({ thread: { id: "dsh-original", model: "original-provider/original-model", status: "notLoaded" } });
  const history = await query(f, "read");
  expect(history?.turns?.flatMap(turn => turn.messages.map(message => message.text))).toEqual(["Original reply", "Read this original prompt"]);
  expect(JSON.stringify(history)).not.toContain("PRIVATE REASONING");
  expect(readFileSync(f.file)).toEqual(before);
});

test("DSH first use returns an empty list without creating a native history directory", async () => {
  const f = fixture(); rmSync(join(f.home, "sessions"), { recursive: true });
  expect(await query(f, "list")).toMatchObject({ threads: [], nextCursor: null });
  expect(existsSync(join(f.home, "sessions"))).toBe(false);
  await expect(query(f, "read")).rejects.toThrow(/unsupported/);
});

test("DSH splits long messages into bounded pages without losing text and rejects changed snapshots", async () => {
  const f = fixture(), original = "原始消息".repeat(3000);
  f.state.threads[0]!.events[3].data.message.content = [{ type: "text", text: original }]; f.save();
  const first = await query(f, "read", { limit: 50 });
  expect(first?.turns?.reduce((total, turn) => total + turn.messages[0]!.text.length, 0)).toBe(8000);
  const second = await query(f, "read", { cursor: first?.nextCursor });
  expect([...(first?.turns ?? []), ...(second?.turns ?? [])].flatMap(turn => turn.messages.map(message => message.text)).join("")).toBe(original + "Read this original prompt");
  f.state.revision = "changed"; f.save();
  await expect(query(f, "read", { cursor: first?.nextCursor })).rejects.toThrow(/changed/);
});

test("DSH refuses paths outside its configured store and cannot manufacture an original model", async () => {
  const f = fixture();
  f.state.threads[0]!.events.shift(); f.save();
  expect((await query(f, "inspect"))?.thread?.model).toBeUndefined();
  const outside = join(f.home, "outside");
  const { renameSync }=await import("node:fs");
  renameSync(join(f.home,"sessions","project","dsh-original"),outside);
  symlinkSync(outside,join(f.home,"sessions","project","dsh-original"),"junction");
  await expect(query(f, "read")).rejects.toThrow(/unsupported/);
});

test("DSH unknown log generations preserve ACP list fallback and refuse inspection/body reading", async () => {
  const f=fixture(); f.state.threads[0].header.version=5; f.save();
  expect(await query(f, "list")).toBeUndefined();
  await expect(query(f, "read")).rejects.toThrow(/unsupported/);
  await expect(query(f, "inspect")).rejects.toThrow(/unsupported/);
});

test("the connected DSH application reads and binds native history, then resumes the exact original model and project", async () => {
  const f = fixture(), native = join(f.home, "native-acp.json"), log = join(f.home, "native-calls.jsonl");
  writeFileSync(join(f.home, "config.yaml"), "model: different-default\n");
  writeFileSync(native, JSON.stringify({ id: "dsh-original", cwd: f.home, model: "original-provider/original-model", defaultModel: "different-default", turns: [] }));
  const environment = { ...f.environment, DEEPSEEK_API_KEY: "fixture-key", FAKE_NATIVE_KIND: "deepseek", FAKE_NATIVE_STORE: native, FAKE_NATIVE_LOG: log };
  const configs: InstanceConfigMap = { deepseek: { driver: "deepseekAgent", cliConnected: true, config: { cli: f.cli }, environment } };
  const apps = createNativeCliApps(() => configs, kind => kind === "deepseekAgent" ? DeepSeekAgentDriver : undefined);
  const parent: SendTurnInput = { botId: crypto.randomUUID(), threadId: crypto.randomUUID(), text: "Manage this fixture", approvalMode: "ask", system: "MANAGER_MUST_NOT_REPLACE_NATIVE" };
  const signal = AbortSignal.timeout(30_000);
  const listed = JSON.parse((await apps.conversations!({ application: "deepseek", action: "list" }, parent, signal)).text);
  expect(listed.threads).toMatchObject([{ id: "dsh-original", title: "Renamed DSH chat" }]);
  await apps.conversations!({ application: "deepseek", action: "bind", threadId: "dsh-original" }, parent, signal);
  const result = await apps.run("deepseek", "Continue my original fixture", parent, signal, async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "dsh-original" });
  expect(result.ok, result.text).toBe(true);
  const turns = JSON.parse(readFileSync(native, "utf8")).turns;
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({ cwd: f.home, model: "original-provider/original-model", text: "Continue my original fixture" });
  expect(turns[0].text).not.toContain("MANAGER_MUST_NOT_REPLACE_NATIVE");
  const state = JSON.parse(readFileSync(native, "utf8")); state.refuseResumeWhenSending = true; writeFileSync(native, JSON.stringify(state));
  const refused = await apps.run("deepseek", "Do not replay", parent, signal, async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "dsh-original" });
  expect(refused.ok).toBe(false);
  expect(JSON.parse(readFileSync(native, "utf8")).turns).toHaveLength(1);
});
