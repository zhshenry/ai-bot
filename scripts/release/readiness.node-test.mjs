import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { cloudRegression, createHandoff, checkHandoffs, handoffBatch, handoffInput, inspectHandoffs, localTestReview, verifiedHandoff, verifyCandidateTests } from "./handoff.mjs";
import { developmentStatus, releaseStatus } from "./status.mjs";
import { frozenInputs } from "./cloud-dispatch.mjs";
import { capacity, checkWeight, withCapacity, withQueue } from "./handoff-queue.mjs";
import { sharedChanges, sharedConflicts, splitShared } from "./handoff-shared.mjs";
import { checkRuleScope } from "./handoff-reuse.mjs";
import { command, git, hash, readJson, readTogether, writeJson } from "./runner-io.mjs";
import { copyOriginals, releaseDriver, renderDocuments, requestedRun, syncDevelopment, waitForWorkflow } from "./run-actions.mjs";
import { discoverRelatedTests, preflightSteps } from "./preflight.mjs";

const project = resolve(import.meta.dirname, "../.."), candidate = "a".repeat(40);
function directory(t) {
  const parent = join(project, ".aibot-scratch/verify-evidence"); mkdirSync(parent, {recursive: true});
  const root = mkdtempSync(join(parent, "readiness-test-"));
  t.after(() => rmSync(root, {recursive: true, force: true, maxRetries: 4, retryDelay: 150}));
  return root;
}
async function fixture(t, extra = []) {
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
  const input = {requirement: "REL002", scope: "fixture value", releaseNotes: {internalReason: "Isolated runner fixture"}, files: ["server/source.js", "server/source.test.js"], checks: [["node", "--test", "--test-reporter=tap", "server/source.test.js"]], remaining: ["real release not tested"]};
  const requiredFiles = [...new Set(preflightSteps([...input.files, ...extra]).flatMap(step => step.args).filter(arg => /\.test\.[cm]?[jt]sx?$|\.node-test\.mjs$/.test(arg)))];
  for (const file of requiredFiles) {
    if (existsSync(join(root, file))) continue;
    mkdirSync(join(root, file, ".."), {recursive: true}); writeFileSync(join(root, file), "");
  }
  writeFileSync(join(root, ".git/info/exclude"), ".receipts/\n" + requiredFiles.join("\n") + "\n");
  const run = async (cwd, argv, log) => {
    if (argv[0] === "pnpm" || argv.some(arg => arg.startsWith("scripts/release/"))) {
      writeFileSync(log, "isolated required-check runner\n"); return;
    }
    return command(cwd, argv, log);
  };
  return {root, base, input, output: join(root, ".receipts/receipt.json"), discover: () => [], run};
}

test("development follows the active main checkout and its exact frozen RC, even after dev advances", async t => {
  const {root, base} = await fixture(t), main = directory(t);
  const status = () => developmentStatus(root);
  assert.equal((await status()).state, "idle");
  await git(root, ["worktree", "add", "-b", "main", main, base]);
  assert.equal((await status()).state, "preparing");
  assert.equal((await developmentStatus(main)).state, "review");
  const tag = "v1.2.3-rc.1", folder = join(root, ".aibot-scratch/verify-evidence/release-progress", tag);
  const state = join(folder, "run.json"), planFile = join(folder, "plan.json");
  const freeze = async sha => {
    const source = {tag, candidate: sha, base: candidate, ciRun: 1, fromVersions: ["1.2.2"],
      handoffs: ["receipt.json"], closing: {root, documents: [{path: "docs/qa.md", template: "template.md",
        expectedSha256: null, templateSha256: hash("template")}]}};
    writeJson(planFile, source);
    await frozenInputs({root: main, source, planFile, state, folder: join(folder, sha),
      driver: {authorize: async () => {}}, check: async () => {}});
  };
  writeJson(join(folder, "receipt.json"), {checks: []});
  writeFileSync(join(folder, "template.md"), "template");
  await freeze(base);
  const file = state + "." + base + ".frozen", saved = readJson(file);
  const frozen = await status();
  assert.equal(frozen.state, "frozen");
  assert.equal(frozen.candidate, base);
  assert.equal(frozen.tag, tag);
  assert.ok(!JSON.stringify(frozen).includes(saved.packet));
  await git(root, ["commit", "--allow-empty", "-m", "next version"]);
  assert.deepEqual(await status(), frozen);
  assert.deepEqual(readJson(file), saved);
  writeFileSync(join(main, "unexpected.txt"), "pending fix");
  assert.equal((await status()).state, "review");
  rmSync(join(main, "unexpected.txt"));
  writeJson(state, {status: "running"});
  assert.equal((await status()).state, "review");
  rmSync(state);
  writeJson(state + ".cloud", {mode: "publish", candidate: base});
  assert.deepEqual(await status(), frozen);
  writeJson(state + ".cloud", {mode: "publish", candidate});
  assert.equal((await status()).state, "review");
  rmSync(state + ".cloud");
  writeJson(file, {...saved, digest: "0".repeat(64)});
  assert.equal((await status()).state, "review");
  writeJson(file, saved);
  await git(main, ["commit", "--allow-empty", "-m", "replacement candidate"]);
  assert.equal((await status()).state, "preparing");
  const replacement = await git(main, ["rev-parse", "HEAD"]);
  copyFileSync(file, state + "." + replacement + ".frozen");
  assert.equal((await status()).state, "review");
  rmSync(state + "." + replacement + ".frozen");
  await freeze(replacement);
  assert.equal((await status()).state, "review");
  await git(root, ["worktree", "remove", main]);
  assert.equal((await status()).state, "idle");
});

test("a failed queue owner releases the next check without sharing partial evidence", async t => {
  const root = directory(t);
  await assert.rejects(withQueue(root, "discovery", () => { throw new Error("selection failed"); }), /selection failed/);
  await withQueue(root, "discovery", receipts => assert.deepEqual(receipts, []));
});

