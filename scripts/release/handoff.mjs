import { releaseNotes } from "./notes.mjs";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { command, git, hash, inside, readJson, snapshot, versionFiles, versionlessHash, writeJson } from "./runner-io.mjs";
import { CONTRACTS, discoverRelatedTests, fullWindowsMatrix, needsDependencyDiscovery, preflightSteps, requiredConsumers } from "./preflight.mjs";
import { withQueue } from "./handoff-queue.mjs";
import { withSnapshot } from "./handoff-snapshot.mjs";
import { sharedChanges, splitShared } from "./handoff-shared.mjs";

const commonTests = new Set(Object.values(CONTRACTS).flatMap(group => group.files));

function requiredChecks(files, selection) {
  return preflightSteps(files.map(item => item.file), selection.base, selection.platform,
    files.filter(item => item.object !== null).map(item => item.file), requiredConsumers(selection.relatedTests, selection.windowsMatrix))
    .filter(step => step.name === "file-guard" || step.args.includes("vitest") || step.args[0] === "--test")
    .flatMap(step => {
      const argv = [step.command, ...step.args.filter(arg => !arg.startsWith("--reporter="))];
      if (!selection.groupContracts || step.name !== "affected-contracts") return [{name: step.name, argv}];
      const tests = argv.slice(4);
      return [tests.filter(file => !commonTests.has(file)), tests.filter(file => commonTests.has(file))]
        .filter(group => group.length).map(group => ({name: step.name, argv: [...argv.slice(0, 4), ...group.sort()]}));
    });
}

async function validationKey(root, report, workspace = root) {
  const [index, changed] = await Promise.all([
    git(root, ["ls-files", "-s", "-z"]),
    git(root, ["ls-files", "-z", "--modified", "--others", "--exclude-standard"]),
  ]);
  const paths = changed.split("\0").filter(Boolean).map(file => {
    const path = inside(root, file);
    return [file, existsSync(path) ? hash(readFileSync(path)) : null];
  });
  const flags = Object.keys(process.env).filter(key => /^(AI_BOT_|VITEST|NODE_|CI$|GITHUB_ACTIONS$|npm_execpath$)/.test(key))
    .sort().map(key => [key, process.env[key]]);
  return hash(JSON.stringify([workspace, report.head, report.selection.base, report.selection.platform, report.environment, index, paths, flags]));
}

function matchingChecks(receipts, key) {
  const saved = new Map();
  for (const receipt of receipts) {
    const bytes = readFileSync(receipt), report = JSON.parse(bytes);
    if (report.validationKey !== key || report.status !== "passed" || report.blockers?.length) continue;
    for (const check of report.checks) {
      if (check.status !== "passed" || check.reused) continue;
      const path = inside(dirname(receipt), check.log);
      if (hash(readFileSync(path)) !== check.sha256) throw new Error("Prior handoff log changed: " + check.log);
      if (!check.automatic) continue;
      saved.set(JSON.stringify(check.argv), { path, receiptSha256: hash(bytes), sha256: check.sha256, durationMs: check.durationMs });
    }
  }
  return saved;
}

