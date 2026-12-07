import { readFileSync, rmSync } from "node:fs";
import { expect, it } from "vitest";
import { writeFixtureFailure } from "./fixture-diagnostics.ts";

it("retains correlated fixture failure details with bounded log text", () => {
  const file = writeFixtureFailure("diagnostic retention contract", { threadId: "fixture-thread", stderr: "x".repeat(70_000), provider: [{ turn: "fixture-turn", requestError: "connection reset" }] });
  try {
    const report = JSON.parse(readFileSync(file, "utf8"));
    expect(report.threadId).toBe("fixture-thread");
    expect(report.provider).toEqual([{ turn: "fixture-turn", requestError: "connection reset" }]);
    expect(report.stderr).toHaveLength(64_000);
    expect(file).toContain("ci-vitest");
  } finally { rmSync(file); }
});
