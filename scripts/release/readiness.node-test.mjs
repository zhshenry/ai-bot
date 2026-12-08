import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { createHandoff, checkHandoffs } from "./handoff.mjs";
import { command, git, hash, readJson, writeJson } from "./runner-io.mjs";
import { copyOriginals, renderDocuments, requestedRun, syncDevelopment, waitForWorkflow } from "./run-actions.mjs";
import { discoverRelatedTests } from "./preflight.mjs";

const project = resolve(import.meta.dirname, "../.."), candidate = "a".repeat(40);
function directory(t) {
  const parent = join(project, ".aibot-scratch/verify-evidence"); mkdirSync(parent, {recursive: true});
  const root = mkdtempSync(join(parent, "readiness-test-"));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  return root;
}
async function fixture(t) {
  const root = directory(t);
  execFileSync("git", ["init", "--quiet", "-b", "dev", root]);
  await git(root, ["config", "user.name", "Release fixture"]); await git(root, ["config", "user.email", "fixture@example.invalid"]);
  await git(root, ["config", "commit.gpgsign", "false"]); await git(root, ["config", "core.autocrlf", "true"]);
  writeFileSync(join(root, ".git/info/exclude"), ".receipts/\n"); mkdirSync(join(root, "server")); mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "package.json"), JSON.stringify({type: "module", version: "1.2.3-rc.1"}));
  writeFileSync(join(root, "server/data-format-released.json"), JSON.stringify({version: "1.2.3-rc.1", reads: 2, writes: 2}));
  writeFileSync(join(root, "server/source.js"), "export const value = 1;\n");
  writeFileSync(join(root, "server/source.test.js"), "import test from 'node:test'; import assert from 'node:assert/strict'; import {value} from './source.js'; test('value', () => assert.equal(value, 1));\n");
  await git(root, ["add", "."]); await git(root, ["commit", "--quiet", "-m", "baseline"]);
  const base = await git(root, ["rev-parse", "HEAD"]);
  writeFileSync(join(root, "server/source.js"), "export const value = 2;\r\n");
  writeFileSync(join(root, "server/source.test.js"), "import test from 'node:test'; import assert from 'node:assert/strict'; import {value} from './source.js'; test('value', () => assert.equal(value, 2));\r\n");
  const input = {requirement: "REL002", scope: "fixture value", files: ["server/source.js", "server/source.test.js"], checks: [["node", "--test", "--test-reporter=tap", "server/source.test.js"]], remaining: ["real release not tested"]};
  return {root, base, input, output: join(root, ".receipts/receipt.json")};
}

test("actual checks create a receipt that survives Git CRLF normalization and preserves scope boundaries", async t => {
  const f = await fixture(t); f.input.files.push("package.json");
  const report = await createHandoff(f);
  assert.equal(report.status, "passed"); assert.deepEqual(report.remaining, f.input.remaining);
  assert.match(readFileSync(join(f.root, ".receipts/check-1.log"), "utf8"), /# tests 1/);
  const originalLog = readFileSync(join(f.root, ".receipts/check-1.log"));
  await assert.rejects(createHandoff({...f, output: join(f.root, ".receipts/another.json")}));
  assert.deepEqual(readFileSync(join(f.root, ".receipts/check-1.log")), originalLog);
  const pkg = JSON.parse(readFileSync(join(f.root, "package.json"))); pkg.version = "1.2.3-rc.2";
  writeFileSync(join(f.root, "package.json"), JSON.stringify(pkg));
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "candidate"]);
  const verified = await checkHandoffs({...f, candidate: await git(f.root, ["rev-parse", "HEAD"]), receipts: [f.output]});
  assert.equal(verified[0].scope, f.input.scope);
  writeFileSync(join(f.root, ".receipts/check-1.log"), "tampered");
  await assert.rejects(checkHandoffs({...f, candidate: await git(f.root, ["rev-parse", "HEAD"]), receipts: [f.output]}), /incomplete or changed/);
});

test("a passing command cannot approve files edited during its run, and failed checks retain their logs", async t => {
  const f = await fixture(t);
  await assert.rejects(createHandoff({...f, run: async (...args) => {
    await command(...args); writeFileSync(join(f.root, "server/source.js"), "export const value = 3;\n");
  }}), /Files changed/);
  assert.equal(readJson(f.output).status, "failed"); assert.ok(existsSync(join(f.root, ".receipts/check-1.log")));
  const second = {...f, output: join(f.root, ".receipts/failed/receipt.json")};
  await assert.rejects(createHandoff(second));
  assert.equal(readJson(second.output).checks[0].status, "failed");
  assert.match(readFileSync(join(f.root, ".receipts/failed/check-1.log"), "utf8"), /not ok/);
});

