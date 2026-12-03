import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { findWindowsProof, needsReleaseEnvironment, windowsRuntime } from "./windows-regression.mjs";

const sha = "a".repeat(40);
const repository = "owner/ai-bot";
const runtime = "win22-20260101.1-X64-24.12.0";
const candidate = { repository, sha, runtime, currentRunId: "99", currentAttempt: "1" };

function fixture() {
  const run = { id: 12, run_attempt: 2, head_sha: sha, head_repository: { full_name: repository },
    event: "push", status: "completed", conclusion: "success", updated_at: "2026-01-01T00:00:00Z" };
  const runs = [run];
  const jobs = Array.from({ length: 8 }, (_, i) => ({ name: `windows-vitest (${i + 1})`, conclusion: "success",
    steps: [{ name: "Run Windows Vitest shard", conclusion: "success" }] }));
  const artifacts = jobs.map((_, i) => ({ name: `ai-bot-vitest-${i + 1}-${sha}-2-${runtime}`, expired: false, size_in_bytes: 512 }));
  const routes = new Map<string, unknown>([
    [`/actions/workflows/ai-bot-acceptance.yml/runs?head_sha=${sha}&per_page=100`, { workflow_runs: runs }],
    [`/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`, { workflow_runs: [] }],
    ["/actions/runs/12/attempts/2/jobs?per_page=100", { jobs }],
    ["/actions/runs/12/attempts/1/jobs?per_page=100", { jobs: [] }],
    ["/actions/runs/12/artifacts?per_page=100", { artifacts }],
  ]);
  const read = vi.fn(async (path: string) => {
    if (!routes.has(path)) throw new Error(`Unexpected GitHub request: ${path}`);
    return routes.get(path);
  });
  return { run, runs, jobs, artifacts, routes, read };
}

