import { releaseNotes } from "./notes.mjs";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { command, git, hash, inside, readJson, snapshot, versionFiles, versionlessHash, writeJson } from "./runner-io.mjs";
import { discoverRelatedTests, fullWindowsMatrix, needsDependencyDiscovery, preflightSteps } from "./preflight.mjs";

function requiredChecks(files, selection) {
  return preflightSteps(files.map(item => item.file), selection.base, selection.platform,
    files.filter(item => item.object !== null).map(item => item.file), fullWindowsMatrix(selection.windowsMatrix) ? [] : selection.relatedTests)
    .filter(step => step.name === "file-guard" || step.args.includes("vitest") || step.args[0] === "--test")
    .map(step => ({name: step.name, argv: [step.command, ...step.args.filter(arg => !arg.startsWith("--reporter="))]}));
}

export async function createHandoff({ root, input, output, run = command, discover = discoverRelatedTests }) {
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
    const relatedTests = needsDependencyDiscovery(input.files) ? await discover({root, base, files: input.files, reportFile: output}) : [];
    if (!Array.isArray(relatedTests) || relatedTests.some(file => typeof file !== "string" || !/\.test\.[cm]?[jt]sx?$/.test(file))) throw new Error("Invalid dependency test selection.");
    for (const file of relatedTests) inside(root, file);
    report.selection = {base, platform: process.platform, relatedTests, ...(deferred ? {windowsMatrix: input.windowsMatrix} : {})};
    report.environment = {node: process.version, arch: process.arch, workers: Number(process.env.AI_BOT_VITEST_WORKERS) || 1};
    report.requiredChecks = requiredChecks(files, report.selection);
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
        await run(root, argv, resolve(dirname(output), log)); check.status = "passed";
      }
      catch (error) { check.status = "failed"; throw error; }
      finally { check.finishedAt = new Date().toISOString(); if (existsSync(resolve(dirname(output), log))) check.sha256 = hash(readFileSync(resolve(dirname(output), log))); writeJson(output, report); }
    }
    if (JSON.stringify(files) !== JSON.stringify(await snapshot(root, input.files))) throw new Error("Files changed while checks were running; create a fresh handoff.");
    if (report.blockers.length) throw new Error("Handoff still has blocking work.");
    report.status = "passed";
    return report;
  } catch (error) { report.status = "failed"; report.error = error.message; throw error; }
  finally { report.finishedAt = new Date().toISOString(); writeJson(output, report); }
}

export async function checkHandoffs({ root, candidate, base, receipts, verifyWindows }) {
  if (!receipts.length) throw new Error("Provide the completed handoff receipts.");
  const covered = new Set(), handoffs = [];
  let windowsProof;
  for (const receipt of receipts) {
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
    for (const {file, object, versionlessSha256} of report.files) {
      inside(root, file);
      const actual = await git(root, ["ls-tree", candidate, "--", file]);
      const current = actual ? actual.split(/\s/)[2] : null;
      if (current !== object && !(current && versionFiles.has(file) && versionlessSha256 &&
          versionlessHash(await git(root, ["show", `${candidate}:${file}`])) === versionlessSha256)) throw new Error(`Handoff no longer matches the candidate: ${file}`);
      covered.add(file);
    }
    if (report.schema === 3) {
      if (typeof verifyWindows !== "function") throw new Error("Deferred consumers require authenticated full Windows proof.");
      windowsProof ??= await verifyWindows();
      if (windowsProof?.candidate !== candidate || !Number.isSafeInteger(windowsProof.runId) || windowsProof.runId <= 0 ||
          !Number.isSafeInteger(windowsProof.attempt) || windowsProof.attempt <= 0 || !/^win22-[\w.-]+-X64-24\.\d+\.\d+$/.test(windowsProof.runtime ?? "") ||
          windowsProof.url !== `https://github.com/zhshenry/ai-bot/actions/runs/${windowsProof.runId}`) throw new Error("Deferred consumers require complete full Windows proof for this exact candidate.");
    }
    handoffs.push({ requirement: report.requirement, scope: report.scope, remaining: report.remaining, receiptSha256: hash(readFileSync(receipt)), ...(report.schema === 3 ? {windowsProof} : {}) });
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

async function main() {
  const { values } = parseArgs({ options: { input: {type: "string"}, report: {type: "string"} } });
  if (!values.input) throw new Error("Use pnpm release:handoff --input <checklist.json>.");
  const root = resolve(import.meta.dirname, "../..");
  const output = resolve(root, values.report ?? `.aibot-scratch/verify-evidence/handoffs/${randomUUID()}/receipt.json`);
  inside(root, relative(root, output).replaceAll("\\", "/"));
  await createHandoff({ root, input: readJson(resolve(root, values.input)), output });
  console.log(`Checked handoff: ${output}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