export async function createHandoff({ root, input, output, run = command, discover = discoverRelatedTests, reuse = [], workspace = root, coordinate = false }) {
  const deferred = input.windowsMatrix !== undefined;
  if (deferred && !fullWindowsMatrix(input.windowsMatrix)) throw new Error("A full Windows matrix is required to defer dependency consumers.");
  if (!/^REL\d{3}$/.test(input.requirement) || !input.scope?.trim() || !Array.isArray(input.files) || !input.files.length ||
      new Set(input.files).size !== input.files.length || !Array.isArray(input.checks) ||
      ![input.remaining ?? [], input.blockers ?? []].every(items => Array.isArray(items) && items.every(item => typeof item === "string"))) throw new Error("A handoff requires a requirement, scope, unique files, checks and explicit remaining work.");
  const notes = releaseNotes.safeParse(input.releaseNotes);
  if (!notes.success) throw new Error("Provide releaseNotes with classified items or an internalReason. " + notes.error.message);
  for (const file of input.files) inside(root, file);
  for (const argv of input.checks) if (!Array.isArray(argv) || !["node", "pnpm"].includes(argv[0]) || argv.length < 2 || argv.some(arg => typeof arg !== "string")) throw new Error("Checks must be node/pnpm argument arrays, never shell text.");
  if (existsSync(output)) throw new Error("Preserve the existing handoff; write a new receipt.");
  mkdirSync(dirname(output), {recursive: true});
  if (/^docs\/(?:.*\/)?evidence\/.+\//.test(relative(root, output).replaceAll("\\", "/"))) {
    const attributes = inside(root, relative(root, resolve(dirname(output), ".gitattributes")).replaceAll("\\", "/"));
    if (existsSync(attributes) && !/^\* -text\r?$/m.test(readFileSync(attributes, "utf8"))) throw new Error("Use a fresh evidence directory with byte-preserved handoff logs.");
    if (!existsSync(attributes)) writeFileSync(attributes, "* -text\n", {flag: "wx"});
  }
  const files = await snapshot(root, input.files);
  const report = { schema: deferred ? 3 : 2, requirement: input.requirement, scope: input.scope, releaseNotes: notes.data, head: await git(root, ["rev-parse", "HEAD"]),
    files, remaining: input.remaining ?? [], blockers: input.blockers ?? [], startedAt: new Date().toISOString(), status: "running", checks: [] };
  writeFileSync(output, "", {flag: "wx"});
  writeJson(output, report);
  try {
    const base = await git(root, ["rev-parse", "--verify", `${input.base ?? report.head}^{commit}`]);
    report.shared = await sharedChanges(root, base, input.files);
    const findTests = () => discover({root, base, files: input.files, reportFile: output});
    const relatedTests = !needsDependencyDiscovery(input.files) ? []
      : await (coordinate ? withQueue(root, "discovery", findTests) : findTests());
    if (!Array.isArray(relatedTests) || relatedTests.some(file => typeof file !== "string" || !/\.test\.[cm]?[jt]sx?$/.test(file))) throw new Error("Invalid dependency test selection.");
    for (const file of relatedTests) inside(root, file);
    report.selection = {base, platform: process.platform, relatedTests, groupContracts: true, ...(deferred ? {windowsMatrix: input.windowsMatrix} : {})};
    report.environment = {node: process.version, arch: process.arch, workers: Number(process.env.AI_BOT_VITEST_WORKERS) || 1};
    report.requiredChecks = requiredChecks(files, report.selection);
    const key = await validationKey(root, report, workspace);
    if (coordinate) {
      const group = hash(JSON.stringify([key, report.requiredChecks]));
      return await withQueue(workspace, group, async () => {
        const prior = await withQueue(workspace, key, receipts => receipts);
        const result = await verify([...reuse, ...prior]);
        finish();
        if (result.validationKey) await withQueue(workspace, key, (_, remember) => remember(output));
        return result;
      });
    }
    return await verify(reuse);
    async function verify(receipts) {
      const saved = matchingChecks(receipts, key);
      const checks = [...input.checks];
      for (const {argv} of report.requiredChecks) if (!checks.some(check => JSON.stringify(check) === JSON.stringify(argv))) checks.push(argv);
      for (const {argv} of report.requiredChecks) for (const file of argv.filter(arg => /\.test\.[cm]?[jt]sx?$|\.node-test\.mjs$/.test(arg))) {
        if (!existsSync(inside(root, file))) throw new Error(`Handoff required test is missing: ${file}`);
      }
      for (const [index, argv] of checks.entries()) {
        const log = `check-${index + 1}.log`, check = { argv, log, status: "running", startedAt: new Date().toISOString() };
        report.checks.push(check); writeJson(output, report);
        try {
          writeFileSync(resolve(dirname(output), log), "", {flag: "wx"});
          const prior = saved.get(JSON.stringify(argv));
          const automatic = report.requiredChecks.find(item => JSON.stringify(item.argv) === JSON.stringify(argv));
          check.automatic = Boolean(automatic && !input.checks.includes(argv));
          if (prior && check.automatic && automatic.name !== "file-guard") {
            const bytes = readFileSync(prior.path);
            if (hash(bytes) !== prior.sha256) throw new Error("Prior handoff changed during verification.");
            writeFileSync(resolve(dirname(output), log), bytes);
            check.reused = {receiptSha256: prior.receiptSha256, sha256: prior.sha256, originalMs: prior.durationMs};
          } else if (coordinate && automatic?.name === "affected-contracts" &&
              (argv.filter(arg => /\.test\.[cm]?[jt]sx?$/.test(arg)).length > 1 || argv.some(arg => arg.includes(".e2e.")))) {
            await withQueue(root, "affected-contracts", () => run(root, argv, resolve(dirname(output), log)));
          } else await run(root, argv, resolve(dirname(output), log));
          check.status = "passed";
        }
        catch (error) { check.status = "failed"; throw error; }
        finally {
          check.finishedAt = new Date().toISOString();
          check.durationMs = Date.parse(check.finishedAt) - Date.parse(check.startedAt);
          if (existsSync(resolve(dirname(output), log))) check.sha256 = hash(readFileSync(resolve(dirname(output), log)));
          writeJson(output, report);
        }
      }
      if (JSON.stringify(files) !== JSON.stringify(await snapshot(root, input.files))) throw new Error("Files changed while checks were running; create a fresh handoff.");
      if (report.blockers.length) throw new Error("Handoff still has blocking work.");
      if (key === await validationKey(root, report, workspace)) report.validationKey = key;
      else if (report.checks.some(check => check.reused)) throw new Error("Validation inputs changed while reusing checks.");
      report.status = "passed";
      return report;
    }
  } catch (error) { report.status = "failed"; report.error = error.message; throw error; }
  finally { if (!report.finishedAt || report.status === "failed") finish(); }
  function finish() {
    report.finishedAt = new Date().toISOString();
    report.elapsedMs = Date.parse(report.finishedAt) - Date.parse(report.startedAt);
    const reused = report.checks.filter(check => check.reused);
    report.reuse = {count: reused.length, originalMs: reused.reduce((sum, check) => sum + check.reused.originalMs, 0)};
    writeJson(output, report);
  }
}

