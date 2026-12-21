import { execFile } from "node:child_process";
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { repo, seal, unseal, workflow } from "./cloud-input.mjs";
import { checkpointArtifact, collectCheckpoint } from "./cloud-archive.mjs";
import { inspectReleaseFiles, releaseFiles, requireCheck } from "./release-assets.mjs";
import { hash, inside, readJson, writeJson } from "./runner-io.mjs";

export function checkpointFiles(root, dev, tag) {
  const progress = ".aibot-scratch/verify-evidence/release-progress/" + tag;
  return new Map([
    ["run.json", join(dev, progress, "run.json")],
    ["close.json", join(dev, progress, "close.json")],
    ["progress.json", join(root, progress, "progress.json")],
    ...releaseFiles(tag.slice(1)).map(name => [name, join(root, "release", name)]),
    ...["assets.json", "stage.sha256", "release-notes.md", "installed-acceptance.json"].map(name => [name, join(root, "release/metadata", name)]),
  ]);
}

export async function downloadCheckpoint(run, attempt, directory) {
  await promisify(execFile)("gh", ["run", "download", String(run), "--repo", repo,
    "--name", "rc-state-" + run + "-" + attempt, "--dir", directory], {windowsHide: true, timeout: 900_000});
}

export function saveCheckpoint(directory, files, key, identity) {
  mkdirSync(directory, {recursive: true});
  const manifest = [];
  for (const [name, source] of files) {
    if (!existsSync(source)) continue;
    const encrypted = seal(readFileSync(source), key, identity + "/" + name);
    writeFileSync(inside(directory, name + ".bin"), encrypted, {flag: "wx"});
    manifest.push([name, hash(encrypted)]);
  }
  requireCheck(manifest.some(([name]) => name === "run.json"), "Missing release state.");
  writeFileSync(join(directory, "manifest.bin"), seal(Buffer.from(JSON.stringify(manifest)), key, identity), {flag: "wx"});
}

export function restoreCheckpoint(directory, files, key, identity) {
  const manifest = JSON.parse(unseal(readFileSync(inside(directory, "manifest.bin")), key, identity));
  requireCheck(manifest.some(([name]) => name === "run.json"), "Missing release checkpoint.");
  for (const [name, digest] of manifest) {
    requireCheck(files.has(name), "Unexpected checkpoint file.");
    const encrypted = readFileSync(inside(directory, name + ".bin"));
    requireCheck(hash(encrypted) === digest, "Damaged release checkpoint.");
    const target = files.get(name);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, unseal(encrypted, key, identity + "/" + name), {flag: "wx"});
  }
}

export function publishPacket(packet, rehearsal) {
  return Buffer.concat([Buffer.from(JSON.stringify(rehearsal ?? null) + "\n"), packet]);
}

export function publication(bytes) {
  const end = bytes.indexOf(10);
  requireCheck(end > 0 && end < 1024, "Missing publication provenance.");
  const rehearsal = JSON.parse(bytes.subarray(0, end));
  if (rehearsal !== null) {
    requireCheck([rehearsal.run, rehearsal.attempt].every(n => Number.isSafeInteger(n) && n > 0) &&
      /^[a-f0-9-]{36}$/.test(rehearsal.request) && /^[a-f0-9]{40}$/.test(rehearsal.blob), "Invalid rehearsal identity.");
  }
  return {packet: bytes.subarray(end + 1), rehearsal};
}

export function buildEnvironment(env = process.env) {
  requireCheck(env.ImageOS && env.ImageVersion && env.npm_config_user_agent, "Missing Windows build environment.");
  return [env.ImageOS, env.ImageVersion, process.platform, process.arch, process.version, env.npm_config_user_agent];
}

function filesFor(root, folder, tag) {
  const files = checkpointFiles(root, root, tag);
  const selected = new Map([["run.json", join(folder, "rehearsal.json")]]);
  for (const name of [...releaseFiles(tag.slice(1)), "stage.sha256", "assets.json"]) selected.set(name, files.get(name));
  return selected;
}

export function storeRehearsal({root, folder, archive, identity, key, packet, plan, proof, environment = buildEnvironment()}) {
  const files = filesFor(root, folder, plan.tag);
  const report = readJson(join(root, ".aibot-scratch/verify-evidence/release-preflight/report.json"));
  writeJson(files.get("run.json"), {digest: hash(packet), environment, report, ...proof});
  mkdirSync(archive, {recursive: true});
  saveCheckpoint(archive, files, key, identity);
}

export async function verifiedRehearsal({ref, root, folder, plan, packet, key, read, download = collectCheckpoint,
  environment = buildEnvironment()}) {
  const endpoint = "repos/" + repo + "/actions/runs/" + ref.run;
  const current = async () => {
    const run = await read(endpoint);
    requireCheck(run.id === ref.run && run.run_attempt === ref.attempt && run.repository?.full_name === repo &&
      run.head_repository?.full_name === repo && run.path === ".github/workflows/" + workflow &&
      run.head_branch === "main" && run.head_sha === plan.candidate && run.event === "workflow_dispatch" &&
      run.display_title === "RC rehearse " + ref.request && run.status === "completed" && run.conclusion === "success",
    "Rehearsal run or attempt changed.");
    return checkpointArtifact(run, (await read(endpoint + "/artifacts?per_page=100")).artifacts);
  };
  const artifact = await current();
  const incoming = join(folder, "rehearsal-state"), staged = join(folder, "rehearsed");
  const directory = await download(root, {id: ref.run, run_attempt: ref.attempt, head_sha: plan.candidate}, incoming);
  const identity = [repo, plan.candidate, "rehearse", ref.request, ref.blob, ref.run, ref.attempt].join("/");
  const files = filesFor(staged, staged, plan.tag);
  restoreCheckpoint(directory, files, key, identity);
  const saved = readJson(files.get("run.json")), report = saved.report;
  requireCheck(saved.digest === hash(packet) && report.status === "passed" && report.phase === "full" &&
    report.candidate === plan.candidate && report.base === plan.base && report.dirty === false && report.workers === 1 &&
    report.relatedInWindowsMatrix === true && saved.windows.runId === plan.ciRun && saved.windows.candidate === plan.candidate &&
    report.finishedAt === saved.preflight.finishedAt && saved.preflight.candidate === plan.candidate &&
    report.steps.length > 0 && report.steps.every(step => step.status === "passed"), "Rehearsal inputs or full preflight differ.");
  const assets = await inspectReleaseFiles(join(staged, "release"), plan.tag.slice(1));
  requireCheck(JSON.stringify(assets.map(({name, size, sha256}) => ({name, size, sha256}))) === JSON.stringify(saved.assets),
    "Rehearsal assets changed.");
  requireCheck(JSON.stringify(artifact) === JSON.stringify(await current()), "Rehearsal artifact changed.");
  if (JSON.stringify(saved.environment) !== JSON.stringify(environment)) return null;
  return {
    windows: saved.windows,
    preflight: {...saved.preflight, rehearsal: ref, artifact},
    async prepare(driver) {
      await driver.checkBuildTarget();
      const targets = filesFor(root, folder, plan.tag);
      for (const [name, source] of files) {
        if (name === "run.json" || !existsSync(source)) continue;
        const target = targets.get(name);
        mkdirSync(dirname(target), {recursive: true});
        copyFileSync(source, target, constants.COPYFILE_EXCL);
      }
      const original = await inspectReleaseFiles(join(root, "release"), plan.tag.slice(1));
      await driver.checkAssets(saved.assets);
      return original;
    },
  };
}
