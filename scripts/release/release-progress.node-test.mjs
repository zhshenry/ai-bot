import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openProgress, releaseStage, uploadDraftAssets, validateCiProof } from "./release-progress.mjs";
import { collectActionsVerification, validateActionsVerification } from "./actions-verification.mjs";

const candidate = "a".repeat(40), repo = "zhshenry/ai-bot", tag = "v1.2.3-rc.1";
const expected = ["AI-Bot-1.2.3-rc.1-setup.exe", "AI-Bot-1.2.3-rc.1-setup.exe.blockmap", "latest.yml", "SHA256SUMS.txt"]
  .map((name, index) => ({ name, size: index + 1, sha256: String(index + 1).repeat(64) }));
const remoteAssets = () => expected.map(asset => ({ name: asset.name, size: asset.size, state: "uploaded", digest: "sha256:" + asset.sha256 }));

test("release progress resumes with its failures intact and rejects candidate or byte drift", async t => {
  const root = mkdtempSync(join(tmpdir(), "aibot-progress-")); t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "progress.json"), identity = { repo, tag, candidate, assets: expected };
  const progress = openProgress(file, identity);
  await assert.rejects(releaseStage(progress, "upload", async () => { throw new Error("TLS handshake failed"); }), /TLS/);
  const resumed = openProgress(file, identity);
  await releaseStage(resumed, "upload", async () => "same bytes accepted");
  assert.deepEqual(resumed.data.stages.map(stage => stage.status), ["failed", "passed"]);
  assert.match(readFileSync(join(root, "summary.md"), "utf8"), /upload: failed[\s\S]*upload: passed/);
  assert.throws(() => openProgress(file, { ...identity, candidate: "b".repeat(40) }), /different candidate/);
  assert.throws(() => openProgress(file, { ...identity, assets: expected.map(asset => ({ ...asset, sha256: "f".repeat(64) })) }), /different candidate/);
});

test("an upload accepted before a TLS disconnect is discovered without uploading those bytes again", async () => {
  const remote = { draft: true, assets: [] }, calls = [];
  await uploadDraftAssets({ expected, refresh: () => remote, sleep: async () => {}, upload(asset) {
    calls.push(asset.name); remote.assets.push(remoteAssets().find(item => item.name === asset.name));
    if (calls.length === 1) throw new Error("TLS handshake timeout");
  } });
  assert.deepEqual(calls, expected.map(asset => asset.name));
  await uploadDraftAssets({ expected, refresh: () => remote, upload() { assert.fail("already uploaded"); } });
});

test("hash mismatches, public releases and authorization failures are not transport retries", async () => {
  for (const remote of [{ draft: false, assets: remoteAssets() }, { draft: true, assets: remoteAssets().map(asset => ({ ...asset, digest: "sha256:" + "0".repeat(64) })) }]) {
    await assert.rejects(uploadDraftAssets({ expected, refresh: () => remote, upload() { assert.fail("cannot overwrite"); }, sleep() { assert.fail("cannot retry"); } }));
  }
  let calls = 0;
  await assert.rejects(uploadDraftAssets({ expected, refresh: () => ({ draft: true, assets: [] }), upload() { calls++; throw new Error("HTTP 403 forbidden"); }, sleep() { assert.fail("cannot retry auth"); } }), /403/);
  assert.equal(calls, 1);
});

test("upload timings retain the failed transfer and distinguish remote checks, backoff and accepted-byte recovery", async t => {
  const root = mkdtempSync(join(tmpdir(), "aibot-upload-timing-")); t.after(() => rmSync(root, {recursive: true, force: true}));
  const progress = openProgress(join(root, "progress.json"), {repo, tag, candidate, assets: expected});
  const remote = {draft: true, assets: []}; let transfers = 0;
  await uploadDraftAssets({expected: expected.slice(0, 1), refresh: () => remote, sleep: async () => {},
    measure: (name, action) => releaseStage(progress, name, action), upload(asset) {
      transfers++; remote.assets.push(remoteAssets().find(item => item.name === asset.name)); throw new Error("TLS disconnect after acceptance");
    }});
  assert.equal(transfers, 1);
  assert.deepEqual(progress.data.stages.map(stage => [stage.name.split(":").at(-2), stage.status]), [
    ["remote-check", "passed"], ["transfer", "failed"], ["backoff", "passed"], ["remote-check", "passed"],
  ]);
  assert.ok(progress.data.stages.every(stage => Number.isFinite(stage.durationMs) && stage.durationMs >= 0));
  assert.match(readFileSync(join(root, "summary.md"), "utf8"), /transfer:1: failed \([\d.]+ ms\)/);
});

