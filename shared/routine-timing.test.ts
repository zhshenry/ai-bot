import { describe, expect, it } from "vitest";
import { cleanRoutineTiming, defaultRoutineTiming, routineDispatchAt, ROUTINE_MIN_GAP_MS } from "./routine-timing";

describe("routine execution timing", () => {
  const nominal = Date.parse("2026-12-01T09:00:00+08:00");
  it("defaults one-time reminders to exact and recurring work to a symmetric window", () => {
    expect(defaultRoutineTiming(true)).toEqual({ type: "exact" });
    expect(defaultRoutineTiming(false)).toEqual({ type: "flexible", earlyMinutes: 15, lateMinutes: 15 });
    expect(routineDispatchAt({ nextRunAt: nominal })).toBe(nominal);
    expect(routineDispatchAt({ nextRunAt: null })).toBeNull();
  });
  it("rejects malformed and out-of-range timing instead of silently widening it", () => {
    for (const value of [null, [], { type: "exact", lateMinutes: 1 }, { type: "flexible", earlyMinutes: -1, lateMinutes: 0 }, { type: "flexible", earlyMinutes: 1.5, lateMinutes: 2 }, { type: "flexible", earlyMinutes: 0, lateMinutes: 1441 }]) expect(() => cleanRoutineTiming(value)).toThrow();
    expect(cleanRoutineTiming({ type: "flexible", earlyMinutes: 0, lateMinutes: 0 })).toEqual({ type: "flexible", earlyMinutes: 0, lateMinutes: 0 });
  });
  it("keeps dispatch inside the configured window and stable across reconstruction", () => {
    for (let index=0; index<100; index++) {
      const routine = { id: `r-${index}`, nextRunAt: nominal, timing: { type: "flexible" as const, earlyMinutes: 7, lateMinutes: 13 } };
      const due = routineDispatchAt(routine)!;
      expect(due).toBeGreaterThanOrEqual(nominal - 7 * 60_000);
      expect(due).toBeLessThanOrEqual(nominal + 13 * 60_000);
      expect(routineDispatchAt(JSON.parse(JSON.stringify(routine)))).toBe(due);
    }
  });
  it("disables either side independently and never dispatches before creation", () => {
    const base = { id: "r", nextRunAt: nominal };
    expect(routineDispatchAt({ ...base, timing: { type: "flexible", earlyMinutes: 0, lateMinutes: 15 } })).toBeGreaterThanOrEqual(nominal);
    expect(routineDispatchAt({ ...base, timing: { type: "flexible", earlyMinutes: 15, lateMinutes: 0 } })).toBeLessThanOrEqual(nominal);
    expect(routineDispatchAt({ ...base, createdAt: nominal, timing: { type: "flexible", earlyMinutes: 15, lateMinutes: 0 } })).toBe(nominal);
  });
  it("enforces five minutes between actual scheduled starts without blocking another bot's routine", () => {
    expect(routineDispatchAt({ id: "r", nextRunAt: nominal }, [{ routineId: "r", startedAt: nominal - 60_000, manual: false }])).toBe(nominal - 60_000 + ROUTINE_MIN_GAP_MS);
    expect(routineDispatchAt({ id: "r", nextRunAt: nominal }, [{ routineId: "other", startedAt: nominal, manual: false }])).toBe(nominal);
  });
  it("keeps the minimum gap after a clock rollback without holding a routine behind future timestamps", () => {
    const runs = [{ routineId: "r", startedAt: nominal + 86_400_000, manual: false },
      { routineId: "r", startedAt: nominal - 60_000, manual: false }];
    expect(routineDispatchAt({ id: "r", nextRunAt: nominal }, runs, nominal)).toBe(nominal - 60_000 + ROUTINE_MIN_GAP_MS);
    expect(routineDispatchAt({ id: "r", nextRunAt: nominal }, runs.slice(0, 1), nominal)).toBe(nominal);
  });
});
