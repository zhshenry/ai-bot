import { releaseNotes } from "./notes.mjs";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { ciOutputs, MAIN_SCOPE, WINDOWS_OS } from "../ci-scope.mjs";
import { command, git, hash, inside, readJson, snapshot, versionFiles, versionlessHash, writeJson } from "./runner-io.mjs";
import { CONTRACTS, discoverRelatedTests, fullWindowsMatrix, needsDependencyDiscovery, preflightSteps, requiredConsumers } from "./preflight.mjs";
import { contractBatch, suite } from "./handoff-batch.mjs";
import { checkWeight, withCapacity, withQueue } from "./handoff-queue.mjs";
import { checkRuleScope, matchingChecks, reuseCheck, validationInputs, verifyCoverage } from "./handoff-reuse.mjs";
import { withSnapshot } from "./handoff-snapshot.mjs";
import { sharedChanges, splitShared } from "./handoff-shared.mjs";
import { z } from "zod";

const commonTests = new Set(Object.values(CONTRACTS).flatMap(group => group.files));

const detail = z.string().trim().min(1);
const connectorImpact = z.strictObject({
  targets: detail, distribution: z.enum(["none", "catalog", "package"]), host: z.boolean(),
  permissions: detail, upgrade: detail, verification: detail,
});

function applicationFile(file) {
  if (/\.(?:node-)?test\.[cm]?[jt]sx?$/.test(file)) return false;
  return /^connector-sources\/apps\/.+\.(?:json|js)$/.test(file) ||
    /^(?:server\/(?:routes\/)?|shared\/)(?:connector|app-checkin|codehub|desktop-apps|email|github|im-channels|native-office|native-cli|workbuddy|welink|weclaw|routine-app-actions)[./-]/.test(file) ||
    /^scripts\/release\/connector-.*\.ts$/.test(file) ||
    /^src\/components\/(?:PluginsPanel|ProductSources|AppCatalog|AppDetail|AppGrant|AppNotices|DynamicApps|BatchUpgrade|LegacyConnections|Connector|HostedConnector|NativeCli|NativeOffice|Desktop(?:App|Peer|Connection)|WorkBuddy|CodeAI|CodeHub|EmailCard|WeLink|Feishu|ImChannel|McpApp|McpServersPanel|CheckinRecovery).*\.tsx?$/.test(file);
}

async function checkPackageChanges(root, base, files, distribution) {
  const dirs = new Set(files.filter(file => /^connector-sources\/apps\/[^/]+\/connectors\/[^/]+\/(?:package\.json|adapter\.js)$/.test(file)).map(dirname));
  for (const dir of dirs) {
    const folder = dir.replaceAll("\\", "/");
    const [, , product, , type] = folder.split("/");
    const pkg = folder + "/package.json", script = folder + "/adapter.js";
    const path = inside(root, pkg);
    if (!existsSync(path) && !existsSync(inside(root, script))) continue;
    const app = readJson(inside(root, "connector-sources/apps/" + product + "/app.json"));
    const source = readJson(path);
    const manifest = source.files?.["manifest.json"] ?? source;
    if (app.id !== product || !app.connectors.some(link => link.id === manifest.id && link.type === type) ||
        (source.files ? manifest.source !== "public" : manifest.type !== type)) throw Error("Check public connector registration: " + folder);
    const tracked = (await git(root, ["ls-tree", "--name-only", base, "--", pkg, script])).split("\n");
    if (tracked.includes(pkg)) {
      const old = JSON.parse(await git(root, ["show", base + ":" + pkg]));
      const previous = old.files?.["manifest.json"] ?? old;
      const content = ({files, minHost: _minHost, changes: _changes, ...config}) => JSON.stringify(files ?? config);
      const code = text => text.trim().replaceAll("\r\n", "\n").replace(/^export default /, "");
      const before = tracked.includes(script) ? code(await git(root, ["show", base + ":" + script])) : undefined;
      const after = existsSync(inside(root, script)) ? code(readFileSync(inside(root, script), "utf8")) : undefined;
      if (before === after && content(old) === content(source)) continue;
      const {compareVersions} = await import("../../server/connector-packages/format.ts");
      if (previous.id === manifest.id && compareVersions(manifest.version, previous.version) <= 0)
        throw Error("Increase connector version: " + manifest.id);
    }
    if (distribution !== "package") throw Error("Expected connectorImpact.distribution = package for " + manifest.id);
  }
}

