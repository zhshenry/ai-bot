import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ciOutputs, selectPushScope, WINDOWS_OS } from "../ci-scope.mjs";
import { cancelRedundantCi, retryTransient, waitForDocumentationCi, waitForPreviousCi } from "./close-ci.mjs";
import { EVIDENCE, hashBytes, prepareCloseEvidence } from "./close-evidence.mjs";
import { closingCi, closingFiles, gitAt, pendingDocs, submitClose, verifyStagedDocs } from "./close-release.mjs";
import { closingVerified, syncDevelopment } from "./run-actions.mjs";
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

function parallelFixture(t) {
  const f = fixture(t), next = join(directory(t), "next"), dev = gitAt(next);
  f.git(["clone", "--quiet", "--branch", "dev", f.remote, next]);
  dev(["config", "user.name", "Developer"]); dev(["config", "user.email", "dev@example.invalid"]);
  dev(["config", "commit.gpgsign", "false"]);
  const advance = (path, content) => {
    writeFileSync(join(next, path), content);
    dev(["add", path]); dev(["commit", "-qm", "next release"]); dev(["push", "-q", "origin", "dev"]);
    return dev(["rev-parse", "HEAD"]);
  };
  const file = "docs/proposal.md";
  writeFileSync(join(f.root, file), "closed\n");
  const scope = new Map([[file, hashBytes(readFileSync(join(f.root, file)))]]);
  const predecessors = [];
  const options = {...f, record: {tag, candidate: f.base, releaseId: 31}, parallel: true, scope,
    state: join(f.root, ".aibot-scratch/close.json"), sleep: async () => {}, read: async path => {
      const sha = new URL("https://example.invalid" + path).searchParams.get("head_sha");
      predecessors.push(sha);
      return {workflow_runs: [ciRun(sha)]};
    }};
  return {f, options, advance, predecessors, tip: branch => f.git(["ls-remote", "origin", "refs/heads/" + branch]).split(/\s/)[0]};
}

test("parallel closing merges only reviewed docs into a moving dev and never ships its source", async t => {
  const {f, options, advance, predecessors, tip} = parallelFixture(t);
  const first = advance("source.ts", "next\n");
  let latest;
  const result = await submitClose({...options, git(args, ...rest) {
    if (args[0] === "push" && !latest) latest = advance("docs/parallel.md", "concurrent\n");
    return f.git(args, ...rest);
  }});
  assert.ok(predecessors.includes(f.base) && predecessors.includes(first) && predecessors.includes(latest));
  assert.equal(tip("main"), result.commit);
  assert.equal(f.git(["rev-parse", result.commit + "^"]), f.base);
  assert.equal(f.git(["show", result.commit + ":source.ts"]), "source");
  const merged = tip("dev");
  assert.equal(merged, result.developmentCommit);
  assert.equal(f.git(["rev-parse", merged + "^1"]), latest);
  assert.equal(f.git(["rev-parse", merged + "^2"]), result.commit);
  assert.equal(f.git(["show", merged + ":source.ts"]), "next");
  assert.equal(f.git(["show", merged + ":docs/parallel.md"]), "concurrent");
  assert.equal(f.git(["show", merged + ":docs/proposal.md"]), "closed");
  const again = f.git(["commit-tree", merged + "^{tree}", "-p", merged, "-m", "later work"]);
  f.git(["push", "-q", "origin", again + ":refs/heads/dev"]);
  assert.equal((await submitClose(options)).commit, result.commit);
  assert.equal(tip("dev"), again);
});

test("conflicting development edits leave both remote branches untouched", async t => {
  const {f, options, advance, tip} = parallelFixture(t);
  const next = advance("docs/proposal.md", "next docs\n");
  await assert.rejects(submitClose(options), /conflict/i);
  assert.equal(tip("main"), f.base);
  assert.equal(tip("dev"), next);
});

test("parallel cloud handoff leaves a verified candidate's descendants and their CI alone", async t => {
  const {f, advance, tip} = parallelFixture(t);
  const next = advance("source.ts", "concurrent\n");
  const options = {candidate: f.base, ciRun: 42, parallel: true, read: async () => ciRun(f.base),
    cancel: () => assert.fail("developer CI is independent"), runGit: async args => f.git(args)};
  assert.equal((await syncDevelopment(options)).previous, next);
  assert.equal(tip("dev"), next);
  assert.equal(tip("main"), f.base);
  await assert.rejects(syncDevelopment({...options, parallel: false}));
});

