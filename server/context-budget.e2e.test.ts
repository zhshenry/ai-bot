import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { removeTempDir } from "./testing/cleanup.ts";

it.each([{ flags: [] }, { flags: ["--ordinary"] }, { flags: ["--max-skills"] }])("keeps fresh Pi context below 12K with flags $flags", async ({ flags }) => {
  const output = mkdtempSync(join(tmpdir(), "aibot-context-budget-"));
  try {
    await promisify(execFile)(process.execPath, ["--experimental-strip-types", "scripts/verify-context-budget.ts", ...flags, "--output", output], {
      cwd: process.cwd(), timeout: 90_000, maxBuffer: 1024 * 1024,
    });
    const summary = JSON.parse(readFileSync(join(output, "summary.json"), "utf8"));
    expect(summary.dispatched.approxTokens).toBeLessThanOrEqual(12_000);
    expect(summary.dispatched.tools).toBe(24);
    expect(summary.dispatched.toolSchemaBytes).toBeLessThanOrEqual(21_000);
    expect(summary.dispatched.phoneTools).toBe(0);
    expect(summary.historyMessages).toBe(flags.includes("--ordinary") ? 1 : 0);
    const actual = readFileSync(join(output, "actual-request.json"), "utf8");
    const names = JSON.parse(actual).tools.map((tool: { function: { name: string } }) => tool.function.name);
    expect(names).not.toContain("request_workbuddy_history");
    expect(names).toContain("coding_threads");
    expect(names).toEqual(expect.arrayContaining(["mcp_search_tools", "mcp_describe_tool", "mcp_call_tool"]));
    expect(JSON.parse(actual).tools.some((tool: { function: { name: string } }) => tool.function.name.startsWith("data_"))).toBe(false);
    expect(actual).not.toContain("Only read this procedure when this skill is selected");
    if (flags.includes("--max-skills")) {
      expect(summary.sections.find((section: { id: string }) => section.id === "skills")).toMatchObject({ location: "system" });
      expect(actual).toContain("enabled skills omitted from this prompt index");
    }
  } finally { await removeTempDir(output); }
}, 120_000);
