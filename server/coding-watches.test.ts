import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createCodingWatches, type WatchReading, type WatchTarget } from "./coding-watches.ts";

const source = { botId: "bot", threadId: "origin", application: "desktop" };
const task = { ...source, sessionId: "session" };
const running: WatchReading = { identity: "account/project/round-1", state: "running" };
const done: WatchReading = { ...running, state: "completed" };
const baseline = (sessionIds: string[]): WatchReading => ({ identity: "source/config", state: "unknown", sessionIds });
const day = 86_400_000;
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const read = vi.fn<(target: WatchTarget, signal: AbortSignal) => Promise<WatchReading | null>>();
const deliver = vi.fn();
let folder: string, file: string, watches: ReturnType<typeof createCodingWatches>;

function pendingRead() {
  let resolve!: (value: WatchReading) => void;
  const promise = new Promise<WatchReading>(done => { resolve = done; });
  return { promise, resolve };
}

function restart() {
  watches.dispose();
  watches = createCodingWatches({ file, read, deliver });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-21T00:00:00Z"));
  folder = mkdtempSync(join(tmpdir(), "ai-bot-coding-watches-"));
  file = join(folder, "state", "watches.json");
  read.mockReset().mockResolvedValue(running);
  deliver.mockReset();
  watches = createCodingWatches({ file, read, deliver });
});

afterEach(() => {
  watches.dispose();
  vi.useRealTimers();
  rmSync(folder, { recursive: true, force: true });
});

