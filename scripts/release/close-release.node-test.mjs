import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ciOutputs, selectPushScope, WINDOWS_OS } from "../ci-scope.mjs";
import { cancelRedundantCi, retryTransient, waitForDocumentationCi, waitForPreviousCi } from "./close-ci.mjs";
import { EVIDENCE, hashBytes, prepareCloseEvidence } from "./close-evidence.mjs";
import { closingFiles, gitAt, pendingDocs, submitClose, verifyStagedDocs } from "./close-release.mjs";
import { openProgress, releaseStage } from "./release-progress.mjs";

const repo = "zhshenry/ai-bot", candidate = "a".repeat(40), tag = "v1.2.3-rc.2";
function directory(t) { const root = mkdtempSync(join(tmpdir(), "aibot-close-")); t.after(() => rmSync(root, { recursive: true, force: true })); return root; }
function ciRun(sha, id = 42) { return { id, run_attempt: 1, head_sha: sha, path: ".github/workflows/ci.yml", event: "push",
  status: "completed", conclusion: "success", repository: { full_name: repo }, head_repository: { full_name: repo }, created_at: new Date().toISOString() }; }

function fixture(t) {
  const parent = directory(t), root = join(parent, "repo"), remote = join(parent, "remote.git"); mkdirSync(root);
  execFileSync("git", ["init", "--quiet", "--bare", remote]);
  const git = gitAt(root); git(["init", "--quiet", "-b", "dev"]); git(["config", "user.name", "Release fixture"]);
  git(["config", "user.email", "fixture@example.invalid"]); git(["config", "commit.gpgsign", "false"]); git(["config", "core.autocrlf", "true"]);
  mkdirSync(join(root, "docs")); writeFileSync(join(root, "source.ts"), "source\n"); writeFileSync(join(root, "docs/proposal.md"), "base\n");
  writeFileSync(join(root, ".git/info/exclude"), ".aibot-scratch/\n"); git(["add", "."]); git(["commit", "--quiet", "-m", "base"]);
  git(["remote", "add", "origin", remote]); git(["push", "--quiet", "origin", "HEAD:dev", "HEAD:main"]);
  return { root, git, base: git(["rev-parse", "HEAD"]), remote };
}

function evidenceFixture(t) {
  const root = directory(t), assets = Array.from({ length: 4 }, (_, i) => ({ name: `asset-${i}`, size: i + 1, sha256: String(i + 1).repeat(64) }));
  const ci = ciRun(candidate), artifacts = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `ai-bot-vitest-${i + 1}-${candidate}-1-win22-test-X64-24.22.3`, size_in_bytes: 10 }));
  const jobs = [{ name: "CI", conclusion: "success" }, ...artifacts.map((_, i) => ({ name: `vitest (windows-2022, shard ${i + 1}/8)`, conclusion: "success", steps: [{ name: "Run tests", conclusion: "success" }] }))];
  const identity = { repo, tag, candidate, assets };
  const progress = { ...identity, fingerprint: hashBytes(JSON.stringify(identity)), releaseId: 99, ci: { runId: 42, attempt: 1 },
    verification: { draft: { runId: 43, attempt: 1, verifier: candidate }, published: { runId: 44, attempt: 1, verifier: candidate } },
    upgrades: { "1.2.3-rc.1": { runId: 45, attempt: 1, verifier: candidate } } };
  const release = { id: 99, tag_name: tag, draft: false, prerelease: true, published_at: "2026-12-07T09:00:00Z",
    assets: assets.map(asset => ({ name: asset.name, size: asset.size, state: "uploaded", digest: "sha256:" + asset.sha256, download_count: 0 })) };
  const receipt = directory(t); writeFileSync(join(receipt, "context.json"), '{"line":"original"}\r\n');
  const read = endpoint => endpoint.includes("/releases/") ? release : endpoint.includes("/git/ref/") ? { object: { type: "commit", sha: candidate } }
    : endpoint.includes("/jobs?") ? { jobs } : endpoint.includes("/artifacts?") ? { artifacts } : ci;
  return { root, progress, release, read, fromVersions: ["1.2.3-rc.1"], collect: async () => ({ directory: receipt }),
    verify: async options => ({ directory: receipt, attempt: 1, oldVersion: options.upgrading ? "1.2.3-rc.1" : undefined, installedBundleSha256: "b".repeat(64) }) };
}

