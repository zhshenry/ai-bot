import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { runRelease, RELEASE_STEPS, validatePlan } from "./run-release.mjs";
import { command, hash } from "./runner-io.mjs";

const project = resolve(import.meta.dirname, "../..");
function plan() { return {tag: "v1.2.3-rc.2", candidate: "a".repeat(40), base: "b".repeat(40), ciRun: 10,
  handoffs: ["receipt.json"], fromVersions: ["1.2.3-rc.1", "1.2.2"], closing: {root: "fixture", documents: [{path: "docs/release.md", template: "release.md", templateSha256: "e".repeat(64), expectedSha256: null}]}}; }
function fixture(options = {}) {
  const state = {}, events = [], runs = new Map(), dispatches = [], saves = [];
  let serial = 100, publicWaits = 0, releasePublic;
  const expectedPublicWaits = options.uncertainPublic ? 2 : 3;
  const ready = new Promise(resolve => {releasePublic = resolve;});
  const driver = {
    authorize: async () => {events.push("authorize");},
    handoffs: async () => {events.push("handoffs"); return [{scope: "fixture"}];},
    checkHandoffs: async () => {}, preflight: async () => {events.push("preflight");},
    windows: async () => {events.push("windows"); return {runId: 10, attempt: 1};}, checkWindows: async () => {},
    tag: async () => {events.push("tag");},
    build: async () => {events.push("build"); return [{sha256: "c".repeat(64)}];}, checkAssets: async () => {},
    upload: async () => {events.push("upload");},
    findVerification: async request => runs.get(request.id),
    dispatchVerification: async request => {
      assert.ok(state.requests[request.inputs.channel === "draft" ? "draft" : request.inputs.upgrade ? `upgrade-${request.inputs.from_tag.slice(1)}` : "published"]);
      events.push(`dispatch-${request.inputs.channel}-${Boolean(request.inputs.upgrade)}`);
      dispatches.push(request.id); runs.set(request.id, serial++);
      if (options.uncertain && request.inputs.channel === "draft") {options.uncertain = false; throw new Error("connection closed after dispatch");}
      if (options.uncertainPublic && request.inputs.channel === "published" && !request.inputs.upgrade) {options.uncertainPublic = false; throw new Error("public dispatch response lost");}
    },
    waitVerification: async id => {
      if (id === 100) return;
      publicWaits++;
      if (publicWaits >= expectedPublicWaits) releasePublic();
      await ready;
    },
    acceptDraft: async id => {events.push("draft"); return {runId: id, bundleSha256: "d".repeat(64)};},
    publish: async () => {events.push("publish");},
    acceptPublic: async (id, upgrades) => {
      assert.equal(upgrades.length, 2); assert.ok(id > 100); events.push("public");
      if (options.acceptFailure) {options.acceptFailure = false; throw new Error("receipt download interrupted");}
      return {id, upgrades};
    },
    close: async () => {events.push("close"); return {ci: {status: "passed"}};},
    authorizeCleanup: async () => {},
    cleanup: async () => {events.push("cleanup");},
  };
  return {plan: plan(), state, driver, events, dispatches, saves, save: value => saves.push(structuredClone(value))};
}

test("cloud preflight overlaps CI and both must pass before tagging", {timeout: 5000}, async () => {
  for (const failure of ["preflight", "windows", null]) {
    const f = fixture();
    const ready = Promise.withResolvers();
    f.driver.preflight = async () => {
      await ready.promise;
      if (failure === "preflight") throw new Error("preflight stopped");
    };
    f.driver.windows = async () => {
      ready.resolve();
      if (failure === "windows") throw new Error("windows stopped");
      return {runId: 10, attempt: 1};
    };
    const result = runRelease({...f, parallelGates: true});
    if (failure) {
      await assert.rejects(result, /stopped/);
      assert.equal(f.state.steps[failure].status, "failed");
      assert.ok(!f.events.includes("tag"));
    } else {
      await result;
      assert.equal(f.state.status, "complete");
    }
  }
});

test("the complete release orders gates and runs all three public verifications concurrently", {timeout: 10_000}, async () => {
  const f = fixture(); await runRelease(f);
  assert.equal(f.state.status, "complete");
  assert.deepEqual(Object.keys(f.state.steps), RELEASE_STEPS);
  assert.ok(f.events.indexOf("windows") < f.events.indexOf("handoffs"));
  assert.ok(f.events.indexOf("handoffs") < f.events.indexOf("tag"));
  assert.ok(f.state.elapsedMs >= 0 && Object.values(f.state.steps).every(row => row.durationMs >= 0));
  for (const [before, after] of [["preflight", "windows"], ["windows", "tag"], ["tag", "build"], ["upload", "draft"], ["draft", "publish"], ["public", "close"], ["close", "cleanup"]]) assert.ok(f.events.indexOf(before) < f.events.indexOf(after));
  assert.equal(f.dispatches.length, 4); assert.equal(new Set(f.dispatches).size, 4);
  assert.ok(f.saves.some(saved => saved.requests.draft?.status === "dispatching" && !saved.requests.draft.runId));
});

test("receipt failure resumes the same assets and same workflow IDs without another build or dispatch", {timeout: 10_000}, async () => {
  const f = fixture({acceptFailure: true});
  await assert.rejects(runRelease(f), /receipt download interrupted/);
  assert.equal(f.events.includes("close"), false); assert.equal(f.state.steps.public.status, "failed");
  const ids = [...f.dispatches]; await runRelease(f);
  assert.equal(f.state.status, "complete"); assert.deepEqual(f.dispatches, ids);
  assert.equal(f.state.rework[0].reason, "receipt download interrupted");
  assert.equal(f.state.rework[0].step, "public");
  assert.equal(f.events.filter(event => event === "build").length, 1);
  assert.equal(f.events.filter(event => event === "publish").length, 1);
});

