import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { git, hash, inside } from "./runner-io.mjs";
import { avoidedTime, coverageParts, selectCoverage, suite } from "./handoff-batch.mjs";
import { preflightSteps, unclassifiedSources } from "./preflight.mjs";

const testFile = /^(?:server|src)\/.*\.test\.[cm]?[jt]sx?$/;
const selector = "scripts/release/preflight.mjs";
const selectionFiles = [selector, "scripts/release/preflight.test.ts", "docs/operations/release-notes.json"];

const plainRule = /^  \{ source: \/((?:\\.|[^/\\\n])+)\/,\s+files: \[("[\w./-]+"(?:,\s+"[\w./-]+")*)\] \},\n/gm;

export function checkRuleScope(before, after, files) {
  const original = before.replace(/\r\n/g, "\n");
  for (const [row, pattern, names] of after.replace(/\r\n/g, "\n").matchAll(plainRule)) {
    if (original.includes(row)) continue;
    const source = new RegExp(pattern);
    const tests = JSON.parse("[" + names + "]");
    if (!files.some(file => source.test(file) || tests.includes(file))) {
      throw new Error("New preflight rule has no matching source or test in the reviewed scope: " + names);
    }
  }
}

function selectorCode(text) {
  return text.replace(/\r\n/g, "\n").replace(plainRule, "");
}

async function contractInputs(root, report, flags, workspace, changed) {
  const base = report.selection.base;
  if (!existsSync(inside(root, selector))) return;
  const diff = await git(root, ["diff", "--name-only", "--no-renames", "-z", base, "--"]);
  const paths = [...new Set([...diff.split("\0"), ...changed.split("\0")].filter(Boolean))].sort();
  const files = {}, others = [];
  for (const file of new Set([...selectionFiles, ...paths])) {
    const path = inside(root, file);
    const bytes = existsSync(path) ? readFileSync(path) : null;
    if (selectionFiles.includes(file)) {
      files[file] = bytes && hash(bytes);
      if (file === selector) others.push([file, hash(selectorCode(bytes.toString()))]);
    } else others.push([file, bytes && hash(bytes)]);
  }
  const family = hash(JSON.stringify([workspace, base, report.selection.platform, report.environment, flags, others]));
  return {family, files};
}

const inputKey = ({family, files, contracts}) => hash(JSON.stringify([family, files, contracts]));
const localChange = file => /^docs\/.*\.md$/.test(file) || testFile.test(file) ||
  /^(?:src\/components\/(?:VaultSettings|announcements\/UpgradeHighlights)\.tsx|server\/native-cli-apps\.ts)$/.test(file) ||
  (/^src\/components\/feedback\/.*\.tsx$/.test(file) && !unclassifiedSources([file]).length);

export async function validationInputs(root, report, workspace) {
  const [index, changed, head] = await Promise.all([
    git(root, ["ls-files", "-s", "-z"]),
    git(root, ["ls-files", "-z", "--modified", "--others", "--exclude-standard"]),
    git(root, ["rev-parse", "HEAD"]),
  ]);
  const files = {}, globalInputs = [];
  for (const file of changed.split("\0").filter(Boolean).sort()) {
    const path = inside(root, file);
    const digest = existsSync(path) ? hash(readFileSync(path)) : null;
    if (digest && localChange(file)) files[file] = digest;
    else globalInputs.push([file, digest]);
  }
  const flags = Object.keys(process.env).filter(key => /^(AI_BOT_|VITEST|NODE_|CI$|GITHUB_ACTIONS$|npm_execpath$)/.test(key))
    .sort().map(key => [key, process.env[key]]);
  const family = hash(JSON.stringify([workspace, head, report.selection.base, report.selection.platform, report.environment, index, globalInputs, flags]));
  const contracts = await contractInputs(root, report, flags, workspace, changed);
  const inputs = {family, files, contracts};
  return {...inputs, key: inputKey(inputs)};
}

