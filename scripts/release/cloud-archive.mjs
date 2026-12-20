import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ensureEvidenceDirectory, extractArtifact } from "./actions-artifact.mjs";
import { repo } from "./cloud-input.mjs";
import { command, hash, inside, readJson, writeJson } from "./runner-io.mjs";
import { requireCheck } from "./release-assets.mjs";

const archiveLimit = 512 * 1024 ** 2;
const chunk = 1024 ** 2;

export function checkpointArtifact(run, artifacts) {
  const name = "rc-state-" + run.id + "-" + run.run_attempt;
  const matches = artifacts.filter(item => item.name === name);
  const [item] = matches;
  requireCheck(matches.length === 1 && Number.isSafeInteger(item.id) && item.id > 0 && !item.expired &&
    item.workflow_run?.id === run.id && item.workflow_run.head_sha === run.head_sha &&
    Number.isSafeInteger(item.size_in_bytes) && item.size_in_bytes > 0 && item.size_in_bytes <= archiveLimit &&
    /^sha256:[a-f0-9]{64}$/.test(item.digest), "Expected one authenticated RC checkpoint.");
  return {id: item.id, size: item.size_in_bytes, digest: item.digest.slice(7)};
}

async function downloadUrl(root, id) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || await command(root, ["gh", "auth", "token", "--hostname", "github.com"]);
  const response = await fetch("https://api.github.com/repos/" + repo + "/actions/artifacts/" + id + "/zip", {
    headers: {Authorization: "Bearer " + token}, redirect: "manual", signal: AbortSignal.timeout(30_000),
  });
  await response.body?.cancel();
  requireCheck(response.status === 302, "GitHub checkpoint request failed: " + response.status);
  const url = new URL(response.headers.get("location"));
  requireCheck(url.protocol === "https:" && !url.username && !url.password &&
    /\.(?:blob\.core\.windows\.net|githubusercontent\.com|actions\.githubusercontent\.com)$/.test(url.hostname),
    "Unexpected checkpoint download host.");
  return url;
}

export async function resumeArchive(directory, {size, digest}, source, request = fetch, sleep = delay) {
  mkdirSync(directory, {recursive: true});
  const zip = inside(directory, "archive.zip");
  if (existsSync(zip)) {
    requireCheck(hash(readFileSync(zip)) === digest, "Stored archive digest mismatch.");
    return zip;
  }
  let next = 0, url;
  const total = Math.ceil(size / chunk);
  async function worker() {
    while (next < total) {
      const index = next++, start = index * chunk, end = Math.min(size, start + chunk) - 1;
      const part = inside(directory, index + ".part"), record = inside(directory, index + ".json");
      if (existsSync(part) && existsSync(record) && readJson(record).sha256 === hash(readFileSync(part))) continue;
      for (let attempt = 0; ; attempt++) {
        try {
          const current = url ??= Promise.resolve().then(source).catch(error => { url = undefined; throw error; });
          const response = await request(await current, {redirect: "error", signal: AbortSignal.timeout(120_000),
            headers: {Range: "bytes=" + start + "-" + end, "Accept-Encoding": "identity"}});
          if (response.status !== 206 || response.headers.get("content-range") !== "bytes " + start + "-" + end + "/" + size) {
            await response.body?.cancel();
            if (response.status === 403 && current === url) url = undefined;
            throw new Error("Invalid range response.");
          }
          const bytes = Buffer.alloc(end - start + 1);
          let length = 0;
          for await (const data of response.body) {
            bytes.set(data, length);
            length += data.length;
          }
          requireCheck(length === bytes.length, "Short archive part.");
          writeFileSync(part, bytes);
          writeJson(record, {sha256: hash(bytes)});
          break;
        } catch {
          if (attempt >= 3) {
            next = total;
            throw new Error("Checkpoint part " + index + " failed. Resume collection with the same run.");
          }
          await sleep(1000 * 2 ** attempt);
        }
      }
    }
  }
  const results = await Promise.allSettled(Array.from({length: Math.min(6, total)}, worker));
  const failure = results.find(result => result.status === "rejected");
  if (failure) throw failure.reason;
  const temp = inside(directory, "archive.tmp"), sum = createHash("sha256");
  for (let i = 0; i < total; i++) {
    const bytes = readFileSync(inside(directory, i + ".part"));
    sum.update(bytes);
    writeFileSync(temp, bytes, {flag: i ? "a" : "w"});
  }
  requireCheck(sum.digest("hex") === digest, "Downloaded checkpoint digest mismatch.");
  renameSync(temp, zip);
  return zip;
}

export async function collectCheckpoint(root, run, destination) {
  const identify = async () => {
    const result = await command(root, ["gh", "api", "repos/" + repo + "/actions/runs/" + run.id + "/artifacts?per_page=100"]);
    return checkpointArtifact(run, JSON.parse(result).artifacts);
  };
  const artifact = await identify();
  const cache = join(root, ".aibot-scratch/verify-evidence/release-progress", "rc-archives",
    [run.id, run.run_attempt, artifact.id, artifact.digest].join("-"));
  ensureEvidenceDirectory(root, cache);
  const zip = await resumeArchive(cache, artifact, () => downloadUrl(root, artifact.id));
  requireCheck(JSON.stringify(await identify()) === JSON.stringify(artifact), "Checkpoint artifact changed.");
  return extractArtifact(zip, destination, archiveLimit);
}
