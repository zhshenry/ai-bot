import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { repo, seal, unseal } from "./cloud-input.mjs";
import { releaseFiles, requireCheck } from "./release-assets.mjs";
import { hash, inside } from "./runner-io.mjs";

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
