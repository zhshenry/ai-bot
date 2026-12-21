import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleKey, checkInputs, closingOriginals, repo, unseal, unpackPlan } from "./cloud-input.mjs";
import { checkpointFiles, downloadCheckpoint, publication, restoreCheckpoint, saveCheckpoint, storeRehearsal, verifiedRehearsal } from "./cloud-checkpoint.mjs";
import { requireCheck } from "./release-assets.mjs";
import { releaseDriver } from "./run-actions.mjs";
import { runRelease } from "./run-release.mjs";
import { command, git, inside, readJson, writeJson } from "./runner-io.mjs";

export function cloudRequest(env) {
  const {GITHUB_SHA: candidate, GITHUB_RUN_ID: run, RC_MODE: mode, RC_REQUEST: request, RC_BLOB: blob} = env;
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  requireCheck(env.GITHUB_REPOSITORY === repo && env.GITHUB_REF === "refs/heads/main" &&
    env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.RC_CANDIDATE === candidate &&
    [candidate, blob].every(value => /^[a-f0-9]{40}$/.test(value)) && /^[0-9a-f-]{36}$/.test(request) &&
    /^[1-9]\d*$/.test(run) && Number.isSafeInteger(attempt) && attempt > 0 && ["rehearse", "publish", "probe"].includes(mode),
  "Expected an exact main RC dispatch.");
  return {candidate, run, attempt, mode, request, blob};
}

export async function rehearse(driver) {
  await driver.authorize();
  const [preflight, proof] = await Promise.all([driver.preflight(), driver.windows()]);
  await driver.checkHandoffs(await driver.handoffs());
  await driver.checkWindows(proof);
  const assets = await driver.build();
  await driver.checkAssets(assets);
  return {preflight, windows: proof, assets: assets.map(({name, size, sha256}) => ({name, size, sha256}))};
}

async function main() {
  const root = process.cwd(), key = bundleKey();
  const {candidate, run, attempt, mode, request, blob} = cloudRequest(process.env);
  const folder = join(root, ".aibot-scratch/verify-evidence/cloud-input");
  const gh = args => command(root, ["gh", ...args]);
  requireCheck(process.env.GH_TOKEN && await git(root, ["rev-parse", "HEAD"]) === candidate, "Missing token or wrong checkout.");
  const response = JSON.parse(await gh(["api", "repos/" + repo + "/git/blobs/" + blob]));
  requireCheck(response.sha === blob && response.encoding === "base64", "Unexpected cloud input.");
  const context = [repo, candidate, mode, request].join("/");
  const bytes = unseal(Buffer.from(response.content, "base64"), key, context);
  if (mode === "probe") {
    requireCheck(bytes.equals(Buffer.from(candidate)), "Unexpected environment probe.");
    console.log("Confirmed encrypted input on main", candidate, "without creating an RC.");
    return;
  }
  const {packet, rehearsal} = mode === "publish" ? publication(bytes) : {packet: bytes};
  const plan = unpackPlan(packet, folder, candidate);
  await checkInputs(root, plan, folder);
  process.env.AI_BOT_RELEASE_APPROVED_SHA = candidate;
  plan.closing.root = ".aibot-scratch/verify-tools/rc-dev";
  const dev = resolve(root, plan.closing.root);
  const files = checkpointFiles(root, dev, plan.tag);
  const stateFile = files.get("run.json");
  const checkpoint = n => "rc-state-" + run + "-" + n;
  const identity = n => [context, blob, run, n].join("/");
  await git(root, ["config", "--local", "credential.https://github.com.helper", "!gh auth git-credential"]);
  await git(root, ["config", "--local", "core.longpaths", "true"]);
  await git(root, ["config", "--local", "user.name", "github-actions[bot]"]);
  await git(root, ["config", "--local", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
  await git(root, ["worktree", "add", "-b", "dev", dev, candidate]);
  let restoreOriginals = true;
  if (mode === "publish" && attempt > 1) {
    const previous = join(folder, "previous");
    await downloadCheckpoint(run, attempt - 1, previous);
    restoreCheckpoint(previous, files, key, identity(attempt - 1));
    if (existsSync(files.get("close.json"))) {
      const {commit, ci, candidate: savedCandidate} = readJson(files.get("close.json"));
      requireCheck(savedCandidate === candidate && /^[a-f0-9]{40}$/.test(commit), "Invalid closing commit.");
      await git(dev, ["fetch", "origin", "main", "dev"]);
      const main = await git(dev, ["rev-parse", "origin/main"]);
      if (main === commit) {
        await git(dev, ["merge", "--ff-only", commit]);
        restoreOriginals = false;
      } else {
        requireCheck(main === candidate && ci?.status === "prepared", "Remote main differs from the closing checkpoint.");
      }
    }
  }
  if (restoreOriginals) for (const {path, checkout, original} of closingOriginals(dev, plan, folder)) {
    const target = inside(dev, path);
    requireCheck(readFileSync(target).equals(checkout), "Closing checkout changed: " + path);
    writeFileSync(target, original);
  }
  const state = existsSync(stateFile) ? readJson(stateFile) : {};
  const driver = releaseDriver({root, plan, planRoot: folder, parallel: true});
  const archive = join(root, ".aibot-scratch/verify-evidence/cloud-state");
  if (mode === "rehearse") {
    const proof = await rehearse(driver);
    storeRehearsal({root, folder, archive, identity: identity(attempt), key, packet, plan, proof});
    console.log("Verified rehearsal assets. No tag or publication.", proof.assets);
    return;
  }
  const tag = driver.tag;
  driver.tag = async () => {
    const existing = await git(root, ["ls-remote", "origin", "refs/tags/" + plan.tag]);
    requireCheck(!existing, "Existing tag without a completed tag checkpoint. Reconcile before continuing.");
    return tag();
  };
  const close = driver.close;
  driver.close = async progress => {
    requireCheck(progress.steps.public?.status === "passed", "Verify all published installation paths before notifying.");
    console.log("::notice title=RC available::" + plan.tag + " 已发布，公开安装和全部升级验收已通过。发布记录与原件归档待完成。");
    return close(progress);
  };
  driver.cleanup = async expected => {
    await driver.checkAssets(expected);
    return {checkpoint: checkpoint(attempt)};
  };
  if (rehearsal && !state.steps?.build) {
    const authorize = driver.authorize;
    driver.authorize = async options => {
      await authorize(options);
      const restored = await verifiedRehearsal({ref: rehearsal, root, folder, plan, packet, key,
        read: async endpoint => JSON.parse(await gh(["api", endpoint]))});
      if (restored) {
        await driver.checkWindows(restored.windows);
        driver.windows = async () => restored.windows;
        driver.preflight = async () => restored.preflight;
        driver.build = async () => restored.prepare(driver);
      } else {
        requireCheck(!state.steps?.preflight, "Build environment changed during a resumed publication.");
        console.log("Runner image changed. Running full preflight and an independent build.");
      }
    };
  }
  try {
    await runRelease({plan, state, driver, parallelGates: true, save: data => writeJson(stateFile, data)});
  } finally {
    mkdirSync(archive, {recursive: true});
    if (existsSync(stateFile)) saveCheckpoint(archive, files, key, identity(attempt));
    const lines = Object.entries(state.steps ?? {}).map(([name, step]) => [name, step.status, step.durationMs ?? "-"].join(" | "));
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, ["## " + plan.tag, "", "Step | Result | ms", "---|---|---", ...lines, ""].join("\n"));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {console.error(error.message); process.exitCode = 1;});
}
