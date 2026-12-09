import { expect, it, vi } from "vitest";
import { draftSummary, type SummaryEntry } from "./compaction-summary.ts";
import type { CompactionStats } from "../shared/compaction.ts";

const history: SummaryEntry[] = Array.from({ length: 5 }, (_, i) => ({ id: `source-${i}`, role: "user", text: "Fixture historical observation. ".repeat(100) }));
const valid = (prompt: string) => JSON.stringify({ goals: [{ text: "Keep the original task", sources: [JSON.parse(prompt.split("\n").find(line => line.startsWith('{"id":'))!).id] }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] });
const recovery = () => ({ state: { version: 1 as const, scope: "fixture", states: {}, retried: false }, save: vi.fn(), automatic: false });

it("finishes healthy segments whose combined duration exceeds one call deadline", async () => {
  vi.useFakeTimers();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(milliseconds => {
    const controller = new AbortController();setTimeout(() => controller.abort(new DOMException("Fixture deadline", "TimeoutError")), milliseconds);return controller.signal;
  });
  try {
    let report!: CompactionStats;
    const pending = draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, timeoutMs: 300_000, callTimeoutMs: 60_000,
      generateText: async prompt => { await new Promise(resolve => setTimeout(resolve, 25_000));return valid(prompt); }, onReport: value => { report = value; } });
    await vi.advanceTimersByTimeAsync(250_000);await pending;
    expect(report.fallback).toBeUndefined();expect(report.elapsedMs).toBeGreaterThan(60_000);expect(report.elapsedMs).toBeLessThan(300_000);
    expect(report.requests!.every(request => request.outcome === "valid")).toBe(true);
  } finally { timeout.mockRestore();vi.useRealTimers(); }
});

it("bounds each call independently and reports the phase instead of waiting for the whole budget", async () => {
  let report!: CompactionStats;
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, timeoutMs: 300, callTimeoutMs: 15,
    onReport: value => { report = value; }, generateText: () => new Promise(() => {}) });
  expect(report.fallback).toBe("timeout");expect(report.failureKind).toBe("call-timeout");
  expect(report.requests).toHaveLength(1);expect(report.requests![0]).toMatchObject({ phase: "segment", outcome: "timeout", responseReceived: false });
});

it("keeps the total deadline when every individual request is within its own deadline", async () => {
  vi.useFakeTimers();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(milliseconds => {
    const controller = new AbortController();setTimeout(() => controller.abort(new DOMException("Fixture deadline", "TimeoutError")), milliseconds);return controller.signal;
  });
  try {
    let report!: CompactionStats;
    const pending = draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, timeoutMs: 60_000, callTimeoutMs: 60_000,
      generateText: async prompt => { await new Promise(resolve => setTimeout(resolve, 25_000));return valid(prompt); }, onReport: value => { report = value; } });
    await vi.advanceTimersByTimeAsync(60_000);await pending;
    expect(report.failureKind).toBe("total-timeout");expect(report.elapsedMs).toBe(60_000);
    expect(report.completedSegments).toBeGreaterThan(0);expect(report.requests!.at(-1)!.outcome).toBe("timeout");
  } finally { timeout.mockRestore();vi.useRealTimers(); }
});

it("rechecks original sources even when the historical-summary prompt is unchanged", async () => {
  const checkpoint = recovery(), folded: SummaryEntry[] = [{ id: "historical-summary", role: "assistant", text: "fixture", priorSummary: "Previously cited source-0" }];
  const source: SummaryEntry = { id: "source-0", role: "user", text: "Original constraint" };
  const generateText = vi.fn(async () => JSON.stringify({ goals: [{ text: "Current constraint", sources: [source.id] }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] }));
  await draftSummary(folded, { signal: new AbortController().signal, recovery: checkpoint, sourceHistory: [source], generateText });
  let report!: CompactionStats;
  await draftSummary(folded, { signal: new AbortController().signal, recovery: checkpoint, sourceHistory: [{ ...source, text: "Corrected constraint" }], generateText, onReport: value => { report = value; } });
  expect(generateText).toHaveBeenCalledTimes(2);expect(report.reused).toBe(0);expect(report.fallback).toBeUndefined();
});

it("reuses validated pieces after failure without billing them again", async () => {
  const checkpoint = recovery();let report!: CompactionStats, calls = 0;
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, recovery: checkpoint,
    generateText: async prompt => { if (++calls === 2) throw new Error("fixture stopped");return valid(prompt); } });
  const generateText = vi.fn(async (prompt: string, options) => { options?.onUsage?.({ model: "fixture", input: 10 });return valid(prompt); });
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, recovery: checkpoint, generateText, onReport: value => { report = value; } });
  expect(report.reused).toBeGreaterThan(0);expect(report.usage).toHaveLength(generateText.mock.calls.length);
  expect(generateText.mock.calls[0]![0]).not.toContain('"id":"source-0"');
});

it("does not let another automatic delegation repeat a blocked identical summary request", async () => {
  const checkpoint = recovery(), generateText = vi.fn(async () => "invalid fixture JSON");
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, recovery: checkpoint, generateText });
  checkpoint.automatic = true;let report!: CompactionStats;
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, recovery: checkpoint, generateText, onReport: value => { report = value; } });
  expect(generateText).toHaveBeenCalledOnce();expect(report.fallback).toBe("paused");
});

it("accounts a returned but invalid answer and never stores it as validated progress", async () => {
  const checkpoint = recovery();let report!: CompactionStats;
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, recovery: checkpoint, retryTransient: true,
    generateText: async (_prompt, options) => { options?.onUsage?.({ model: "fixture", input: 29 });return "invalid fixture JSON"; }, onReport: value => { report = value; } });
  expect(report.usage[0]!.input).toBe(29);expect(report.requests![0]).toMatchObject({ responseReceived: true, outcome: "invalid" });
  expect(Object.keys(checkpoint.state.states)).toHaveLength(0);expect(report.calls).toBe(1);
});

it("retries only one transient request inside the same bounded operation", async () => {
  let report!: CompactionStats;const generateText = vi.fn(async (prompt: string) => { if (generateText.mock.calls.length === 1) throw Object.assign(new Error("fixture unavailable"), { status: 503 });return valid(prompt); });
  await draftSummary(history, { signal: new AbortController().signal, contextWindow: 10_000, retryTransient: true,
    generateText, onReport: value => { report = value; } });
  expect(report.fallback).toBeUndefined();expect(report.requests!.filter(request => request.outcome === "error")).toHaveLength(1);
  expect(report.calls).toBeGreaterThan(report.segments);
});