test("a development predecessor needs its own green CI before either branch is pushed", async t => {
  const {f, options, advance, tip} = parallelFixture(t);
  const next = advance("source.ts", "next\n");
  await assert.rejects(submitClose({...options, read: async path => path.includes(next)
    ? {workflow_runs: []} : options.read(path)}), /no green or active/);
  assert.equal(tip("main"), f.base);
  assert.equal(tip("dev"), next);
});

test("a superseded development predecessor is replaced with a fresh CI check on its successor", async t => {
  const {f, options, advance, tip, predecessors} = parallelFixture(t);
  const previous = advance("source.ts", "work in progress\n");
  let next;
  const result = await submitClose({...options, read: async path => {
    if (!path.includes(previous)) return options.read(path);
    next ??= advance("source.ts", "ready\n");
    return {workflow_runs: []};
  }});
  assert.ok(next && predecessors.includes(next));
  assert.equal(result.predecessors.dev, next);
  assert.equal(f.git(["show", tip("dev") + ":source.ts"]), "ready");
  assert.equal(f.git(["show", tip("main") + ":source.ts"]), "source");
});

test("changing main while closing cannot push release records to either branch", async t => {
  const {f, options, tip} = parallelFixture(t);
  const other = f.git(["commit-tree", f.base + "^{tree}", "-p", f.base, "-m", "another release"]);
  await assert.rejects(submitClose({...options, read: async path => {
    f.git(["push", "-q", "origin", other + ":refs/heads/main"]);
    return options.read(path);
  }}), /Production changed/);
  assert.equal(tip("dev"), f.base);
  assert.equal(tip("main"), other);
});

test("a fresh runner restores the frozen documents after an interrupted atomic push", async t => {
  const {f, options, advance, tip} = parallelFixture(t);
  const next = advance("source.ts", "next\n");
  await assert.rejects(submitClose({...options, git(args, ...rest) {
    if (args[0] === "push") throw new Error("push interrupted");
    return f.git(args, ...rest);
  }}), /push interrupted/);
  assert.equal(tip("main"), f.base);
  assert.equal(tip("dev"), next);
  const fresh = join(directory(t), "fresh");
  f.git(["clone", "-q", "-b", "main", f.remote, fresh]);
  const git = gitAt(fresh);
  git(["switch", "-qc", "dev"]); git(["config", "user.name", "New runner"]);
  git(["config", "user.email", "new@example.invalid"]); git(["config", "commit.gpgsign", "false"]);
  writeFileSync(join(fresh, "docs/proposal.md"), "closed\n");
  const restored = await submitClose({...options, root: fresh, git});
  assert.equal(tip("main"), restored.commit);
  assert.equal(tip("dev"), restored.developmentCommit);
  assert.equal(git(["show", restored.developmentCommit + ":source.ts"]), "next");
});

test("branch-specific CI checks bind both closing commits to the correct branch", async () => {
  const dev = "b".repeat(40), result = {commit: candidate, developmentCommit: dev};
  const mainRun = {...ciRun(candidate), head_branch: "main"}, devRun = {...ciRun(dev, 43), head_branch: "dev"};
  const jobs = [{name: "CI", conclusion: "success"}, {name: "vitest (windows-2022, docs tests)", conclusion: "success",
    steps: [{name: "Run tests", conclusion: "success"}]}];
  const read = async path => path.includes("/workflows/") ? {workflow_runs: [mainRun, devRun]}
    : path.includes("/jobs?") ? {jobs} : path.endsWith("/43") ? devRun : mainRun;
  const ci = {...await closingCi(result, read), status: "passed"};
  assert.equal(ci.development.runId, 43);
  assert.ok(closingVerified({...result, ci}));
  assert.equal(closingVerified({...result, ci: {...ci, development: undefined}}), false);
  assert.equal(closingVerified({...result, ci: {...ci, development: {sha: candidate}}}), false);
  await assert.rejects(waitForDocumentationCi({sha: dev, branch: "dev", sleep: async () => {}, onWait: () => {},
    read: async () => ({workflow_runs: [{...devRun, head_branch: "main"}]})}), /missing or failed/);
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
