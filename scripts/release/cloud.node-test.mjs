import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { closingOriginals, packagePlan, repo, scopeStatus, seal, unseal, unpackPlan, verifyScope, workflow } from "./cloud-input.mjs";
import { checkpointFiles, publication, publishPacket, restoreCheckpoint, saveCheckpoint, storeRehearsal, verifiedRehearsal } from "./cloud-checkpoint.mjs";
import { cloudRequest, rehearse } from "./cloud-run.mjs";
import { completedAttempt, followPublication, frozenInputs, releaseRoute, verifyRehearsal } from "./cloud-dispatch.mjs";
import { inspectReleaseFiles, releaseFiles } from "./release-assets.mjs";
import { checkpointArtifact, resumeArchive } from "./cloud-archive.mjs";
import { hash, readJson, writeJson } from "./runner-io.mjs";

const candidate = "a".repeat(40);
const tag = "v1.2.3-rc.2";
const root = resolve(import.meta.dirname, "../..");
function directory(t) {
  const parent = join(root, ".aibot-scratch/verify-evidence");
  mkdirSync(parent, {recursive: true});
  const path = mkdtempSync(join(parent, "rc-cloud-"));
  t.after(() => rmSync(path, {recursive: true, force: true}));
  return path;
}

test("only a main dispatch of the exact approved candidate may reach the protected environment", () => {
  const env = {GITHUB_REF: "refs/heads/main", GITHUB_SHA: candidate, GITHUB_REPOSITORY: repo,
    GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "1",
    RC_MODE: "rehearse", RC_CANDIDATE: candidate, RC_REQUEST: randomUUID(), RC_BLOB: "b".repeat(40)};
  assert.equal(cloudRequest(env).attempt, 1);
  assert.equal(cloudRequest({...env, RC_MODE: "probe"}).mode, "probe");
  for (const patch of [{GITHUB_REF: "refs/heads/dev"}, {GITHUB_SHA: "c".repeat(40)}, {GITHUB_REPOSITORY: "other/repo"},
    {GITHUB_EVENT_NAME: "push"}, {RC_MODE: "stable"}, {RC_REQUEST: ""}, {RC_BLOB: "../foo"}, {GITHUB_RUN_ATTEMPT: "0"}]) {
    assert.throws(() => cloudRequest({...env, ...patch}), /dispatch/);
  }
  const yaml = parse(readFileSync(join(root, ".github/workflows", workflow), "utf8"));
  assert.deepEqual(Object.keys(yaml.on), ["workflow_dispatch"]);
  assert.equal(yaml.on.workflow_dispatch.inputs.mode.default, "rehearse");
  assert.deepEqual(yaml.on.workflow_dispatch.inputs.mode.options, ["rehearse", "publish", "probe"]);
  assert.deepEqual(yaml.permissions, {contents: "read", actions: "read"});
  assert.equal(yaml.concurrency["cancel-in-progress"], false);
  assert.equal(yaml.jobs.rc.environment, "ai-bot-release");
  assert.equal(yaml.jobs.rc.steps[0].with["persist-credentials"], false);
  const write = yaml.jobs.rc.steps.filter(step => JSON.stringify(step).includes("AI_BOT_RELEASE_TOKEN"));
  assert.equal(write.length, 1);
  assert.equal(write[0].if, "inputs.mode == 'publish'");
  assert.match(yaml.jobs.rc.steps.find(step => step.id === "checkpoint").if, /inputs.mode == 'rehearse' && success\(\)/);
  const probe = yaml.jobs.rc.steps.find(step => step.if?.includes("inputs.mode == 'probe'"));
  assert.equal(probe.env.GH_TOKEN, "${{ github.token }}");
  assert.equal(probe.run, "pnpm release:cloud:run");
});

