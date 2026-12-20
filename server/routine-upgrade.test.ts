import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCloudRoutineAuthors } from "./cloud-lending.ts";
import { RoutineManager, type Routine, type RoutineManagerOptions } from "./routines.ts";
import { RoutineUpgrade, legacyProgress, managedInstructions, verifiedCreation } from "./routine-upgrade.ts";
import { toolStorageRefusal } from "./internal-storage-guard.ts";
import type { WireMessage } from "../shared/wire.ts";

const prompt = "每天检查仓库。\n状态文件：C:\\work\\repo-watch-state.json\n和状态文件对比 last_commit_sha，更新 checked_at。用 computer_write_file 覆盖写入。";
const routine = { id: "task", botId: "b", target: "bot", runOn: "maus", prompt, name: "Watch", createdAt: 1, updatedAt: 1,
  schedule: { type: "daily", time: "10:00", weekdays: [1] }, sourceThreadId: "thread" } as Routine;
const message = { role: "bot", kind: "options", card: { requestId: "id", answered: "allow", answeredBy: { kind: "loopback" },
  routineRequest: { version: 1, requestId: "id", threadId: "thread", botId: "b", resultId: "task", appliedAt: 1,
    operation: { action: "create", routine: { name: "Watch", instructions: prompt, schedule: routine.schedule } } } } } as WireMessage;

describe("legacy routine upgrade", () => {
  it("defers active tasks, holds failed proof lookups and retries only unfinished work on restart", () => {
    const root = mkdtempSync(join(tmpdir(), "aibot-upgrade-"));
    const file = join(root, "routine-upgrade.json");
    const authors = createCloudRoutineAuthors(join(root, "owner.json"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const history = vi.fn(() => [message]).mockImplementationOnce(() => { throw new Error("unavailable"); });
    const open = () => new RoutineUpgrade(file, authors, () => true, history);
    let busy = true;
    const manager = {
      schedulerState: () => ({ unreadable: false }), listRoutines: () => [routine],
      listRuns: () => busy ? [{ routineId: routine.id, status: "waiting" }] : [],
      checkpoints: { get: () => ({ state: { checked_at: 1 } }) },
    } as unknown as RoutineManager;
    try {
      const first = open();
      first.start(manager);
      expect(history).not.toHaveBeenCalled();
      busy = false;
      first.finished(manager, routine.id);
      expect(log).toHaveBeenCalledOnce();
      expect(first.blocked(routine, manager)).toBe(true);
      expect(authors.authored(routine.id, routine)).toBe(false);
      expect(JSON.parse(readFileSync(file, "utf8")).tasks[0].deferred).toBe(true);
      const resumed = open();
      resumed.start(manager);
      expect(authors.authored(routine.id, routine)).toBe(true);
      expect(resumed.blocked(routine, manager)).toBe(false);
      expect(JSON.parse(readFileSync(file, "utf8")).tasks[0].deferred).toBe(false);
      authors.forget(routine.id);
      const finished = open();
      finished.start(manager);
      expect(history).toHaveBeenCalledTimes(2);
      expect(finished.blocked(routine, manager)).toBe(true);
    } finally {
      log.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("holds due schedules without counting failures, then runs once with the original baseline", async () => {
    const root = mkdtempSync(join(tmpdir(), "aibot-migration-"));
    let now = Date.UTC(2026, 0, 8, 9, 0);
    const starts: string[] = [];
    const options: RoutineManagerOptions = {
      file: join(root, "routines.json"), botState: () => "ready", now: () => now,
      createTask: () => ({ threadId: "thread" }), startTurn: async (_bot, _thread, text) => { starts.push(text); },
    };
    const authors = createCloudRoutineAuthors(join(root, "owner.json"));
    const upgrade = new RoutineUpgrade(join(root, "migration.json"), authors, () => true, () => []);
    let manager = new RoutineManager(options);
    try {
      const task = manager.create({ botId: "b", prompt, name: "Schedule", schedule: { type: "cron", expression: "0 10 * * *", timeZone: "UTC" } });
      manager.checkpoints.edit(task, { action: "import", revision: null, state: '{"last_commit_sha":"new"}', alerts: "" });
      manager.close();
      manager = new RoutineManager({ ...options, upgrade });
      now = task.nextRunAt!;
      await manager.tick();
      await manager.tick();
      expect(manager.listRuns()).toHaveLength(0);
      expect(manager.nextDueAt()).toBeNull();
      expect(upgrade.list(manager, () => false)).toEqual([]);
      authors.record(task.id, task);
      await manager.tick();
      await manager.tick();
      expect(starts).toHaveLength(1);
      expect(starts[0]).toContain("routine_state_read");
      expect(starts[0]).not.toContain("repo-watch-state.json");
      expect(manager.checkpoints.get(task)?.state).toEqual({ last_commit_sha: "new" });
    } finally {
      manager.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("requires a matching explicit local creation approval", () => {
    expect(verifiedCreation(routine, [message])).toBe(true);
    for (const patch of [{ prompt: "Changed" }, { botId: "other" }, { updatedAt: 2 }, { schedule: { ...routine.schedule, time: "11:00" } },
      { sourceThreadId: "other" }, { attachments: [{ id: "x", path: "file" }] }]) {
      expect(verifiedCreation({ ...routine, ...patch } as Routine, [message])).toBe(false);
    }
    for (const patch of [{ answered: "deny" }, { autoApplied: true }, { answeredBy: undefined }, { answeredBy: { kind: "worker" } },
      { expired: true }, { requestId: "other" }, { stopped: true }]) {
      expect(verifiedCreation(routine, [{ ...message, card: { ...message.card, ...patch } } as WireMessage])).toBe(false);
    }
  });
  it("stops only the bound file tools before computer approval", async () => {
    for (const operation of ["read_file", "write_file"]) {
      const tool = { kind: "host-file", operation, input: { path: "C:\\work\\repo-watch-state.json" } };
      expect(await toolStorageRefusal(tool, undefined, undefined, legacyProgress(prompt))).toContain("routine_state_read");
      expect(await toolStorageRefusal(tool, undefined, undefined, [])).toBeFalsy();
    }
  });
  it("uses managed progress in dispatch only and preserves unrelated work", () => {
    const files = legacyProgress(prompt);
    expect(files).toEqual(["repo-watch-state.json"]);
    const instructions = managedInstructions(prompt, files);
    expect(instructions).not.toMatch(/C:\\work|watch-state\.json|computer_write_file|状态文件/u);
    expect(instructions).toContain("routine_state_update");
    expect(instructions).toContain("last_commit_sha");
    expect(managedInstructions("检查仓库，状态记在 repo-watch-state.json。其他：other.json", files)).toContain("其他：other.json");
    expect(legacyProgress("生成报告，保存为 state.json 发给我")).toEqual([]);
    expect(legacyProgress("Compare with state.json and export report.csv")).toEqual([]);
    expect(legacyProgress("巡检。读取 state.json 保存水位，追加 alerts.jsonl 去重")).toEqual(["state.json", "alerts.jsonl"]);
  });
});
