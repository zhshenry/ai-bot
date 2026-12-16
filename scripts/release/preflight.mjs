import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export const SOURCE_GUARDS = [
  "src/locales/", "scripts/testing/file-size-ratchet.test.ts", "scripts/testing/index-route-ratchet.test.ts",
  "scripts/testing/store-read-ratchet.test.ts", "scripts/testing/tighten-ratchets.test.ts",
  "scripts/testing/comment-history.test.ts", "scripts/testing/lazy-server-modules.test.ts",
  "scripts/testing/duration-sequencer.test.ts", "scripts/testing/host-e2e.test.ts", "scripts/testing/ci-retry-list.test.ts",
  "src/components/settings/settings-places.test.ts", "src/lib/copy-text.guard.test.ts", "src/components/Select.guard.test.ts", "src/components/touch-actions.test.ts",
  "server/turn-prompt-budget.test.ts", "src/lib/random-uuid.test.ts", "server/testing/http-listen.test.ts",
];
export const CI_CONTRACTS = [
  "scripts/ci-scope.test.ts", "scripts/ci-workflow.test.ts", "scripts/release-ci.test.ts",
  "scripts/release/windows-regression.test.ts", "scripts/testing/verification-docs.test.ts", "scripts/release/preflight.test.ts", "scripts/release/preflight-vitest.test.ts",
];
export const RELEASE_TOOL_TESTS = ["scripts/release/release.node-test.mjs", "scripts/release/release-progress.node-test.mjs", "scripts/release/actions-artifact.node-test.mjs",
  "scripts/release/close-release.node-test.mjs", "scripts/release/readiness.node-test.mjs", "scripts/release/run-release.node-test.mjs", "scripts/release/evidence.node-test.mjs"];
const FEEDBACK_TESTS = ["electron/feedback.node-test.mjs", "electron/feedback-images.node-test.mjs", "scripts/feedback-receiver/server.test.mjs", "scripts/feedback-receiver/images.node-test.mjs"];
export const CONTRACTS = {
  feedback: {
    source: /^(?:src\/components\/(?:feedback\/|WelinkCliControls\.)|shared\/(?:feedback|welink-cli)(?:[-.]|$)|electron\/(?:feedback|welink-cli)[-.]|scripts\/feedback-receiver\/)/,
    files: ["src/components/feedback/FeedbackDialog.dom.test.ts"],
  },
  permissions: {
    source: /^(?:src\/(?:components\/(?:ApprovalModeSelector|PendingApproval|bot-settings\/PermissionsSection|bot-panel\/SettingsPage|inbox\/Inbox)|testing\/(?:thread-approvals|tool-approvals))|server\/(?:auto-approve|approval-mode|tool-approval)|shared\/(?:approval|permissions))/,
    files: ["src/components/ApprovalModeSelector.dom.test.ts", "src/components/bot-panel/SettingsPage.approval.dom.test.ts",
      "src/components/bot-settings/PermissionsSection.test.ts", "src/components/PendingApproval.command-allowlist.test.ts", "src/components/inbox/InboxPanel.dom.test.ts"],
  },
  files: {
    source: /^(?:server\/(?:file-revisions|host-file|folder-access|local-computer|testing\/file-fixture)|native\/file-guard\/|scripts\/prepare-file-guard\.mjs)/,
    files: ["server/file-revisions.test.ts", "server/host-file-recovery.test.ts", "server/host-files.e2e.test.ts", "server/testing/file-fixture.test.ts"],
  },
  budget: {
    source: /^(?:server\/(?:context-budget|mcp-directory|imported-skills|skills|system-prompt|chief-of-staff|peer-roster|data\/tools|index\.|native-office|drivers\/)|shared\/(?:tools|native-office|welink-cli))/,
    files: ["server/context-budget.e2e.test.ts", "server/imported-skills.test.ts", "server/skills.test.ts", "server/native-office/connections.test.ts",
      "server/drivers/agents-call-cards.test.ts", "server/drivers/agents-proxy.test.ts",
      "server/drivers/agents-catalog-wire.test.ts", "server/drivers/agents-bridge-wire.test.ts", "server/drivers/agents-claude-defer.test.ts",
      "server/routine-cron.e2e.test.ts", "server/room-roots.e2e.test.ts",
      "server/mcp-directory.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/drivers/pi-agent.test.ts",
      "server/drivers/openai-chat-tools.test.ts", "server/data-discovery.e2e.test.ts", "server/codex-conversations.test.ts", "server/pi-session-occupancy.test.ts"],
  },
};

