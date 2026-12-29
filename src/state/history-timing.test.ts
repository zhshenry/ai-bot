import { afterEach, expect, it, vi } from "vitest";
import { historyCommitted, timeHistoryPage } from "./history-timing";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("separates automatic and scroll requests, recording timings and visibility without message data", () => {
  const log = vi.spyOn(console, "debug").mockImplementation(() => {});
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  const row = { id: "private-id", at: 0, kind: "text" as const, role: "bot" as const, text: "private-body" };
  const scroller = { getBoundingClientRect: () => ({ top: 0, bottom: 200 }) } as HTMLElement;
  const list = { isConnected: true, querySelectorAll: () => [
    { dataset: { mid: row.id }, getBoundingClientRect: () => ({ top: -80, bottom: -10, height: 70 }) },
  ] } as unknown as HTMLElement;
  timeHistoryPage(true)([row]);
  historyCommitted({ ...row }, scroller, list);
  frames.shift()!(0);
  expect(log).toHaveBeenCalledTimes(2);
  timeHistoryPage(false)([row]);
  historyCommitted(row, scroller, list);
  frames.shift()!(0);
  expect(log.mock.calls[0]?.[1]).toMatchObject({ phase: "request", source: "auto" });
  expect(log.mock.calls[3]?.[1]).toMatchObject({ phase: "response", source: "scroll", count: 1, requestMs: expect.any(Number) });
  expect(log.mock.calls[4]?.[1]).toMatchObject({
    phase: "frame", source: "scroll", commitMs: expect.any(Number), totalMs: expect.any(Number), textMounted: true, textInView: false,
  });
  timeHistoryPage(false)();
  expect(log.mock.calls.at(-1)?.[1]).toMatchObject({ phase: "failed", count: 0 });
  expect(JSON.stringify(log.mock.calls)).not.toContain("private-");
});