test("uncovered source, changed dependency manifests and stale files block candidate handoff", async t => {
  const f = await fixture(t); await createHandoff(f);
  const pkg = JSON.parse(readFileSync(join(f.root, "package.json"))); pkg.dependencies = {unexpected: "1.0.0"};
  writeFileSync(join(f.root, "package.json"), JSON.stringify(pkg));
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "dependencies"]);
  await assert.rejects(checkHandoffs({...f, candidate: await git(f.root, ["rev-parse", "HEAD"]), receipts: [f.output]}), /lack a matching handoff.*package.json/);
  writeFileSync(join(f.root, "server/source.js"), "export const value = 9;\n");
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "later edit"]);
  await assert.rejects(checkHandoffs({...f, candidate: await git(f.root, ["rev-parse", "HEAD"]), receipts: [f.output]}), /no longer matches/);
});

test("blockers, shell strings and path escapes never become ready receipts", async t => {
  const f = await fixture(t);
  await assert.rejects(createHandoff({...f, input: {...f.input, blockers: ["unfinished"]}}), /blocking work/);
  await assert.rejects(createHandoff({...f, output: join(f.root, "other.json"), input: {...f.input, checks: ["node --test"]}}), /argument arrays/);
  await assert.rejects(createHandoff({...f, output: join(f.root, "other.json"), input: {...f.input, files: ["../outside"]}}), /repository-relative/);
});

test("workflow acceptance waits for actual completion and refuses foreign or failed runs", async () => {
  let reads = 0, sleeps = 0;
  const run = {id: 10, head_sha: candidate, path: ".github/workflows/ci.yml", repository: {full_name: "zhshenry/ai-bot"}, head_repository: {full_name: "zhshenry/ai-bot"}, conclusion: "success"};
  const options = {runId: 10, candidate, paths: [run.path], read: async () => ({...run, status: ++reads < 3 ? "in_progress" : "completed"}), sleep: async () => {sleeps++;}};
  await waitForWorkflow(options); assert.equal(sleeps, 2);
  await assert.rejects(waitForWorkflow({...options, read: async () => ({...run, status: "completed", conclusion: "failure"})}), /finished with failure/);
  await assert.rejects(waitForWorkflow({...options, read: async () => ({...run, head_sha: "b".repeat(40)})}), /source differs/);
});

test("source handoff fast-forwards remote dev after green main and protects the authoritative run", async t => {
  const f = await fixture(t), remote = join(directory(t), "remote.git");
  execFileSync("git", ["init", "--quiet", "--bare", remote]);
  await git(f.root, ["remote", "add", "origin", remote]); await git(f.root, ["push", "--quiet", "origin", "HEAD:dev"]);
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "candidate"]);
  const sha = await git(f.root, ["rev-parse", "HEAD"]), calls = [];
  const keep = {id: 10, head_sha: sha, status: "completed", conclusion: "success", path: ".github/workflows/ci.yml", repository: {full_name: "zhshenry/ai-bot"}};
  const options = {candidate: sha, ciRun: 10, runGit: args => git(f.root, args), read: async path => path.includes("/workflows/")
    ? {workflow_runs: [{...keep, id: 11, head_branch: "dev", status: "in_progress"}, {...keep, id: 12, head_sha: "b".repeat(40), head_branch: "dev", status: "in_progress"}]}
    : keep, cancel: async (id, retained) => {calls.push([id, retained]);}, sleep: async () => {}};
  await assert.rejects(syncDevelopment({...options, read: async () => ({...keep, status: "in_progress"})}), /only after/);
  assert.equal((await git(f.root, ["ls-remote", "origin", "refs/heads/dev"])).split(/\s/)[0], f.base);
  const result = await syncDevelopment(options);
  assert.equal(result.candidate, sha); assert.deepEqual(calls, [[11, 10]]);
  assert.equal((await git(f.root, ["ls-remote", "origin", "refs/heads/dev"])).split(/\s/)[0], sha);
});

test("verification request matching rejects foreign sources and ambiguous duplicate dispatches", () => {
  const id = "d3464425-8da0-49cc-9914-82cdcb4e645b";
  const run = {id: 10, path: ".github/workflows/ai-bot-release-verification.yml", head_sha: candidate, display_title: `Verify v1.2.3-rc.2 draft ${id}`};
  assert.equal(requestedRun([run], id, candidate), 10);
  assert.equal(requestedRun([{...run, head_sha: "b".repeat(40)}], id, candidate), undefined);
  assert.equal(requestedRun([{...run, path: ".github/workflows/other.yml"}], id, candidate), undefined);
  assert.throws(() => requestedRun([run, {...run, id: 11}], id, candidate), /Duplicate verification request/);
});