test("requires an active, verifiable round or a complete source before subscribing", async () => {
  for (const result of [null, done, { ...running, identity: "" }, { ...running, state: "idle" as const }]) {
    read.mockResolvedValueOnce(result);
    expect(await watches.start(task)).toBe(false);
  }
  read.mockRejectedValueOnce(new Error("offline"));
  expect(await watches.start(task)).toBe(false);
  expect(await watches.start(task, "wrong")).toBe(false);
  expect(await watches.start(source)).toBe(false);
  read.mockResolvedValueOnce(baseline([""]));
  expect(await watches.start(source)).toBe(false);
  expect(watches.has(task)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(deliver).not.toHaveBeenCalled();
});

test("cannot subscribe without durable state or after the first read times out", async () => {
  const pending = pendingRead();
  read.mockReturnValueOnce(pending.promise);
  const start = watches.start(task);
  await advance(8000);
  expect(await start).toBe(false);
  expect(read.mock.calls[0]![1].aborted).toBe(true);
  pending.resolve(running);
  writeFileSync(join(folder, "state"), "not a directory");
  expect(await watches.start(task)).toBe(false);
  expect(watches.has(task)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

test.each(["completed", "failed", "stopped", "idle", "unknown"] as const)("deduplicates reads, persists removal before reporting %s once", async state => {
  const started = await Promise.all([watches.start(task, "wrong"), watches.start(task, running.identity), watches.start({ ...task })]);
  expect(started).toEqual([false, true, true]);
  expect(await watches.start(task)).toBe(true);
  expect(await watches.start(task, "other")).toBe(false);
  expect(read).toHaveBeenCalledOnce();
  read.mockResolvedValueOnce({ ...running, state: "waiting" });
  await advance(15000);
  await advance(59999);
  expect(read).toHaveBeenCalledTimes(2);
  expect(deliver).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({ ...running, state });
  await advance(1);
  expect(watches.has(task)).toBe(false);
  restart();
  await advance(day);
  expect(deliver.mock.calls).toEqual([[task, ["idle", "unknown"].includes(state) ? "unverified" : state]]);
  expect(read).toHaveBeenCalledTimes(3);
});

test("restores only after initialization and never applies another round's result", async () => {
  await watches.start(task);
  restart();
  read.mockResolvedValueOnce({ ...done, identity: "other-round" });
  await advance(1999);
  expect(read).toHaveBeenCalledOnce();
  await advance(1);
  expect(deliver.mock.calls).toEqual([[task, "unverified"]]);
  expect(watches.has(task)).toBe(false);
});

test("recovers a missed completion in the original chat and does not replay it after another restart", async () => {
  const second = { ...task, sessionId: "second" };
  await watches.start(task);
  await watches.start(second);
  expect(readFileSync(file, "utf8")).not.toContain(running.identity);
  expect(watches.cancel(second)).toBe(true);
  read.mockResolvedValue(done);
  restart();
  await advance(2000);
  expect(deliver.mock.calls).toEqual([[task, "completed"]]);
  restart();
  await advance(day);
  expect(read).toHaveBeenCalledTimes(3);
  expect(deliver).toHaveBeenCalledOnce();
});

test("deduplicates source discoveries across reordering, missing pages and restart without storing the history", async () => {
  const target = { ...source, secret: "private input" };
  read.mockResolvedValueOnce({ ...baseline(["old A", "old B"]), token: "private payload" } as WatchReading);
  expect(await watches.start(target)).toBe(true);
  read.mockResolvedValueOnce(baseline(["old B"]));
  await advance(60000);
  read.mockResolvedValueOnce({ identity: "source/config", state: "unknown" });
  await advance(60000);
  expect(deliver).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(baseline(["old B", "old A", "new C", "new C", "new D"]));
  await advance(30000);
  expect(deliver.mock.calls).toEqual([[source, "discovered", 2]]);
  const stored = readFileSync(file, "utf8");
  expect(stored).not.toMatch(/old A|old B|new C|new D|private|source\/config/);
  restart();
  read.mockResolvedValueOnce(baseline(["new D", "old A", "new C"]));
  await advance(2000);
  expect(deliver).toHaveBeenCalledOnce();
  read.mockResolvedValueOnce({ ...baseline(["other"]), identity: "another-account" });
  await advance(60000);
  expect(deliver.mock.calls[1]).toEqual([source, "unverified"]);
  expect(watches.has(source)).toBe(false);
});

test("isolates chat and Bot authorization and silently retires revoked targets", async () => {
  const otherChat = { ...task, threadId: "other" }, otherBot = { ...task, botId: "second" };
  await Promise.all([watches.start(task), watches.start(otherChat), watches.start(otherBot)]);
  read.mockImplementation(async target => target.threadId === "other" ? done : null);
  await advance(15000);
  expect(deliver.mock.calls).toEqual([[otherChat, "completed"]]);
  expect(watches.has(task)).toBe(false);
  expect(watches.has(otherBot)).toBe(false);
});

test("invalidation cancels pending starts, ignores late reads, and does not affect another application", async () => {
  const pending = pendingRead();
  read.mockReturnValueOnce(pending.promise);
  const starting = watches.start(task);
  const other = { ...task, application: "cli" };
  await watches.start(other);
  watches.invalidate(task.application);
  expect(read.mock.calls[0]![1].aborted).toBe(true);
  expect(await starting).toBe(false);
  pending.resolve(done);
  await advance(15000);
  expect(watches.has(task)).toBe(false);
  expect(watches.has(other)).toBe(true);
  watches.invalidate("cli");
  restart();
  expect(watches.has(other)).toBe(false);
  expect(deliver).not.toHaveBeenCalled();
});

test.each(["cancel", "dispose", "invalidate"])("%s aborts in-flight reads and protects a replacement from the old response", async action => {
  await watches.start(task);
  const pending = pendingRead();
  read.mockReturnValueOnce(pending.promise);
  await advance(15000);
  if (action === "cancel") {
    expect(watches.cancel(task)).toBe(true);
    expect(watches.cancel(task)).toBe(false);
  } else if (action === "dispose") {
    watches.dispose();
    expect(await watches.start(task)).toBe(false);
    restart();
  } else watches.invalidate(task.application);
  expect(read.mock.calls[1]![1].aborted).toBe(true);
  await watches.start(task);
  pending.resolve(done);
  await advance(1);
  expect(deliver).not.toHaveBeenCalled();
  read.mockResolvedValueOnce({ ...running, state: "failed" });
  await advance(15000);
  expect(deliver.mock.calls).toEqual([[task, "failed"]]);
});

test("a timed out read cannot overwrite a newer result and errors back off to five minutes", async () => {
  await watches.start(task);
  const pending = pendingRead();
  read.mockReturnValueOnce(pending.promise).mockRejectedValue(new Error("offline"));
  await advance(15000 + 8000);
  expect(read.mock.calls[1]![1].aborted).toBe(true);
  for (const delay of [30000, 60000, 120000, 240000, 300000, 300000]) {
    const before = read.mock.calls.length;
    await advance(delay - 1);
    expect(read).toHaveBeenCalledTimes(before);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(before + 1);
  }
  read.mockResolvedValueOnce(running).mockResolvedValueOnce(done);
  await advance(300000);
  pending.resolve({ ...running, state: "stopped" });
  await advance(14999);
  expect(deliver).not.toHaveBeenCalled();
  await advance(1);
  expect(deliver.mock.calls).toEqual([[task, "completed"]]);
});

test.each(["valid", "revoked", "drift", "offline"])("expiry rechecks %s access and never treats a late response as success", async reason => {
  await watches.start(task);
  vi.setSystemTime(Date.now() + day - 1000);
  restart();
  if (reason === "revoked") read.mockResolvedValueOnce(null);
  if (reason === "drift") read.mockResolvedValueOnce({ ...done, identity: "another" });
  if (reason === "offline") read.mockRejectedValueOnce(new Error("offline"));
  await advance(1000);
  expect(deliver.mock.calls).toEqual(reason === "valid" ? [[task, "expired"]] : []);
  expect(watches.has(task)).toBe(false);
  restart();
  expect(watches.has(task)).toBe(false);
});

test("restart discards expired or damaged records without polling", async () => {
  await watches.start(task);
  vi.setSystemTime(Date.now() + day);
  restart();
  expect(watches.has(task)).toBe(false);
  writeFileSync(file, "{broken");
  restart();
  await advance(day);
  expect(read).toHaveBeenCalledOnce();
  expect(deliver).not.toHaveBeenCalled();
});