test("evidence export preserves mixed newlines with an automatic directory rule, and refuses changed originals", async t => {
  const options = evidenceFixture(t), record = await prepareCloseEvidence(options);
  assert.equal(readFileSync(join(options.root, record.directory, "published/context.json"), "utf8"), '{"line":"original"}\r\n');
  assert.match(readFileSync(join(options.root, EVIDENCE, ".gitattributes"), "utf8"), /release-v1\.2\.3-rc\.2-20261207\/\*\* -text/);
  assert.deepEqual(await prepareCloseEvidence(options), record);
  writeFileSync(join(options.root, record.directory, "published/context.json"), "tampered");
  await assert.rejects(prepareCloseEvidence(options), /Existing evidence differs/);
});

test("closing rejects incomplete upgrade paths, changed published tags, asset identities and attempts", async t => {
  for (const change of [o => { o.fromVersions = []; }, o => { o.fromVersions = ["1.2.2"]; },
    o => { o.release.tag_name = "v1.2.4-rc.1"; }, o => { o.progress.assets[0].sha256 = "f".repeat(64); },
    o => { o.release.assets[0].digest = "sha256:" + "f".repeat(64); },
    o => { o.progress.ci.attempt = 2; }, o => { o.verify = async () => ({ attempt: 2 }); }]) {
    const options = evidenceFixture(t); change(options); await assert.rejects(prepareCloseEvidence(options));
  }
});

test("closing timings separate authenticated evidence reads and retained-byte validation, preserving failures", async t => {
  const options = evidenceFixture(t);
  const timing = openProgress(join(options.root, "timings/progress.json"), options.progress);
  const measure = (name, action) => releaseStage(timing, name, action);
  const result = await prepareCloseEvidence({...options, measure});
  for (const name of ["close:release-identity", "close:ci-artifact:1", "close:installed:draft", "close:upgrade:1.2.3-rc.1", "close:retain-evidence"]) {
    assert.ok(timing.data.stages.some(stage => stage.name === name && stage.status === "passed"));
  }
  writeFileSync(join(options.root, result.directory, "published/context.json"), "tampered");
  await assert.rejects(prepareCloseEvidence({...options, measure}), /Existing evidence differs/);
  assert.equal(timing.data.stages.at(-1).status, "failed");
  assert.ok(timing.data.stages.every(stage => Number.isFinite(stage.durationMs) && stage.durationMs >= 0));
});

test("a published asset's changing download count does not invalidate immutable closing evidence", async t => {
  const options = evidenceFixture(t), record = await prepareCloseEvidence(options);
  const before = readFileSync(join(options.root, record.directory, "release.json"));
  options.release.assets[0].download_count++;
  assert.deepEqual(await prepareCloseEvidence(options), record);
  assert.deepEqual(readFileSync(join(options.root, record.directory, "release.json")), before);
});

test("a single documentation commit waits for both predecessors, preserves evidence and atomically updates both branches", async t => {
  const f = fixture(t), evidence = `${EVIDENCE}/release-${tag}-20261207`;
  mkdirSync(join(f.root, evidence), { recursive: true });
  writeFileSync(join(f.root, EVIDENCE, ".gitattributes"), `release-${tag}-20261207/** -text\n`);
  const original = Buffer.from('LF\nCRLF\r\n'); writeFileSync(join(f.root, evidence, "raw.json"), original);
  writeFileSync(join(f.root, "docs/proposal.md"), "completed\r\n"); writeFileSync(join(f.root, "docs/tasks.md"), "verified\n");
  let waiting = true, sleeps = 0;
  const read = async () => ({ workflow_runs: [{ ...ciRun(f.base), status: waiting ? "in_progress" : "completed" }] });
  const result = await submitClose({ ...f, record: { tag, candidate: f.base }, read, onWait: () => {}, sleep: async () => {
    sleeps++; assert.equal(f.git(["ls-remote", "origin", "refs/heads/main"]).split(/\s/)[0], f.base); waiting = false;
  } });
  assert.equal(sleeps, 1); assert.equal(f.git(["rev-list", "--count", `${f.base}..HEAD`]), "1");
  assert.deepEqual(f.git(["show", `HEAD:${evidence}/raw.json`], true), original);
  for (const branch of ["dev", "main"]) assert.equal(f.git(["ls-remote", "origin", `refs/heads/${branch}`]).split(/\s/)[0], result.commit);
  const selected = selectPushScope(result.files), outputs = ciOutputs({ checks: selected.checks }, WINDOWS_OS);
  assert.equal(selected.runtime, false); assert.equal(outputs.jobs.includes("build"), false); assert.equal(JSON.stringify(outputs).includes("shard "), false);
  assert.equal(f.git(["status", "--porcelain"]), "");
});

