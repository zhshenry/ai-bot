import { spawnSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { ciOutputs, FULL_SCOPE, MAIN_SCOPE, SELECTABLE_JOBS, selectCiScope, vitestMatrix } from "./ci-scope.mjs";
import { fullWindowsMatrix, preflightSteps, SOURCE_GUARDS } from "./release/preflight.mjs";
import rootConfig from "../vite.config.ts";

const workflow = parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8"));
const requiredRuntimeJobs = ["build", "vitest", "release-verification", "behavior-evals", "packaged-server", "windows-cua"];

function runGate(needs: Record<string, unknown>) {
  // Execute the actual gate, not a duplicate of its success/failure logic.
  const command = workflow.jobs.gate.steps[0].run as string;
  const script = command.match(/node --input-type=module -e '([\s\S]+)'/);
  expect(script).not.toBeNull();
  const check = spawnSync(process.execPath, ["--input-type=module", "-e", script![1]], {
    env: { ...process.env, NEEDS: JSON.stringify(needs) },
    encoding: "utf8",
    timeout: 5_000,
  });
  expect(check.error).toBeUndefined();
  return check;
}

/** The gate's needs when static selected `selected`: each required job ran exactly when selected. */
function gateNeeds(selected: string[]) {
  return {
    static: { result: "success", outputs: { jobs: JSON.stringify(selected) } },
    ...Object.fromEntries(requiredRuntimeJobs.map((job) => [job, { result: selected.includes(job) ? "success" : "skipped",
      ...(job === "release-verification" && selected.includes(job) ? {outputs: {plan1: "same", plan2: "same", plan3: "same"}} : {}) }])),
  };
}

describe("CI concurrency", () => {
  it("rejects a missing or divergent contract plan even if all jobs report success", () => {
    for (const plan3 of [undefined, "other"]) {
      expect(runGate({...gateNeeds(["release-verification"]),
        "release-verification": {result: "success", outputs: {plan1: "same", plan2: "same", plan3}}}).status).toBe(1);
    }
  });
  it("runs eval tests once in the full matrix and bounds the separate CLI checks", () => {
    const root = new URL("../", import.meta.url);
    const config = rootConfig as { test: { include: string[]; exclude: string[] } };
    const included = new Set(globSync(config.test.include, { cwd: root, exclude: config.test.exclude }));
    const evalFiles = globSync("tests/evals/**/*.test.ts", { cwd: root });
    expect(evalFiles.length).toBeGreaterThan(0);
    for (const file of evalFiles) expect(included.has(file), file).toBe(true);
    for (const scope of [MAIN_SCOPE, FULL_SCOPE, selectCiScope(["tests/evals/evals.test.ts"]), selectCiScope(["server/index.ts"])]) {
      expect(scope.checks).toContain("behavior-evals");
      expect(fullWindowsMatrix(ciOutputs(scope, ["windows-2022"]).vitest_matrix)).toBe(true);
    }
    const runs = workflow.jobs["behavior-evals"].steps.flatMap((step: { run?: string }) => step.run ? [step.run] : []);
    expect(runs.filter((run: string) => /\bvitest\b/.test(run))).toEqual([]);
    expect(runs).toContain("pnpm exec tsc -p tests/evals/tsconfig.json");
    expect(runs).toContain("pnpm eval --scenario dispatch-supersede");
    expect(runs).toContain("pnpm eval --golden --scenario golden-handoff");
    expect(runs.some((run: string) => run.includes("pnpm eval --live") && run.includes("live tier skipped"))).toBe(true);
    expect(JSON.parse(readFileSync(new URL("../tests/evals/scenarios/dispatch-supersede.json", import.meta.url), "utf8")).id).toBe("dispatch-supersede");
    expect(JSON.parse(readFileSync(new URL("../tests/evals/golden/scenarios/golden-handoff.json", import.meta.url), "utf8")).id).toBe("golden-handoff");
  });

  it("supersedes old PR checks but never cancels a running main or merge-queue run", () => {
    expect(workflow.on.push.branches).toEqual(["main", "dev"]);
    expect(workflow.on).toHaveProperty("merge_group");
    expect(workflow.concurrency["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
  });

  it("keeps main's pushes to one running and one waiting run, and gives every other run a group no push joins", () => {
    // One group for every main push: GitHub keeps the running run and only
    // the newest waiting one, so a burst of merges cannot pile up runs. A
    // merge group has its own ref; the nightly run and each manual run (the
    // release lane among them) are named by event and branch, so a push
    // never replaces one that is waiting.
    expect(workflow.concurrency.group).toBe(
      "ci-${{ github.event_name == 'merge_group' && github.event.merge_group.head_ref || github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || github.event_name == 'push' && github.ref || format('{0}-{1}', github.event_name, github.ref) }}",
    );
  });

  it("validates the model manifest before anything lands on main", () => {
    const steps = preflightSteps([], "approved-base");
    expect(steps.find(step => step.name === "model-manifest")?.args).toEqual(["scripts/check-model-manifest.mjs", "--against", "approved-base"]);
    expect(workflow.on.pull_request).toBeDefined();
  });

  it("runs the full lane every night", () => {
    expect(workflow.on.schedule).toEqual([{ cron: expect.stringMatching(/^\d+ \d+ \* \* \*$/) }]);
  });

  it("stops a closed PR's run by joining ci.yml's PR group", () => {
    const stop = parse(readFileSync(new URL("../.github/workflows/ci-stop-closed.yml", import.meta.url), "utf8"));
    expect(stop.on).toEqual({ pull_request: { types: ["closed"] } });
    expect(stop.concurrency).toEqual({ group: "ci-pr-${{ github.event.pull_request.number }}", "cancel-in-progress": true });
    // For pull_request events ci.yml's group expression reduces to pr-<number>.
    expect(workflow.concurrency.group).toContain("github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number)");
  });

  it("never lets a merged PR's stop run join main's group", () => {
    // A merged PR's closed event reports the base branch as github.ref, so a
    // ref-named group would cancel main's CI on every merge.
    const stop = parse(readFileSync(new URL("../.github/workflows/ci-stop-closed.yml", import.meta.url), "utf8"));
    expect(stop.concurrency.group).not.toContain("github.ref");
    expect(stop.concurrency.group).toContain("github.event.pull_request.number");
    expect(stop.permissions).toEqual({});
  });

  it("allows cancelled summary jobs to stop without skipping failure reporting", () => {
    expect(workflow.jobs.gate.if).toBe("${{ !cancelled() }}");
    expect(workflow.jobs.gate.needs).toEqual(["static", ...requiredRuntimeJobs]);
  });

  it("schedules one read-only final gate over the selected platform matrix", () => {
    expect(workflow.jobs.gate.name).toBe("CI");
    expect(workflow.jobs.gate.strategy).toBeUndefined();
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(workflow.jobs.vitest.strategy.matrix).toBe("${{ fromJSON(needs.static.outputs.vitest_matrix) }}");
    expect(workflow.jobs.vitest["timeout-minutes"]).toBe(35);

    expect(workflow.jobs.vitest["runs-on"]).toBe("${{ matrix.os }}");
  });

  it("runs each selected platform's own shards, and its e2e files, from ci-scope's matrix", () => {
    expect(workflow.jobs.static.outputs.vitest_matrix).toBe("${{ steps.scope.outputs.vitest_matrix }}");
    expect(workflow.jobs.vitest.name).toBe("vitest (${{ matrix.os }}, ${{ matrix.part }})");
    const run = (workflow.jobs.vitest.steps as { name?: string; run?: string; env?: Record<string, string> }[])
      .find((step) => step.name === "Run tests")!;
    expect(run.run).toContain("pnpm exec vitest run ${{ matrix.files }} --shard=${{ matrix.shard }}/${{ matrix.shards }} ");
    expect(run.run).toContain("--reporter=json");
    expect(run.env?.AI_BOT_VITEST_E2E).toBe("${{ matrix.e2e }}");
    expect(run.env?.AI_BOT_VITEST_SUBSET).toBe("${{ matrix.files }}");
    expect(run.env?.AI_BOT_VITEST_WORKERS).toBe("${{ matrix.workers }}");
    const { include } = vitestMatrix(["windows-2022"]);
    for (const os of ["windows-2022"]) {
      const shards = include.filter((entry) => entry.os === os);
      expect(shards.map((entry) => entry.shard)).toEqual(Array.from({ length: shards[0]!.shards }, (_, i) => i + 1));
      expect(new Set(shards.map((entry) => entry.e2e))).toEqual(new Set(["all"]));
    }
    const units = (workflow.jobs.vitest.steps as { name?: string; if?: string; "timeout-minutes"?: number }[]).find((step) => step.name === "Broker and Electron unit tests")!;
    expect(units["timeout-minutes"]).toBe(5);
    // Once per platform's full run, and beside the locale tests, never once per shard.
    expect(units.if).toBe("matrix.node_tests");
    // Browser jobs keep one job per platform, and the packaged server one per platform without the macOS smokes.
    expect(workflow.jobs["browser-identity"].strategy.matrix.os).toEqual(["windows-2022"]);
    expect(workflow.jobs["browser-driver"].strategy.matrix.os).toEqual(["windows-2022"]);
    expect(workflow.jobs["packaged-server"].strategy.matrix.os).toEqual(["windows-2022"]);
  });

  it("checks delegated approval modes on the receipt's work thread, not the selected sibling", () => {
    const smoke = readFileSync(new URL("./smoke-approval-modes.cjs", import.meta.url), "utf8");
    const delegated = smoke.slice(smoke.indexOf("const peerTarget ="), smoke.indexOf("const customCalls ="));
    expect(delegated).toContain("const peerWorkThreadId = peerResponse.body.receipts[0].threadId;");
    expect(delegated).toContain("assert.notEqual(peerWorkThreadId, peerThread.threadId);");
    expect(delegated).toContain("task.threadId === peerWorkThreadId)?.busy === false");
    expect(delegated).toContain("/tasks/${peerWorkThreadId}`");
    expect(delegated).toContain("assert.equal(askPeerResponse.body.receipts[0].threadId, peerWorkThreadId);");
    expect(delegated).toContain("/api/threads/${peerWorkThreadId}/messages");
    expect(delegated).toContain("/api/threads/${peerWorkThreadId}/respond");
    expect(delegated).toContain("const customThreadId = customResponse.body.receipts[0].threadId;");
    expect(delegated).toContain("/api/threads/${customThreadId}/messages");
    expect(delegated).toContain("/api/threads/${customThreadId}/respond");
    expect(delegated).not.toContain("pendingCard((await api(\"/api/bots\"))");
    expect(delegated).not.toContain("/tasks/${peerThread.threadId}`");
  });

  it("lets the scope read the previous commit's CI and a pull request's labels, and nothing more", () => {
    // ci-scope.mjs runs a push's docs- or version-only diff without the runtime
    // jobs only when the commit before it has its own green run, and a PR's
    // Windows jobs when it carries the windows label.
    expect(workflow.jobs.static.permissions).toEqual({ contents: "read", actions: "read", "pull-requests": "read" });
    const scope = workflow.jobs.static.steps.find((step: { id?: string }) => step.id === "scope");
    expect(scope.env).toEqual({ GH_TOKEN: "${{ github.token }}" });
    for (const [name, job] of Object.entries(workflow.jobs) as [string, { permissions?: unknown }][]) {
      if (name !== "static") expect(job.permissions, name).toBeUndefined();
    }
  });

  it("reports every known flaky test that needed a retry in the vitest job summary", () => {
    const steps = workflow.jobs.vitest.steps as { name?: string; run?: string; if?: string; env?: Record<string, string> }[];
    const tests = steps.findIndex((step) => step.name === "Run tests");
    const report = steps.findIndex((step) => step.run === "node scripts/testing/ci-retry-summary.mjs");
    expect(report).toBe(tests + 1);
    expect(steps[report]!.if).toBe("${{ !cancelled() }}");
    // The runner context exists only at step level, never in a job's env.
    expect(workflow.jobs.vitest.env).toBeUndefined();
    for (const step of [steps[tests]!, steps[report]!]) {
      expect(step.env?.AI_BOT_VITEST_RETRY_LOG).toBe("${{ runner.temp }}/vitest-retries.jsonl");
    }
    expect(readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8")).toContain('runner: "./scripts/testing/ci-retry-runner.ts"');
  });

  it.each(requiredRuntimeJobs)("fails closed for every required %s outcome when selected", (job) => {
    for (const result of ["success", "failure", "cancelled", "skipped"]) {
      const needs: Record<string, object> = gateNeeds(SELECTABLE_JOBS);
      const check = runGate({ ...needs, [job]: { ...needs[job], result } });
      expect(check.status, check.stderr).toBe(result === "success" ? 0 : 1);
    }
  });

  it("fails a broken source guard in static, before any runner is asked for", () => {
    const steps = workflow.jobs.static.steps as { name?: string; run?: string; if?: string; env?: Record<string, string> }[];
    const guards = steps.find((step) => step.name === "Release preflight")!;
    expect(guards.if).toBeUndefined();
    expect(guards.run).toBe("pnpm release:preflight");
    expect(guards.env?.AI_BOT_PREFLIGHT_PHASE).toBe("${{ contains(steps.scope.outputs.jobs, '\"release-verification\"') && 'quick' || 'full' }}");
    const job = workflow.jobs["release-verification"];
    const contracts = job.steps.find((step: {run?: string}) => step.run === "pnpm release:preflight --phase contracts");
    expect(job.needs).toBe("static");
    expect(job.strategy).toEqual({ "fail-fast": false, matrix: { shard: [1, 2, 3] } });
    expect(contracts.env.AI_BOT_CONTRACT_SHARD).toBe("${{ matrix.shard }}");
    expect(Object.keys(job.outputs)).toEqual(["plan1", "plan2", "plan3"]);
    expect(workflow.jobs.gate.steps[0].run).toContain("plan1 !== plan2 || plan1 !== plan3");
    expect(job.steps[0].with["fetch-depth"]).toBe(0);
    expect(workflow.jobs.gate.needs).toContain("release-verification");
    for (const key of ["AI_BOT_PREFLIGHT_MATRIX", "AI_BOT_PREFLIGHT_ALL", "AI_BOT_PREFLIGHT_BASE"]) {
      expect(contracts.env[key]).toBe(guards.env?.[key]?.replaceAll("steps.scope.", "needs.static."));
    }
    expect(guards.env?.AI_BOT_PREFLIGHT_MATRIX).toBe("${{ contains(steps.scope.outputs.jobs, '\"vitest\"') && steps.scope.outputs.vitest_matrix || '' }}");
    const named = SOURCE_GUARDS;
    // A name vitest cannot match would silently drop that guard.
    for (const path of named) expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(true);
    expect(named).toContain("src/locales/");
    expect(named).toContain("scripts/testing/file-size-ratchet.test.ts");
    // Before the slow checks, so a failed guard reports within a minute: typecheck and the build wait for static.
    expect(steps.some((step) => step.run === "pnpm typecheck")).toBe(false);
    expect(workflow.jobs.build.needs).toBe("static");
    // Every test the guards run stays in the suite: vitest's include has them, so the shards still deal them out.
    expect(workflow.jobs.vitest.needs).toBe("static");
  });

  it.each(requiredRuntimeJobs)("accepts %s skipped only when static left it out", (job) => {
    const others = SELECTABLE_JOBS.filter((name) => name !== job);
    expect(runGate(gateNeeds(others)).status).toBe(0);
    for (const result of ["success", "failure", "cancelled"]) {
      expect(runGate({ ...gateNeeds(others), [job]: { result } }).status).toBe(1);
    }
  });

  it("accepts every required job skipped on a docs-only PR, and nothing else", () => {
    expect(runGate(gateNeeds([])).status).toBe(0);
    for (const result of ["success", "failure", "cancelled"]) {
      expect(runGate({ ...gateNeeds([]), vitest: { result } }).status).toBe(1);
    }
  });

  it("rejects failed preflight and missing or malformed selection", () => {
    for (const result of ["failure", "cancelled", "skipped"]) {
      expect(runGate({ ...gateNeeds([]), static: { result, outputs: { jobs: "[]" } } }).status).toBe(1);
    }
    for (const jobs of ["", "yes", "true", "{}", "[1]", "null", '"vitest"']) {
      expect(runGate({ ...gateNeeds([]), static: { result: "success", outputs: { jobs } } }).status, jobs).toBe(1);
    }
    expect(runGate({ ...gateNeeds([]), static: { result: "success", outputs: {} } }).status).toBe(1);
  });

  it("always starts the workflow and validates selection and docs before fanout", () => {
    expect(workflow.on.pull_request).toBeNull();
    expect(workflow.jobs.static.if).toBeUndefined();
    expect(workflow.jobs.static.steps[0].with["fetch-depth"]).toBe(0);
    expect(workflow.jobs.static.steps.find((step: { id?: string }) => step.id === "scope").run).toBe("node scripts/ci-scope.mjs");
    expect(workflow.jobs.static.steps.find((step: { name?: string }) => step.name === "Release preflight").env.AI_BOT_PREFLIGHT_ALL)
      .toBe('${{ contains(steps.scope.outputs.jobs, \'"packaged-server"\') }}');
    expect(workflow.jobs.static.outputs).toEqual({
      jobs: "${{ steps.scope.outputs.jobs }}",
      vitest_os: "${{ steps.scope.outputs.vitest_os }}",
      vitest_matrix: "${{ steps.scope.outputs.vitest_matrix }}",
      packaged_server_os: "${{ steps.scope.outputs.packaged_server_os }}",
    });
    // The build job runs where the scope selects it, and static holds only what is quick and always runs.
    expect(workflow.jobs.build.if).toBe(`contains(needs.static.outputs.jobs, '"build"')`);
    const buildRuns = (workflow.jobs.build.steps as { run?: string }[]).map((step) => step.run).filter(Boolean);
    expect(buildRuns.slice(0, 4)).toEqual(["pnpm install --frozen-lockfile", "pnpm typecheck", "pnpm check:electron", "pnpm exec vite build"]);
    // Then the one test that needs root on a real kernel (the browsers' memory limit), which fails rather than skips there.
    expect(buildRuns).toHaveLength(4);
    for (const run of ["pnpm typecheck", "pnpm check:electron", "pnpm exec vite build"]) {
      expect((workflow.jobs.static.steps as { run?: string }[]).some((step) => step.run === run), run).toBe(false);
    }
    expect((workflow.jobs.static.steps as { if?: string }[]).some((step) => step.if?.includes("outputs.build"))).toBe(false);
    expect(workflow.jobs.static.steps.some((step: { run?: string }) => step.run === "pnpm release:preflight")).toBe(true);
    expect(preflightSteps([], undefined)[0].args).toEqual(expect.arrayContaining([
      "scripts/ci-scope.test.ts", "scripts/ci-workflow.test.ts", "scripts/release-ci.test.ts",
      "scripts/release/windows-regression.test.ts", "scripts/testing/verification-docs.test.ts",
    ]));
    for (const [name, job] of Object.entries(workflow.jobs) as [string, { needs?: string | string[]; if?: string }][]) {
      if (["static", "gate"].includes(name)) continue;
      // The one deploy job: after the control-plane checks, on main pushes only. It is
      // not part of the merge gate.
      if (name === "deploy-composio-broker") {
        expect(job.needs).toEqual(["control-plane"]);
        expect(job.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
        expect(workflow.jobs.gate.needs).not.toContain(name);
        // Without the Cloudflare token the deploy is skipped with a warning, not failed:
        // every step after the token check waits on it.
        const [check, ...rest] = job.steps as { id?: string; if?: string; env?: Record<string, string>; run?: string }[];
        expect(check.id).toBe("token");
        expect(check.env).toEqual({ CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN }}" });
        expect(check.run).toContain("::warning");
        for (const step of rest) expect(step.if).toBe("steps.token.outputs.present == 'true'");
        // The broker is typechecked and tested in the same checkout it deploys.
        const runs = rest.map((step) => step.run);
        const deploy = rest.findIndex((step) => (step as { uses?: string }).uses?.startsWith("cloudflare/wrangler-action@"));
        expect(runs.indexOf("pnpm broker:check")).toBeGreaterThan(-1);
        expect(runs.indexOf("pnpm broker:check")).toBeLessThan(deploy);
        expect(runs.indexOf("pnpm broker:test")).toBeGreaterThan(-1);
        expect(runs.indexOf("pnpm broker:test")).toBeLessThan(deploy);
        continue;
      }
      expect(job.needs).toBe("static");
      expect(job.if).toBe(`contains(needs.static.outputs.jobs, '"${name}"')`);
    }
    // ci-scope selects exactly the jobs the workflow has.
    expect(Object.keys(workflow.jobs).filter((name) => !["static", "gate", "deploy-composio-broker"].includes(name)).sort())
      .toEqual([...SELECTABLE_JOBS].sort());
  });

  it("pins every external action to a full commit SHA", () => {
    const uses = (Object.values(workflow.jobs) as { steps?: { uses?: string }[] }[])
      .flatMap((job) => job.steps ?? []).flatMap((step) => (step.uses && !step.uses.startsWith("./") ? [step.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
  });

  it("references existing test files and shards the renderer without parallel browsers on one runner", () => {
    const commands = Object.values(workflow.jobs).flatMap((job: any) => (job.steps ?? []).flatMap((step: any) => step.run ? [step.run as string] : []));
    for (const command of commands) {
      for (const [, file] of command.matchAll(/(?:^|\s)([\w./-]+\.test\.tsx?)(?=\s|$)/g)) {
        expect(existsSync(new URL("../" + file, import.meta.url)), file).toBe(true);
      }
    }
    expect(workflow.jobs["ui-smoke"].strategy).toEqual({ "fail-fast": false, matrix: { shard: [1, 2, 3] } });
    expect(commands.find(command => command.includes("control-ai-bot-ui.e2e.test.ts"))).toContain("--maxWorkers=1");
  });

  it("keeps the redundant Windows workflow available only for manual debugging", () => {
    const smoke = parse(readFileSync(new URL("../.github/workflows/shared-terminal-smoke.yml", import.meta.url), "utf8"));
    expect(smoke.on).toEqual({ workflow_dispatch: null });
    const commands = smoke.jobs.windows.steps.map((step: { run?: string }) => step.run);
    expect(commands).toContain("node --test electron/shared-computer-access.node-test.mjs");
    expect(commands).toContain("pnpm exec vitest run server/shared-computers.e2e.test.ts");
  });
});
