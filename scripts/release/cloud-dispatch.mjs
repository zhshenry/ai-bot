import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { bundleKey, checkInputs, packagePlan, repo, seal, unpackPlan, workflow } from "./cloud-input.mjs";
import { checkpointFiles, restoreCheckpoint } from "./cloud-checkpoint.mjs";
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
}

async function dispatch({root, planFile, mode, run, background}) {
  requireCheck(!background || mode === "collect", "Only archive collection may run in the background.");
  if (mode === "probe") {
    requireCheck(!planFile && !run, "The environment probe accepts no release plan or run.");
    const key = bundleKey();
    const candidate = await git(root, ["rev-parse", "HEAD"]);
    const main = await command(root, ["gh", "api", "repos/" + repo + "/git/ref/heads/main", "--jq", ".object.sha"]);
    requireCheck(candidate === main, "Probe the deployed main commit only.");
    const folder = join(root, ".aibot-scratch/verify-evidence/cloud-probes", randomUUID());
    return submit({root, folder, mode, candidate, bytes: Buffer.from(candidate), key});
  }
  requireCheck(["check", "rehearse", "publish", "collect"].includes(mode), "Choose check, rehearse, publish or collect.");
  requireCheck(mode === "collect" || !run, "Use --run only to collect a completed cloud release.");
  const source = readJson(planFile);
  validatePlan(source);
  const state = resolve(source.closing.root, ".aibot-scratch/verify-evidence/release-progress", source.tag, "run.json");
  if (mode === "collect") {
    requireCheck(/^[1-9]\d*$/.test(run) && process.env.AI_BOT_CLOUD_KEY, "Collection requires the original run and key.");
    const report = state + ".collect-" + run;
    if (background) {
      const child = spawn(process.execPath, [process.argv[1], "--mode", "collect", "--plan", planFile, "--run", run],
        {cwd: root, detached: true, windowsHide: true, stdio: "ignore"});
      await new Promise((ready, fail) => { child.once("error", fail); child.once("spawn", ready); });
      child.unref();
      return {pid: child.pid, report};
    }
    const unlock = lock(report + ".lock");
    try {
      writeJson(report, {status: "collecting", run, pid: process.pid});
      const result = await collect(root, source, state, run, bundleKey());
      writeJson(report, {status: "verified", run, ...result});
      return result;
    } catch (error) {
      writeJson(report, {status: "failed", run, message: error.message.replace(/https?:\/\/\S+/g, "[URL]")});
      throw error;
    } finally { unlock(); }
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
    if (mode === "publish" && next === "rehearse") {
      requireCheck(existsSync(receipt), "Rehearse this candidate before publication.");
      const endpoint = "repos/" + repo + "/actions/workflows/" + workflow + "/runs?event=workflow_dispatch&head_sha=" + source.candidate + "&per_page=100";
      verifyRehearsal(JSON.parse(await command(root, ["gh", "api", endpoint])).workflow_runs, readJson(receipt), identity);
    }
    const request = await submit({root, folder, mode, candidate: source.candidate, bytes, key, state});
    if (mode === "rehearse") writeJson(receipt, {...identity, request: request.request});
    return {...identity, ...request};
  } finally { unlock(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {values} = parseArgs({options: {plan: {type: "string"}, mode: {type: "string", default: "check"}, run: {type: "string"}, background: {type: "boolean"}}});
  if (!values.plan && values.mode !== "probe") throw new Error("Use --mode probe or provide --plan <approved RC plan> [--mode check|rehearse|publish|collect] [--run ID].");
  console.log(await dispatch({root: process.cwd(), planFile: values.plan && resolve(values.plan), mode: values.mode, run: values.run, background: values.background}));
}
