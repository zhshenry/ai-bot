import { expect, it } from "vitest";
import "./server-line-packs.ts";
import { failureReport, routineEscalation } from "./routine-failure-report.ts";
import type { RoutineRun } from "./routines.ts";

function failed(at: number, botId = "A", patch: Partial<RoutineRun> = {}): RoutineRun {
  return {
    id: String(at), routineId: botId, routineName: "Check", botId, threadId: "execution", createdAt: at, scheduledFor: at,
    finishedAt: at, manual: false, status: "failed", target: "bot", runOn: "maus", error: "Provider failed", ...patch,
  };
}

it("explains the one expired GitHub approval and distinguishes confirmed instructions", () => {
  const run = failed(1, "A", { approvalTimeout: { tool: "mcp__github__list_commits", waitedMs: 900_000 } });
  const report = failureReport(run, run.error!, "zh-CN", true);
  expect(report).toContain("读取 GitHub 提交记录");
  expect(report).toContain("15 分钟");
  expect(report).toContain("指令尚未确认");
  expect(failureReport(run, run.error!, "zh", false)).not.toContain("指令尚未确认");
  expect(failureReport(run, run.error + " 3 runs in a row failed.", "zh", false)).toContain("降低运行频率");
  expect(failureReport(failed(2), "普通错误", "zh", false)).toBe("普通错误");
});

it("counts a consecutive failure once, resets on success, changed cause or changed approval tool", () => {
  const a = failed(1), b = failed(2), c = failed(3), d = failed(4);
  expect(routineEscalation(c, [c, a, b])).toEqual({ other: null });
  expect(routineEscalation(d, [d, a, c, b])).toBeUndefined();
  expect(routineEscalation(c, [a, { ...b, status: "completed" }])).toBeUndefined();
  expect(routineEscalation(c, [a, { ...b, error: "different" }])).toBeUndefined();
  expect(routineEscalation(c, [a, { ...b, approvalTimeout: { tool: "read", waitedMs: 2 } }])).toBeUndefined();
});

it("summarizes a shared failure by finish time once and excludes recovered, silent or outside sources", () => {
  const a = failed(1), b = failed(3_600_001, "B"), c = failed(3_600_002, "C");
  expect(routineEscalation(b, [a])).toEqual({ other: "A" });
  expect(routineEscalation(c, [a])).toBeUndefined();
  expect(routineEscalation(c, [failed(3), b])).toBeUndefined();
  expect(routineEscalation(b, [a, failed(3, "A", { status: "completed" })])).toBeUndefined();
  for (const patch of [{ deliver: "brief" }, { resultMode: "silent" }, { webhookId: "hook" }, { partial: true }] as const) {
    expect(routineEscalation(b, [{ ...a, ...patch }])).toBeUndefined();
    expect(routineEscalation({ ...b, ...patch }, [a])).toBeUndefined();
  }
});