test("follow waits for the exact original publication and stops on failure or ambiguity", async () => {
  const inputs = {mode: "publish", candidate, request: randomUUID()};
  const run = {id: 52, run_attempt: 1, repository: {full_name: repo}, path: ".github/workflows/" + workflow,
    event: "workflow_dispatch", head_branch: "main", head_sha: candidate, display_title: "RC publish " + inputs.request,
    status: "completed", conclusion: "success"};
  const steps = [new Error("offline"), {workflow_runs: []}, {workflow_runs: [run]}, {...run, status: "queued"},
    {...run, status: "in_progress"}, run];
  const states = [], delays = [];
  const id = await followPublication(inputs, async () => {
    const next = steps.shift();
    if (next instanceof Error) throw next;
    return next;
  }, row => states.push(row.status), async ms => delays.push(ms));
  assert.equal(id, "52");
  assert.deepEqual(states, ["queued", "in_progress", "completed"]);
  assert.deepEqual(delays, [2000, 10000, 45000, 20000]);
  for (const change of [{head_sha: "b".repeat(40)}, {conclusion: "failure"}, {run_attempt: 0}, {head_branch: "dev"}]) {
    await assert.rejects(followPublication(inputs, async path => path.includes("?") ? {workflow_runs: [run]} : {...run, ...change},
      () => {}), /publication identity|successful cloud release/i);
  }
  await assert.rejects(followPublication(inputs, async () => ({workflow_runs: [run, run]})), /Ambiguous/);
  await assert.rejects(followPublication(inputs, async () => ({workflow_runs: []}), () => {}, async () => {}), /never redispatch/);
});

test("only authenticated, unchanged full rehearsals supply the original installer", async t => {
  const root = directory(t), archive = join(root, "archive"), folder = join(root, "input");
  const ref = {run: 55, attempt: 2, request: randomUUID(), blob: "d".repeat(40)};
  const plan = {tag, candidate, base: "c".repeat(40), ciRun: 123};
  const packet = randomBytes(100), key = randomBytes(32), environment = ["windows", "22"];
  assert.deepEqual(publication(publishPacket(packet, ref)), {rehearsal: ref, packet});
  assert.equal(publication(publishPacket(packet)).rehearsal, null);
  assert.throws(() => publication(publishPacket(packet, {...ref, run: -1})), /identity/);
  const version = tag.slice(1), release = join(root, "release");
  const [exe, block, meta, sums] = releaseFiles(version);
  const report = {phase: "full", workers: 1, status: "passed", steps: [{status: "passed"}],
    candidate, base: plan.base, dirty: false, relatedInWindowsMatrix: true, finishedAt: new Date().toISOString()};
  let builds = 0;
  const driver = {
    authorize() {}, checkWindows() {}, checkHandoffs() {}, handoffs() {}, checkAssets() {},
    preflight() {
      writeJson(join(root, ".aibot-scratch/verify-evidence/release-preflight/report.json"), report);
      return {candidate, finishedAt: report.finishedAt};
    },
    windows() { return {candidate, runId: plan.ciRun, attempt: 1}; },
    build() {
      builds++;
      mkdirSync(release);
      for (const name of [exe, block]) writeFileSync(join(release, name), "fixture");
      const sha = createHash("sha512").update("fixture").digest("base64");
      writeFileSync(join(release, meta), ["version: " + version, "files:", "  - url: " + exe, "    sha512: " + sha,
        "    size: 7", "path: " + exe, "sha512: " + sha].join("\n"));
      writeFileSync(join(release, sums), [exe, block, meta].map(name => hash(readFileSync(join(release, name))) + " *" + name).join("\n"));
      return inspectReleaseFiles(release, version);
    },
  };
  const proof = await rehearse(driver);
  const identity = [repo, candidate, "rehearse", ref.request, ref.blob, ref.run, ref.attempt].join("/");
  storeRehearsal({root, folder, archive, identity, key, packet, plan, proof, environment});
  const run = {id: ref.run, run_attempt: ref.attempt, repository: {full_name: repo}, head_repository: {full_name: repo},
    path: ".github/workflows/" + workflow, head_branch: "main", head_sha: candidate, event: "workflow_dispatch",
    display_title: "RC rehearse " + ref.request, status: "completed", conclusion: "success"};
  const artifact = {name: "rc-state-55-2", id: 11, workflow_run: run, size_in_bytes: 500, digest: "sha256:" + "c".repeat(64)};
  const read = async endpoint => endpoint.includes("artifacts") ? {artifacts: [artifact]} : run;
  const target = join(root, "publish");
  const check = overrides => verifiedRehearsal({ref, root: target, folder: mkdtempSync(join(root, "verify-")), plan,
    packet, key, environment, read, download: async () => archive, ...overrides});
  const verified = await check();
  assert.deepEqual(verified.windows, proof.windows);
  assert.deepEqual(verified.preflight.rehearsal, ref);
  await assert.rejects(verified.prepare({checkBuildTarget() {throw new Error("existing release");}}), /existing/);
  const assets = await verified.prepare({checkBuildTarget() {}, checkAssets: saved => assert.deepEqual(saved, proof.assets)});
  assert.deepEqual(assets.map(item => item.sha256), proof.assets.map(item => item.sha256));
  assert.equal(builds, 1);
  assert.equal(await check({environment: ["changed"]}), null);
  await assert.rejects(check({ref: {...ref, attempt: 3}}), /attempt/);
  await assert.rejects(check({packet: randomBytes(100)}), /inputs/);
  await assert.rejects(check({plan: {...plan, ciRun: 124}}), /inputs/);
  await assert.rejects(check({key: randomBytes(32)}));
  await assert.rejects(check({download: async () => {artifact.id++; return archive;}}), /artifact changed/);
  writeFileSync(join(archive, exe + ".bin"), "corrupt");
  await assert.rejects(check(), /Damaged/);
});

