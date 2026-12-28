import { beforeEach, expect, test, vi } from "vitest";
import { oldAdapter, useQueryFixture } from "../testing/welink-query.ts";
import { WelinkReadBudget } from "./welink-read-budget.ts";
import { RoutineStates, routineSnapshots } from "../routine-state.ts";
import type { Routine, RoutineRun } from "../routines.ts";

beforeEach(() => useQueryFixture());

const task = { id: "job", botId: "bot", prompt: "Monitor", target: "bot" } as Routine;
const run = { id: "run", routineId: task.id, botId: task.botId, prompt: task.prompt, target: "bot", triggerSource: "schedule", status: "completed" } as RoutineRun;
const request = { service: "im", subcommand: "check-conversations", args: ["user:a", "group:900719925474099312"] };
const sig = new AbortController().signal;
const page = (ids: string[], conversation = "user:a", nextCursor: string | null = null) => ({ ok: true, text: JSON.stringify({
  kind: "welink-messages", conversation, items: ids.map(raw => ({ id: raw.replace("!", ""), version: "v" + raw, time: 123, preview: "private-" + raw, ref: "ref-" + raw })),
  coverage: { complete: !nextCursor }, nextCursor,
}) });
const scan = async (read: (args: Record<string, unknown>) => Promise<ReturnType<typeof page>>, states?: RoutineStates, scope = "account", signal = sig, targets = ["user:a"]) =>
  JSON.parse((await new WelinkReadBudget(undefined, states?.welinkProgress(run)).run(scope, "WELINK_READ", { ...request, args: targets }, signal, read)).text);

test("unified history pages a dated range, preserves old single queries and never updates incremental progress", async () => {
  const states = new RoutineStates(() => {});
  const budget = new WelinkReadBudget(undefined, states.welinkProgress(run));
  const single = { service: "im", subcommand: "query-history-message", args: ["--user-account","a"] };
  const range = { start: "2026-12-01T00:00:00Z", end: "2026-12-02T00:00:00Z" };
  const history = { service: "im", subcommand: "query-history-message", messages: { ...range, targets: ["user:a"], mode: "history" } };
  const read = vi.fn(async () => page(["1"])).mockResolvedValueOnce(page(["4","3","2"], "user:a", "next"));
  const result = await budget.run("account", "WELINK_READ", history, sig, read);
  expect(JSON.parse(result.text)).toMatchObject({ progress: "none", chats: [{ mode: "history", items: [{ id: "4" }, { id: "3" }, { id: "2" }, { id: "1" }] }] });
  expect(read).toHaveBeenNthCalledWith(2, expect.objectContaining({ messages: { ...range, singlePage: true, cursor: "next" } }), expect.any(AbortSignal));
  expect((await budget.run("account", "WELINK_READ", { ...history, args: single.args }, sig, read)).ok).toBe(false);
  expect((await budget.run("account", "WELINK_READ", { ...history, messages: { mode: "history", targets: ["user:a"] } }, sig, read)).ok).toBe(false);
  useQueryFixture(oldAdapter, "1.0.0");
  expect((await budget.run("account", "WELINK_READ", history, sig, read)).ok).toBe(false);
  expect(read).toHaveBeenCalledTimes(2);
  expect((await budget.run("account", "WELINK_READ", single, sig, read)).ok).toBe(true);
  expect(read).toHaveBeenLastCalledWith(single, sig);
  states.finish(run, task);
  expect(states.get(task)).toBeUndefined();
});

test("one batch uses fresh serial reads for exact targets, with no persistent chat baseline", async () => {
  const read = vi.fn(async () => page(["3"])).mockResolvedValueOnce(page(["1"])).mockResolvedValueOnce(page(["2"], request.args[1]));
  const value = await scan(read, undefined, "account", sig, request.args);
  expect(read.mock.calls).toEqual([["--user-account", "a"], ["--group-id", "900719925474099312"]].map(args => [
    { service: "im", subcommand: "query-history-message", args: [...args, "--query-count", "3"], messages: { refresh: true } }, expect.any(AbortSignal),
  ]));
  expect(value).toMatchObject({ coverage: { complete: true }, progress: "none", chats: [{ mode: "latest" }, { mode: "latest" }] });
});

