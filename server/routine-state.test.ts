import { expect, it, vi } from "vitest";
import { RoutineStates, supportsRoutineState } from "./routine-state.ts";
import type { Routine, RoutineRun } from "./routines.ts";

const task = { id: "task", botId: "bot", prompt: "Check", target: "bot" } as Routine;
const run: RoutineRun = { id: "run", routineId: task.id, prompt: task.prompt, botId: task.botId, target: "bot", routineName: "Monitor",
  runOn: "maus", status: "completed", triggerSource: "schedule", scheduledFor: 1, createdAt: 1, manual: false };
function setup() {
  const persist = vi.fn();
  const states = new RoutineStates(persist);
  const read = (r = run) => states.call(r, "routine_state_read", {});
  const stage = (r = run) => states.call(r, "routine_state_update", { state_json: '{"n":1}' });
  return { states, persist, read, stage };
}

it("binds the state to this task, bot, instructions and a scheduled invocation", () => {
  expect(supportsRoutineState(run, task)).toBe(true);
  for (const change of [{ botId: "other" }, { routineId: "wrong" }, { prompt: "changed" }, { triggerSource: "webhook" as const }, { triggerSource: "api" as const }])
    expect(supportsRoutineState({ ...run, ...change }, task)).toBe(false);
  const { states, stage, read } = setup();
  expect(() => stage()).toThrow();
  expect(() => states.call(run, "routine_state_read", { routineId: "another" })).toThrow();
  read(); stage(); states.finish(run, task);
  expect(read({ ...run, id: "other", routineId: "another" })).toMatchObject({ initialized: false });
  expect(read({ ...run, id: "third", botId: "other" })).toMatchObject({ initialized: false });
});

it("rejects stale commits, changed definitions and incomplete results", () => {
  const { states, stage, read, persist } = setup();
  const stale = { ...run, id: "earlier" };
  read(stale); stage(stale); read(); stage(); states.finish(run, task);
  expect(() => states.finish(stale, task)).toThrow();
  read(); stage(); expect(() => states.finish(run, { ...task, prompt: "new" })).toThrow();
  for (const result of [{ status: "failed" as const }, { status: "cancelled" as const }, { partial: true }]) {
    read(); stage(); states.finish({ ...run, ...result }, task);
  }
  expect(persist).toHaveBeenCalledOnce();
});

it("deduplicates events and refuses arbitrary paths, oversized values and partial imports", () => {
  const { states, read, stage, persist } = setup();
  read();
  const entry = { key: "event", entry_json: '{"id":1}' };
  states.call(run, "routine_log_append", entry);
  expect(states.call(run, "routine_log_append", entry)).toEqual({ duplicate: true });
  expect(read()).toMatchObject({ keys: ["event"] });
  for (const args of [{ path: "state.json", state_json: "{}" }, { state_json: JSON.stringify({ data: "大".repeat(12000) }) }]) {
    read(); stage();
    expect(() => states.call(run, "routine_state_update", args)).toThrow();
    expect(() => states.finish(run, task)).toThrow();
  }
  expect(() => states.edit(task, { action: "import", revision: null, state: "{}", alerts: "{}\ninvalid" })).toThrow();
  expect(persist).not.toHaveBeenCalled();
});

it("imports legacy records only once and rolls back a reset on disk failure", () => {
  const { states, read, persist } = setup();
  const body = { action: "import", state: '\uFEFF{"cursor":17}', alerts: '{"id":"a"}\r\n{"key":"b"}\n{"id":42}\n', revision: null };
  states.edit(task, body);
  expect(read()).toMatchObject({ keys: ["a", "b", "42"], state: { cursor: 17 } });
  expect(() => states.edit(task, body)).toThrow();
  const saved = states.get(task)!;
  persist.mockImplementationOnce(() => { throw new Error("disk full"); });
  expect(() => states.edit(task, { action: "reset", revision: saved.revision })).toThrow();
  expect(states.get(task)).toEqual(saved);
});