test("later requests do not replace approved work or override an explicit wait for everyone", () => {
  const first = {requirement: "REL002", scope: "update"};
  const later = {...first, scope: "next"};
  const scope = {wait: "all", items: [first]};
  assert.deepEqual(scopeStatus(scope, [later]), {waiting: [first], outside: [later]});
  assert.equal(scope.wait, "all");
  verifyScope(scope, [first]);
  verifyScope({...scope, wait: "listed"}, [first]);
  for (const rows of [[], [later], [first, later], [first, first]]) assert.throws(() => verifyScope(scope, rows), /reviewed/);
  assert.throws(() => verifyScope(undefined, [first]), /wait/);
});

test("routine publication uses one pipeline while changed tooling requires the same successful rehearsal", () => {
  assert.equal(releaseRoute(["src/components/Tabs.tsx"]), "publish");
  assert.equal(releaseRoute(["src/components/Tabs.tsx"], true), "rehearse");
  for (const changes of [null, ["scripts/release/cloud-run.mjs"], [".github/workflows/ci.yml"], ["pnpm-lock.yaml"]])
    assert.equal(releaseRoute(changes), "rehearse");
  const saved = {request: randomUUID(), candidate, digest: hash("packet")};
  const run = {display_title: "RC rehearse " + saved.request, repository: {full_name: repo}, head_branch: "main",
    head_sha: candidate, event: "workflow_dispatch", path: ".github/workflows/" + workflow, status: "completed", conclusion: "success"};
  verifyRehearsal([run], saved, saved);
  assert.throws(() => verifyRehearsal([run], saved, {...saved, digest: hash("other")}), /rehearsal/);
  for (const change of [{head_branch: "dev"}, {head_sha: "other"}, {conclusion: "failure"}, {status: "in_progress"}, {display_title: "other"}])
    assert.throws(() => verifyRehearsal([{...run, ...change}], saved, saved), /rehearsal/);
});

test("collection binds the artifact to the exact candidate, run and attempt", () => {
  const run = {id: 123, run_attempt: 2, head_sha: candidate};
  const artifact = {id: 555, name: "rc-state-123-2", size_in_bytes: 245188552, digest: "sha256:" + hash("zip"), workflow_run: run};
  assert.equal(checkpointArtifact(run, [artifact]).size, 245188552);
  for (const change of [{expired: true}, {digest: "missing"}, {name: "rc-state-123-1"}, {workflow_run: {...run, head_sha: "other"}}])
    assert.throws(() => checkpointArtifact(run, [{...artifact, ...change}]), /checkpoint/);
  assert.throws(() => checkpointArtifact(run, [artifact, artifact]), /checkpoint/);
});