test("a scoped close stages 500 literal long paths, keeps concurrent notes and reconciles a lost push response", async t => {
  const f = fixture(t), directory = `${EVIDENCE}/release-${tag}-20261207`;
  mkdirSync(join(f.root, directory), { recursive: true });
  writeFileSync(join(f.root, EVIDENCE, ".gitattributes"), `release-${tag}-20261207/** -text\n`);
  writeFileSync(join(f.root, directory, "manifest.json"), "{}\n");
  const files = Array.from({length: 500}, (_, i) => {
    const file = `report [${i}] 中文.json`, bytes = Buffer.from(`line ${i}\r\nline\n`);
    writeFileSync(join(f.root, directory, file), bytes);
    return {file, sha256: hashBytes(bytes)};
  });
  const record = {tag, candidate: f.base, releaseId: 9, directory, files};
  const draft = join(f.root, "docs/parallel.md"), input = "one\r\ntwo\n";
  writeFileSync(draft, "original"); writeFileSync(join(f.root, "docs/proposal.md"), input);
  const scope = closingFiles(f.root, record, [{path: "docs/proposal.md", sha256: hashBytes(input)}]);
  const state = join(f.root, ".aibot-scratch/close.json");
  let pushes = 0;
  const options = {...f, scope, record, state, sleep: async () => {}, read: async () => {
    writeFileSync(draft, "another writer");
    return {workflow_runs: [ciRun(f.base)]};
  }, git(args, ...rest) {
    assert.ok(args.join(" ").length < 1024);
    const result = f.git(args, ...rest);
    if (args[0] === "push") { pushes++; throw new Error("TLS handshake timeout"); }
    return result;
  }};
  const closed = await submitClose(options);
  assert.equal(closed.files.length, 503);
  assert.equal(readFileSync(draft, "utf8"), "another writer");
  assert.equal(f.git(["status", "--porcelain"]), "?? docs/parallel.md");
  assert.equal(f.git(["show", `HEAD:${directory}/${files[499].file}`], true).toString(), "line 499\r\nline\n");
  assert.equal((await submitClose(options)).commit, closed.commit);
  assert.equal(pushes, 1);
  await assert.rejects(submitClose({...options, record: {...record, releaseId: 10}}), /checkpoint/);
  writeFileSync(join(f.root, "docs/proposal.md"), "changed");
  await assert.rejects(submitClose(options), /input changed/);
});

test("staged parallel work is preserved and a stale index is normalized without changing evidence", async t => {
  const f = fixture(t), file = "docs/proposal.md";
  writeFileSync(join(f.root, file), "one\r\ntwo\r\n");
  f.git(["-c", "core.autocrlf=false", "add", file]);
  writeFileSync(join(f.root, "docs/parallel.md"), "parallel");
  f.git(["add", "docs/parallel.md"]);
  const scope = new Map([[file, hashBytes(readFileSync(join(f.root, file)))]]);
  assert.throws(() => pendingDocs(f.root, f.git, scope), /unrelated staged/);
  assert.equal(f.git(["show", ":docs/parallel.md"]), "parallel");
  f.git(["restore", "--staged", "docs/parallel.md"]);
  await submitClose({...f, scope, record: {tag, candidate: f.base}, read: async () => ({workflow_runs: [ciRun(f.base)]})});
  assert.equal(f.git(["show", `HEAD:${file}`], true).toString(), "one\ntwo\n");
});

