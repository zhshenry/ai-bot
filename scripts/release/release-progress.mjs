import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { requireCheck } from "./release-assets.mjs";

export function openProgress(file, { repo, tag, candidate, assets }) {
  const identity = { repo, tag, candidate, assets: assets.map(({ name, size, sha256 }) => ({ name, size, sha256 })) };
  const fingerprint = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
  const data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { ...identity, fingerprint, stages: [] };
  requireCheck(data.fingerprint === fingerprint, "Release progress belongs to different candidate or asset hashes; do not reuse it or rebuild this version.");
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + ".partial", JSON.stringify(data, null, 2) + "\n"); renameSync(file + ".partial", file);
    const receipts = [data.ci, ...Object.values(data.verification ?? {}), ...Object.values(data.upgrades ?? {})].filter(Boolean);
    writeFileSync(join(dirname(file), "summary.md"), ["# " + tag, "", "Candidate: " + candidate, "",
      ...receipts.map(receipt => "- [Run " + receipt.runId + ", attempt " + receipt.attempt + "](" + receipt.url + ")"), "",
      ...data.stages.map(stage => "- " + stage.name + ": " + stage.status + (stage.durationMs === undefined ? "" : ` (${stage.durationMs.toFixed(1)} ms)`)), "",
      ...identity.assets.map(asset => "- " + asset.name + ": " + asset.sha256), ""].join("\n"));
  };
  save();
  return { data, save };
}

export async function releaseStage(progress, name, action) {
  const started = performance.now();
  const stage = { name, status: "running", startedAt: new Date().toISOString() };
  progress.data.stages.push(stage); progress.save();
  try { const result = await action(); stage.status = "passed"; stage.result = result; return result; }
  catch (error) { stage.status = "failed"; stage.error = error.message; throw error; }
  finally { stage.finishedAt = new Date().toISOString(); stage.durationMs = performance.now() - started; progress.save(); }
}

export function validateCiProof({ run, jobs, artifacts, candidate, repo }) {
  requireCheck(run.head_sha === candidate && run.head_repository?.full_name === repo && run.repository?.full_name === repo &&
    run.path === ".github/workflows/ci.yml" && ["push", "schedule", "workflow_dispatch", "merge_group"].includes(run.event) &&
    run.status === "completed" && run.conclusion === "success", "CI run must be a successful full run of this exact candidate in this repository.");
  requireCheck(jobs.some(job => job.name === "CI" && job.conclusion === "success"), "Missing successful CI gate.");
  const age = Date.now() - Date.parse(run.created_at);
  requireCheck(Number.isFinite(age) && age >= 0 && age < 3 * 24 * 60 * 60_000, "Full Windows proof must be within its three-day retention period.");
  let nodeVersion;
  const images = new Set(), environments = [];
  for (let shard = 1; shard <= 8; shard++) {
    requireCheck(jobs.some(job => job.name === `vitest (windows-2022, shard ${shard}/8)` && job.conclusion === "success" &&
      job.steps?.some(step => step.name === "Run tests" && step.conclusion === "success")), `Missing successful Windows shard ${shard}.`);
    const prefix = `ai-bot-vitest-${shard}-${candidate}-${run.run_attempt}-`;
    const matches = artifacts.filter(item => item.name.startsWith(prefix) && !item.expired && item.size_in_bytes > 0);
    requireCheck(matches.length === 1, `Missing current-attempt Windows artifact ${shard}.`);
    const environment = matches[0].name.slice(prefix.length);
    const runtime = /^win22-([\w.-]+)-X64-(24\.\d+\.\d+)$/.exec(environment);
    requireCheck(runtime && (!nodeVersion || nodeVersion === runtime[2]), "Windows reports must use Windows 2022 x64 and the same full Node version.");
    nodeVersion = runtime[2]; images.add(runtime[1]); environments.push({ shard, runtime: environment });
  }
  const runtime = `win22-${[...images].sort().join("_")}-X64-${nodeVersion}`;
  return { runId: run.id, attempt: run.run_attempt, candidate, runtime, environments, url: run.html_url };
}

const transient = error => /TLS|handshake|ETIMEDOUT|ECONNRESET|ECONNREFUSED|connection (?:reset|closed)|timed? out|timeout|unexpected EOF|HTTP 50[234]/i.test(error.message);
export async function uploadDraftAssets({ expected, refresh, upload, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), measure = (_name, action) => action() }) {
  for (const asset of expected) for (let attempt = 0; ; attempt++) {
    try {
      const prefix = `upload:${asset.name}`;
      const uploaded = await measure(`${prefix}:remote-check:${attempt + 1}`, async () => {
        const release = await refresh();
        requireCheck(release.draft, "Upload recovery may only touch a draft.");
        const remote = release.assets.find(item => item.name === asset.name);
        if (remote?.state !== "uploaded") return false;
        requireCheck(remote.size === asset.size && remote.digest === `sha256:${asset.sha256}`, `Frozen asset differs from the accepted build: ${asset.name}`);
        return true;
      });
      if (uploaded) break;
      await measure(`${prefix}:transfer:${attempt + 1}`, () => upload(asset));
      await measure(`${prefix}:verify:${attempt + 1}`, async () => {
        const release = await refresh(), accepted = release.assets.find(item => item.name === asset.name);
        requireCheck(release.draft && accepted?.state === "uploaded" && accepted.size === asset.size && accepted.digest === `sha256:${asset.sha256}`, `Uploaded asset size or hash mismatch: ${asset.name}`);
      });
      break;
    } catch (error) {
      if (attempt >= 2 || !transient(error)) throw error;
      console.warn(`Transient upload failure for ${asset.name}; refreshing remote state before retry: ${error.message}`);
      await measure(`upload:${asset.name}:backoff:${attempt + 1}`, () => sleep(1000 * 2 ** attempt));
    }
  }
}