test("light checks and snapshot preparation can run while a heavy test owns its only slot", async t => {
  const root = directory(t), gib = 1024 ** 3;
  for (const [group, low, high] of [["prepare", 3, 4], ["light", 2, 4], ["medium", 1, 2], ["heavy", 1, 3]]) {
    assert.equal(capacity(16, 2.5 * gib, group), low);
    assert.equal(capacity(16, 16 * gib, group), high);
    assert.equal(capacity(2, gib / 2, group), 1);
  }
  assert.equal(checkWeight(["pnpm", "exec", "vitest", "run", "src/a.test.ts"]), "light");
  assert.equal(checkWeight(["pnpm", "exec", "vitest", "run", "src/a.test.ts", "src/b.test.ts"]), "medium");
  assert.equal(checkWeight(["pnpm", "exec", "vitest", "run", "server/a.e2e.test.ts"]), "heavy");
  assert.equal(checkWeight(["pnpm", "exec", "vitest", "run", "server/index.test.ts"]), "heavy");
  assert.equal(checkWeight(["node", "--test", "a.node-test.mjs", "b.node-test.mjs"]), "heavy");
  assert.equal(checkWeight(["node", "--test", "--test-concurrency=1", "a.node-test.mjs", "b.node-test.mjs"]), "medium");
  const done = [];
  await withCapacity(root, "heavy", async () => {
    await Promise.all(["prepare", "light", "medium"].map(group => withCapacity(root, group, () => done.push(group))));
    assert.deepEqual(done.sort(), ["light", "medium", "prepare"]);
  }, () => 1);
});

test("snapshot discovery and affected suites use the verification directory's own queue", async t => {
  const f = await fixture(t), workspace = directory(t);
  writeFileSync(join(f.root, ".git/info/exclude"), ".aibot-scratch/\n", {flag: "a"});
  const result = await createHandoff({...f, workspace, coordinate: true, output: join(workspace, "receipt.json")});
  assert.equal(result.status, "passed");
  for (const group of ["discovery", "affected-contracts"]) {
    const lock = join(".aibot-scratch/verify-evidence/handoff-queue", hash(group) + ".sqlite");
    assert.ok(existsSync(join(f.root, lock)), group);
    assert.ok(!existsSync(join(workspace, lock)), group);
  }
});

test("a different required suite can finish while the first handoff is still awaiting a check", async t => {
  const f = await fixture(t);
  writeFileSync(join(f.root, ".git/info/exclude"), ".aibot-scratch/\n", {flag: "a"});
  let second;
  await createHandoff({...f, coordinate: true, run: async (root, argv, log) => {
    if (!second) {
      second = await createHandoff({...f, coordinate: true, output: join(root, ".receipts/other/receipt.json"),
        input: {...f.input, files: ["docs/notes.md"], checks: []}});
    }
    return f.run(root, argv, log);
  }});
  assert.equal(second.status, "passed");
});

test("concurrent handoffs share completed identical checks and keep explicit checks independent", async t => {
  const f = await fixture(t);
  writeFileSync(join(f.root, ".git/info/exclude"), ".aibot-scratch/\n", {flag: "a"});
  const outputs = ["one", "two"].map(name => join(f.root, ".receipts", name, "receipt.json"));
  const reports = await Promise.all(outputs.map(output => createHandoff({...f, output, coordinate: true})));
  assert.ok(reports.every(r => r.status === "passed" && !r.checks[0].reused));
  assert.equal(reports.filter(r => r.checks.find(c => c.argv.includes("src/lib/random-uuid.test.ts")).reused).length, 1);
  const current = await releaseStatus(f.root, f.base, outputs);
  assert.ok(current.rows.every(row => row.status === "matched"));
  assert.deepEqual(current.uncovered, []);
  writeFileSync(join(f.root, "server/source.js"), "export const value = 3;\n");
  const stale = await releaseStatus(f.root, f.base, outputs);
  assert.deepEqual(stale.uncovered.sort(), [...f.input.files].sort());
  assert.deepEqual(stale.rows[0].changed.map(entry => entry.file), ["server/source.js"]);
  assert.ok(stale.rows.every(row => row.status === "changed"));
  writeFileSync(join(outputs[0], "..", reports[0].checks[0].log), "edited");
  assert.equal((await releaseStatus(f.root, f.base, [outputs[0]])).rows[0].status, "invalid");
});

test("shared entries distinguish unrelated edits from overwritten keys without dropping the final whole-file check", async t => {
  const f = await fixture(t), file = "src/locales/en.json", path = join(f.root, file);
  mkdirSync(join(path, ".."), {recursive: true});
  writeFileSync(path, JSON.stringify({old: "removed", one: "before"}));
  await git(f.root, ["add", file]);
  await git(f.root, ["commit", "-qm", "language baseline"]);
  writeFileSync(path, JSON.stringify({one: "after"}));
  const changes = (await sharedChanges(f.root, "HEAD", [file]))[file];
  writeFileSync(path, JSON.stringify({one: "after", unrelated: "ok"}));
  assert.deepEqual(sharedConflicts(f.root, file, changes), []);
  writeFileSync(path, JSON.stringify({one: "conflict", old: "back"}));
  assert.deepEqual(sharedConflicts(f.root, file, changes).sort(), ["old", "one"]);
  const [own, shared] = splitShared([{...f.input, files: [...f.input.files, file]}]);
  assert.deepEqual(own.files, f.input.files);
  assert.deepEqual(shared.files, [file]);
  assert.deepEqual(shared.checks, [["pnpm", "i18n:check"]]);
});

test("partially overlapping contracts execute only missing files and preserve their original evidence", async t => {
  const f = await fixture(t);
  const ran = [];
  for (const name of ["one", "two"]) writeFileSync(join(f.root, "server", name + ".test.js"), "");
  const run = name => createHandoff({...f, discover: () => ["server/" + name + ".test.js"],
    run: (root, argv, log) => {
      if (name === "two" && argv.includes("vitest")) ran.push(...argv.slice(4));
      return f.run(root, argv, log);
    },
    output: join(f.root, ".receipts", name, "receipt.json"), reuse: name === "two" ? [join(f.root, ".receipts/one/receipt.json")] : []});
  const first = await run("one"), second = await run("two");
  const common = report => report.checks.find(c => c.argv.includes("server/context-budget.e2e.test.ts"));
  assert.equal(common(second).reused.originalMs, common(first).durationMs);
  assert.equal(second.checks.find(c => c.argv.includes("server/two.test.js")).reused, undefined);
  assert.deepEqual(ran, ["server/two.test.js"]);
  const parts = second.checks.find(c => c.argv.includes("server/two.test.js")).coverage;
  assert.deepEqual(parts.map(p => p.selected), [["server/source.test.js"], ["server/two.test.js"]]);
  assert.equal(parts[0].sha256, first.checks.find(c => c.argv.includes("server/one.test.js")).sha256);
  assert.ok(second.reuse.count > 0);
  assert.ok(second.reuse.originalMs >= common(first).durationMs);
});