function ciProof() {
  const run = { id: 42, run_attempt: 2, path: ".github/workflows/ci.yml", event: "workflow_dispatch", head_sha: candidate,
    repository: { full_name: repo }, head_repository: { full_name: repo }, created_at: new Date().toISOString(), status: "completed", conclusion: "success" };
  const jobs = [{ name: "CI", conclusion: "success" }, ...Array.from({ length: 8 }, (_, index) => ({
    name: "vitest (windows-2022, shard " + (index + 1) + "/8)", conclusion: "success", steps: [{ name: "Run tests", conclusion: "success" }],
  }))];
  const artifacts = Array.from({ length: 8 }, (_, index) => ({ name: "ai-bot-vitest-" + (index + 1) + "-" + candidate + "-2-win22-20261129.381.1-X64-24.22.3", expired: false, size_in_bytes: 10 }));
  return { run, jobs, artifacts, candidate, repo };
}

test("CI proof retains each actual Windows image while requiring the same Node and architecture", () => {
  const source = ciProof();
  source.artifacts[0].name = source.artifacts[0].name.replace("20261129.381.1", "20261207.389.1");
  const proof = validateCiProof(source);
  assert.equal(proof.runtime, "win22-20261129.381.1_20261207.389.1-X64-24.22.3");
  assert.deepEqual(proof.environments, source.artifacts.map((item, index) => ({ shard: index + 1, runtime: item.name.slice(`ai-bot-vitest-${index + 1}-${candidate}-2-`.length) })));
});

test("CI proof requires all eight actual shards from one candidate, attempt, Node and architecture", () => {
  assert.equal(validateCiProof(ciProof()).attempt, 2);
  for (const mutate of [
    proof => { proof.run.head_sha = "b".repeat(40); }, proof => { proof.run.path = ".github/workflows/other.yml"; },
    proof => { proof.jobs[1].conclusion = "skipped"; }, proof => { proof.jobs[1].steps = []; },
    proof => { proof.artifacts.pop(); }, proof => { proof.artifacts[0].expired = true; },
    proof => { proof.artifacts[0].name = proof.artifacts[0].name.replace("-2-win22", "-1-win22"); },
    proof => { proof.artifacts[0].name = proof.artifacts[0].name.replace("24.22.3", "24.22.4"); },
    proof => { proof.artifacts[0].name = proof.artifacts[0].name.replace("win22", "win25"); },
    proof => { proof.artifacts[0].name = proof.artifacts[0].name.replace("X64", "ARM64"); },
    proof => { proof.run.created_at = new Date(Date.now() - 4 * 24 * 60 * 60_000).toISOString(); },
  ]) { const proof = ciProof(); mutate(proof); assert.throws(() => validateCiProof(proof)); }
});

function installedProof() {
  const { run } = ciProof(); run.path = ".github/workflows/ai-bot-release-verification.yml";
  const release = { id: 9, tag_name: tag, draft: true, prerelease: true, assets: remoteAssets() };
  const context = { repository: repo, runId: "42", attempt: "2", tested: candidate, verifier: candidate, releaseTag: tag, releaseChannel: "draft" };
  const verification = { status: "passed", tag, releaseId: 9, draft: true, prerelease: true, assets: expected.map(asset => ({ ...asset, downloaded: true })),
    updateMetadata: { version: tag.slice(1), checksumsVerified: true } };
  const installed = { status: "passed", candidate, verifier: candidate, version: tag.slice(1), installerSha256: expected[0].sha256,
    installedBundleSha256: "c".repeat(64), checks: ["visible", "install", "guard", "shelf", "restart"], fileGuard: { status: "passed" } };
  return { run, release, context, verification, installed, repo, candidate, expected,
    jobs: [{ name: "downloaded-installer", conclusion: "success", steps: ["Download and verify release assets", "Install those downloaded bytes without a rebuild"].map(name => ({ name, conclusion: "success" })) }],
    artifacts: [{ name: "ai-bot-release-verification-42-2", expired: false, size_in_bytes: 10 }] };
}

