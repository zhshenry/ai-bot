import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { bundleKey, checkInputs, packagePlan, repo, seal, unpackPlan, workflow } from "./cloud-input.mjs";
import { checkpointFiles, downloadCheckpoint, restoreCheckpoint } from "./cloud-checkpoint.mjs";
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
  const run = JSON.parse(await command(root, ["gh", "api", "repos/" + repo + "/actions/runs/" + id]));
  const attempt = completedAttempt(run, inputs, id);
  const folder = mkdtempSync(join(dirname(state), "collect-"));
  const restored = join(folder, "restored"), files = checkpointFiles(restored, restored, plan.tag);
  await downloadCheckpoint(id, attempt, folder);
  restoreCheckpoint(folder, files, key, [repo, inputs.candidate, inputs.mode, inputs.request, inputs.blob, id, attempt].join("/"));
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

async function dispatch({root, planFile, mode, run}) {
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
  const key = mode === "check" ? undefined : bundleKey();
  const state = resolve(source.closing.root, ".aibot-scratch/verify-evidence/release-progress", source.tag, "run.json");
  if (mode === "collect") return collect(root, source, state, run, key);
  const driver = releaseDriver({root, plan: source, planRoot: dirname(planFile)});
  const unlock = lock(state + ".lock");
  try {
    requireCheck(!existsSync(state) && !existsSync(state + ".cloud"), "Preserve the existing local or cloud release and reconcile before dispatch.");
    const folder = mkdtempSync(join(dirname(state), "dispatch-"));
    const bytes = await frozenInputs({root, source, planFile, state, folder, driver});
    const identity = {candidate: source.candidate, tag: source.tag, mode, digest: hash(bytes)};
    if (!key) return identity;
    return {...identity, ...await submit({root, folder, mode, candidate: source.candidate, bytes, key, state})};
  } finally { unlock(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {values} = parseArgs({options: {plan: {type: "string"}, mode: {type: "string", default: "check"}, run: {type: "string"}}});
  if (!values.plan && values.mode !== "probe") throw new Error("Use --mode probe or provide --plan <approved RC plan> [--mode check|rehearse|publish|collect] [--run ID].");
  console.log(await dispatch({root: process.cwd(), planFile: values.plan && resolve(values.plan), mode: values.mode, run: values.run}));
}