test("quick checks reject rules referring to a test only present outside the candidate", async t => {
  const f = await fixture(t);
  const absent = "server/other-feature.test.ts";
  const files = new Set(["server/source.test.js"]);
  const steps = [{args: ["exec", "vitest", "run", ...files, absent]}];
  assert.throws(() => verifyCandidateTests(files, steps), /other-feature\.test\.ts/);
  files.add(absent);
  verifyCandidateTests(files, steps);
  mkdirSync(join(f.root, "scripts/release"), {recursive: true});
  writeFileSync(join(f.root, "scripts/release/preflight.mjs"), "");
  await git(f.root, ["add", "scripts/release/preflight.mjs"]);
  await git(f.root, ["commit", "-qm", "partial rules"]);
  await assert.rejects(inspectHandoffs({root: f.root, candidate: "HEAD", base: f.base, receipts: [f.output]}), /outside the candidate/);
});

test("a new rule for an unrelated feature is blocked even if its test already exists", () => {
  const row = '  { source: /^server\\/memory\\.ts$/,\n    files: ["server/memory.test.ts"] },\n';
  assert.throws(() => checkRuleScope("", row, ["server/connectors.ts"]), /no matching source/);
  checkRuleScope("", row, ["server/memory.ts"]);
  checkRuleScope("", row, ["server/memory.test.ts"]);
  checkRuleScope(row, row.replaceAll("\n", "\r\n"), ["server/connectors.ts"]);
});

test("a corrected selection on the same base reuses only unchanged development test files", async t => {
  const f = await fixture(t);
  const selector = "scripts/release/preflight.mjs";
  const names = ["server/direct.test.ts", "server/independent.test.ts", "server/added.test.ts"];
  for (const name of names) writeFileSync(join(f.root, name), "");
  mkdirSync(join(f.root, "scripts/release"), {recursive: true});
  const rules = 'const rows = [\n  { source: /^server\\/a$/,\n    files: ["server/direct.test.ts"] },\n];\n';
  writeFileSync(join(f.root, selector), rules);
  f.input.base = f.base;
  await createHandoff({...f, discover: () => names.slice(0, 2)});
  await git(f.root, ["add", selector]);
  await git(f.root, ["commit", "-qm", "freeze selector"]);
  const revised = rules.replace("direct", "added");
  writeFileSync(join(f.root, selector), revised);
  const verify = name => createHandoff({...f, output: join(f.root, ".receipts", name, "receipt.json"), reuse: [f.output],
    discover: ({files}) => files.includes(selector) ? [names[0]] : names});
  const result = await verify("corrected");
  assert.deepEqual(result.changedDependencies[names[0]], [selector]);
  const related = result.checks.find(row => row.argv.includes(names[1]));
  assert.deepEqual(related.reused.tests.filter(file => !related.reused.remaining.includes(file)).sort(), [names[1], "server/source.test.js"]);
  assert.ok(!result.checks[0].reused);
  assert.deepEqual([...related.reused.remaining].sort(), [names[2], names[0]]);
  writeFileSync(join(f.root, selector), revised + "run();");
  assert.equal((await verify("runner")).avoided.files, 0);
  writeFileSync(join(f.root, selector), revised);
  writeFileSync(join(f.root, "pnpm-lock.yaml"), "changed");
  assert.equal((await verify("deps")).avoided.files, 0);
});

test("independent handoffs share identical checks but never reuse explicit checks, changed sources or invalid logs", async t => {
  const f = await fixture(t);
  const [first, second] = await handoffBatch({...f, output: join(f.root, ".receipts/batch"), inputs: [
    {...f.input, files: ["server/source.js"]}, {...f.input, files: ["server/source.test.js"], requirement: "REL012"},
  ]});
  const a = readJson(first), b = readJson(second);
  assert.notEqual(a.requirement, b.requirement);
  assert.equal(b.checks[0].reused, undefined);
  const guards = b.checks.find(row => row.argv.includes("src/lib/random-uuid.test.ts"));
  assert.equal(guards.reused.receiptSha256, hash(readFileSync(first)));
  assert.equal(guards.reused.sha256, guards.sha256);
  const next = name => createHandoff({...f, output: join(f.root, ".receipts", name, "receipt.json"), reuse: [first]});
  writeFileSync(join(f.root, "pnpm-lock.yaml"), "changed");
  assert.ok((await next("dependency")).checks.every(row => !row.reused));
  rmSync(join(f.root, "pnpm-lock.yaml"));
  writeFileSync(join(first, "..", a.checks[0].log), "tampered");
  await assert.rejects(next("invalid"), /log changed/);
});

test("batch plans every demand before executing, partitions the union and verifies independent receipts", async t => {
  const f = await fixture(t), runs = [];
  const names = ["server/one.test.js", "server/two.test.js", "server/three.test.js"];
  for (const file of names) writeFileSync(join(f.root, file), "");
  const inputs = ["REL002", "REL012", "REL024"].map(requirement => ({...f.input, requirement}));
  let planned = 0;
  const run = async (root, argv, log) => {
    assert.equal(planned, inputs.length);
    runs.push(argv);
    if (argv.some(arg => names.includes(arg))) {
      writeFileSync(log, argv.slice(4).map(file => " ✓ " + file + " (1 test) 100ms\n").join(""));
    } else await f.run(root, argv, log);
  };
  const receipts = await handoffBatch({...f, inputs, run, output: join(f.root, ".receipts/planned"),
    discover: () => {
      const index = planned++;
      return names.filter((_, i) => i !== index);
    }});
  assert.equal(planned, inputs.length);
  for (const file of names) assert.equal(runs.filter(argv => argv.includes(file)).length, 1);
  assert.equal(runs.filter(argv => argv.includes("--test-reporter=tap")).length, inputs.length);
  const reports = receipts.map(file => verifiedHandoff(f.root, file));
  for (const [index, report] of reports.entries()) {
    assert.equal(report.requirement, inputs[index].requirement);
    const check = report.checks.find(row => row.argv.some(file => names.includes(file)));
    assert.deepEqual(check.coverage.flatMap(part => part.selected).filter(file => names.includes(file)).sort(),
      names.filter((_, i) => i !== index).sort());
  }
  assert.ok(reports[2].avoided.testMs >= 200);
  const next = await createHandoff({...f, reuse: receipts, discover: () => names,
    run: (root, argv, log) => { assert.ok(!argv.some(file => names.includes(file))); return f.run(root, argv, log); }});
  assert.ok(next.avoided.files >= 3);
  const check = reports[0].checks.find(row => row.coverage);
  check.coverage[0].selected.pop();
  writeJson(receipts[0], reports[0]);
  assert.throws(() => verifiedHandoff(f.root, receipts[0]), /coverage/);
  await assert.rejects(createHandoff({...f, output: join(f.root, ".receipts/stale/r.json"), reuse: [receipts[0]]}), /coverage/);
  verifiedHandoff(f.root, receipts[1]);
});