export function verifiedHandoff(root, receipt) {
  const report = readJson(receipt);
  if (![2, 3].includes(report.schema) || report.status !== "passed" || report.blockers?.length || !report.files?.length || !report.checks?.length ||
      !report.checks.every(check => check.status === "passed" && /^[a-f0-9]{64}$/.test(check.sha256) &&
        hash(readFileSync(inside(dirname(receipt), check.log))) === check.sha256)) throw new Error(`Handoff checks are incomplete or changed: ${receipt}`);
  if (report.schema === 3 ? !fullWindowsMatrix(report.selection?.windowsMatrix) : report.selection?.windowsMatrix !== undefined) throw new Error(`Handoff full Windows plan is incomplete: ${receipt}`);
  if (!/^[a-f0-9]{40}$/.test(report.selection?.base) || !["win32", "linux", "darwin"].includes(report.selection?.platform) ||
      !Array.isArray(report.selection?.relatedTests)) throw new Error(`Handoff required checks are missing: ${receipt}`);
  for (const file of report.selection.relatedTests) inside(root, file);
  releaseNotes.parse(report.releaseNotes);
  const required = requiredChecks(report.files, report.selection);
  if (!Array.isArray(report.requiredChecks) || !required.every(check =>
      report.requiredChecks.some(saved => JSON.stringify(saved) === JSON.stringify(check))) || !report.requiredChecks.every(({argv}) =>
      report.checks.some(check => JSON.stringify(check.argv) === JSON.stringify(argv)))) throw new Error(`Handoff required checks are incomplete: ${receipt}`);
  return report;
}

