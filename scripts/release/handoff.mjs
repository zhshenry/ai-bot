import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { command, git, hash, inside, readJson, snapshot, versionFiles, versionlessHash, writeJson } from "./runner-io.mjs";

export async function createHandoff({ root, input, output, run = command }) {
  if (!/^REL\d{3}$/.test(input.requirement) || !input.scope?.trim() || !Array.isArray(input.files) || !input.files.length ||
      new Set(input.files).size !== input.files.length || !Array.isArray(input.checks) || !input.checks.length ||
      ![input.remaining ?? [], input.blockers ?? []].every(items => Array.isArray(items) && items.every(item => typeof item === "string"))) throw new Error("A handoff requires a requirement, scope, unique files, checks and explicit remaining work.");
  for (const file of input.files) inside(root, file);
  for (const argv of input.checks) if (!Array.isArray(argv) || !["node", "pnpm"].includes(argv[0]) || argv.length < 2 || argv.some(arg => typeof arg !== "string")) throw new Error("Checks must be node/pnpm argument arrays, never shell text.");
  if (!input.checks.some(argv => argv[0] === "node" && argv[1] === "--test" || argv[0] === "pnpm" &&
      (argv[1] === "release:preflight" || /^test(?::|$)/.test(argv[1]) || argv[1] === "exec" && argv[2] === "vitest" && argv[3] === "run"))) throw new Error("At least one actual test or preflight command is required.");
  if (existsSync(output)) throw new Error("Preserve the existing handoff; write a new receipt.");
  const files = await snapshot(root, input.files);
  const report = { schema: 1, requirement: input.requirement, scope: input.scope, head: await git(root, ["rev-parse", "HEAD"]),
    files, remaining: input.remaining ?? [], blockers: input.blockers ?? [], startedAt: new Date().toISOString(), status: "running", checks: [] };
  mkdirSync(dirname(output), {recursive: true});
  writeFileSync(output, "", {flag: "wx"});
  writeJson(output, report);
  try {
    for (const [index, argv] of input.checks.entries()) {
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

export async function checkHandoffs({ root, candidate, base, receipts }) {
  if (!receipts.length) throw new Error("Provide the completed handoff receipts.");
  const covered = new Set(), handoffs = [];
  for (const receipt of receipts) {
    const report = readJson(receipt);
    if (report.schema !== 1 || report.status !== "passed" || report.blockers?.length || !report.files?.length || !report.checks?.length ||
        !report.checks.every(check => check.status === "passed" && /^[a-f0-9]{64}$/.test(check.sha256) &&
          hash(readFileSync(inside(dirname(receipt), check.log))) === check.sha256)) throw new Error(`Handoff checks are incomplete or changed: ${receipt}`);
    for (const {file, object, versionlessSha256} of report.files) {
      inside(root, file);
      const actual = await git(root, ["ls-tree", candidate, "--", file]);
      const current = actual ? actual.split(/\s/)[2] : null;
      if (current !== object && !(current && versionFiles.has(file) && versionlessSha256 &&
          versionlessHash(await git(root, ["show", `${candidate}:${file}`])) === versionlessSha256)) throw new Error(`Handoff no longer matches the candidate: ${file}`);
      covered.add(file);
    }
    handoffs.push({ requirement: report.requirement, scope: report.scope, remaining: report.remaining, receiptSha256: hash(readFileSync(receipt)) });
  }
  const changed = (await git(root, ["diff", "--name-only", "--no-renames", base, candidate])).split(/\r?\n/).filter(Boolean);
  const generated = new Set(["CHANGELOG.md"]);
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
