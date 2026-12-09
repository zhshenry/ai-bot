import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { collectArtifact, ensureEvidenceDirectory } from "./actions-artifact.mjs";
import { collectActionsVerification } from "./actions-verification.mjs";
import { validateCiProof } from "./release-progress.mjs";
import { compareReleaseVersions, releaseTag, releaseVersion } from "./release-version.mjs";
import { requireCheck } from "./release-assets.mjs";
import { readTogether } from "./runner-io.mjs";

export const EVIDENCE = "docs/requirements/shared/rel002-release-and-issue-workflow/evidence";
export const hashBytes = bytes => createHash("sha256").update(bytes).digest("hex");
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + "\n");

function files(directory, prefix = "") {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap(entry => {
    requireCheck(!entry.isSymbolicLink() && (entry.isDirectory() || entry.isFile()), "Evidence must contain regular files.");
    const name = prefix + entry.name;
    return entry.isDirectory() ? files(directory, name + "/") : [name];
  }).sort();
}

export async function prepareCloseEvidence({ root, progress, fromVersions, read, collect = collectArtifact, verify = collectActionsVerification, measure = (_name, action) => action() }) {
  const { repo, tag, candidate, assets, releaseId } = progress;
  const version = releaseTag(tag);
  requireCheck(repo === "zhshenry/ai-bot" && /^[a-f0-9]{40}$/.test(candidate) && Array.isArray(assets) && assets.length === 4, "Invalid frozen release identity.");
  const identity = { repo, tag, candidate, assets: assets.map(({ name, size, sha256 }) => ({ name, size, sha256 })) };
  requireCheck(hashBytes(JSON.stringify(identity)) === progress.fingerprint, "Release progress identity or asset hashes changed.");
  requireCheck(fromVersions?.length > 0 && new Set(fromVersions).size === fromVersions.length, "List each required upgrade source with --from-version.");
  for (const from of fromVersions) requireCheck(compareReleaseVersions(releaseVersion(from).version, version.version) < 0 && progress.upgrades?.[from], `Missing required upgrade receipt: ${from}`);
  const release = await measure("close:release-identity", () => read(`repos/${repo}/releases/${releaseId}`));
  requireCheck(release.id === releaseId && release.tag_name === tag && release.prerelease === version.prerelease && !release.draft &&
    Number.isFinite(Date.parse(release.published_at)), "Closing requires the authenticated published release.");
  requireCheck(release.assets?.length === assets.length && assets.every(asset => release.assets.filter(item =>
    item.name === asset.name && item.state === "uploaded" && item.size === asset.size && item.digest === `sha256:${asset.sha256}`).length === 1),
  "Published assets differ from the accepted build.");
  const releaseIdentity = { id: release.id, tag_name: release.tag_name, draft: release.draft, prerelease: release.prerelease,
    published_at: release.published_at, html_url: release.html_url,
    assets: release.assets.map(({ name, state, size, digest }) => ({ name, state, size, digest })).sort((a, b) => a.name.localeCompare(b.name)) };
  let ref = (await measure("close:tag", () => read(`repos/${repo}/git/ref/tags/${tag}`))).object;
  if (ref.type === "tag") ref = (await measure("close:annotated-tag", () => read(`repos/${repo}/git/tags/${ref.sha}`))).object;
  requireCheck(ref.type === "commit" && ref.sha === candidate, "Published tag differs from the frozen candidate.");
  requireCheck(progress.ci?.runId && progress.verification?.draft?.runId && progress.verification?.published?.runId, "Full CI and both installation channels are required.");
  const runId = progress.ci.runId;
  const ci = await measure("close:ci-identity", () => read(`repos/${repo}/actions/runs/${runId}`));
  const jobs = (await measure("close:ci-jobs", () => read(`repos/${repo}/actions/runs/${runId}/attempts/${ci.run_attempt}/jobs?per_page=100`))).jobs;
  const artifacts = (await measure("close:ci-artifacts", () => read(`repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`))).artifacts;
  const proof = validateCiProof({ run: ci, jobs, artifacts, candidate, repo });
  requireCheck(proof.attempt === progress.ci.attempt, "Full CI attempt changed since release acceptance.");
  const reports = new Map([["ci/run.json", jsonBytes(ci)], ["ci/jobs.json", jsonBytes({ jobs })], ["ci/artifacts.json", jsonBytes({ artifacts })],
    ["release.json", jsonBytes(releaseIdentity)]]);
  const add = (prefix, directory) => {
    for (const name of files(directory)) {
      requireCheck(/\.(?:json|png|txt|md|log)$/.test(name), `Unsupported evidence file: ${name}`);
      reports.set(prefix + "/" + name, readFileSync(join(directory, name)));
    }
  };
  for (let shard = 1; shard <= 8; shard++) {
    const artifact = artifacts.find(item => item.name.startsWith(`ai-bot-vitest-${shard}-${candidate}-${ci.run_attempt}-`));
    const receipt = await measure(`close:ci-artifact:${shard}`, () => collect({ root, repo, run: ci, artifact, authenticate: async () => {
      const [currentRun, currentArtifact] = await readTogether(read, [`repos/${repo}/actions/runs/${runId}`, `repos/${repo}/actions/artifacts/${artifact.id}`]);
      return {run: currentRun, artifact: currentArtifact};
    } }));
    add(`ci/shard-${shard}`, receipt.directory);
  }
  let bundleSha256;
  for (const channel of ["draft", "published"]) {
    const saved = progress.verification[channel];
    const receipt = await measure(`close:installed:${channel}`, () => verify({ root, repo, read, collect, candidate, expected: assets, runId: saved.runId, verifier: saved.verifier,
      release: { ...release, draft: channel === "draft" } }));
    requireCheck(receipt.attempt === saved.attempt, "Installation run attempt changed since acceptance.");
    add(channel, receipt.directory);
    if (channel === "published") bundleSha256 = receipt.installedBundleSha256;
  }
  for (const from of fromVersions) {
    const saved = progress.upgrades[from];
    const receipt = await measure(`close:upgrade:${from}`, () => verify({ root, repo, read, collect, candidate, expected: assets, release, runId: saved.runId,
      verifier: saved.verifier, upgrading: true, bundleSha256 }));
    requireCheck(receipt.attempt === saved.attempt && receipt.oldVersion === from, "Upgrade source or attempt changed since acceptance.");
    add(`upgrade-${from}`, receipt.directory);
  }
  const current = await measure("close:ci-recheck", () => read(`repos/${repo}/actions/runs/${runId}`));
  requireCheck(current.run_attempt === ci.run_attempt && current.conclusion === "success", "Full CI changed while exporting.");
  return measure("close:retain-evidence", () => {
    const date = new Date(Date.parse(release.published_at) + 8 * 60 * 60_000).toISOString().slice(0, 10).replaceAll("-", "");
    const folder = `release-${tag}-${date}`, directory = join(root, EVIDENCE, folder), retained = new Map(), manifest = [];
    ensureEvidenceDirectory(root, join(root, EVIDENCE));
    const temporary = join(root, ".aibot-scratch/verify-evidence/release-close"); ensureEvidenceDirectory(root, temporary);
    const existed = existsSync(directory);
    if (existed) ensureEvidenceDirectory(root, directory);
    for (const [name, original] of reports) {
      const compressed = original.length > 512 * 1024 && !name.endsWith(".png");
      const file = name + (compressed ? ".gz" : ""), bytes = compressed ? gzipSync(original) : original;
      retained.set(file, bytes);
      manifest.push({ file, size: bytes.length, sha256: hashBytes(bytes), ...(compressed ? { originalSize: original.length, originalSha256: hashBytes(original) } : {}) });
    }
    const record = { schema: 1, repo, tag, candidate, releaseId, ci: proof, fromVersions, files: manifest };
    retained.set("manifest.json", jsonBytes(record));
    if (existed) {
      requireCheck(files(directory).sort().join("\0") === [...retained.keys()].sort().join("\0"), "Existing evidence directory differs; preserve it and investigate.");
      for (const [name, bytes] of retained) requireCheck(hashBytes(readFileSync(join(directory, name))) === hashBytes(bytes), `Existing evidence differs: ${name}`);
    } else {
      const staged = mkdtempSync(join(temporary, "export-"));
      try {
        for (const [name, bytes] of retained) { const file = join(staged, name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes, { flag: "wx" }); }
        renameSync(staged, directory);
      } finally { if (existsSync(staged)) rmSync(staged, { recursive: true, force: true }); }
    }
    const attributes = join(root, EVIDENCE, ".gitattributes"), rule = `${folder}/** -text`;
    const previous = existsSync(attributes) ? readFileSync(attributes, "utf8") : "";
    if (!previous.split(/\r?\n/).includes(rule)) {
      const staged = mkdtempSync(join(temporary, "attributes-"));
      try { writeFileSync(join(staged, "attributes"), previous + (previous && !previous.endsWith("\n") ? "\n" : "") + rule + "\n"); renameSync(join(staged, "attributes"), attributes); }
      finally { rmSync(staged, { recursive: true, force: true }); }
    }
    return { ...record, directory: relative(root, directory).replaceAll("\\", "/"), retainedFiles: [...retained.keys()] };
  });
}