describe("Windows acceptance", () => {
  it("keeps normal changes in development CI and tests platform or suite changes in the release environment", () => {
    for (const file of ["docs/ci.md", "src/App.tsx", "server/conversation.ts"]) {
      expect(needsReleaseEnvironment([file]), file).toBe(false);
    }
    for (const file of [".github/workflows/ci.yml", "pnpm-lock.yaml", "vite.config.ts", "electron-builder.yml",
      "scripts/release/windows-regression.mjs", "server/testing/fixture.ts", "shared/require-supported-host.ts"]) {
      expect(needsReleaseEnvironment(["docs/ci.md", file]), file).toBe(true);
    }
    expect(needsReleaseEnvironment([])).toBe(true);
  });

  it("records the image, architecture and Node patch release on each runner", () => {
    const env = { ImageOS: "win22", ImageVersion: "20260101.1", RUNNER_ARCH: "X64" };
    expect(windowsRuntime(env, "24.12.0")).toBe(runtime);
    expect(windowsRuntime({ ...env, ImageVersion: "" }, "24.12.0")).toBe("");
  });

  it.each(["push", "workflow_dispatch"])("accepts eight completed shard reports from a %s", async event => {
    const { run, read } = fixture();
    run.event = event;
    expect(await findWindowsProof(candidate, read)).toEqual({ id: 12, attempt: 2 });
  });

  it.each(["push", "schedule", "workflow_dispatch"])("reuses the authoritative CI shards from %s without another full acceptance run", async event => {
    const { run, jobs, routes, read } = fixture();
    run.event = event;
    routes.set(`/actions/workflows/ai-bot-acceptance.yml/runs?head_sha=${sha}&per_page=100`, { workflow_runs: [] });
    routes.set(`/actions/workflows/ci.yml/runs?head_sha=${sha}&per_page=100`, { workflow_runs: [run] });
    jobs.forEach((job, i) => { job.name = `vitest (windows-2022, shard ${i + 1}/8)`; job.steps[0]!.name = "Run tests"; });
    expect(await findWindowsProof(candidate, read)).toEqual({ id: 12, attempt: 2 });
    jobs[0]!.name = "vitest (windows-2022, renderer tests 1/2)";
    expect(await findWindowsProof(candidate, read)).toBeUndefined();
  });

  it("retains the passing regression when the later installer job fails", async () => {
    const { run, jobs, read } = fixture();
    run.conclusion = "failure";
    jobs.push({ name: "windows", conclusion: "failure", steps: [] });
    expect(await findWindowsProof(candidate, read)).toEqual({ id: 12, attempt: 2 });
  });

  it.each([
    ["another SHA", { head_sha: "b".repeat(40) }], ["a fork", { head_repository: { full_name: "fork/ai-bot" } }],
    ["a PR merge", { event: "pull_request" }], ["the current run", { id: 99 }],
    ["an unfinished run", { status: "in_progress" }], ["a cancelled run", { conclusion: "cancelled" }],
  ])("rejects reports from %s", async (_reason, change) => {
    const { run, read } = fixture();
    Object.assign(run, change);
    expect(await findWindowsProof(candidate, read)).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each(["skipped", "failure"])("rejects a %s Vitest step even with eight reports", async conclusion => {
    const { jobs, read } = fixture();
    jobs[7]!.steps[0]!.conclusion = conclusion;
    expect(await findWindowsProof(candidate, read)).toBeUndefined();
  });

  it.each([
    { expired: true }, { size_in_bytes: 0 }, { name: `ai-bot-vitest-8-${sha}-1-${runtime}` },
    { name: `ai-bot-vitest-8-${sha}-2-win22-new-X64-24.12.0` }, { name: "ai-bot-acceptance-12-2" },
  ])("requires a current matching report for every shard", async change => {
    const { artifacts, read } = fixture();
    Object.assign(artifacts[7]!, change);
    expect(await findWindowsProof(candidate, read)).toBeUndefined();
  });

  it("traces skipped matrices to the original run and rejects an intervening failed shard", async () => {
    const { run, runs, routes, read } = fixture();
    const newer = { ...run, id: 15, run_attempt: 1, updated_at: "2026-01-02T00:00:00Z" };
    runs.push(newer);
    const path = "/actions/runs/15/attempts/1/jobs?per_page=100";
    routes.set(path, { jobs: [{ name: "windows-vitest", conclusion: "skipped" }] });
    expect(await findWindowsProof(candidate, read)).toEqual({ id: 12, attempt: 2 });
    newer.conclusion = "failure";
    routes.set(path, { jobs: [{ name: "windows-vitest (1)", conclusion: "failure" }] });
    expect(await findWindowsProof(candidate, read)).toBeUndefined();
  });

  it("finds the original full attempt after an installer-only retry, including a rerun of the current workflow", async () => {
    const { run, routes, read } = fixture();
    run.run_attempt = 3;
    routes.set("/actions/runs/12/attempts/3/jobs?per_page=100", { jobs: [{ name: "windows", conclusion: "success" }] });
    expect(await findWindowsProof(candidate, read)).toEqual({ id: 12, attempt: 2 });
    run.status = "in_progress";
    expect(await findWindowsProof({ ...candidate, currentRunId: "12", currentAttempt: "3" }, read)).toEqual({ id: 12, attempt: 2 });
  });

  it("does not combine passing shards from two attempts", async () => {
    const { jobs, routes, read } = fixture();
    const previous = jobs.splice(0, 4);
    routes.set("/actions/runs/12/attempts/1/jobs?per_page=100", { jobs: previous });
    expect(await findWindowsProof(candidate, read)).toBeUndefined();
  });

  it("plans from the integrated diff and runs the suite for a manual candidate or unreadable base", () => {
    const directory = mkdtempSync(join(tmpdir(), "ai-bot-windows-acceptance-"));
    const script = fileURLToPath(new URL("./windows-regression.mjs", import.meta.url));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
      "-c", "commit.gpgSign=false", ...args], { cwd: directory, encoding: "utf8" }).trim();
    try {
      git("init", "--quiet");
      git("commit", "--allow-empty", "-qm", "base");
      const base = git("rev-parse", "HEAD");
      mkdirSync(join(directory, "docs"));
      writeFileSync(join(directory, "docs", "ci.md"), "documentation");
      git("add", "docs/ci.md");
      git("commit", "-qm", "docs");
      const head = git("rev-parse", "HEAD");
      const eventPath = join(directory, "event.json");
      const outputPath = join(directory, "output");
      const hostEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(github_|gh_token$|image(os|version)$|runner_arch$)/i.test(key)));
      const env = { ...hostEnv, GITHUB_EVENT_PATH: eventPath, GITHUB_SHA: head, GITHUB_RUN_ID: "99",
        GITHUB_RUN_ATTEMPT: "1", GITHUB_STEP_SUMMARY: join(directory, "summary"), GITHUB_OUTPUT: outputPath,
        GITHUB_REPOSITORY: repository, GH_TOKEN: "", ImageOS: "win22", ImageVersion: "20260101.1", RUNNER_ARCH: "X64" };
      const mode = (eventName: string, payload: object) => {
        writeFileSync(eventPath, JSON.stringify(payload));
        writeFileSync(outputPath, "");
        execFileSync(process.execPath, [script], { cwd: directory, stdio: "pipe", env: { ...env, GITHUB_EVENT_NAME: eventName } });
        return readFileSync(outputPath, "utf8").split("\n")[0];
      };
      expect(mode("pull_request", { pull_request: { base: { sha: base } } })).toBe("mode=development");
      expect(mode("push", { before: base })).toBe("mode=development");
      expect(mode("push", { before: "b".repeat(40) })).toBe("mode=test");
      expect(mode("workflow_dispatch", {})).toBe("mode=test");
      writeFileSync(outputPath, "");
      execFileSync(process.execPath, [script, "report", "8"], { cwd: directory, env });
      expect(readFileSync(outputPath, "utf8").trim()).toBe(`name=ai-bot-vitest-8-${head}-1-${windowsRuntime(env)}`);

      const contextScript = fileURLToPath(new URL("./ci-context.mjs", import.meta.url));
      execFileSync(process.execPath, [contextScript], { cwd: directory,
        env: { ...env, AI_BOT_VITEST_SOURCE_RUN: "12", AI_BOT_VITEST_SOURCE_ATTEMPT: "2" } });
      const evidence = join(directory, ".aibot-scratch/verify-evidence/ai-bot-acceptance/context.json");
      expect(JSON.parse(readFileSync(evidence, "utf8"))).toMatchObject({ tested: head, runId: "99", reusedVitest: { runId: "12", attempt: "2" } });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
