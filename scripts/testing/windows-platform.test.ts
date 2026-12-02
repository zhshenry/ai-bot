import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ALL_OS, ciOutputs, FULL_SCOPE } from "../ci-scope.mjs";

describe("Windows product validation", () => {
  it("keeps the complete end-to-end suite in the Windows shards", () => {
    const matrix = ciOutputs(FULL_SCOPE, ALL_OS).vitest_matrix.include;
    expect(matrix).toHaveLength(8);
    expect(new Set(matrix.map(row => row.os))).toEqual(new Set(["windows-latest"]));
    expect(new Set(matrix.map(row => row.e2e))).toEqual(new Set(["all"]));
    const acceptance = parse(readFileSync(new URL("../../.github/workflows/ai-bot-acceptance.yml", import.meta.url), "utf8"));
    expect(acceptance.jobs["windows-vitest"].env.AI_BOT_VITEST_E2E).toBe("all");
    expect(acceptance.jobs.windows.needs).toBe("windows-vitest");
  });

  it("does not schedule a Linux runner or ship Linux artifacts", () => {
    const directory = new URL("../../.github/workflows/", import.meta.url);
    for (const file of readdirSync(directory).filter(name => /\.ya?ml$/.test(name))) {
      const workflow = parse(readFileSync(new URL(file, directory), "utf8"));
      for (const job of Object.values(workflow.jobs) as { "runs-on"?: unknown; strategy?: unknown }[]) {
        expect(JSON.stringify([job["runs-on"], job.strategy]), file).not.toMatch(/ubuntu|linux|boat-xlarge/i);
      }
    }
    const builder = parse(readFileSync(new URL("../../electron-builder.yml", import.meta.url), "utf8"));
    for (const target of ["linux", "deb", "rpm", "appImage", "pacman", "snap"]) expect(builder).not.toHaveProperty(target);
  });
});