const routinePermissions = ["server/peer-checkin.e2e.test.ts", "server/native-office/welink-mail.e2e.test.ts",
  "server/native-office/weclaw-permissions.e2e.test.ts", "server/routine-unattended-approval.e2e.test.ts"];

const impactChecks = [
  { source: /^(?:src\/(?:styles\.css|onosan-appearance\.css|lib\/skins\.ts)|electron\/skin-overlay\.cjs)$/,
    files: ["electron/skin-overlay.test.mjs", "src/lib/skins.test.ts"] },
  { source: /^server\/(?:env-path|mcp-health|mcp-probe|host\/mcp-servers-host|harness-mcp-proxy|harness-mcp-request)\.ts$/,
    files: ["server/env-path.test.ts", "server/mcp-health.test.ts", "server/host/mcp-servers-host.test.ts", "server/harness-mcp-proxy.test.ts", "server/peer-checkin.e2e.test.ts"] },
  { source: /^(?:server\/(?:native-office\/(?:welink-|connections\.|tools\.)|host\/local-apps\.|routes\/threads\.)|src\/(?:components\/(?:WeLink|CommunicationCard|ChatRows)|lib\/(?:communication-card-data|activity-runs)))/,
    files: ["server/native-office/welink-messages.e2e.test.ts", "server/native-office/welink-mail-host.test.ts", "src/lib/communication-card-data.test.ts", "src/components/WeLinkCommunication.dom.test.ts"] },
  { source: /^(?:shared\/(?:approval|permissions|new-bot-defaults|outbound)|server\/(?:store\.ts|index\.ts|new-bot-defaults|approval-mode|tool-approval|auto-approve|drivers\/pi-tool-review|testing\/(?:restartable-server|pi-model-sequence))|src\/lib\/bot-creation-draft|scripts\/(?:control-ai-bot\.ts|testing\/fixture-profile))/,
    files: [...routinePermissions, "server/new-bot-defaults.e2e.test.ts", "server/full-access-default.e2e.test.ts", "server/team-backup.test.ts",
      "server/drivers/chat-tool-approval.test.ts", "server/drivers/pi-tool-review.test.ts", "server/host-files.e2e.test.ts", "scripts/testing/fixture-profile.test.ts"] },
  { source: /^(?:server\/default-model-selection|shared\/model-request|src\/components\/ModelPicker)/,
    files: ["server/default-model-selection.test.ts", "server/context-budget.e2e.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/token-usage.test.ts"] },
  { source: /^(?:server\/(?:host\/message-pages|message-search|store\.ts)|shared\/(?:message|wire-message))/,
    files: ["server/host/message-pages.test.ts", "server/message-search.e2e.test.ts", "server/team-backup.test.ts", "server/package-import.test.ts"] },
  { source: /^src\/lib\/bot-button/, files: ["src/lib/bot-button.test.ts", "src/components/bot-buttons.test.ts"] },
  { source: /^server\/(?:native-office\/|desktop-apps\/|routes\/native-office|routine-app-actions)/,
    files: [...routinePermissions, "server/native-office/connections.test.ts", "server/desktop-apps/workbuddy-bridge.test.ts"] },
];

export function selectedContracts(files) {
  if (files === null) return Object.keys(CONTRACTS);
  if (unclassifiedSources(files).length) return Object.keys(CONTRACTS);
  return Object.entries(CONTRACTS).filter(([, group]) => files.some(file => group.source.test(file) || group.files.includes(file))).map(([name]) => name);
}

const testFile = /(?:\.test\.[cm]?[jt]sx?|\.node-test\.mjs)$/;
const sourceFile = /^(?:(?:src|server|shared|electron|native|scripts)\/|(?:package\.json|pnpm-lock\.yaml|vitest\.[^/]+|tsconfig[^/]*\.json|electron-builder[^/]*\.yml)$)/;

export const needsDependencyDiscovery = files => (files ?? []).some(file => sourceFile.test(file));

export function unclassifiedSources(files) {
  return (files ?? []).filter(file => sourceFile.test(file) && !testFile.test(file) &&
    !SOURCE_GUARDS.includes(file) && !Object.values(CONTRACTS).some(group => group.source.test(file)));
}