test("transient reads back off twice, never retry authorization or integrity failures", async () => {
  const waits = [];
  let calls = 0;
  assert.equal(await retryTransient(() => { if (++calls < 3) throw new Error("TLS handshake timeout"); return 42; }, async ms => waits.push(ms)), 42);
  assert.deepEqual(waits, [1000, 2000]);
  for (const message of ["HTTP 403", "digest mismatch", "TLS certificate expired", "HTTP 503"]) {
    let attempts = 0;
    await assert.rejects(retryTransient(() => { attempts++; throw new Error(message); }, async () => {}));
    assert.equal(attempts, message === "HTTP 503" ? 3 : 1);
  }
});

test("a changed index or working file is blocked before a push and staged source changes cannot hide behind a working revert", t => {
  const f = fixture(t); writeFileSync(join(f.root, "docs/tasks.md"), "expected\n");
  const snapshot = pendingDocs(f.root, f.git); f.git(["add", "docs/tasks.md"]);
  writeFileSync(join(f.root, "docs/tasks.md"), "changed\n");
  assert.throws(() => verifyStagedDocs(f.root, f.git, snapshot), /Staged bytes differ/);
  f.git(["add", "docs/tasks.md"]); assert.throws(() => verifyStagedDocs(f.root, f.git, snapshot), /Staged bytes differ/);
  writeFileSync(join(f.root, "source.ts"), "new source\n"); f.git(["add", "source.ts"]); writeFileSync(join(f.root, "source.ts"), "source\n");
  assert.throws(() => pendingDocs(f.root, f.git), /only accepts documentation/);
  assert.equal(f.git(["ls-remote", "origin", "refs/heads/main"]).split(/\s/)[0], f.base);
});

test("unproven predecessors stop the handoff instead of weakening CI or silently pushing", async t => {
  const f = fixture(t); writeFileSync(join(f.root, "docs/tasks.md"), "ready\n");
  await assert.rejects(submitClose({ ...f, record: { tag, candidate: f.base }, read: async () => ({ workflow_runs: [] }), sleep: async () => assert.fail("no active CI") }), /no green or active/);
  assert.equal(f.git(["rev-parse", "HEAD"]), f.base);
  const dispatch = { ...ciRun(f.base), event: "workflow_dispatch" };
  await assert.rejects(waitForPreviousCi({ sha: f.base, read: async endpoint => endpoint.includes("/jobs?") ? { jobs: [{ name: "CI", conclusion: "success" }] }
    : { workflow_runs: [dispatch] } }), /no green or active/);
});

test("cancellation protects another commit and only removes a duplicate already covered by successful CI", async () => {
  const run = { ...ciRun(candidate, 1), status: "in_progress" }, keep = ciRun("b".repeat(40), 2); let cancelled = 0;
  const options = { repo, runId: 1, keepId: 2, read: async path => path.endsWith("/1") ? run : keep, cancel: async () => { cancelled++; } };
  await assert.rejects(cancelRedundantCi(options), /required predecessor/); assert.equal(cancelled, 0);
  keep.head_sha = candidate; keep.conclusion = "failure";
  await assert.rejects(cancelRedundantCi(options), /successful authoritative/); assert.equal(cancelled, 0);
  keep.conclusion = "success"; await cancelRedundantCi(options); assert.equal(cancelled, 1);
});

test("closing CI waits for publication then authenticates the actual documentation job without build or eight shards", async () => {
  const run = ciRun(candidate); let visible = false, sleeps = 0;
  const jobs = [{ name: "CI", conclusion: "success" }, { name: "build", conclusion: "skipped" },
    { name: "vitest (windows-2022, docs tests)", conclusion: "success", steps: [{ name: "Run tests", conclusion: "success" }] }];
  const options = { sha: candidate, onWait: () => {}, sleep: async () => { visible = true; sleeps++; },
    read: async path => path.includes("/workflows/") ? { workflow_runs: visible ? [run] : [] } : path.includes("/jobs?") ? { jobs } : run };
  assert.equal((await waitForDocumentationCi(options)).runId, 42); assert.equal(sleeps, 1);
  jobs[1].conclusion = "success"; await assert.rejects(waitForDocumentationCi(options), /documentation-only scope/);
  jobs[1].conclusion = "skipped"; jobs.push({ name: "vitest (windows-2022, shard 1/8)", conclusion: "success" });
  await assert.rejects(waitForDocumentationCi(options), /documentation-only scope/);
});
