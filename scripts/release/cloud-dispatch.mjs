import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { bundleKey, checkInputs, packagePlan, repo, seal, unpackPlan, workflow } from "./cloud-input.mjs";
import { checkpointFiles, publishPacket, restoreCheckpoint } from "./cloud-checkpoint.mjs";
import { collectCheckpoint } from "./cloud-archive.mjs";
import { inspectReleaseFiles, requireCheck } from "./release-assets.mjs";
import { closingVerified, copyOriginals, releaseDriver } from "./run-actions.mjs";
import { lock, validatePlan } from "./run-release.mjs";
import { command, git, hash, readJson, writeJson } from "./runner-io.mjs";

export function completedAttempt(run, inputs, id) {
  requireCheck(inputs.mode === "publish" && run.id === Number(id) && run.repository?.full_name === repo &&
    run.path === ".github/workflows/" + workflow && run.event === "workflow_dispatch" && run.head_branch === "main" &&
    run.head_sha === inputs.candidate && run.display_title === "RC publish " + inputs.request &&
    run.status === "completed" && run.conclusion === "success" && Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0,
  "Expected the successful cloud release for this dispatch.");
  return run.run_attempt;
}

export async function followPublication(inputs, read, update, sleep = delay) {
  requireCheck(inputs.mode === "publish" && /^[a-f0-9]{40}$/.test(inputs.candidate), "Expected an existing publication.");
  const runs = "repos/" + repo + "/actions/";
  let id, errors = 0;
  const get = async endpoint => {
    for (;;) {
      try { const result = await read(endpoint); errors = 0; return result; }
      catch (error) { if (++errors > 3) throw error; await sleep(2000 * errors); }
    }
  };
  for (let i = 0; i < 30; i++) {
    const list = await get(runs + "workflows/" + workflow + "/runs?event=workflow_dispatch&head_sha=" + inputs.candidate + "&per_page=100");
    const found = list.workflow_runs.filter(row => row.display_title === "RC publish " + inputs.request);
    requireCheck(found.length <= 1, "Ambiguous publication request. Reconcile before collection.");
    if (found.length) { id = String(found[0].id); break; }
    await sleep(10000);
  }
  requireCheck(/^[1-9]\d*$/.test(id), "Publication not visible. Reconcile the original request, never redispatch.");
  for (;;) {
    const run = await get(runs + "runs/" + id);
    requireCheck(run.id === Number(id) && run.head_sha === inputs.candidate && run.display_title === "RC publish " + inputs.request,
      "Publication identity changed.");
    update({run: id, attempt: run.run_attempt, status: run.status, conclusion: run.conclusion});
    if (run.status === "completed") {
      completedAttempt(run, inputs, id);
      return id;
    }
    await sleep(run.status === "in_progress" ? 20000 : 45000);
  }
}

async function backgroundTask(root, planFile, mode, run, report, key) {
  const child = spawn(process.execPath, [process.argv[1], "--mode", mode, "--plan", planFile, ...(run ? ["--run", run] : [])],
    {cwd: root, detached: true, windowsHide: true, stdio: "ignore", env: {...process.env, AI_BOT_CLOUD_KEY: key.toString("hex")}});
  await new Promise((ready, fail) => { child.once("error", fail); child.once("spawn", ready); });
  child.unref();
  return {pid: child.pid, report};
}

async function collect(root, plan, state, id, key) {
  requireCheck(/^[1-9]\d*$/.test(id), "Provide the completed --run ID.");
  const inputs = readJson(state + ".cloud");
  requireCheck(plan.candidate === inputs.candidate, "Local candidate differs from dispatch.");
  const current = async () => JSON.parse(await command(root, ["gh", "api", "repos/" + repo + "/actions/runs/" + id]));
  const run = await current();
  const attempt = completedAttempt(run, inputs, id);
  const folder = mkdtempSync(join(dirname(state), "collect-"));
  const restored = join(folder, "restored"), files = checkpointFiles(restored, restored, plan.tag);
  const checkpoint = await collectCheckpoint(resolve(plan.closing.root), run, folder);
  requireCheck(completedAttempt(await current(), inputs, id) === attempt, "Cloud release attempt changed during collection.");
  restoreCheckpoint(checkpoint, files, key, [repo, inputs.candidate, inputs.mode, inputs.request, inputs.blob, id, attempt].join("/"));
  const saved = readJson(files.get("run.json")), closed = readJson(files.get("close.json"));
  requireCheck(saved.tag === plan.tag && saved.candidate === plan.candidate && saved.status === "complete" &&
    saved.steps.cleanup.status === "passed" && closingVerified(closed) &&
    closed.candidate === plan.candidate, "Release closing was not verified.");
  const assets = await inspectReleaseFiles(join(restored, "release"), plan.tag.slice(1));
  requireCheck(assets.every(asset => saved.steps.build.result.some(item => item.name === asset.name &&
    item.sha256 === asset.sha256 && item.size === asset.size)), "Archived assets differ from the original build.");
  const archive = resolve(plan.closing.root, ".aibot-scratch/archive", plan.tag);
  for (const path of ["release", ".aibot-scratch/verify-evidence"]) copyOriginals(restored, path, archive);
  return {archive, candidate: saved.candidate, commit: closed.commit, developmentCommit: closed.developmentCommit ?? closed.commit};
}