test("authenticated installation evidence rejects cached bytes, wrong source, channels and skipped steps", () => {
  assert.equal(validateActionsVerification(installedProof()).installerSha256, expected[0].sha256);
  for (const mutate of [
    proof => { proof.run.repository.full_name = "someone/else"; }, proof => { proof.run.head_sha = "b".repeat(40); },
    proof => { proof.context.attempt = "1"; }, proof => { proof.context.releaseChannel = "published"; },
    proof => { proof.artifacts[0].expired = true; }, proof => { proof.jobs[0].steps[1].conclusion = "skipped"; },
    proof => { proof.verification.assets[0].downloaded = false; }, proof => { proof.verification.assets[0].sha256 = "0".repeat(64); },
    proof => { proof.installed.candidate = "b".repeat(40); }, proof => { proof.installed.fileGuard.status = "failed"; },
    proof => { proof.release.assets.push(proof.release.assets[0]); },
  ]) { const proof = installedProof(); mutate(proof); assert.throws(() => validateActionsVerification(proof)); }
});

test("upgrade evidence must prove restart into the public accepted bundle", () => {
  const proof = installedProof(); proof.release.draft = false; proof.context.releaseChannel = "published"; proof.context.target = candidate;
  proof.jobs = [{ name: "public-upgrade", conclusion: "success" }];
  proof.artifacts[0].name = "ai-bot-upgrade-42-2";
  proof.bundleSha256 = "c".repeat(64);
  proof.upgrade = { status: "passed", candidate, verifier: candidate, oldVersion: "1.2.2", version: tag.slice(1),
    installedBundleSha256: proof.bundleSha256, automaticRestart: { version: tag.slice(1) }, checks: Array(6).fill("passed") };
  assert.equal(validateActionsVerification(proof).oldVersion, "1.2.2");
  const verifier = "d".repeat(40);
  proof.verifier = verifier; proof.run.head_sha = verifier; proof.context.tested = verifier;
  proof.context.verifier = verifier; proof.upgrade.verifier = verifier;
  assert.equal(validateActionsVerification(proof).candidate, candidate);
  proof.upgrade.automaticRestart = null;
  assert.throws(() => validateActionsVerification(proof), /automatic restart/);
});

test("the collector fetches reports from authenticated current-attempt artifacts, and allows an explicitly bound verifier fix", async t => {
  const root = mkdtempSync(join(tmpdir(), "aibot-actions-receipt-")); t.after(() => rmSync(root, { recursive: true, force: true }));
  const proof = installedProof(), verifier = "d".repeat(40);
  proof.run.head_sha = verifier; proof.context.verifier = verifier; proof.installed.verifier = verifier;
  let downloads = 0;
  const options = { root, repo, runId: 42, candidate, verifier, release: proof.release, expected,
    read(endpoint) {
      if (endpoint.endsWith("/jobs?per_page=100")) return { jobs: proof.jobs };
      if (endpoint.endsWith("/artifacts?per_page=100")) return { artifacts: proof.artifacts };
      return proof.run;
    }, collect({ run, artifact }) {
      const directory = root;
      downloads++; assert.equal(run.id, 42); assert.equal(artifact.name, "ai-bot-release-verification-42-2");
      for (const [file, report] of Object.entries({ "context.json": proof.context, "verification.json": proof.verification, "installed-acceptance.json": proof.installed })) {
        writeFileSync(join(directory, file), JSON.stringify(report));
      }
      return { directory };
    } };
  assert.equal((await collectActionsVerification(options)).verifier, verifier);
  assert.equal(downloads, 1);
  assert.equal((await collectActionsVerification({...options, read: async endpoint => options.read(endpoint)})).verifier, verifier);
  assert.equal(downloads, 2);
  proof.run.conclusion = "failure";
  await assert.rejects(collectActionsVerification(options), /incomplete, failed or unrelated/);
  assert.equal(downloads, 2);
});