function requiredChecks(files, selection) {
  return preflightSteps(files.map(item => item.file), selection.base, selection.platform,
    files.filter(item => item.object !== null).map(item => item.file), requiredConsumers(selection.relatedTests, selection.windowsMatrix),
    selection.scopedChecks === true)
    .filter(step => step.name === "file-guard" || step.args.includes("vitest") || step.args[0] === "--test")
    .flatMap(step => {
      const argv = [step.command, ...step.args.filter(arg => !arg.startsWith("--reporter="))];
      if (selection.scopedChecks && argv[0] === "node" && argv[1] === "--test" && argv.length > 3) {
        argv.splice(2, 0, "--test-concurrency=1");
      }
      if (!selection.groupContracts || step.name !== "affected-contracts") return [{name: step.name, argv}];
      const tests = argv.slice(4);
      return [tests.filter(file => !commonTests.has(file)), tests.filter(file => commonTests.has(file))]
        .filter(group => group.length).map(group => ({name: step.name, argv: [...argv.slice(0, 4), ...group.sort()]}));
    });
}

export async function createHandoff(options) {
  const task = await prepareHandoff(options);
  return task.runChecks(options.reuse ?? []);
}

async function prepareHandoff({ root, input, output, run = command, discover = discoverRelatedTests, workspace = root, coordinate = false, review }) {
  const deferred = input.windowsMatrix !== undefined;
  if (deferred && !fullWindowsMatrix(input.windowsMatrix)) throw new Error("A full Windows matrix is required to defer dependency consumers.");
  if (!/^REL\d{3}$/.test(input.requirement) || !input.scope?.trim() || !Array.isArray(input.files) || !input.files.length ||
      new Set(input.files).size !== input.files.length || !Array.isArray(input.checks) ||
      ![input.remaining ?? [], input.blockers ?? []].every(items => Array.isArray(items) && items.every(item => typeof item === "string"))) throw new Error("A handoff requires a requirement, scope, unique files, checks and explicit remaining work.");
  const notes = releaseNotes.safeParse(input.releaseNotes);
  if (!notes.success) throw new Error("Provide releaseNotes with classified items or an internalReason. " + notes.error.message);
  for (const file of input.files) inside(root, file);
  const impact = input.connectorImpact !== undefined || input.files.some(applicationFile)
    ? connectorImpact.safeParse(input.connectorImpact) : undefined;
  if (impact && !impact.success) throw Error("Provide connectorImpact as described in docs/standards/connectors.md. " + impact.error.message);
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
    ...(impact && {connectorImpact: impact.data}),
    files, remaining: input.remaining ?? [], blockers: input.blockers ?? [], startedAt: new Date().toISOString(), status: "running", checks: [] };
  writeFileSync(output, "", {flag: "wx"});
  writeJson(output, report);
  try {
    const base = await git(root, ["rev-parse", "--verify", `${input.base ?? report.head}^{commit}`]);
    if (impact) await checkPackageChanges(root, base, input.files, impact.data.distribution);
    if (input.files.includes("scripts/release/preflight.mjs")) {
      verifyCandidateTests({has: file => existsSync(inside(root, file))});
    }
    report.shared = await sharedChanges(root, base, input.files);
    const findTests = files => {
      const action = () => discover({root, base, files, reportFile: output});
      return coordinate ? withQueue(root, "discovery", () => withCapacity(workspace, "medium", action)) : action();
    };
    const relatedTests = !needsDependencyDiscovery(input.files) ? [] : await findTests(input.files);
    if (!Array.isArray(relatedTests) || relatedTests.some(file => typeof file !== "string" || !/\.test\.[cm]?[jt]sx?$/.test(file))) throw new Error("Invalid dependency test selection.");
    for (const file of relatedTests) inside(root, file);
    report.selection = {base, platform: process.platform, relatedTests, groupContracts: true, scopedChecks: true,
      ...(deferred ? {windowsMatrix: input.windowsMatrix} : {})};
    report.environment = {node: process.version, arch: process.arch, workers: Number(process.env.AI_BOT_VITEST_WORKERS) || 1};
    report.requiredChecks = requiredChecks(files, report.selection);
    review?.(report, input.checks);
    const inputs = await validationInputs(root, report, workspace);
    const {key, family} = inputs;
    const contracts = report.requiredChecks.filter(({name, argv}) => name === "affected-contracts" && suite(argv) &&
      !input.checks.some(check => JSON.stringify(check) === JSON.stringify(argv))).map(row => row.argv);
    const guard = report.requiredChecks.some(row => row.name === "file-guard");
    return {key, output, contracts, guard, runChecks, fail};

    async function runChecks(reuse, batch) {
      try {
        if (!coordinate) return await verify(reuse, batch);
        const group = hash(JSON.stringify([key, report.requiredChecks]));
        return await withQueue(workspace, group, async () => {
          const prior = await withQueue(workspace, family, receipts => receipts);
          const result = await verify([...reuse, ...prior], batch);
          finish();
          if (result.validationKey) await withQueue(workspace, family, (_, remember) => remember(output));
          return result;
        });
      } catch (error) { fail(error); throw error; }
      finally { if (!report.finishedAt) finish(); }
    }

    async function verify(receipts, batch) {
      if (batch && key !== (await validationInputs(root, report, workspace)).key) throw new Error("Validation inputs changed before batch execution.");
      report.changedDependencies = {};
      const saved = await matchingChecks(receipts, inputs, findTests, report.changedDependencies);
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
          const automatic = report.requiredChecks.find(item => JSON.stringify(item.argv) === JSON.stringify(argv));
          check.automatic = Boolean(automatic && !input.checks.includes(argv));
          const planned = batch && check.automatic && automatic.name === "affected-contracts" && suite(argv);
          const prior = !planned && check.automatic && automatic.name !== "file-guard" && saved(argv, automatic.name);
          const execute = (args, target) => {
            if (!coordinate) return run(root, args, target);
            const group = checkWeight(args), queued = Date.now();
            const reserve = () => withCapacity(workspace, group, () => {
              (check.scheduling ??= []).push({group, waitMs: Date.now() - queued});
              return run(root, args, target);
            });
            return automatic?.name === "affected-contracts" ? withCapacity(root, "affected-contracts", reserve) : reserve();
          };
          const target = resolve(dirname(output), log);
          if (planned) await batch(check, target, execute, saved);
          else if (prior?.parts) await contractBatch(root, [argv], false)(check, target, execute, saved);
          else if (prior) await reuseCheck(check, prior, target, execute);
          else await execute(argv, target);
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
      if (key === (await validationInputs(root, report, workspace)).key) {
        report.inputs = inputs;
        report.validationKey = key;
      }
      else if (batch || report.checks.some(check => check.reused || check.coverage)) throw new Error("Validation inputs changed while reusing checks.");
      report.status = "passed";
      return report;
    }
  } catch (error) { fail(error); throw error; }
  function fail(error) {
    if (report.status === "failed") return;
    report.status = "failed";
    report.error = error.message;
    finish();
  }
  function finish() {
    report.finishedAt = new Date().toISOString();
    report.elapsedMs = Date.parse(report.finishedAt) - Date.parse(report.startedAt);
    const reused = report.checks.filter(check => check.reused);
    report.reuse = {count: reused.length, originalMs: reused.reduce((sum, check) => sum + check.reused.originalMs, 0)};
    report.avoided = {files: 0, timed: 0, testMs: 0};
    for (const check of report.checks) if (check.avoided) {
      for (const field of Object.keys(report.avoided)) report.avoided[field] += check.avoided[field];
    }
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
  if (report.connectorImpact !== undefined) connectorImpact.parse(report.connectorImpact);
  for (const check of report.checks) verifyCoverage(receipt, check);
  const required = requiredChecks(report.files, report.selection);
  if (!Array.isArray(report.requiredChecks) || !required.every(check =>
      report.requiredChecks.some(saved => JSON.stringify(saved) === JSON.stringify(check))) || !report.requiredChecks.every(({argv}) =>
      report.checks.some(check => JSON.stringify(check.argv) === JSON.stringify(argv)))) throw new Error(`Handoff required checks are incomplete: ${receipt}`);
  return report;
}

