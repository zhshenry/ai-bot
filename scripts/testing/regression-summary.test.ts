import { expect, it } from "vitest";
import { regressionSummary } from "./regression-summary.mjs";

it("distinguishes test timeouts from suite failures without quoting raw diagnostic data", () => {
  const summary = regressionSummary([{testResults: [
    {name: "a.ts", status: "failed", assertionResults: [{status: "failed", fullName: "poll", duration: 4001, failureMessages: ["Test timed out: fixture secret"]}]},
    {name: "b.ts", status: "failed", assertionResults: []},
  ]}]);
  expect(summary.failures).toEqual([{file: "a.ts", test: "poll", durationMs: 4001, kind: "timeout"}, {file: "b.ts", kind: "suite"}]);
});

it("reports full counts and measured slow files without merging attempts", () => {
  const report = (name: string, seconds: number, status = "passed") => ({ numPassedTests: 2, numFailedTests: status === "failed" ? 1 : 0,
    numPendingTests: 1, numTodoTests: 0, testResults: [{ name: `D:\\a\\ai-bot\\ai-bot\\${name}`, startTime: 1_000, endTime: 1_000 + seconds * 1000, status }] });
  const first = report("server/first.test.ts", 10), second = report("server/slow.test.ts", 25, "failed");
  expect(regressionSummary([first, second])).toMatchObject({ reports: 2, files: 2, passed: 4, failed: 1, pending: 2, todo: 0,
    slowest: [{ name: "server/slow.test.ts", seconds: 25, status: "failed" }, { name: "server/first.test.ts", seconds: 10, status: "passed" }] });
  expect(() => regressionSummary([first, first])).toThrow(/Duplicate test file/);
  expect(() => regressionSummary([])).toThrow(/At least one/);
  expect(() => regressionSummary([{}])).toThrow(/Vitest JSON/);
});
