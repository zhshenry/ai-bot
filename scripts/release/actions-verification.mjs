import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requireCheck } from "./release-assets.mjs";
import { collectArtifact } from "./actions-artifact.mjs";
import { readTogether } from "./runner-io.mjs";

export function validateActionsVerification({ run, jobs, artifacts, context, verification, installed, upgrade, repo, candidate, verifier = candidate, release, expected, bundleSha256 }) {
  requireCheck(run.head_sha === verifier && run.head_repository?.full_name === repo && run.repository?.full_name === repo &&
    run.path === ".github/workflows/ai-bot-release-verification.yml" && run.event === "workflow_dispatch" &&
    run.status === "completed" && run.conclusion === "success", "Release verification must be a successful trusted workflow on the exact candidate.");
  const upgrading = Boolean(upgrade);
  const artifactName = upgrading ? `ai-bot-upgrade-${run.id}-${run.run_attempt}` : `ai-bot-release-verification-${run.id}-${run.run_attempt}`;
  requireCheck(artifacts.filter(item => item.name === artifactName && !item.expired && item.size_in_bytes > 0).length === 1, "Missing authenticated current-attempt verification artifact.");
  requireCheck(context.repository === repo && String(context.runId) === String(run.id) && String(context.attempt) === String(run.run_attempt) &&
    (upgrading ? context.target : context.tested) === candidate && context.verifier === run.head_sha && context.releaseTag === release.tag_name &&
    context.releaseChannel === (release.draft ? "draft" : "published"), "Verification context does not match run, candidate, release or channel.");
  if (upgrading) {
    requireCheck(!release.draft && jobs.some(job => job.name === "public-upgrade" && job.conclusion === "success"), "Missing public upgrade job.");
    requireCheck(upgrade.status === "passed" && upgrade.candidate === candidate && upgrade.verifier === run.head_sha &&
      upgrade.version === release.tag_name.slice(1) && upgrade.oldVersion && upgrade.oldVersion !== upgrade.version &&
      upgrade.installedBundleSha256 === bundleSha256 && upgrade.checks?.length >= 6 && upgrade.automaticRestart?.version === upgrade.version,
    "Upgrade receipt must prove automatic restart into the accepted bundle and preserved data.");
    return { runId: run.id, attempt: run.run_attempt, candidate, verifier, oldVersion: upgrade.oldVersion, version: upgrade.version,
      installedBundleSha256: upgrade.installedBundleSha256, url: run.html_url };
  }
  requireCheck(jobs.some(job => job.name === "downloaded-installer" && job.conclusion === "success" &&
    ["Download and verify release assets", "Install those downloaded bytes without a rebuild"].every(name =>
      job.steps?.some(step => step.name === name && step.conclusion === "success"))), "Missing real download and installed acceptance steps.");
  requireCheck(verification.status === "passed" && verification.tag === release.tag_name && verification.releaseId === release.id &&
    verification.draft === release.draft && verification.prerelease === release.prerelease && verification.updateMetadata?.checksumsVerified === true &&
    verification.updateMetadata.version === release.tag_name.slice(1) && verification.assets?.length === expected.length, "Download verification belongs to a different release or is incomplete.");
  for (const asset of expected) {
    const remote = release.assets.filter(item => item.name === asset.name);
    const downloaded = verification.assets.filter(item => item.name === asset.name);
    requireCheck(remote.length === 1 && remote[0].state === "uploaded" && remote[0].size === asset.size && remote[0].digest === `sha256:${asset.sha256}` &&
      downloaded.length === 1 && downloaded[0].downloaded === true && downloaded[0].size === asset.size && downloaded[0].sha256 === asset.sha256,
    `Actions must actually download the accepted bytes: ${asset.name}`);
  }
  requireCheck(release.assets.length === expected.length, "Unexpected release assets.");
  requireCheck(installed.status === "passed" && installed.version === release.tag_name.slice(1) && installed.candidate === candidate &&
    installed.verifier === run.head_sha && installed.installerSha256 === expected[0].sha256 && /^[a-f0-9]{64}$/.test(installed.installedBundleSha256) &&
    installed.checks?.length >= 5 && installed.fileGuard?.status === "passed", "Installed receipt must match this candidate, installer and protected file runner.");
  return { runId: run.id, attempt: run.run_attempt, candidate, verifier, releaseId: release.id, draft: release.draft,
    installerSha256: installed.installerSha256, installedBundleSha256: installed.installedBundleSha256, url: run.html_url };
}

export async function collectActionsVerification({ read, collect = collectArtifact, root, runId, repo, candidate, verifier = candidate, release, expected, upgrading = false, bundleSha256 }) {
  requireCheck(/^\d+$/.test(String(runId)), "An Actions run ID is required.");
  const run = await read(`repos/${repo}/actions/runs/${runId}`);
  requireCheck(run.id === Number(runId) && run.head_sha === verifier && run.repository?.full_name === repo && run.head_repository?.full_name === repo &&
    run.path === ".github/workflows/ai-bot-release-verification.yml" && run.event === "workflow_dispatch" && run.status === "completed" && run.conclusion === "success",
    "Cannot consume incomplete, failed or unrelated Actions evidence.");
  const [{ jobs }, { artifacts }] = await readTogether(read, [`repos/${repo}/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`,
    `repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`]);
  const name = upgrading ? `ai-bot-upgrade-${run.id}-${run.run_attempt}` : `ai-bot-release-verification-${run.id}-${run.run_attempt}`;
  const matches = artifacts.filter(item => item.name === name && !item.expired && item.size_in_bytes > 0);
  requireCheck(matches.length === 1, "Verification artifact is missing, ambiguous or expired.");
  const { directory, ...source } = await collect({ root, repo, run, artifact: matches[0], authenticate: async () => {
    const [currentRun, currentArtifact] = await readTogether(read, [`repos/${repo}/actions/runs/${runId}`, `repos/${repo}/actions/artifacts/${matches[0].id}`]);
    return {run: currentRun, artifact: currentArtifact};
  } });
  const json = name => JSON.parse(readFileSync(join(directory, name), "utf8"));
  const context = json("context.json");
  const reports = upgrading ? { upgrade: json("upgrade.json") } : { verification: json("verification.json"), installed: json("installed-acceptance.json") };
  const current = await read(`repos/${repo}/actions/runs/${runId}`);
  requireCheck(current.run_attempt === run.run_attempt && current.conclusion === "success", "Verification run changed while fetching its evidence.");
  return { ...validateActionsVerification({ run, jobs, artifacts, context, ...reports, repo, candidate, verifier, release, expected, bundleSha256 }), directory, ...source,
    ...(reports.installed ? { installed: reports.installed } : {}) };
}