test("an uncertain POST reconciles its saved request identity and is never sent twice", {timeout: 10_000}, async () => {
  const f = fixture({uncertain: true});
  await assert.rejects(runRelease(f), /connection closed/);
  assert.equal(f.state.requests.draft.status, "dispatching");
  await runRelease(f); assert.equal(f.state.status, "complete");
  assert.equal(f.dispatches.filter(id => id === f.state.requests.draft.id).length, 1);
});

test("unknown dispatch outcome without a visible run remains blocked without redispatching", async () => {
  const f = fixture(); f.driver.findVerification = async () => undefined;
  await assert.rejects(runRelease(f), /not visible/);
  const attempts = f.dispatches.length;
  await assert.rejects(runRelease(f), /without dispatching it again/);
  assert.equal(f.dispatches.length, attempts);
});

test("parallel dispatch failure settles every other state write before the release can resume", {timeout: 10_000}, async () => {
  const f = fixture({uncertainPublic: true});
  await assert.rejects(runRelease(f), /public dispatch response lost/);
  assert.ok(f.state.requests["upgrade-1.2.3-rc.1"].runId);
  assert.ok(f.state.requests["upgrade-1.2.2"].runId);
  const dispatched = [...f.dispatches];
  await runRelease(f); assert.equal(f.state.status, "complete"); assert.deepEqual(f.dispatches, dispatched);
});

test("a failed CI cannot tag or build, and an interrupted build is not rebuilt automatically", async () => {
  const stale = fixture();
  stale.driver.checkHandoffs = async () => { throw new Error("stale handoff"); };
  await assert.rejects(runRelease(stale), /stale handoff/);
  assert.equal(stale.events.includes("tag"), false);
  const f = fixture(); f.driver.windows = async () => {throw new Error("full regression failed");};
  await assert.rejects(runRelease(f), /full regression failed/);
  assert.equal(f.events.includes("tag"), false); assert.equal(f.events.includes("build"), false);
  const second = fixture(); second.driver.build = async () => {second.events.push("build"); throw new Error("build interrupted");};
  await assert.rejects(runRelease(second), /build interrupted/);
  await assert.rejects(runRelease(second), /do not rebuild/);
  assert.equal(second.events.filter(event => event === "build").length, 1);
});

test("candidate or plan drift is rejected on resume, and completed state performs no new mutation", async () => {
  const f = fixture({uncertain: true}); await assert.rejects(runRelease(f));
  await assert.rejects(runRelease({...f, plan: {...f.plan, candidate: "c".repeat(40)}}), /plan changed/);
  await runRelease(f);
  const before = [...f.events]; await runRelease(f); assert.deepEqual(f.events, before);
});

test("cleanup interruption resumes after the release checkout is gone without reopening earlier stages", async () => {
  const f = fixture(); let cleanups = 0;
  f.driver.cleanup = async () => {if (++cleanups === 1) throw new Error("checkout removed but completion interrupted");};
  await assert.rejects(runRelease(f), /completion interrupted/);
  for (const name of ["authorize", "checkHandoffs", "checkWindows", "checkAssets"]) f.driver[name] = async () => {throw new Error("release checkout no longer exists");};
  await runRelease(f); assert.equal(f.state.status, "complete"); assert.equal(cleanups, 2);
  assert.equal(f.events.filter(event => event === "build").length, 1);
});

test("workflow request identity is carried by the actual verification workflow without increasing permissions", () => {
  const workflow = parse(readFileSync(join(project, ".github/workflows/ai-bot-release-verification.yml"), "utf8"));
  assert.ok(workflow["run-name"].endsWith("${{ inputs.request_id }}"));
  assert.equal(workflow.on.workflow_dispatch.inputs.request_id.type, "string");
  assert.deepEqual(workflow.permissions, {contents: "read"});
  assert.equal(workflow.jobs["downloaded-installer"].permissions.contents, "write");
});

test("the CLI plan is read-only and execution still needs an exact authorized production candidate", async t => {
  const parent = join(project, ".aibot-scratch/verify-evidence"); mkdirSync(parent, {recursive: true});
  const root = mkdtempSync(join(parent, "release-plan-test-")); t.after(() => rmSync(root, {recursive: true, force: true}));
  const input = plan(); input.closing.root = root;
  const file = join(root, "plan.json"); writeFileSync(file, JSON.stringify(input));
  const output = await command(project, ["node", "scripts/release/run-release.mjs", "--plan", file]);
  assert.match(output, /Plan only/); assert.equal(existsSync(join(root, ".aibot-scratch")), false);
  await assert.rejects(command(project, ["node", "scripts/release/run-release.mjs", "--plan", file, "--execute"]), /already authorized exact clean main candidate/);
  assert.equal(existsSync(join(root, ".aibot-scratch")), false);
  const stateFile = join(root, ".aibot-scratch/verify-evidence/release-progress", input.tag, "run.json"); mkdirSync(resolve(stateFile, ".."), {recursive: true});
  writeFileSync(stateFile, JSON.stringify({fingerprint: hash(JSON.stringify(input)), status: "complete", steps: {cleanup: {status: "passed"}}}));
  assert.match(await command(project, ["node", "scripts/release/run-release.mjs", "--plan", file, "--execute"]), /already completed/);
  assert.throws(() => validatePlan({...input, tag: "v1.2.3"}), /formal release procedure/);
  assert.throws(() => validatePlan({...input, fromVersions: ["1.2.4"]}), /older version/);
});