export function verifyCandidateTests(tree, steps = preflightSteps(null, undefined, "win32")) {
  const tests = new Set(steps.flatMap(step => step.args).filter(arg => /\.test\.[cm]?[jt]sx?$|\.node-test\.mjs$/.test(arg)));
  const missing = [...tests].filter(file => !tree.has(file));
  if (missing.length) throw new Error("Preflight references tests outside the candidate: " + missing.join(", "));
}

export async function inspectHandoffs({ root, candidate, base, receipts }) {
  if (!receipts.length) throw new Error("Provide the completed handoff receipts.");
  const covered = new Set(), handoffs = [];
  const tree = new Map((await git(root, ["ls-tree", "-r", "-z", candidate])).split("\0").filter(Boolean).map(line => {
    const tab = line.indexOf("\t");
    return [line.slice(tab + 1), line.slice(0, tab).split(" ")[2]];
  }));
  if (tree.has("scripts/release/preflight.mjs")) verifyCandidateTests(tree);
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
      ...(report.connectorImpact && {connectorImpact: report.connectorImpact}),
      receiptSha256: hash(readFileSync(receipt)), needsWindows: report.schema === 3});
  }
  const changed = (await git(root, ["diff", "--name-only", "--no-renames", "-z", base, candidate])).split("\0").filter(Boolean);
  const selector = "scripts/release/preflight.mjs";
  if (changed.includes(selector) && tree.has(selector) && await git(root, ["ls-tree", base, "--", selector])) {
    checkRuleScope(await git(root, ["show", base + ":" + selector]), await git(root, ["show", candidate + ":" + selector]), [...covered]);
  }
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
  const tasks = [], completed = [];
  try {
    for (const [index, input] of inputs.entries()) {
      const receipt = resolve(output, String(index + 1), "receipt.json");
      tasks.push(await prepareHandoff({...options, root, input, output: receipt}));
    }
    for (const group of Map.groupBy(tasks, task => task.key).values()) {
      const requests = group.flatMap(task => task.contracts);
      const batch = group.length > 1 && requests.length ? contractBatch(root, requests, options.coordinate) : undefined;
      for (const task of group.sort((a, b) => Number(b.guard) - Number(a.guard))) {
        await task.runChecks([...reuse, ...completed], batch);
        completed.push(task.output);
      }
    }
    return tasks.map(task => task.output);
  } catch (error) {
    for (const task of tasks) if (!completed.includes(task.output)) task.fail(error);
    throw error;
  }
}