test("reviewed closing documents are rendered together without overwriting another writer", t => {
  const root = directory(t); mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs/proposal.md"), "old\r\n"); writeFileSync(join(root, "template.md"), "{{release.tag}}\n{{release.scopes}}\nliteral {{vendor}}\n");
  const document = {path: "docs/proposal.md", template: "template.md", templateSha256: hash(readFileSync(join(root, "template.md"))), expectedSha256: hash(readFileSync(join(root, "docs/proposal.md")))};
  const options = {plan: {closing: {root, documents: [document]}}, planRoot: root, variables: {tag: "v1.2.3-rc.2", scopes: "local only"}};
  renderDocuments(options); assert.equal(readFileSync(join(root, "docs/proposal.md"), "utf8"), "old\r\n");
  renderDocuments({...options, apply: true}); renderDocuments({...options, apply: true});
  assert.match(readFileSync(join(root, "docs/proposal.md"), "utf8"), /v1.2.3-rc.2/);
  assert.match(readFileSync(join(root, "docs/proposal.md"), "utf8"), /literal \{\{vendor\}\}/);
  writeFileSync(join(root, "docs/proposal.md"), "other chat");
  assert.throws(() => renderDocuments({...options, apply: true}), /another writer/);
  assert.equal(readFileSync(join(root, "docs/proposal.md"), "utf8"), "other chat");
  assert.throws(() => renderDocuments({...options, variables: {}}), /Unknown closing placeholder/);
});

test("archives preserve exact bytes and refuse existing different originals", t => {
  const root = directory(t), target = directory(t);
  writeFileSync(join(root, "receipt.json"), "LF\nCRLF\r\n");
  copyOriginals(root, "receipt.json", target); copyOriginals(root, "receipt.json", target);
  assert.deepEqual(readFileSync(join(root, "receipt.json")), readFileSync(join(target, "receipt.json")));
  writeFileSync(join(root, "receipt.json"), "changed");
  assert.throws(() => copyOriginals(root, "receipt.json", target), /differing archived original/);
  assert.throws(() => copyOriginals(root, "../outside", target), /repository-relative/);
});

test("atomic state replacement preserves old bytes during a temporary Windows lock and refuses permanent denial", t => {
  const root = directory(t), file = join(root, "state.json"); writeJson(file, {status: "old"});
  let attempts = 0;
  const move = (source, target) => {
    attempts++; assert.equal(readJson(file).status, "old");
    if (attempts < 3) throw Object.assign(new Error("sharing violation"), {code: "EPERM"});
    renameSync(source, target);
  };
  if (process.platform === "win32") {writeJson(file, {status: "new"}, move); assert.equal(attempts, 3); assert.equal(readJson(file).status, "new");}
  else {assert.throws(() => writeJson(file, {status: "new"}, move), /sharing violation/); assert.equal(readJson(file).status, "old");}
  const original = readFileSync(file);
  assert.throws(() => writeJson(file, {status: "uncommitted"}, () => {throw Object.assign(new Error("permanent denial"), {code: "EACCES"});}), /permanent denial/);
  assert.deepEqual(readFileSync(file), original);
});

test("dependency discovery finds an unchanged consumer of a changed source using the installed Vitest", async t => {
  const f = await fixture(t);
  rmSync(join(f.root, "server/source.test.js"));
  writeFileSync(join(f.root, "vitest.config.mjs"), "export default {test: {include: ['consumer.test.js'], globals: true}};\n");
  writeFileSync(join(f.root, "consumer.test.js"), "import {value} from './server/source.js'; it('consumer', () => expect(value).toBe(2));\n");
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "consumer baseline"]);
  const base = await git(f.root, ["rev-parse", "HEAD"]);
  writeFileSync(join(f.root, "server/source.js"), "export const value = 3;\n");
  const selected = discoverRelatedTests({root: f.root, base, reportFile: join(f.root, ".receipts/preflight.json")});
  assert.deepEqual(selected, ["consumer.test.js"]);
  const log = join(f.root, ".receipts/consumer.log");
  await assert.rejects(command(f.root, ["pnpm", "exec", "vitest", "run", ...selected], log));
  assert.match(readFileSync(log, "utf8"), /expected 3 to be 2/);
});

test("bundling identical updater content preserves tracked CRLF bytes and modification time", async t => {
  const root = directory(t); mkdirSync(join(root, "scripts")); mkdirSync(join(root, "electron/vendor"), {recursive: true});
  for (const file of ["bundle-updater.mjs", "patch-organization-updater.mjs", "patch-rc-updater.mjs"]) copyFileSync(join(project, "scripts", file), join(root, "scripts", file));
  const vendor = join(root, "electron/vendor/electron-updater.cjs");
  writeFileSync(vendor, "outdated"); await command(root, ["node", "scripts/bundle-updater.mjs"]);
  writeFileSync(vendor, readFileSync(vendor, "utf8").replaceAll("\n", "\r\n"));
  const before = readFileSync(vendor);
  const modified = statSync(vendor).mtimeMs;
  await command(root, ["node", "scripts/bundle-updater.mjs"]);
  assert.deepEqual(readFileSync(vendor), before);
  assert.equal(statSync(vendor).mtimeMs, modified);
});