test("different original groups supply disjoint files and only missing files execute", async t => {
  const f = await fixture(t), runs = [];
  const names = ["server/one.test.js", "server/two.test.js", "server/three.test.js", "server/four.test.js"];
  for (const file of names) writeFileSync(join(f.root, file), "");
  const originals = [];
  for (const [index, related] of [[0, 1], [1, 2]].entries()) {
    const output = join(f.root, ".receipts", String(index), "receipt.json");
    await createHandoff({...f, output, discover: () => related.map(i => names[i])});
    originals.push(output);
  }
  const report = await createHandoff({...f, reuse: originals, discover: () => [names[0], names[2], names[3]],
    run: (root, argv, log) => { runs.push(...argv.filter(file => names.includes(file))); return f.run(root, argv, log); }});
  assert.deepEqual(runs, [names[3]]);
  verifiedHandoff(f.root, f.output);
  const check = report.checks.find(row => row.argv.includes(names[3]));
  assert.equal(check.coverage.length, 3);
  assert.equal(new Set(check.coverage.map(part => part.receiptSha256).filter(Boolean)).size, 2);
  writeFileSync(join(f.root, ".receipts", check.log), "tampered");
  assert.throws(() => verifiedHandoff(f.root, f.output), /changed/);
});

test("a failed test in the union cannot supply any passing batch receipt", async t => {
  const f = await fixture(t), output = join(f.root, ".receipts/failed");
  const name = "server/fail.test.js";
  writeFileSync(join(f.root, name), "");
  await assert.rejects(handoffBatch({...f, output, inputs: [f.input, f.input], discover: () => [name],
    run: (root, argv, log) => {
      if (argv.includes(name)) throw new Error("failed shard");
      return f.run(root, argv, log);
    }}), /failed shard/);
  for (const index of ["1", "2"]) {
    const receipt = join(output, index, "receipt.json");
    assert.equal(readJson(receipt).status, "failed");
    assert.throws(() => verifiedHandoff(f.root, receipt), /incomplete/);
  }
});

test("historical timing balances heavy files and a single slot never splits the work", async t => {
  const {partition} = await import("./handoff-batch.mjs");
  const root = directory(t), files = ["server/a.test.ts", "server/b.test.ts", "server/c.test.ts"];
  mkdirSync(join(root, "scripts/testing"), {recursive: true});
  const weights = {[files[0]]: 200, [files[1]]: 150, [files[2]]: 50};
  writeJson(join(root, "scripts/testing/vitest-shard-weights.json"), {win32: weights, linux: weights});
  assert.deepEqual(await partition(root, files, 2), [[files[0]], files.slice(1)]);
  assert.deepEqual(await partition(root, files, 1), [files]);
});

test("changes during batch execution invalidate shared evidence", async t => {
  const f = await fixture(t);
  const name = "server/one.test.js", output = join(f.root, ".receipts/drift");
  writeFileSync(join(f.root, name), "");
  await assert.rejects(handoffBatch({...f, output, inputs: [f.input, f.input], discover: () => [name],
    run: (root, argv, log) => {
      if (argv.includes(name)) writeFileSync(join(root, "pnpm-lock.yaml"), "dependency drift");
      return f.run(root, argv, log);
    }}), /Validation inputs changed/);
  for (const index of ["1", "2"]) assert.equal(readJson(join(output, index, "receipt.json")).status, "failed");
});

test("independent snapshots use available slots without exceeding the resource limit", async t => {
  const root = directory(t);
  assert.equal(capacity(2, 1024 ** 3), 1);
  assert.equal(capacity(16, 8 * 1024 ** 3), 2);
  assert.equal(capacity(32, 64 * 1024 ** 3), 3);
  let peak = 0, active = 0;
  await Promise.all([1, 2, 3].map(() => withCapacity(root, "heavy", async () => {
    peak = Math.max(peak, ++active);
    await new Promise(done => setTimeout(done, 40));
    active--;
  }, () => 2)));
  assert.equal(peak, 2);
});

test("component edits invalidate dependency consumers but unrelated tests still use the original evidence", async t => {
  const f = await fixture(t), component = "src/components/VaultSettings.tsx";
  mkdirSync(join(f.root, "src/components"), {recursive: true});
  writeFileSync(join(f.root, component), "export const label = 1;");
  const names = ["server/one.test.js", "server/two.test.js"];
  for (const file of names) writeFileSync(join(f.root, file), "");
  const discover = ({files}) => files.includes(component) ? [names[0]] : names;
  await createHandoff({...f, discover});
  writeFileSync(join(f.root, component), "export const label = 2;");
  const result = await createHandoff({...f, discover, output: join(f.root, ".receipts/changed/receipt.json"), reuse: [f.output]});
  const proof = result.checks.find(row => row.argv.includes(names[0])).reused;
  assert.deepEqual(proof.remaining, [names[0]]);
  assert.deepEqual(proof.changed, [component]);
});