test("a completed routine persists overlap without bodies, finds edits and paged additions, isolates accounts and rolls back incomplete runs", async () => {
  const states = new RoutineStates(() => {});
  expect(await scan(async () => page(["3","2","1"], "user:a", "older"), states)).toMatchObject({ progress: "staged" });
  expect(states.get(task)).toBeUndefined();
  states.finish(run, task);
  const disk = JSON.stringify(states.rows([task]));
  expect(disk).not.toMatch(/private-|ref-|user:a/);
  states.load(routineSnapshots.parse(JSON.parse(disk)));
  const read = vi.fn(async (args: Record<string, unknown>) => {
    if ((args.messages as { cursor?: string }).cursor) {
      expect(args.messages).toEqual({ cursor: "next" });
      return page(["4","3","2!"]);
    }
    return page(["6","5","4"], "user:a", "next");
  });
  const delta = await scan(read, states);
  expect(delta.chats[0].items.map((item: { id: string }) => item.id)).toEqual(["6","5","4","2"]);
  expect(delta.chats[0].items[3].change).toBe("edited");
  states.finish({ ...run, partial: true }, task);
  expect((await scan(async () => page(["3","2","1"]), states)).chats[0].items).toEqual([]);
  expect((await scan(async () => page(["3"]), states, "other")).chats[0].mode).toBe("latest");
  states.finish({ ...run, status: "failed" }, task);
  expect(JSON.stringify(states.rows([task]))).toBe(disk);
  expect(await scan(async () => page(["9"]), states)).toMatchObject({ coverage: { complete: false }, progress: "none" });
  states.finish(run, task);
  expect(JSON.stringify(states.rows([task]))).toBe(disk);
});

test("an empty baseline pages the first arrivals, then stalls and failed siblings cannot advance it", async () => {
  const states = new RoutineStates(() => {});
  await scan(async () => page([]), states);
  states.finish(run, task);
  const first = states.get(task);
  const stalled = await scan(async () => page(["5","4","3"], "user:a", "next"), states);
  expect(stalled).toMatchObject({ coverage: { complete: false, reason: "cursor-stalled" }, unchecked: ["user:a"] });
  const partial = await scan(async () => page(["2","1"]), states, "account", sig, request.args);
  expect(partial).toMatchObject({ coverage: { complete: false, reason: "unexpected-page" }, unchecked: [request.args[1]], progress: "none" });
  states.finish(run, task);
  expect(states.get(task)).toEqual(first);
  const current = await scan(async args => (args.messages as { cursor?: string }).cursor ? page(["3","2","1"]) : page(["5","4","3"], "user:a", "next"), states);
  expect(current.chats[0].items).toHaveLength(5);
  states.call(run, "routine_state_update", { state_json: '{"custom":1}' });
  states.finish(run, task);
  expect(states.get(task)?.state).toEqual({ custom: 1 });
  expect((await scan(async () => page(["5","4","3"]), states)).chats[0].items).toEqual([]);
});

test("invalid scopes, rate limits, cancellation and insufficient budget cannot silently advance checks", async () => {
  const read = vi.fn(async () => ({ ok: false, text: JSON.stringify({ error: { code: "rate_limited" } }) }));
  for (const ids of [[], ["group:-1"], ["user:a","user:a"], ["user:--flag"], Array.from({ length: 21 }, (_, i) => "group:" + i)]) {
    expect(await scan(read, undefined, "account", sig, ids)).toMatchObject({ error: { code: "invalid_arguments" } });
  }
  expect(read).not.toHaveBeenCalled();
  const states = new RoutineStates(() => {});
  expect(await scan(read, states, "account", sig, request.args)).toMatchObject({ coverage: { complete: false, reason: "rate_limited" }, progress: "none" });
  expect(read).toHaveBeenCalledTimes(1);
  const controller = new AbortController();
  await expect(scan(async () => { controller.abort(); return page(["2"]); }, states, "account", controller.signal)).rejects.toThrow();
  const budget = new WelinkReadBudget(() => 500, states.welinkProgress(run));
  const result = await budget.run("account", "WELINK_READ", request, sig, async () => page(["2".repeat(1000)]));
  expect(JSON.parse(result.text).coverage.complete).toBe(false);
  states.finish(run, task);
  expect(states.get(task)).toBeUndefined();
});