export function preflightChanges(git, base, all) {
  if (!base) return { base: undefined, files: null, changedFiles: null };
  try {
    const resolved = git(["rev-parse", "--verify", `${base}^{commit}`]).trim();
    const changedFiles = [...new Set([...git(["diff", "--name-only", "--no-renames", "-z", resolved, "--"]).split("\0"),
      ...git(["diff", "--cached", "--name-only", "--no-renames", "-z", resolved, "--"]).split("\0"),
      ...git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0")].filter(Boolean))];
    return { base: resolved, files: all ? null : changedFiles, changedFiles };
  } catch (error) { return { base: undefined, files: null, changedFiles: null, fallback: error.message }; }
}

export function preflightSteps(files, base, platform = process.platform, changedFiles = files, relatedTests = []) {
  const groups = selectedContracts(files);
  const impact = impactChecks.filter(rule => files === null || files.some(file => rule.source.test(file)));
  const affected = [...new Set([...groups.flatMap(name => CONTRACTS[name].files), ...impact.flatMap(rule => rule.files),
    ...(changedFiles ?? []).filter(file => testFile.test(file) && !file.endsWith(".node-test.mjs")), ...relatedTests])]
    .filter(file => !CI_CONTRACTS.includes(file) && !SOURCE_GUARDS.includes(file));
  const nodeTests = (changedFiles ?? []).filter(file => file.endsWith(".node-test.mjs") && !RELEASE_TOOL_TESTS.includes(file) && !(groups.includes("feedback") && FEEDBACK_TESTS.includes(file)));
  const delegatedBudget = groups.includes("budget")
    ? ["server/direct-coordination.e2e.test.ts", "server/comms.test.ts"].filter(file => !affected.includes(file)) : [];
  return [
    { name: "ci-contracts", command: "pnpm", args: ["exec", "vitest", "run", ...CI_CONTRACTS] },
    { name: "locales", command: "pnpm", args: ["i18n:check"] },
    { name: "model-manifest", command: "node", args: ["scripts/check-model-manifest.mjs", ...(base ? ["--against", base] : [])] },
    { name: "contrast", command: "pnpm", args: ["check:contrast"] },
    { name: "lint", command: "pnpm", args: ["lint"] },
    { name: "announcements", command: "node", args: ["scripts/check-announcements.mjs", ...(base ? ["--against", base] : [])] },
    { name: "source-guards", command: "pnpm", args: ["exec", "vitest", "run", ...SOURCE_GUARDS] },
    ...((groups.includes("files") || affected.includes("server/host-files.e2e.test.ts")) && platform === "win32" ? [{ name: "file-guard", command: "pnpm", args: ["build:file-guard"] }] : []),
    ...(affected.length ? [{ name: "affected-contracts", command: "pnpm", args: ["exec", "vitest", "run", ...affected] }] : []),
    ...(delegatedBudget.length ? [{name: "delegated-budget", command: "pnpm", args: ["exec", "vitest", "run",
      ...delegatedBudget, "--testNamePattern", "step cap|follow-up sent"]}] : []),
    ...(nodeTests.length ? [{ name: "changed-node-tests", command: "node", args: ["--test", ...nodeTests] }] : []),
    ...(groups.includes("feedback") ? [{ name: "feedback-contracts", command: "node", args: ["--test", ...FEEDBACK_TESTS] }] : []),
    { name: "release-tools", command: "node", args: ["--test", ...RELEASE_TOOL_TESTS] },
  ].map(step => step.command === "pnpm" && step.args[0] === "exec" && process.env.GITHUB_ACTIONS === "true"
    ? { ...step, args: [...step.args, "--reporter=default", "--reporter=github-actions"] } : step);
}

export function fullWindowsMatrix(matrix) {
  return matrix?.include?.length === 8 && Array.from({length: 8}, (_, i) => i + 1).every(shard =>
    matrix.include.some(entry => entry.os === "windows-2022" && entry.shard === shard && entry.shards === 8 && entry.files === ""));
}

export function runPreflight({ files, changedFiles = files, base, fallback, candidate, dirty, root, reportFile, run, discover, platform = process.platform, matrix }) {
  const report = { candidate, base: base ?? null, fallback, dirty, platform, node: process.version, arch: process.arch, groups: selectedContracts(files),
    changedFiles, unclassifiedSources: unclassifiedSources(files), relatedTests: [], relatedInWindowsMatrix: fullWindowsMatrix(matrix), workers: Number(process.env.AI_BOT_VITEST_WORKERS) || 1, startedAt: new Date().toISOString(), status: "running", steps: [] };
  mkdirSync(dirname(reportFile), { recursive: true });
  const save = () => writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
  try {
    if (base && needsDependencyDiscovery(changedFiles)) {
      if (!discover) throw new Error("Dependency test discovery is required for source changes.");
      report.relatedTests = discover(base);
      if (!Array.isArray(report.relatedTests) || report.relatedTests.some(file => typeof file !== "string" || !testFile.test(file) || file.split("/").includes("..") || file.startsWith("/"))) {
        throw new Error("Invalid dependency test selection.");
      }
    }
    const existingChanges = changedFiles?.filter(file => existsSync(resolve(root, file))) ?? null;
    for (const step of preflightSteps(files, base, platform, existingChanges, report.relatedInWindowsMatrix ? [] : report.relatedTests)) {
      for (const file of step.args.filter(arg => /\.test\.[cm]?[jt]sx?$|\.node-test\.mjs$/.test(arg))) {
        if (!existsSync(resolve(root, file))) throw new Error(`Preflight test is missing: ${file}`);
      }
      const entry = { ...step, status: "running", startedAt: new Date().toISOString() };
      report.steps.push(entry);
      save();
      console.log(`PREFLIGHT ${step.name}`);
      try { run(step.command, step.args); entry.status = "passed"; }
      catch (error) { entry.status = "failed"; entry.error = error.message; throw error; }
      finally { entry.finishedAt = new Date().toISOString(); save(); }
    }
    report.status = "passed";
    return report;
  } catch (error) { report.status = "failed"; report.error = error.message; throw error; }
  finally { report.finishedAt = new Date().toISOString(); save(); }
}

export function discoverRelatedTests({root, base, reportFile, files}) {
  const selectionFile = resolve(dirname(reportFile), "affected-tests.json");
  mkdirSync(dirname(selectionFile), {recursive: true});
  const request = resolve(dirname(reportFile), "discovery.json");
  writeFileSync(request, JSON.stringify({root, base, output: selectionFile, files}));
  const result = spawnSync(process.execPath, [resolve(import.meta.dirname, "preflight-vitest.mjs"), "list", request],
    {cwd: root, stdio: "inherit", env: {...process.env, AI_BOT_VITEST_E2E: "all"}});
  if (result.status !== 0) throw new Error("Dependency test discovery failed; the full matrix has not started.");
  return JSON.parse(readFileSync(selectionFile, "utf8")).map(file => typeof file === "string" ? file : file.file)
    .map(file => relative(root, resolve(root, file)).replaceAll("\\", "/"));
}

function main() {
  const { values } = parseArgs({ options: { base: { type: "string" }, all: { type: "boolean" }, report: { type: "string" }, "windows-matrix": {type: "string"} } });
  const root = resolve(import.meta.dirname, "../..");
  const git = args => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr || result.error?.message || "git failed");
    return result.stdout;
  };
  const candidate = git(["rev-parse", "HEAD"]).trim();
  const dirty = git(["status", "--porcelain"]).trim() !== "";
  let base = values.base || process.env.AI_BOT_PREFLIGHT_BASE;
  if (base && /^0+$/.test(base)) base = undefined;
  if (!base && !process.env.CI) {
    try { base = git(["describe", "--tags", "--match", "v*", "--abbrev=0", "HEAD"]).trim(); } catch { base = undefined; }
  }
  const changes = preflightChanges(git, base, values.all || process.env.AI_BOT_PREFLIGHT_ALL === "true");
  if (changes.fallback) console.warn(`Preflight could not resolve the base; running all critical contracts: ${changes.fallback}`);
  const run = (command, args) => {
    if (command === "pnpm" && !process.env.npm_execpath) throw new Error("Run this entry through pnpm release:preflight.");
    let parameters = command === "pnpm" ? [process.env.npm_execpath, ...args] : args;
    if (command === "pnpm" && args[0] === "exec" && args[1] === "vitest") {
      const request = resolve(dirname(reportFile), "vitest-input.json");
      writeFileSync(request, JSON.stringify({root, args: args.slice(3)}));
      parameters = [resolve(import.meta.dirname, "preflight-vitest.mjs"), "run", request];
    }
    const result = spawnSync(process.execPath, parameters, {
      cwd: root, stdio: "inherit", env: { ...process.env, AI_BOT_VITEST_E2E: "all" },
    });
    if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status}): ${result.error?.message ?? "see output"}`);
  };
  const reportFile = resolve(root, values.report || ".aibot-scratch/verify-evidence/release-preflight/report.json");
  const discover = changedBase => discoverRelatedTests({root, base: changedBase, reportFile});
  const matrixText = values["windows-matrix"] || process.env.AI_BOT_PREFLIGHT_MATRIX;
  const matrix = matrixText ? JSON.parse(matrixText) : undefined;
  if (values["windows-matrix"] && !fullWindowsMatrix(matrix)) throw new Error("A complete eight-shard Windows matrix is required.");
  runPreflight({ ...changes, candidate, dirty, root, run, discover, reportFile, matrix });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