export async function inspectHandoffs({ root, candidate, base, receipts }) {
  if (!receipts.length) throw new Error("Provide the completed handoff receipts.");
  const covered = new Set(), handoffs = [];
  const tree = new Map((await git(root, ["ls-tree", "-r", "-z", candidate])).split("\0").filter(Boolean).map(line => {
    const tab = line.indexOf("\t");
    return [line.slice(tab + 1), line.slice(0, tab).split(" ")[2]];
  }));
  for (const receipt of receipts) {
    const report = verifiedHandoff(root, receipt);
    for (const {file, object, versionlessSha256} of report.files) {
      inside(root, file);
      const current = tree.get(file) ?? null;
      if (current !== object && !(current && versionFiles.has(file) && versionlessSha256 &&
          versionlessHash(await git(root, ["show", `${candidate}:${file}`])) === versionlessSha256)) throw new Error(`Handoff no longer matches the candidate: ${file}`);
      covered.add(file);
    }
    handoffs.push({requirement: report.requirement, scope: report.scope, remaining: report.remaining,
      receiptSha256: hash(readFileSync(receipt)), needsWindows: report.schema === 3});
  }
  const changed = (await git(root, ["diff", "--name-only", "--no-renames", "-z", base, candidate])).split("\0").filter(Boolean);
  const generated = new Set(["CHANGELOG.md", "announcements/releases.json"]);
  for (const file of ["package.json", "server/data-format-released.json"].filter(file => changed.includes(file) && !covered.has(file))) {
    const before = JSON.parse(await git(root, ["show", `${base}:${file}`]));
    const after = JSON.parse(await git(root, ["show", `${candidate}:${file}`]));
    delete before.version; delete after.version;
    if (JSON.stringify(before) === JSON.stringify(after)) generated.add(file);
  }
  const missing = changed.filter(file => !file.startsWith("docs/") && !generated.has(file) && !covered.has(file));
  if (missing.length) throw new Error(`Candidate changes lack a matching handoff: ${missing.join(", ")}`);
  return handoffs;
}

export async function checkHandoffs({ root, candidate, base, receipts, verifyWindows }) {
  const rows = await inspectHandoffs({root, candidate, base, receipts});
  let proof;
  if (rows.some(row => row.needsWindows)) {
    if (typeof verifyWindows !== "function") throw new Error("Deferred consumers require authenticated full Windows proof.");
    proof = await verifyWindows();
    if (proof?.candidate !== candidate || !Number.isSafeInteger(proof.runId) || proof.runId <= 0 ||
        !Number.isSafeInteger(proof.attempt) || proof.attempt <= 0 || !/^win22-[\w.-]+-X64-24\.\d+\.\d+$/.test(proof.runtime ?? "") ||
        proof.url !== "https://github.com/zhshenry/ai-bot/actions/runs/" + proof.runId) throw new Error("Deferred consumers require complete full Windows proof for this exact candidate.");
  }
  return rows.map(({needsWindows, ...row}) => needsWindows ? {...row, windowsProof: proof} : row);
}

export async function handoffBatch({root, inputs, output, reuse = [], ...options}) {
  if (!inputs.length) throw new Error("No handoffs to check.");
  const receipts = [];
  for (const [index, input] of inputs.entries()) {
    const receipt = resolve(output, String(index + 1), "receipt.json");
    await createHandoff({...options, root, input, output: receipt, reuse: [...reuse, ...receipts]});
    receipts.push(receipt);
  }
  return receipts;
}

async function main() {
  const { values } = parseArgs({ options: { input: {type: "string"}, report: {type: "string"}, reuse: {type: "string", multiple: true},
    snapshot: {type: "boolean"}, "split-shared": {type: "boolean"} } });
  if (!values.input) throw new Error("Use pnpm release:handoff --input <checklist.json>.");
  const root = resolve(import.meta.dirname, "../..");
  const {developmentStatus} = await import("./status.mjs");
  console.log(await developmentStatus(root));
  const output = resolve(root, values.report ?? `.aibot-scratch/verify-evidence/handoffs/${randomUUID()}/receipt.json`);
  inside(root, relative(root, output).replaceAll("\\", "/"));
  const source = readJson(resolve(root, values.input));
  const input = values["split-shared"] ? splitShared(Array.isArray(source) ? source : [source]) : source;
  const reuse = (values.reuse ?? []).map(file => inside(root, relative(root, resolve(root, file)).replaceAll("\\", "/")));
  async function verify(directory) {
    const options = {root: directory, workspace: root, reuse, coordinate: true};
    if (Array.isArray(input)) {
      if (existsSync(output)) throw new Error("Preserve the existing batch.");
      const receipts = await handoffBatch({...options, inputs: input, output: output + ".parts"});
      writeJson(output, {handoffs: receipts.map(file => relative(dirname(output), file).replaceAll("\\", "/"))});
    } else await createHandoff({ ...options, input, output });
  }
  if (values.snapshot) await withQueue(root, "snapshot", () =>
    withSnapshot(root, [...new Set([input].flat().flatMap(item => item.files))], verify));
  else await verify(root);
  console.log(`Checked handoff: ${output}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