export function cloudRegression(input) {
  const {jobs, vitest_matrix: matrix} = ciOutputs(MAIN_SCOPE, WINDOWS_OS);
  if (!jobs.includes("vitest") || !fullWindowsMatrix(matrix)) throw new Error("Development CI requires a full Windows matrix.");
  if (input.windowsMatrix !== undefined && !fullWindowsMatrix(input.windowsMatrix)) throw new Error("Invalid Windows matrix.");
  return {...input, windowsMatrix: input.windowsMatrix ?? matrix};
}

export function handoffInput(source, flags) {
  const inputs = [source].flat();
  const local = flags["local-regression"];
  if (local && (flags["cloud-regression"] || inputs.some(item => item.windowsMatrix !== undefined))) {
    throw new Error("--local-regression conflicts with --cloud-regression or windowsMatrix.");
  }
  const planned = local ? inputs : inputs.map(cloudRegression);
  if (flags["split-shared"]) return splitShared(planned);
  return Array.isArray(source) ? planned : planned[0];
}

export function localTestReview(allowLarge) {
  const selected = new Map();
  return ({requirement, requiredChecks, selection}, extra) => {
    const add = (name, argv) => {
      for (const file of argv) {
        if (/\.(?:test|spec|node-test)\.[cm]?[jt]sx?$/.test(file) && !selected.has(file)) selected.set(file, name);
      }
    };
    for (const {name, argv} of requiredChecks) add(name, argv);
    for (const argv of extra) add("additional", argv);
    if (selected.size <= 200) return;
    const counts = [...Map.groupBy(selected.values(), name => name)].map(([name, files]) => name + "=" + files.length);
    const mode = selection.windowsMatrix ? "已启用八片，核对必查项与追加检查" : "全本地模式，优先移除 --local-regression";
    const message = `${requirement} 本批本地选中 ${selected.size} 个唯一测试文件，超过 200（复用前）。${counts.join("，")}。本项发现 ${selection.relatedTests.length} 个关联文件。另见回执 requiredChecks。${mode}。`;
    if (!allowLarge) throw new Error(message + "确认范围后用新回执路径和 --allow-large-local 继续。");
    console.warn(message);
  };
}

async function main() {
  const { values } = parseArgs({ options: { input: {type: "string"}, report: {type: "string"}, reuse: {type: "string", multiple: true},
    snapshot: {type: "boolean"}, "split-shared": {type: "boolean"}, "cloud-regression": {type: "boolean"},
    "local-regression": {type: "boolean"}, "allow-large-local": {type: "boolean"} } });
  if (!values.input) throw new Error("Use pnpm release:handoff --input <checklist.json>.");
  const root = resolve(import.meta.dirname, "../..");
  const {developmentStatus} = await import("./status.mjs");
  console.log(await developmentStatus(root));
  const output = resolve(root, values.report ?? `.aibot-scratch/verify-evidence/handoffs/${randomUUID()}/receipt.json`);
  inside(root, relative(root, output).replaceAll("\\", "/"));
  const input = handoffInput(readJson(resolve(root, values.input)), values);
  const reuse = (values.reuse ?? []).map(file => inside(root, relative(root, resolve(root, file)).replaceAll("\\", "/")));
  async function verify(directory) {
    const options = {root: directory, workspace: root, reuse, coordinate: true, review: localTestReview(values["allow-large-local"])};
    if (Array.isArray(input)) {
      if (existsSync(output)) throw new Error("Preserve the existing batch.");
      const receipts = await handoffBatch({...options, inputs: input, output: output + ".parts"});
      writeJson(output, {handoffs: receipts.map(file => relative(dirname(output), file).replaceAll("\\", "/"))});
    } else await createHandoff({ ...options, input, output });
  }
  if (values.snapshot) await withSnapshot(root, [...new Set([input].flat().flatMap(item => item.files))], verify);
  else await verify(root);
  console.log(`Checked handoff: ${output}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