test("a new consumer only runs the missing tests while global inputs and explicit checks stay strict", async t => {
  const f = await fixture(t);
  const names = ["server/one.test.js", "server/two.test.js", "server/three.test.js"];
  for (const file of names) writeFileSync(join(f.root, file), "");
  const first = f.output, ran = [];
  const verify = (name, related) => createHandoff({...f, discover: () => related,
    output: name ? join(f.root, ".receipts", name, "receipt.json") : first, reuse: name ? [first] : [],
    run: (root, argv, log) => { ran.push(argv); return f.run(root, argv, log); }});
  await verify("", names.slice(0, 2));
  ran.length = 0;
  const second = await verify("more", names);
  assert.ok(!second.checks[0].reused);
  assert.deepEqual(ran.filter(argv => argv.some(arg => names.includes(arg))), [["pnpm", "exec", "vitest", "run", names[2]]]);
  const receipt = join(f.root, ".receipts/more/receipt.json");
  const partial = second.checks.find(check => check.reused?.remaining);
  assert.deepEqual(partial.reused.remaining, [names[2]]);
  const next = join(f.root, ".receipts/fresh/receipt.json");
  const executed = [];
  await createHandoff({...f, reuse: [receipt], output: next, discover: () => names,
    run: (root, argv, log) => {
      executed.push(...argv.filter(file => names.includes(file)));
      return f.run(root, argv, log);
    }});
  assert.deepEqual(executed, names.slice(0, 2));
  const fresh = verifiedHandoff(f.root, next).checks.find(row => row.argv.includes(names[2]));
  assert.deepEqual(fresh.coverage[0].selected, [names[2]]);
  assert.equal(fresh.coverage[0].sha256, partial.reused.extraSha256);
  partial.reused.remaining = [];
  writeJson(receipt, second);
  assert.throws(() => verifiedHandoff(f.root, receipt), /coverage/);
  writeFileSync(join(f.root, "docs/notes.md"), "description");
  assert.ok((await verify("notes", names)).checks.some(row => row.reused?.remaining));
  writeFileSync(join(f.root, "server/unknown.js"), "unknown");
  assert.ok((await verify("unknown", names)).checks.every(row => !row.reused));
});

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
    await f.run(...args); writeFileSync(join(f.root, "server/source.js"), "export const value = 3;\n");
  }}), /Files changed/);
  assert.equal(readJson(f.output).status, "failed"); assert.ok(existsSync(join(f.root, ".receipts/check-1.log")));
  const second = {...f, output: join(f.root, ".receipts/failed/receipt.json")};
  await assert.rejects(createHandoff(second));
  assert.equal(readJson(second.output).checks[0].status, "failed");
  assert.match(readFileSync(join(f.root, ".receipts/failed/check-1.log"), "utf8"), /not ok/);
});

test("an already completed redundant check does not invalidate current required coverage", async t => {
  const f = await fixture(t), report = await createHandoff(f);
  report.requiredChecks.push({name: "completed-extra-check", argv: f.input.checks[0]});
  writeJson(f.output, report);
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "candidate"]);
  const options = {...f, candidate: await git(f.root, ["rev-parse", "HEAD"]), receipts: [f.output]};
  assert.equal((await checkHandoffs(options)).length, 1);
  report.requiredChecks.push({name: "unexecuted-extra-check", argv: ["node", "--test", "server/unexecuted.test.js"]});
  writeJson(f.output, report);
  await assert.rejects(checkHandoffs(options), /required checks are incomplete/);
});

test("retained handoff logs keep their original bytes after a fresh Git checkout with CRLF conversion", async t => {
  const f = await fixture(t), output = join(f.root, "docs/evidence/capture/receipt.json");
  await createHandoff({...f, output});
  const log = readFileSync(join(f.root, "docs/evidence/capture/check-1.log")), receipt = readFileSync(output);
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "retained handoff"]);
  const checkout = join(f.root, ".receipts/checkout"); mkdirSync(checkout, {recursive: true});
  await git(f.root, ["checkout-index", "--all", `--prefix=${checkout.replaceAll("\\", "/")}/`]);
  assert.deepEqual(readFileSync(join(checkout, "docs/evidence/capture/check-1.log")), log);
  assert.deepEqual(readFileSync(join(checkout, "docs/evidence/capture/receipt.json")), receipt);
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

test("application handoffs disclose distribution, permissions and upgrades without requiring a release", async t => {
  const f = await fixture(t);
  const connectorImpact = {targets: "shared runtime", distribution: "none", host: true,
    permissions: "unchanged", upgrade: "existing grants checked", verification: "local only"};
  for (const file of ["server/connector-packages/host.ts", "src/components/PluginsPanel.tsx", "connector-sources/apps/demo/app.json"]) {
    const input = {...f.input, files: [file]};
    await assert.rejects(createHandoff({...f, input}), /connectorImpact/);
    await assert.rejects(createHandoff({...f, input: {...input, connectorImpact: {...connectorImpact, permissions: " "}}}), /connectorImpact/);
  }
  const input = {...f.input, connectorImpact};
  await createHandoff({...f, input});
  assert.deepEqual(verifiedHandoff(f.root, f.output).connectorImpact, connectorImpact);
});

test("connector handoffs reject an unregistered, unversioned or undeclared package change", async t => {
  const app = "connector-sources/apps/demo", dir = app + "/connectors/cli";
  const files = [dir + "/adapter.js", dir + "/package.json", app + "/app.json"];
  const f = await fixture(t, files);
  const save = (path, text) => writeFileSync(join(f.root, path), text);
  const pkg = version => JSON.stringify({files: {"manifest.json": {id: "demo-cli", source: "public", version}}});
  mkdirSync(join(f.root, dir), {recursive: true});
  save(dir + "/package.json", pkg("1.0.0"));
  save(dir + "/adapter.js", "export default 1");
  await git(f.root, ["add", app]); await git(f.root, ["commit", "-qm", "connector"]);
  save(dir + "/adapter.js", "export default 2");
  const connectorImpact = {targets: "demo-cli", distribution: "package", host: false,
    permissions: "unchanged", upgrade: "local upgrade", verification: "pending publication"};
  const input = {...f.input, files, connectorImpact};
  const attempt = name => createHandoff({...f, input, output: join(f.root, ".receipts", name, "receipt.json")});
  save(app + "/app.json", JSON.stringify({id: "demo", connectors: []}));
  await assert.rejects(attempt("missing"), /registration/);
  save(app + "/app.json", JSON.stringify({id: "demo", connectors: [{id: "demo-cli", type: "cli"}]}));
  await assert.rejects(attempt("same"), /version/);
  save(dir + "/package.json", pkg("1.0.1"));
  connectorImpact.distribution = "catalog";
  await assert.rejects(attempt("catalog"), /distribution/);
  connectorImpact.distribution = "package";
  assert.equal((await attempt("new")).status, "passed");
  save(dir + "/adapter.js", "export default 1\r\n");
  save(dir + "/package.json", JSON.stringify({...JSON.parse(pkg("1.0.0")), changes: "metadata only"}));
  connectorImpact.distribution = "catalog";
  assert.equal((await attempt("metadata")).status, "passed");
});