export async function matchingChecks(receipts, inputs, findTests, dependencies = {}) {
  const saved = new Map(), groups = [], impacts = new Map();
  for (const receipt of [...new Set(receipts)].reverse()) {
    const bytes = readFileSync(receipt), report = JSON.parse(bytes);
    if (report.status !== "passed" || report.blockers?.length || !report.inputs ||
        report.validationKey !== inputKey(report.inputs)) continue;
    const selectionOnly = report.inputs.family !== inputs.family;
    if (selectionOnly && (!inputs.contracts || inputs.contracts.family !== report.inputs.contracts?.family)) continue;
    const current = selectionOnly ? inputs.contracts.files : inputs.files;
    const previous = selectionOnly ? report.inputs.contracts.files : report.inputs.files;
    const changed = [...new Set([...Object.keys(current), ...Object.keys(previous)])]
      .filter(file => current[file] !== previous[file]);
    if (selectionOnly && (!changed.includes(selector) || changed.some(file => !selectionFiles.includes(file) || !current[file] || !previous[file]))) continue;
    const exact = !changed.length;
    const sources = changed.filter(file => !file.startsWith("docs/"));
    if (!selectionOnly && sources.some(file => !inputs.files[file] || !localChange(file))) continue;
    let impacted = impacts.get(report.validationKey);
    if (!impacted) {
      const consumers = [];
      let unknown = false;
      for (const file of selectionOnly ? changed : sources) {
        const found = await findTests([file]);
        if (!Array.isArray(found) || !selectionOnly && !found.length && !testFile.test(file)) { unknown = true; break; }
        for (const test of found) {
          const paths = dependencies[test] ??= [];
          if (!paths.includes(file)) paths.push(file);
          consumers.push(test);
        }
      }
      if (unknown) continue;
      impacted = new Set([...sources, ...consumers]);
      if (!selectionOnly && sources.length) for (const step of preflightSteps(sources, report.selection.base, report.selection.platform)) {
        for (const arg of step.args) if (arg.includes(".test.")) impacted.add(arg);
      }
      impacts.set(report.validationKey, impacted);
    }
    for (const check of report.checks) {
      if (check.status !== "passed" || (check.reused && !check.reused.remaining?.length)) continue;
      const path = inside(dirname(receipt), check.log);
      const log = readFileSync(path);
      if (hash(log) !== check.sha256) throw new Error("Prior handoff log changed: " + check.log);
      if (!check.automatic) continue;
      const prior = {path, receiptSha256: hash(bytes), sha256: check.sha256, durationMs: check.durationMs};
      const fresh = coverageParts(check, log);
      if (exact && !check.coverage && !check.reused) saved.set(JSON.stringify(check.argv), prior);
      if (suite(check.argv) && report.requiredChecks.some(row => row.name === "affected-contracts" &&
          JSON.stringify(row.argv) === JSON.stringify(check.argv))) {
        if (check.reused) {
          verifyCoverage(receipt, check);
          const {remaining, bytes: start, extraSha256} = check.reused;
          groups.push({...prior, tests: remaining, eligible: remaining, start, sha256: extraSha256, impacted, changed});
        } else if (check.coverage) {
          for (const part of fresh) groups.push({...prior, ...part, impacted, changed});
        } else groups.push({...prior, tests: check.argv.slice(4), impacted, changed});
      }
    }
  }
  return (argv, name, plan = false) => {
    if (plan) return selectCoverage(argv.slice(4), groups);
    const match = saved.get(JSON.stringify(argv));
    if (match || name !== "affected-contracts" || !suite(argv)) return match;
    const tests = argv.slice(4);
    let best;
    for (const group of groups) {
      if (group.eligible || !group.tests.every(file => tests.includes(file))) continue;
      const remaining = tests.filter(file => !group.tests.includes(file) || group.impacted.has(file) ||
        (group.changed.length && !testFile.test(file)));
      if (remaining.length < (best?.remaining.length ?? tests.length)) best = {...group, remaining};
    }
    const union = selectCoverage(tests, groups);
    return union.remaining.length < (best?.remaining.length ?? tests.length) ? union : best;
  };
}

export async function reuseCheck(check, prior, path, run) {
  const original = readFileSync(prior.path);
  if (hash(original) !== prior.sha256) throw new Error("Prior handoff changed during verification.");
  const reused = {receiptSha256: prior.receiptSha256, sha256: prior.sha256, originalMs: prior.durationMs};
  if (prior.remaining) {
    const {tests, remaining, changed, impacted} = prior;
    Object.assign(reused, {tests, remaining, changed, impacted: [...impacted], bytes: original.length});
    if (remaining.length) {
      await run([...check.argv.slice(0, 4), ...remaining], path);
      const extra = readFileSync(path);
      reused.extraSha256 = hash(extra);
      writeFileSync(path, Buffer.concat([original, extra]));
    } else writeFileSync(path, original);
  } else writeFileSync(path, original);
  if (suite(check.argv)) check.avoided = avoidedTime(check.argv.slice(4).filter(file => !prior.remaining?.includes(file)), original);
  check.reused = reused;
}

export function verifyCoverage(receipt, check) {
  const bytes = readFileSync(inside(dirname(receipt), check.log));
  coverageParts(check, bytes);
  const prior = check.reused;
  if (!prior) return;
  if (!prior.tests) {
    if (prior.sha256 !== check.sha256) throw new Error("Incomplete handoff coverage.");
    return;
  }
  const required = check.argv.slice(4);
  const expected = required.filter(file => !prior.tests.includes(file) || prior.impacted.includes(file) ||
    (prior.changed.length && !testFile.test(file)));
  if (!suite(check.argv) || !check.automatic || !prior.tests.every(file => required.includes(file)) ||
      JSON.stringify(expected) !== JSON.stringify(prior.remaining) ||
      hash(bytes.subarray(0, prior.bytes)) !== prior.sha256 ||
      (expected.length ? hash(bytes.subarray(prior.bytes)) !== prior.extraSha256 : prior.bytes !== bytes.length))
    throw new Error("Incomplete handoff coverage.");
}
