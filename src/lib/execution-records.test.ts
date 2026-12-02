import { describe, expect, it } from "vitest";
import type { ActivityRow } from "../../shared/activity";
import type { InspectorEntry } from "../../shared/inspector";
import type { TraceDetail, TraceTurn } from "../../shared/usage-trace";
import { executionEntries, executionSteps } from "./execution-records";

const start = Date.UTC(2026, 10, 27, 6, 32);
const turn = (patch: Partial<TraceTurn> = {}): TraceTurn => ({
  kind: "turn", id: "thread~turn", threadId: "thread", turnId: "turn", botId: "bot", botName: "AI Bot", model: "fixture", driverKind: "fixture",
  startedAt: start, endedAt: start + 10_000, timed: true, status: "ok", costUsd: null,
  tokens: { input: 0, cachedInput: 0, output: 0 }, usageStatus: "unavailable", children: [], ...patch,
});
const detail = (root: TraceTurn): TraceDetail => ({ turns: [root], root: {
  id: root.id, title: "Build", source: "person", startedAt: start, endedAt: start + 10_000, running: false, timed: true,
  bots: [{ id: "bot", name: "AI Bot" }], usageStatus: "unavailable", durationMs: 10_000, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 1, tools: 1, errors: 0,
} });
const row = (patch: Partial<ActivityRow> = {}): ActivityRow => ({ threadId: "thread", turnId: "turn", at: new Date(start + 1_000).toISOString(), tool: "shell", app: null, label: "Build", outcome: "allowed", ...patch });
const tool = { kind: "tool" as const, id: "tool", name: "shell", icon: "terminal" as const, startedAt: start + 1_000, endedAt: start + 3_000, status: "ok" as const, timedBy: "aibot" as const };

describe("one execution's human-readable steps", () => {
  it("shows one completed tool with its approval rather than repeating the same call", () => {
    const steps = executionSteps(detail(turn({ children: [tool] })), [row()]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ label: "Build", outcome: "ran", approved: true });
  });
  it("does not attach another turn's approval to an equal-time tool", () => {
    const steps = executionSteps(detail(turn({ children: [tool] })), [row({ turnId: "other" })]);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.approved).toBe(false);
  });
  it("retains pending and denied requests that never produced a tool span", () => {
    const steps = executionSteps(detail(turn()), [row({ outcome: "waiting" }), row({ tool: "delete", outcome: "denied", at: new Date(start + 2_000).toISOString() })]);
    expect(steps.map((step) => step.outcome)).toEqual(["waiting", "denied"]);
  });
  it("keeps a stopped tool stopped and preserves the redacted failure text", () => {
    const stopped = executionSteps(detail(turn({ children: [{ ...tool, status: "ended" }] })), []);
    expect(stopped[0]?.outcome).toBe("interrupted");
    const failed = executionSteps(detail(turn({ status: "error", children: [{ ...tool, status: "error", error: "exit code 1" }] })), []);
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ outcome: "failed", error: "exit code 1" });
  });
  it("keeps helper turns and their approvals under the same root without mixing thread identities", () => {
    const child = turn({ id: "helper~child", threadId: "helper", turnId: "child", botId: "helper", children: [tool] });
    const steps = executionSteps(detail(turn({ children: [tool, child] })), [row({ threadId: "helper", turnId: "child" })]);
    expect(steps).toHaveLength(2);
    expect(steps.map((step) => step.approved)).toEqual([false, true]);
  });
  it("does not infer a missing-turn approval belongs to an untimed execution", () => {
    const steps = executionSteps(detail(turn({ timed: false, children: [tool] })), [row({ turnId: undefined })]);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.approved).toBe(false);
  });
});

describe("technical detail scope", () => {
  const entry = (turnId: string, at = start + 1_000): InspectorEntry => ({ kind: "runtime", at: new Date(at).toISOString(), data: {
    type: "turn.started", threadId: "thread", turnId, createdAt: new Date(at).toISOString(), provider: "codex", eventId: turnId,
  } });
  it("uses turn identity before timestamps, keeping late events and excluding overlapping work", () => {
    const same = entry("turn", start + 60_000), other = entry("other");
    expect(executionEntries([same, other], { turnId: "turn", from: start, to: start + 10_000, timed: true })).toEqual([same]);
  });
  it("limits raw records to a known execution interval, never guessing an untimed interval", () => {
    const raw = (at: number): InspectorEntry => ({ kind: "native", at: new Date(at).toISOString(), data: { at: new Date(at).toISOString(), dir: "out", source: "fixture", msg: {} } });
    const inside = raw(start + 1_000), outside = raw(start + 20_000);
    expect(executionEntries([inside, outside], { from: start, to: start + 10_000, timed: true })).toEqual([inside]);
    expect(executionEntries([inside], { from: start, to: start + 10_000, timed: false })).toEqual([]);
  });
});
