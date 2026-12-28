import { afterEach, expect, it, vi } from "vitest";
import { TemporaryChrome } from "./temporary-chrome.ts";

afterEach(() => { vi.useRealTimers(); });

it("blocks a second grant on detach failure and retries cleanup on shutdown", async () => {
  const detach = vi.fn(async () => {}).mockRejectedValueOnce(new Error("busy"));
  const manager = new TemporaryChrome(() => "bot", detach);
  const lease = manager.connect("one", "chat", "mine")!;
  expect(await manager.disconnect(lease)).toBe(false);
  expect(manager.current("one", "chat")).toBeUndefined();
  expect(manager.connect("one", "chat", "mine")).toBeUndefined();
  await manager.closeAll();
  expect(detach).toHaveBeenCalledTimes(2);
  expect(manager.active()).toBe(false);
});

it("invalidates the old view before asynchronous detach and never recycles its authorization", async () => {
  let binding: string | undefined = "shared";
  const detach = vi.fn(async () => {});
  const manager = new TemporaryChrome(() => binding, detach);
  const first = manager.connect("one", "chat", "mine")!;
  expect(manager.current("two", "chat")).toBeUndefined();
  expect(manager.current("one", "other")).toBeUndefined();
  expect(manager.connect("two", "other", "mine")).toBeUndefined();
  binding = "different";
  expect(manager.current("one", "chat")).toBeUndefined();
  expect(manager.connect("one", "chat", "mine")).toBeUndefined();
  await vi.waitFor(() => expect(manager.active()).toBe(false));
  const next = manager.connect("one", "chat", "mine")!;
  expect(next.session).not.toBe(first.session);
  expect(next.view).not.toBe(first.view);
  manager.disconnect(first);
  expect(manager.current("one", "chat")).toBe(next);
  binding = undefined;
  expect(manager.current("one", "chat")).toBeUndefined();
  expect(detach.mock.calls).toEqual([[first.session], [next.session]]);
});

it("only the owning panel heartbeat extends authorization, never a tool call", () => {
  vi.useFakeTimers();
  const manager = new TemporaryChrome(() => "bot", async () => {});
  const lease = manager.connect("one", "chat", "mine")!;
  vi.advanceTimersByTime(60_000);
  manager.renew(lease);
  vi.advanceTimersByTime(60_000);
  expect(manager.current("one", "chat")).toBe(lease);
  vi.advanceTimersByTime(30_000);
  manager.renew(lease);
  expect(manager.current("one", "chat")).toBeUndefined();
});