test("handoffs require a disclosure and keep it for the release review", async t => {
  const f = await fixture(t);
  for (const releaseNotes of [undefined, {items: []}, {internalReason: " "}, {items: [{category: "重要调整", text: "修改权限。"}]}]) {
    await assert.rejects(createHandoff({...f, input: {...f.input, releaseNotes}}), /releaseNotes/);
  }
  const releaseNotes = {items: [{category: "问题修复", text: "修复签到工具无法加载。", highlight: true}]};
  await createHandoff({...f, input: {...f.input, releaseNotes}});
  assert.deepEqual(readJson(f.output).releaseNotes, releaseNotes);
});

test("blockers, shell strings and path escapes never become ready receipts", async t => {
  const f = await fixture(t);
  await assert.rejects(createHandoff({...f, input: {...f.input, blockers: ["unfinished"]}}), /blocking work/);
  await assert.rejects(createHandoff({...f, output: join(f.root, "other.json"), input: {...f.input, checks: ["node --test"]}}), /argument arrays/);
  await assert.rejects(createHandoff({...f, output: join(f.root, "other.json"), input: {...f.input, files: ["../outside"]}}), /repository-relative/);
});

test("passing declared checks cannot bypass an automatically selected old consumer", async t => {
  const f = await fixture(t), calls = [];
  writeFileSync(join(f.root, "server/old-consumer.test.js"), "");
  await assert.rejects(createHandoff({...f, discover: () => ["server/old-consumer.test.js"], run: async (root, argv, log) => {
    calls.push(argv);
    if (argv.includes("server/old-consumer.test.js")) { writeFileSync(log, "old consumer failed\n"); throw new Error("old consumer failed"); }
    return f.run(root, argv, log);
  }}), /old consumer failed/);
  assert.ok(calls.some(argv => argv.includes("src/lib/random-uuid.test.ts")));
  assert.equal(readJson(f.output).status, "failed");
});

test("missing required checks and old unscoped receipts cannot approve a candidate", async t => {
  const f = await fixture(t), report = await createHandoff(f);
  assert.ok(report.requiredChecks?.some(check => check.name === "source-guards"));
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "candidate"]);
  const candidate = await git(f.root, ["rev-parse", "HEAD"]);
  const incomplete = {...report, checks: report.checks.filter(check => !check.argv.includes("src/lib/random-uuid.test.ts"))};
  writeJson(f.output, incomplete);
  await assert.rejects(checkHandoffs({...f, candidate, receipts: [f.output]}), /required checks/);
  writeJson(f.output, {...report, schema: 1});
  await assert.rejects(checkHandoffs({...f, candidate, receipts: [f.output]}), /incomplete or changed/);
});

test("failed dependency discovery cannot be replaced by a passing unrelated test", async t => {
  const f = await fixture(t);
  await assert.rejects(createHandoff({...f, discover: () => { throw new Error("dependency graph unavailable"); }}), /dependency graph unavailable/);
  assert.equal(readJson(f.output).status, "failed");
});

const completeWindowsMatrix = {include: Array.from({length: 8}, (_, index) => ({os: "windows-2022", shard: index + 1, shards: 8, files: ""}))};

test("development Actions prepares a valid read-only handoff for dev's eight Windows shards", async t => {
  const f = await fixture(t);
  await git(f.root, ["commit", "-qam", "development change"]);
  const workflow = file => parse(readFileSync(join(project, ".github/workflows", file), "utf8"));
  const yaml = workflow("ai-bot-development-handoff.yml"), steps = yaml.jobs.handoff.steps;
  assert.deepEqual(yaml.permissions, {contents: "read"});
  assert.ok(workflow("ci.yml").on.push.branches.includes("dev"));
  const source = steps.find(step => step.name === "Prepare scoped checklist").run;
  const script = source.match(/@'\r?\n([\s\S]+?)\r?\n'@ \| node --input-type=module/);
  assert.ok(script);
  execFileSync(process.execPath, ["--input-type=module"], {
    cwd: f.root, input: script[1], env: {...process.env, HANDOFF_BASE: f.base}, windowsHide: true,
  });
  assert.match(steps.find(step => step.name === "Run checked handoff").run, /release:handoff --cloud-regression /);
  const input = cloudRegression(readJson(join(f.root, ".aibot-scratch/verify-evidence/development-handoff/input.json")));
  assert.deepEqual(input.files.sort(), f.input.files);
  assert.ok(input.releaseNotes.internalReason);
  assert.equal((await createHandoff({...f, input})).schema, 3);
});

test("handoff CLI defaults to all eight shards before splitting single and batch inputs", () => {
  const input = {files: ["src/components/ApplicationSessions.tsx", "src/locales/en.json"]};
  const planned = cloudRegression(input);
  assert.deepEqual(handoffInput(input, {}), planned);
  assert.deepEqual(handoffInput([input], {"cloud-regression": true}), [planned]);
  assert.deepEqual(handoffInput([input], {"split-shared": true}), splitShared([planned]));
  const local = {"local-regression": true};
  assert.deepEqual(handoffInput(input, local), input);
  assert.throws(() => handoffInput(planned, local), /conflicts/);
  assert.throws(() => handoffInput(input, {...local, "cloud-regression": true}), /conflicts/);
  assert.throws(() => handoffInput([{...input, windowsMatrix: {include: []}}], {}), /Invalid Windows/);
});

test("local scope counts unique planned tests across groups, extras and batch entries", t => {
  const tests = Array.from({length: 200}, (_, i) => `src/item-${i}.test.ts`);
  const report = {requirement: "REL002", selection: {relatedTests: [...tests, "server/other.test.js"]},
    requiredChecks: [{name: "affected-contracts", argv: ["pnpm", "exec", "vitest", "run", ...tests]}]};
  const review = localTestReview(false);
  review(report, [["node", "--test", tests[0]]]);
  const extra = [["node", "--test", "scripts/other.node-test.mjs"]];
  assert.throws(() => review({...report, requiredChecks: []}, extra), /201.*affected-contracts=200.*additional=1.*--allow-large-local/);
  const warn = t.mock.method(console, "warn", () => {});
  localTestReview(true)(report, extra);
  assert.match(warn.mock.calls[0].arguments[0], /201.*全本地模式/);
});