test("interrupted collection reuses completed ranges, rejects corrupt bytes and verifies cached archives", async t => {
  const dir = directory(t), chunk = 1024 ** 2, data = randomBytes(chunk + 17);
  const identity = {size: data.length, digest: hash(data)};
  const requests = [];
  let stop = true;
  const fetchRange = async (_url, {headers}) => {
    const [start, end] = headers.Range.slice(6).split("-").map(Number);
    requests.push(start);
    if (start && stop) return new Response("", {status: 200});
    return new Response(data.subarray(start, end + 1), {status: 206, headers: {"Content-Range": "bytes " + start + "-" + end + "/" + data.length}});
  };
  const collect = () => resumeArchive(dir, identity, async () => "https://fixture.invalid", fetchRange, async () => {});
  await assert.rejects(collect(), /Resume/);
  assert.equal(requests.filter(n => n === chunk).length, 4);
  requests.length = 0;
  stop = false;
  const zip = await collect();
  assert.deepEqual(requests, [chunk]);
  assert.deepEqual(readFileSync(zip), data);
  assert.equal(await collect(), zip);
  assert.deepEqual(requests, [chunk]);
  writeFileSync(zip, "changed");
  await assert.rejects(collect(), /digest mismatch/);
  await assert.rejects(resumeArchive(directory(t), {...identity, digest: hash("bad")}, async () => "unused", fetchRange), /digest mismatch/);
});

test("transport preserves the exact receipts and logs and rejects a different authorization, candidate or payload", t => {
  const dir = directory(t), plan = join(dir, "plan.json"), key = randomBytes(32);
  const log = Buffer.from([0, 255, 10, 13]);
  writeFileSync(join(dir, "check-1.log"), log);
  writeFileSync(join(dir, "template.md"), "reviewed");
  writeJson(join(dir, "receipt.json"), {checks: [{log: "check-1.log", sha256: hash(log)}]});
  writeJson(plan, {tag, candidate, base: "b".repeat(40), ciRun: 11, fromVersions: ["1.2.3-rc.1", "1.2.2"],
    handoffs: ["receipt.json"], closing: {root: dir, documents: [{template: "template.md", templateSha256: hash("reviewed"),
      expectedSha256: null, path: "docs/qa.md"}]}});
  const packet = seal(packagePlan(plan), key, "rehearse");
  assert.throws(() => unseal(packet, key, "publish"));
  assert.throws(() => unseal(packet, key, "probe"));
  const bytes = unseal(packet, key, "rehearse");
  const out = join(dir, "runner");
  assert.throws(() => unpackPlan(bytes, out, "c".repeat(40)), /checkout/);
  const portable = unpackPlan(bytes, out, candidate);
  assert.equal(portable.closing.root, "dev");
  assert.deepEqual(readFileSync(join(out, portable.handoffs[0])), readFileSync(join(dir, "receipt.json")));
  assert.deepEqual(readFileSync(join(out, "receipts/0/check-1.log")), log);
  packet[19] ^= 1;
  assert.throws(() => unseal(packet, key, "rehearse"));
  writeFileSync(join(dir, "check-1.log"), "changed");
  assert.throws(() => packagePlan(plan), /changed/);
});

test("only Git line endings can differ before restoring the exact reviewed Markdown bytes", t => {
  const dir = directory(t), bytes = Buffer.from("甲\r\n乙\n");
  mkdirSync(join(dir, "originals"));
  writeFileSync(join(dir, "originals/0.md"), bytes);
  writeFileSync(join(dir, "template.md"), "template");
  const plan = {closing: {documents: [{path: "current.md", expectedSha256: hash(bytes),
    template: "template.md", templateSha256: hash("template")}]}};
  writeFileSync(join(dir, "current.md"), "甲\n乙\n");
  assert.deepEqual(closingOriginals(dir, plan, dir)[0].original, bytes);
  writeFileSync(join(dir, "current.md"), "甲\n乙 \n");
  assert.throws(() => closingOriginals(dir, plan, dir), /changed/);
  writeFileSync(join(dir, "current.md"), bytes);
  writeFileSync(join(dir, "originals/0.md"), "甲\n乙\n");
  assert.throws(() => closingOriginals(dir, plan, dir), /changed/);
});

