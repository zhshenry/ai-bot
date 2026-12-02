import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "./store.ts";
import { DATA_DIR, type AppConfig } from "./config.ts";
import { closeMessageDb } from "./message-db.ts";
import { migratePiBots, migratePiConfig, piDefaultSelection } from "./pi-runtime-migration.ts";

afterEach(() => { closeMessageDb();rmSync(DATA_DIR, { recursive: true, force: true }); });
const instances = { "pi-agent": { driver: "pi-agent" }, claude: { driver: "claudeAgent" } };
const selection = { instanceId: "pi-agent", model: "fixture-model" };

describe("Pi continuous-chat migration", () => {
  it("starts a local chat while keeping a former guest's conversation available as archived history", () => {
    const original = new Store(() => selection), bot = original.createBot({ name: "Retained Bot" }, { seedMessages: false });
    const oldThread = bot.threadId;
    original.appendMessage(oldThread, { role: "user", kind: "text", text: "Private guest history" });
    writeFileSync(join(DATA_DIR, "thread-starters.json"), JSON.stringify({ [oldThread]: "p_1234567890123456789012" }));
    const restored = new Store(() => selection);
    migratePiBots(restored, instances, selection);
    expect(restored.bot(bot.id)?.threadId).not.toBe(oldThread);
    expect(restored.taskByThread(bot.id, oldThread)?.archivedAt).toBeTypeOf("number");
    expect(restored.messagesFor(oldThread).map(row => row.text)).toEqual(["Private guest history"]);
    expect(restored.ensureContinuousChat(bot.id)?.threadId).toBe(restored.bot(bot.id)?.threadId);
  });
  it("drops an obsolete backup list while preserving the chosen model, bot and chat history", () => {
    const store = new Store(() => selection);
    const bot = store.createBot({ modelSelection: selection }, { seedMessages: false });
    store.appendMessage(bot.threadId, { role: "user", kind: "text", text: "Retained history" });
    const path = join(DATA_DIR, "bots.json");
    const saved = JSON.parse(readFileSync(path, "utf8"));
    saved.find((row: { id: string }) => row.id === bot.id).fallback = [{ instanceId: "pi-agent", model: "backup" }];
    writeFileSync(path, JSON.stringify(saved));
    const restored = new Store(() => selection);
    expect(restored.bot(bot.id)).toMatchObject({ id: bot.id, threadId: bot.threadId, modelSelection: selection });
    expect(restored.bot(bot.id)).not.toHaveProperty("fallback");
    expect(restored.messagesFor(bot.threadId).map(row => row.text)).toEqual(["Retained history"]);
    expect(JSON.parse(readFileSync(path, "utf8")).find((row: { id: string }) => row.id === bot.id)).not.toHaveProperty("fallback");
  });

  it("keeps the main chat, archives other direct histories, and preserves every message and bot ID", () => {
    const store = new Store(() => ({ instanceId: "claude", model: "old-model" }));
    const bot = store.createBot({ name: "Fixture" }), id = bot.id, main = bot.threadId;
    store.appendMessage(main, { role: "user", kind: "text", text: "Original main history" });
    const other = store.createTask(id)!;
    store.appendMessage(other.threadId, { role: "user", kind: "text", text: "Private legacy history" });
    const messages = [store.messagesFor(main), store.messagesFor(other.threadId)];
    migratePiBots(store, instances, selection);
    expect(store.bot(id)).toMatchObject({ id, threadId: main, mainThreadChoice: main, modelSelection: selection });
    expect(store.taskByThread(id, other.threadId)?.archivedAt).toEqual(expect.any(Number));
    expect([store.messagesFor(main), store.messagesFor(other.threadId)]).toEqual(messages);
    const backup = readFileSync(join(DATA_DIR, "bots-before-pi-runtime-v1.json"), "utf8");
    const archiveTime = store.taskByThread(id, other.threadId)?.archivedAt;
    migratePiBots(store, instances, selection);
    expect(readFileSync(join(DATA_DIR, "bots-before-pi-runtime-v1.json"), "utf8")).toBe(backup);
    expect(store.tasks(id)).toHaveLength(2);expect(store.taskByThread(id, other.threadId)?.archivedAt).toBe(archiveTime);
    closeMessageDb();
    const restored = new Store(() => selection);
    expect(restored.bot(id)?.threadId).toBe(main);expect(restored.messagesFor(other.threadId)).toEqual(messages[1]);
  });

  it("keeps each bot isolated and leaves routine execution records independent", () => {
    const store = new Store(() => ({ instanceId: "claude", model: "old" }));
    const a = store.createBot(), b = store.createBot();
    const run = store.createTask(a.id, "Routine run", false)!;
    store.patchTask(a.id, run.threadId, { routineRunId: "fixture-run", modelSelection: { instanceId: "claude", model: "old" } });
    const mainA = a.threadId, mainB = b.threadId;
    migratePiBots(store, instances, selection);
    expect(store.bot(a.id)?.threadId).toBe(mainA);expect(store.bot(b.id)?.threadId).toBe(mainB);
    expect(store.taskByThread(a.id, run.threadId)).toMatchObject({ routineRunId: "fixture-run" });
    expect(store.taskByThread(a.id, run.threadId)?.archivedAt).toBeUndefined();
    expect(store.taskByThread(a.id, run.threadId)?.modelSelection).toBeUndefined();
    expect(store.ensureContinuousChat(a.id)?.threadId).toBe(mainA);
  });

  it("drops unsupported provider-specific approval levels to Ask during migration", () => {
    const store = new Store(() => ({ instanceId: "claude", model: "old" }));
    const bot = store.createBot();store.patchBot(bot.id, { approvalMode: "custom" });
    migratePiBots(store, instances, selection);
    expect(store.bot(bot.id)?.approvalMode).toBe("ask");
  });

  it("backs up old model defaults and keeps a configured Pi connection as the new default", () => {
    mkdirSync(DATA_DIR, { recursive: true });
    const cfg: AppConfig = { instances: { ...instances, "pi-agent": { driver: "pi-agent", config: { models: ["configured-pi-model"] } } }, defaultModelSelection: { instanceId: "claude", model: "old" } };
    const original = JSON.stringify(cfg);writeFileSync(join(DATA_DIR, "config.json"), original);
    migratePiConfig(cfg, cfg.instances!);
    expect(cfg.defaultModelSelection).toEqual({ instanceId: "pi-agent", model: "configured-pi-model" });
    expect(readFileSync(join(DATA_DIR, "config-before-pi-runtime-v1.json"), "utf8")).toBe(original);
    const saved = readFileSync(join(DATA_DIR, "config.json"), "utf8");
    migratePiConfig(cfg, cfg.instances!);
    expect(readFileSync(join(DATA_DIR, "config.json"), "utf8")).toBe(saved);
  });

  it("does not turn a CLI login into a Pi credential when there is no API connection", () => {
    mkdirSync(DATA_DIR, { recursive: true });
    const cfg: AppConfig = { instances, defaultModelSelection: { instanceId: "claude", model: "old" } };
    writeFileSync(join(DATA_DIR, "config.json"), JSON.stringify(cfg));
    migratePiConfig(cfg, instances);
    expect(cfg.defaultModelSelection).toBeUndefined();
    expect(cfg.newBotDefaults?.profile.modelSelection).toBeUndefined();
    expect(piDefaultSelection(instances)).toEqual({ instanceId: "pi-agent", model: "" });
  });

  it("ignores a cached main-chat hint saved under a different old choice", () => {
    const store = new Store(() => selection), bot = store.createBot(), original = bot.threadId;
    const other = store.createTask(bot.id)!;other.createdAt = bot.createdAt + 1000;
    delete bot.mainThreadChoice;bot.mainThreadKept = { id: other.threadId, under: "obsolete-choice" };
    expect(store.ensureContinuousChat(bot.id)?.threadId).toBe(original);
  });
});