test("oversized local plans fail before execution and leave diagnostics, cloud keeps mandatory checks", async t => {
  const f = await fixture(t);
  const discover = () => Array.from({length: 220}, (_, i) => `server/consumer-${i}.test.ts`);
  let ran = false;
  await assert.rejects(createHandoff({...f, discover, review: localTestReview(false), run: () => { ran = true; }}), /超过 200/);
  assert.equal(ran, false);
  const failed = readJson(f.output);
  assert.equal(failed.status, "failed");
  assert.match(failed.error, /220 个关联文件/);
  assert.ok(failed.requiredChecks.some(row => row.argv.includes("server/consumer-219.test.ts")));
  const result = await createHandoff({...f, output: f.output + ".cloud", discover, review: localTestReview(false), input: handoffInput(f.input, {})});
  assert.equal(result.schema, 3);
  assert.ok(result.checks.some(row => row.argv.includes("server/source.test.js")));
  assert.ok(!result.checks.some(row => row.argv.includes("server/consumer-219.test.ts")));
});

test("split shared files inherit a complete plan only from every contributor on the same base", () => {
  const input = {files: ["src/components/ApplicationSessions.tsx", "src/locales/en.json"], base: "a".repeat(40)};
  const planned = cloudRegression(input);
  const [own, shared] = splitShared([planned]);
  assert.equal(shared.base, input.base);
  assert.equal(own.windowsMatrix.include.length, 8);
  assert.deepEqual(shared.windowsMatrix, own.windowsMatrix);
  assert.deepEqual(shared.checks, [["pnpm", "i18n:check"]]);
  assert.equal(splitShared([input]).at(-1).windowsMatrix, undefined);
  for (const mixed of [[planned, input], [input, planned]]) assert.equal(splitShared(mixed).at(-1).windowsMatrix, undefined);
  const different = splitShared([planned, {...input, base: "b".repeat(40)}]).slice(2);
  assert.deepEqual(different.map(entry => entry.base), [input.base, "b".repeat(40)]);
  assert.ok(different[0].windowsMatrix && !different[1].windowsMatrix);
  assert.throws(() => cloudRegression({...input, windowsMatrix: {include: []}}), /Invalid Windows/);
});

test("split locale handoff keeps modified tests and requires exact Windows proof for deferred consumers", async t => {
  const f = await fixture(t);
  const locale = "src/locales/en.json", changed = "src/components/ApplicationSessions.dom.test.ts";
  const files = [locale, changed], consumer = "src/other.test.ts";
  for (const file of [locale, changed, consumer, "src/lib/locale-memo.test.ts"]) {
    mkdirSync(join(f.root, file, ".."), {recursive: true});
    writeFileSync(join(f.root, file), file === locale ? "{}" : "");
  }
  await git(f.root, ["add", "."]);
  await git(f.root, ["commit", "-qm", "language fixture"]);
  const inputs = splitShared([cloudRegression({...f.input, files, checks: []})]);
  const ran = [];
  const receipts = await handoffBatch({...f, inputs, output: join(f.root, ".receipts/matrix"),
    discover: () => [consumer, changed], run: (root, argv, log) => {
      ran.push(...argv);
      return f.run(root, argv, log);
    }});
  assert.ok(ran.includes("i18n:check") && ran.includes(changed) && ran.includes("src/lib/locale-memo.test.ts"));
  assert.ok(!ran.includes(consumer));
  for (const receipt of receipts) assert.equal(verifiedHandoff(f.root, receipt).schema, 3);
  const head = await git(f.root, ["rev-parse", "HEAD"]);
  await assert.rejects(checkHandoffs({root: f.root, base: head, candidate: head, receipts}), /full Windows proof/);
});

test("a complete Windows plan defers unchanged consumers but keeps changed tests and mandatory checks", async t => {
  const f = await fixture(t), consumer = "server/old-consumer.test.js";
  writeFileSync(join(f.root, consumer), "");
  await git(f.root, ["add", "--force", consumer]); await git(f.root, ["commit", "--quiet", "-m", "existing consumer"]);
  const base = await git(f.root, ["rev-parse", "HEAD"]);
  const report = await createHandoff({...f, input: {...f.input, base, windowsMatrix: completeWindowsMatrix}, discover: () => [consumer, "server/source.test.js"]});
  assert.deepEqual(report.selection.relatedTests, [consumer, "server/source.test.js"]);
  assert.deepEqual(report.selection.windowsMatrix, completeWindowsMatrix);
  assert.equal(report.checks.some(check => check.argv.includes(consumer)), false);
  assert.ok(report.checks.some(check => check.argv.includes("server/source.test.js")));
  assert.ok(report.checks.some(check => check.argv.includes("src/lib/random-uuid.test.ts")));
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "candidate"]);
  delete report.selection.windowsMatrix; writeJson(f.output, report);
  await assert.rejects(checkHandoffs({...f, base, candidate: await git(f.root, ["rev-parse", "HEAD"]), receipts: [f.output]}), /full Windows|required checks/);
});

test("a deferred handoff needs authenticated full Windows proof for its exact candidate", async t => {
  const f = await fixture(t), report = await createHandoff(f);
  report.schema = 3; report.selection.windowsMatrix = completeWindowsMatrix; writeJson(f.output, report);
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "candidate"]);
  const candidate = await git(f.root, ["rev-parse", "HEAD"]), options = {...f, candidate, receipts: [f.output]};
  assert.equal((await inspectHandoffs(options))[0].needsWindows, true);
  await assert.rejects(checkHandoffs(options), /full Windows proof/);
  await assert.rejects(checkHandoffs({...options, verifyWindows: async () => {throw new Error("CI is not green");}}), /not green/);
  await assert.rejects(checkHandoffs({...options, verifyWindows: async () => ({candidate})}), /full Windows proof/);
  const proof = {candidate, runId: 123, attempt: 2, runtime: "win22-fixture-X64-24.22.3", url: "https://github.com/zhshenry/ai-bot/actions/runs/123"};
  await assert.rejects(checkHandoffs({...options, verifyWindows: async () => ({...proof, candidate: "b".repeat(40)})}), /full Windows proof/);
  let reads = 0;
  const accepted = await checkHandoffs({...options, verifyWindows: async () => {reads++; return proof;}});
  assert.equal(reads, 1); assert.deepEqual(accepted[0].windowsProof, proof);
});