async function submit({root, folder, mode, candidate, bytes, key, state}) {
  const request = randomUUID();
  const encrypted = seal(bytes, key, [repo, candidate, mode, request].join("/"));
  requireCheck(encrypted.length <= 16 * 1024 * 1024, "Compressed handoff exceeds 16 MiB.");
  const post = async (endpoint, body) => {
    const path = join(folder, "request.json");
    writeJson(path, body);
    return command(root, ["gh", "api", "--method", "POST", "repos/" + repo + endpoint, "--input", path]);
  };
  const {sha: blob} = JSON.parse(await post("/git/blobs", {content: encrypted.toString("base64"), encoding: "base64"}));
  requireCheck(/^[a-f0-9]{40}$/.test(blob), "Missing release input blob.");
  const inputs = {candidate, mode, request, blob};
  writeJson(join(folder, "dispatch.json"), inputs);
  if (mode === "publish") writeFileSync(state + ".cloud", JSON.stringify(inputs), {flag: "wx"});
  console.log("Reconcile this request before any retry: " + request);
  await post("/actions/workflows/" + workflow + "/dispatches", {ref: "main", inputs});
  return inputs;
}

export async function frozenInputs({root, source, planFile, state, folder, driver, check = checkInputs}) {
  const path = state + "." + source.candidate + ".frozen";
  const fingerprint = hash(JSON.stringify(source));
  const saved = existsSync(path) ? readJson(path) : null;
  if (saved) {
    requireCheck(saved.fingerprint === fingerprint, "Release plan changed after freeze.");
    await driver.authorizeFrozen();
  } else {
    await driver.authorize();
  }
  const bytes = saved ? Buffer.from(saved.packet, "base64") : packagePlan(planFile);
  requireCheck(!saved || hash(bytes) === saved.digest, "Damaged release snapshot.");
  const plan = unpackPlan(bytes, folder, source.candidate);
  requireCheck(JSON.stringify(readJson(planFile)) === JSON.stringify(source), "Release plan changed during dispatch.");
  await check(root, plan, folder);
  if (!saved) writeJson(path, {fingerprint, digest: hash(bytes), packet: bytes.toString("base64")});
  return bytes;
}

export function releaseRoute(changes, special = false) {
  return special || changes === null || changes.some(file =>
    /^(?:\.github\/workflows\/|scripts\/(?:release\/|release[^/]*\.|ci-scope\.|after-pack\.|prepare-|build-)|electron-builder|pnpm-lock\.yaml$|pnpm-workspace\.yaml$)/.test(file))
    ? "rehearse" : "publish";
}

async function nextMode(root, plan) {
  const previous = readJson(join(root, "docs/operations/release-notes.json"));
  if (plan.rehearse || !/^v[\d.]+(?:-rc\.\d+)?$/.test(previous.tag)) return "rehearse";
  try {
    const base = await git(root, ["rev-parse", previous.tag + "^{commit}"]);
    if (base !== previous.base) return "rehearse";
    await git(root, ["merge-base", "--is-ancestor", base, plan.candidate]);
    await git(root, ["cat-file", "-e", base + ":.github/workflows/" + workflow]);
    const changed = await git(root, ["diff", "--name-only", "--no-renames", "-z", base, plan.candidate]);
    const manifest = JSON.parse(await git(root, ["show", base + ":package.json"]));
    const current = readJson(join(root, "package.json"));
    delete manifest.version;
    delete current.version;
    if (JSON.stringify(manifest) !== JSON.stringify(current)) return "rehearse";
    return releaseRoute(changed.split("\0"));
  } catch { return "rehearse"; }
}

export function verifyRehearsal(runs, saved, identity) {
  const matches = runs.filter(row => row.display_title === "RC rehearse " + saved.request &&
    row.repository?.full_name === repo && row.head_branch === "main" && row.event === "workflow_dispatch" &&
    row.head_sha === identity.candidate && row.path === ".github/workflows/" + workflow);
  requireCheck(saved.digest === identity.digest && saved.candidate === identity.candidate &&
    matches.length === 1 && matches[0].status === "completed" && matches[0].conclusion === "success",
    "A successful read-only rehearsal of this exact release input is required.");
  return matches[0];
}

