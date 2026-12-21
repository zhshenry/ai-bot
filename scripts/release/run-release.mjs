import { randomUUID } from "node:crypto";
import { existsSync, openSync, closeSync, renameSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { compareReleaseVersions, releaseTag, releaseVersion } from "./release-version.mjs";
import { hash, readJson, writeJson } from "./runner-io.mjs";
import { releaseDriver } from "./run-actions.mjs";

export const RELEASE_STEPS = ["preflight", "windows", "handoffs", "tag", "build", "upload", "draft", "publish", "public", "close", "cleanup"];

export function validatePlan(plan) {
  const version = releaseTag(plan.tag);
  if (!version.prerelease) throw new Error("This automatic entry handles approved RCs; use the frozen-RC formal release procedure for stable versions.");
  if (!/^[a-f0-9]{40}$/.test(plan.candidate) || !/^[a-f0-9]{40}$/.test(plan.base) || !Number.isSafeInteger(plan.ciRun) || plan.ciRun <= 0 ||
      !Array.isArray(plan.handoffs) || !plan.handoffs.length || !plan.handoffs.every(file => typeof file === "string") ||
      !Array.isArray(plan.fromVersions) || !plan.fromVersions.length || new Set(plan.fromVersions).size !== plan.fromVersions.length ||
      !plan.closing?.root || !plan.closing.documents?.length) throw new Error("A frozen candidate, base, CI run, handoffs, upgrade sources and reviewed closing documents are required.");
  for (const from of plan.fromVersions) if (compareReleaseVersions(releaseVersion(from).version, version.version) >= 0) throw new Error("Upgrade source must be an older version.");
  if (new Set(plan.closing.documents.map(document => document.path)).size !== plan.closing.documents.length ||
      plan.closing.documents.some(document => !document.path?.startsWith("docs/") || !document.path.endsWith(".md") || typeof document.template !== "string" ||
        !/^[a-f0-9]{64}$/.test(document.templateSha256) || document.expectedSha256 !== null && !/^[a-f0-9]{64}$/.test(document.expectedSha256))) throw new Error("Reviewed unique closing documents and their exact template/input hashes are required.");
}

export async function runRelease({ plan, state, driver, save, parallelGates = false }) {
  validatePlan(plan);
  const fingerprint = hash(JSON.stringify(plan));
  if (state.fingerprint && state.fingerprint !== fingerprint) throw new Error("Release plan changed; preserve the original state and reconcile before resuming.");
  Object.assign(state, { schema: 1, fingerprint, tag: plan.tag, candidate: plan.candidate });
  state.steps ??= {};
  state.requests ??= {};
  if (state.status === "complete" && state.steps.cleanup?.status === "passed") return state;
  state.startedAt ??= Object.values(state.steps)[0]?.startedAt ?? new Date().toISOString();
  const checkpoint = () => {
    state.elapsedMs = Date.now() - Date.parse(state.startedAt);
    save(state);
  };
  let active;
  const step = async (name, action) => {
    active = name;
    const entry = state.steps[name];
    if (entry?.status === "passed") return entry.result;
    if (name === "build" && entry) throw new Error("The build was interrupted. Preserve and reconcile its assets before continuing; do not rebuild this version automatically.");
    if (entry) (state.rework ??= []).push({step: name, ...entry, reason: entry.error ?? "interrupted"});
    state.steps[name] = { status: "running", startedAt: new Date().toISOString() }; checkpoint();
    console.log(`RELEASE ${name}`);
    try {
      const result = await action();
      Object.assign(state.steps[name], { status: "passed", result });
      return result;
    } catch (error) {
      Object.assign(state.steps[name], { status: "failed", error: error.message });
      throw error;
    } finally {
      const end = new Date(), step = state.steps[name];
      step.finishedAt = end.toISOString();
      step.durationMs = end.getTime() - Date.parse(step.startedAt);
      console.log(`RELEASE ${name} ${step.status} ${step.durationMs}ms`);
      checkpoint();
    }
  };
  const verification = async (name, inputs) => {
    let request = state.requests[name];
    if (!request) { request = state.requests[name] = { id: randomUUID(), inputs, status: "prepared" }; checkpoint(); }
    const known = request.runId ?? await driver.findVerification(request);
    if (known) { request.runId = known; request.status = "dispatched"; checkpoint(); }
    if (!request.runId) {
      if (request.status !== "prepared") throw new Error(`Dispatch ${name} is not visible yet; resume after reconciling GitHub, without dispatching it again.`);
      request.status = "dispatching"; checkpoint();
      await driver.dispatchVerification(request);
      request.status = "dispatched"; checkpoint();
      request.runId = await driver.findVerification(request);
      if (!request.runId) throw new Error(`Dispatch ${name} was accepted but its run is not visible; resume without redispatching.`);
      checkpoint();
    }
    await driver.waitVerification(request.runId);
    return request.runId;
  };
  const finish = async () => {
    await driver.authorizeCleanup();
    await step("cleanup", () => driver.cleanup(state.steps.build.result));
    state.status = "complete"; state.finishedAt = new Date().toISOString(); delete state.error; checkpoint();
    return state;
  };
  try {
    if (state.steps.close?.status === "passed") return await finish();
    if (!state.steps.cleanup || state.steps.cleanup.status !== "passed") await driver.authorize({ closing: Boolean(state.steps.publish?.status === "passed" && state.steps.close) });
    let ci;
    if (parallelGates) {
      const results = await Promise.allSettled([step("preflight", () => driver.preflight()), step("windows", () => driver.windows())]);
      const failed = results.findIndex(result => result.status === "rejected");
      if (failed >= 0) {
        active = failed ? "windows" : "preflight";
        throw results[failed].reason;
      }
      ci = results[1].value;
    } else {
      await step("preflight", () => driver.preflight());
      ci = await step("windows", () => driver.windows());
    }
    await step("handoffs", () => driver.handoffs());
    await driver.checkHandoffs(state.steps.handoffs.result);
    await driver.checkWindows(ci);
    await step("tag", () => driver.tag());
    await step("build", () => driver.build());
    await driver.checkAssets(state.steps.build.result);
    await step("upload", () => driver.upload());
    const draft = await step("draft", async () => {
      const runId = await verification("draft", {channel: "draft", upgrade: false});
      return driver.acceptDraft(runId);
    });
    await step("publish", () => driver.publish());
    await step("public", async () => {
      const results = await Promise.allSettled([verification("published", {channel: "published", upgrade: false}), ...plan.fromVersions.map(from => verification(`upgrade-${from}`, {
        channel: "published", upgrade: true, from_tag: `v${from}`, bundle_sha256: draft.bundleSha256,
      }))]);
      const failed = results.find(result => result.status === "rejected");
      if (failed) throw failed.reason;
      const [published, ...upgrades] = results.map(result => result.value);
      return driver.acceptPublic(published, upgrades);
    });
    await step("close", () => driver.close(state));
    return await finish();
  } catch (error) {
    if (!active || state.steps[active]?.status === "passed") {
      (state.rework ??= []).push({step: active ?? "authorization", reason: error.message, at: new Date().toISOString()});
    }
    state.status = "failed"; state.error = error.message; checkpoint(); throw error;
  }
}

export function lock(file) {
  mkdirSync(dirname(file), {recursive: true});
  if (existsSync(file)) {
    const previous = readJson(file);
    let alive = true;
    try { process.kill(previous.pid, 0); } catch (error) { if (error.code === "ESRCH") alive = false; }
    if (alive) throw new Error("Another release process holds this state lock.");
    renameSync(file, file + ".stale-" + randomUUID());
  }
  const fd = openSync(file, "wx"); writeFileSync(fd, JSON.stringify({pid: process.pid, startedAt: new Date().toISOString()})); closeSync(fd);
  return () => unlinkSync(file);
}

async function main() {
  const {values} = parseArgs({options: {plan: {type: "string"}, execute: {type: "boolean"}}});
  if (!values.plan) throw new Error("Use pnpm release:run --plan <reviewed-plan.json> [--execute].");
  const planPath = resolve(values.plan), plan = readJson(planPath);
  validatePlan(plan);
  if (!values.execute) { console.log(JSON.stringify({tag: plan.tag, candidate: plan.candidate, steps: RELEASE_STEPS, note: "Plan only; no build, push, workflow dispatch or publication."}, null, 2)); return; }
  const stateFile = resolve(plan.closing.root, ".aibot-scratch/verify-evidence/release-progress", plan.tag, "run.json");
  const previous = existsSync(stateFile) ? readJson(stateFile) : {};
  if (previous.fingerprint && previous.fingerprint !== hash(JSON.stringify(plan))) throw new Error("Release plan changed; preserve its original state.");
  if (previous.status === "complete" && previous.steps?.cleanup?.status === "passed") { console.log(`RC release already completed: ${stateFile}`); return; }
  const root = previous.worktree ?? resolve(import.meta.dirname, "../.."), driver = releaseDriver({root, plan, planRoot: dirname(planPath)});
  if (previous.steps?.close?.status === "passed") await driver.authorizeCleanup();
  else await driver.authorize({closing: Boolean(previous.steps?.publish?.status === "passed" && previous.steps?.close)});
  const unlock = lock(stateFile + ".lock");
  try {
    if (existsSync(stateFile + ".cloud")) throw new Error("Cloud dispatch owns this RC. Reconcile its run before local execution.");
    const state = existsSync(stateFile) ? readJson(stateFile) : {};
    state.worktree ??= root;
    await runRelease({plan, state, driver, save: value => writeJson(stateFile, value)});
    console.log(`RC release and closing completed: ${stateFile}`);
  } finally { unlock(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {console.error(error.message); process.exitCode = 1;});
