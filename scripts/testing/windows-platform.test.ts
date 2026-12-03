import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ALL_OS, ciOutputs, FULL_SCOPE } from "../ci-scope.mjs";

describe("Windows product validation", () => {
  it("keeps the complete end-to-end suite in the Windows shards", () => {
    const matrix = ciOutputs(FULL_SCOPE, ALL_OS).vitest_matrix.include;
    expect(matrix).toHaveLength(8);
    expect(new Set(matrix.map(row => row.os))).toEqual(new Set(["windows-2022"]));
    expect(new Set(matrix.map(row => row.e2e))).toEqual(new Set(["all"]));
    const acceptance = parse(readFileSync(new URL("../../.github/workflows/ai-bot-acceptance.yml", import.meta.url), "utf8"));
    expect(acceptance.on).toEqual({ workflow_dispatch: null });
    const ci = parse(readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"));
    expect(ci.jobs.vitest.steps.find((step: { id?: string }) => step.id === "report")?.if).toContain("matrix.files == ''");
    expect(ci.jobs.vitest.steps.find((step: { uses?: string }) => step.uses === "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a")?.with["retention-days"]).toBe(3);
    const shards = acceptance.jobs["windows-vitest"];
    expect(shards.env.AI_BOT_VITEST_E2E).toBe("all");
    expect(shards.strategy.matrix.shard).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shards.name).toBe("windows-vitest (${{ matrix.shard }})");
    expect(shards.steps.find((step: { name?: string }) => step.name === "Run Windows Vitest shard")?.run)
      .toContain("vitest run --shard=${{ matrix.shard }}/8");
    expect(shards.if).toBe("needs.regression-plan.outputs.mode == 'test'");
    const installer = acceptance.jobs.windows;
    expect(installer.needs).toEqual(["regression-plan", "windows-vitest"]);
    expect(installer.if).toContain("!cancelled() && needs.regression-plan.result == 'success'");
    expect(installer.if).toContain("needs.regression-plan.outputs.mode == 'test' && needs.windows-vitest.result == 'success'");
    expect(installer.if).toContain("needs.regression-plan.outputs.mode == 'reuse' && needs.windows-vitest.result == 'skipped'");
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