test("the checked packet survives development edits, but not a changed plan or damaged snapshot", async t => {
  const dir = directory(t), file = join(dir, "plan.json"), state = join(dir, "run.json");
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs/qa.md"), "candidate");
  writeFileSync(join(dir, "template.md"), "reviewed");
  writeJson(join(dir, "receipt.json"), {checks: []});
  const source = {tag, candidate, base: "b".repeat(40), ciRun: 11, fromVersions: ["1.2.2"],
    handoffs: ["receipt.json"], closing: {root: dir, documents: [{template: "template.md", templateSha256: hash("reviewed"),
      expectedSha256: hash("candidate"), path: "docs/qa.md"}]}};
  writeJson(file, source);
  const approvals = [], driver = {authorize: async () => approvals.push("freeze"), authorizeFrozen: async () => approvals.push("dispatch")};
  const check = async (_root, plan, folder) => {
    assert.equal(readFileSync(join(folder, "originals/0.md"), "utf8"), "candidate");
    assert.equal(readFileSync(join(folder, plan.closing.documents[0].template), "utf8"), "reviewed");
  };
  const input = () => frozenInputs({root: dir, source: readJson(file), planFile: file, state, folder: directory(t), driver, check});
  const first = await input();
  for (const path of ["docs/qa.md", "template.md", "receipt.json"]) writeFileSync(join(dir, path), "next RC");
  assert.deepEqual(await input(), first);
  assert.deepEqual(approvals, ["freeze", "dispatch"]);
  writeJson(file, {...source, ciRun: 22});
  await assert.rejects(input(), /plan changed/i);
  writeJson(file, source);
  const frozen = state + "." + candidate + ".frozen";
  writeJson(frozen, {...readJson(frozen), packet: "changed"});
  await assert.rejects(input(), /snapshot/i);
});

test("a failed attempt resumes only its authenticated original build and state", t => {
  const dir = directory(t), key = randomBytes(32), archive = join(dir, "archive");
  const files = checkpointFiles(dir, dir, tag);
  writeJson(files.get("run.json"), {candidate, status: "failed"});
  const installer = "AI-Bot-1.2.3-rc.2-setup.exe";
  writeJson(join(dir, "release/metadata/installed-acceptance.json"), {run: 12});
  writeFileSync(files.get(installer), "original bytes");
  writeFileSync(join(dir, "release/other"), "private");
  saveCheckpoint(archive, files, key, "run/1");
  const target = checkpointFiles(join(dir, "other"), join(dir, "other"), tag);
  assert.throws(() => restoreCheckpoint(archive, target, key, "another/1"));
  restoreCheckpoint(archive, target, key, "run/1");
  assert.equal(readJson(target.get("run.json")).candidate, candidate);
  assert.equal(readFileSync(target.get(installer), "utf8"), "original bytes");
  assert.deepEqual(readJson(join(dir, "other/release/metadata/installed-acceptance.json")), {run: 12});
  assert.equal(existsSync(join(dir, "other/release/other")), false);
  writeFileSync(join(archive, installer + ".bin"), "corrupt");
  assert.throws(() => restoreCheckpoint(archive, checkpointFiles(join(dir, "bad"), join(dir, "bad"), tag), key, "run/1"), /Damaged/);
});

test("collection authenticates the original successful publish request and its attempt", () => {
  const inputs = {mode: "publish", candidate, request: randomUUID()};
  const run = {id: 41, repository: {full_name: repo}, path: ".github/workflows/" + workflow,
    event: "workflow_dispatch", head_branch: "main", head_sha: candidate, display_title: "RC publish " + inputs.request,
    status: "completed", conclusion: "success", run_attempt: 2};
  assert.equal(completedAttempt(run, inputs, "41"), 2);
  for (const patch of [{id: 42}, {path: ".github/workflows/ci.yml"}, {head_branch: "dev"}, {run_attempt: 0},
    {conclusion: "failure"}, {head_sha: "b".repeat(40)}, {display_title: "RC publish " + randomUUID()}]) {
    assert.throws(() => completedAttempt({...run, ...patch}, inputs, "41"), /successful/);
  }
  assert.throws(() => completedAttempt(run, {...inputs, mode: "rehearse"}, "41"), /successful/);
});

test("rehearsal checks both gates and build integrity with no tag, upload or publication", async () => {
  const events = [];
  const driver = Object.fromEntries(["authorize", "preflight", "windows", "checkWindows", "handoffs", "checkHandoffs",
    "build", "checkAssets"].map(name => [name, async () => {events.push(name); return [];}]));
  await rehearse(driver);
  assert.deepEqual(events, ["authorize", "preflight", "windows", "handoffs", "checkHandoffs", "checkWindows", "build", "checkAssets"]);
  driver.checkWindows = () => {throw new Error("stale attempt");};
  await assert.rejects(rehearse(driver), /stale attempt/);
  assert.equal(events.filter(name => name === "build").length, 1);
});