test("shared permission changes cannot defer routine and file checks to the full matrix", async t => {
  const f = await fixture(t);
  const changed = "shared/approval-mode.ts";
  mkdirSync(join(f.root, "shared"), {recursive: true});
  writeFileSync(join(f.root, changed), "export const mode = 'ask';");
  const checks = preflightSteps([changed]).flatMap(step => step.args).filter(arg => arg.includes(".test."));
  for (const file of checks) {
    mkdirSync(join(f.root, file, ".."), {recursive: true});
    writeFileSync(join(f.root, file), "");
  }
  const input = {...f.input, files: [changed], checks: [], windowsMatrix: completeWindowsMatrix};
  const report = await createHandoff({...f, input, discover: () => ["server/peer-checkin.e2e.test.ts"]});
  for (const file of ["server/peer-checkin.e2e.test.ts", "server/host-files.e2e.test.ts", "server/native-office/welink-mail.e2e.test.ts"]) {
    assert.equal(report.checks.filter(check => check.argv.includes(file)).length, 1);
  }
});

test("an incomplete Windows plan cannot defer any consumer", async t => {
  const f = await fixture(t);
  await assert.rejects(createHandoff({...f, input: {...f.input, windowsMatrix: {include: completeWindowsMatrix.include.slice(0, 7)}}}), /full Windows/);
});

test("automatic checks do not need a manually chosen test, and a missing mandatory guard blocks before checks", async t => {
  const f = await fixture(t);
  const report = await createHandoff({...f, input: {...f.input, checks: []}});
  assert.equal(report.status, "passed");
  assert.ok(report.checks.some(check => check.argv.includes("src/lib/random-uuid.test.ts")));
  rmSync(join(f.root, "src/lib/random-uuid.test.ts"));
  let runs = 0;
  await assert.rejects(createHandoff({...f, output: join(f.root, ".receipts/missing/receipt.json"), run: async () => {runs++;}}), /required test is missing/);
  assert.equal(runs, 0);
});

test("workflow acceptance waits for actual completion and refuses foreign or failed runs", async () => {
  let reads = 0, sleeps = 0;
  const run = {id: 10, head_sha: candidate, path: ".github/workflows/ci.yml", repository: {full_name: "zhshenry/ai-bot"}, head_repository: {full_name: "zhshenry/ai-bot"}, conclusion: "success"};
  const options = {runId: 10, candidate, paths: [run.path], read: async () => ({...run, status: ++reads < 3 ? "in_progress" : "completed"}), sleep: async () => {sleeps++;}};
  await waitForWorkflow(options); assert.equal(sleeps, 2);
  await assert.rejects(waitForWorkflow({...options, read: async () => ({...run, status: "completed", conclusion: "failure"})}), /finished with failure/);
  await assert.rejects(waitForWorkflow({...options, read: async () => ({...run, head_sha: "b".repeat(40)})}), /source differs/);
});

test("independent metadata reads start together and a failure waits for every read to settle", async () => {
  const started = [], error = new Error("identity unavailable"); let finish;
  const pending = readTogether(async endpoint => {
    started.push(endpoint);
    if (endpoint === "run") throw error;
    return new Promise(resolve => { finish = resolve; });
  }, ["run", "artifact"]);
  const rejected = assert.rejects(pending, error);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, ["run", "artifact"]);
  let settled = false; void pending.catch(() => {settled = true;});
  await new Promise(resolve => setImmediate(resolve)); assert.equal(settled, false);
  finish({id: 1}); await rejected;
});

test("release preflight uses one worker in its child even when the parent enables parallel diagnostics", async t => {
  const f = await fixture(t), previous = process.env.AI_BOT_VITEST_WORKERS;
  process.env.AI_BOT_VITEST_WORKERS = "2";
  t.after(() => { if (previous === undefined) delete process.env.AI_BOT_VITEST_WORKERS; else process.env.AI_BOT_VITEST_WORKERS = previous; });
  writeFileSync(join(f.root, "package.json"), JSON.stringify({scripts: {"release:preflight": "node preflight-fixture.mjs"}}));
  writeFileSync(join(f.root, "preflight-fixture.mjs"), `import {mkdirSync,writeFileSync} from 'node:fs';
    mkdirSync('.aibot-scratch/verify-evidence/release-preflight',{recursive:true});
    writeFileSync('.aibot-scratch/verify-evidence/release-preflight/report.json',JSON.stringify({status:'passed',candidate:'${f.base}',base:'${f.base}',dirty:false}));
    writeFileSync('workers.json',JSON.stringify(process.env.AI_BOT_VITEST_WORKERS));`);
  const driver = releaseDriver({root: f.root, planRoot: f.root, plan: {tag: "v1.2.3-rc.1", candidate: f.base, base: f.base, closing: {root: f.root}, fromVersions: []}});
  await driver.preflight();
  assert.equal(readJson(join(f.root, "workers.json")), "1");
  assert.equal(process.env.AI_BOT_VITEST_WORKERS, "2");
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

test("a pushed closing checkpoint resumes without pushing the older candidate to dev", async () => {
  const commit = "b".repeat(40), checkpoint = { candidate, commit };
  const options = {candidate, checkpoint, read: async () => ({head_sha: candidate, status: "completed", conclusion: "success", repository: {full_name: "zhshenry/ai-bot"}}),
    runGit: async args => {assert.ok(["rev-parse", "ls-remote", "merge-base"].includes(args[0])); return commit;}};
  assert.equal((await syncDevelopment(options)).resumed, true);
  await assert.rejects(syncDevelopment({...options, runGit: async args => args.includes("refs/heads/main") ? candidate : commit}), /checkpoint/);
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

test("scoped discovery excludes another writer's dirty source and still selects the unchanged consumer", async t => {
  const f = await fixture(t);
  writeFileSync(join(f.root, "vitest.config.mjs"), "export default {test: {include: ['*.test.js'], globals: true}};\n");
  writeFileSync(join(f.root, "consumer.test.js"), "import {value} from './server/source.js'; it('consumer', () => expect(value).toBe(2));\n");
  writeFileSync(join(f.root, "other.js"), "export const value = 1;\n");
  writeFileSync(join(f.root, "other.test.js"), "import {value} from './other.js'; it('other', () => expect(value).toBe(1));\n");
  await git(f.root, ["add", "."]); await git(f.root, ["commit", "--quiet", "-m", "consumer baseline"]);
  const base = await git(f.root, ["rev-parse", "HEAD"]);
  writeFileSync(join(f.root, "server/source.js"), "export const value = 3;\n");
  writeFileSync(join(f.root, "other.js"), "export const value = 9;\n");
  assert.deepEqual(discoverRelatedTests({root: f.root, base, files: ["server/source.js"], reportFile: join(f.root, ".receipts/preflight.json")}), ["consumer.test.js"]);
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