async function dispatch({root, planFile, mode, run, background}) {
  requireCheck(!background || ["collect", "follow"].includes(mode), "Only archive collection may run in the background.");
  if (mode === "probe") {
    requireCheck(!planFile && !run, "The environment probe accepts no release plan or run.");
    const key = bundleKey();
    const candidate = await git(root, ["rev-parse", "HEAD"]);
    const main = await command(root, ["gh", "api", "repos/" + repo + "/git/ref/heads/main", "--jq", ".object.sha"]);
    requireCheck(candidate === main, "Probe the deployed main commit only.");
    const folder = join(root, ".aibot-scratch/verify-evidence/cloud-probes", randomUUID());
    return submit({root, folder, mode, candidate, bytes: Buffer.from(candidate), key});
  }
  requireCheck(["check", "rehearse", "publish", "follow", "collect"].includes(mode), "Choose check, rehearse, publish, follow or collect.");
  requireCheck(mode === "collect" || !run, "Use --run only to collect a completed cloud release.");
  const source = readJson(planFile);
  validatePlan(source);
  const state = resolve(source.closing.root, ".aibot-scratch/verify-evidence/release-progress", source.tag, "run.json");
  if (mode === "follow") {
    const report = state + ".follow", secret = bundleKey(), inputs = readJson(state + ".cloud");
    requireCheck(inputs.candidate === source.candidate, "Local candidate differs from dispatch.");
    if (background) return backgroundTask(root, planFile, mode, null, report, secret);
    const unlock = lock(report + ".lock");
    let last = {};
    const update = fields => {
      last = {...last, ...fields};
      writeJson(report, {request: inputs.request, pid: process.pid, at: new Date().toISOString(), ...last});
    };
    try {
      update({status: "waiting"});
      run = await followPublication(inputs, async endpoint => JSON.parse(await command(root, ["gh", "api", endpoint])), update);
      update({status: "collecting", run});
      const result = await collectRun(root, source, state, run, secret);
      update({status: "verified", run, ...result});
      return result;
    } catch (error) {
      update({status: "failed", message: error.message.replace(/https?:\/\/\S+/g, "[URL]")});
      throw error;
    } finally { unlock(); }
  }
  if (mode === "collect") {
    requireCheck(/^[1-9]\d*$/.test(run) && process.env.AI_BOT_CLOUD_KEY, "Collection requires the original run and key.");
    const report = state + ".collect-" + run;
    const secret = bundleKey();
    if (background) return backgroundTask(root, planFile, mode, run, report, secret);
    return collectRun(root, source, state, run, secret);
  }
  const key = mode === "check" ? undefined : bundleKey();
  const driver = releaseDriver({root, plan: source, planRoot: dirname(planFile)});
  const unlock = lock(state + ".lock");
  try {
    requireCheck(!existsSync(state) && !existsSync(state + ".cloud"), "Preserve the existing local or cloud release and reconcile before dispatch.");
    const folder = mkdtempSync(join(dirname(state), "dispatch-"));
    const bytes = await frozenInputs({root, source, planFile, state, folder, driver});
    const identity = {candidate: source.candidate, tag: source.tag, mode, digest: hash(bytes)};
    const next = await nextMode(root, source);
    if (!key) return {...identity, next};
    const receipt = state + "." + source.candidate + ".rehearsal";
    let rehearsal;
    if (mode === "publish" && next === "rehearse") {
      requireCheck(existsSync(receipt), "Rehearse this candidate before publication.");
      const endpoint = "repos/" + repo + "/actions/workflows/" + workflow + "/runs?event=workflow_dispatch&head_sha=" + source.candidate + "&per_page=100";
      const saved = readJson(receipt);
      const prior = verifyRehearsal(JSON.parse(await command(root, ["gh", "api", endpoint])).workflow_runs, saved, identity);
      requireCheck(saved.blob && prior.id && prior.run_attempt, "Missing rehearsal artifact identity. Rehearse again.");
      rehearsal = {run: prior.id, attempt: prior.run_attempt, request: saved.request, blob: saved.blob};
    }
    const payload = mode === "publish" ? publishPacket(bytes, rehearsal) : bytes;
    const request = await submit({root, folder, mode, candidate: source.candidate, bytes: payload, key, state});
    if (mode === "rehearse") writeJson(receipt, {...identity, request: request.request, blob: request.blob});
    if (mode === "publish") {
      const follow = await backgroundTask(root, planFile, "follow", null, state + ".follow", key)
        .catch(() => ({error: "Publication accepted. Resume with --mode follow --background. Do not publish again."}));
      return {...identity, ...request, follow};
    }
    return {...identity, ...request};
  } finally { unlock(); }
}

async function collectRun(root, source, state, run, key) {
  const report = state + ".collect-" + run;
  const unlock = lock(report + ".lock");
  try {
    writeJson(report, {status: "collecting", run, pid: process.pid});
    const result = await collect(root, source, state, run, key);
    writeJson(report, {status: "verified", run, ...result});
    return result;
  } catch (error) {
    writeJson(report, {status: "failed", run, message: error.message.replace(/https?:\/\/\S+/g, "[URL]")});
    throw error;
  } finally { unlock(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {values} = parseArgs({options: {plan: {type: "string"}, mode: {type: "string", default: "check"}, run: {type: "string"}, background: {type: "boolean"}}});
  if (!values.plan && values.mode !== "probe") throw new Error("Use --mode probe or provide --plan <approved RC plan> [--mode check|rehearse|publish|follow|collect] [--run ID].");
  console.log(await dispatch({root: process.cwd(), planFile: values.plan && resolve(values.plan), mode: values.mode, run: values.run, background: values.background}));
}
