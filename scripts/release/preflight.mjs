import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export const SOURCE_GUARDS = [
  "src/locales/", "scripts/testing/file-size-ratchet.test.ts", "scripts/testing/index-route-ratchet.test.ts",
  "scripts/testing/store-read-ratchet.test.ts", "scripts/testing/tighten-ratchets.test.ts",
  "scripts/testing/comment-history.test.ts", "scripts/testing/lazy-server-modules.test.ts",
  "scripts/testing/duration-sequencer.test.ts", "scripts/testing/host-e2e.test.ts", "scripts/testing/ci-retry-list.test.ts",
  "src/components/settings/settings-places.test.ts", "src/lib/copy-text.guard.test.ts", "src/components/Select.guard.test.ts", "src/components/touch-actions.test.ts",
  "server/turn-prompt-budget.test.ts",
];
export const CI_CONTRACTS = [
  "scripts/ci-scope.test.ts", "scripts/ci-workflow.test.ts", "scripts/release-ci.test.ts",
  "scripts/release/windows-regression.test.ts", "scripts/testing/verification-docs.test.ts", "scripts/release/preflight.test.ts",
];
export const CONTRACTS = {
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
    source: /^(?:server\/(?:context-budget|mcp-directory|imported-skills|skills|system-prompt|chief-of-staff|peer-roster|data\/tools|index\.|native-office|drivers\/)|shared\/(?:tools|native-office))/,
    files: ["server/context-budget.e2e.test.ts", "server/imported-skills.test.ts", "server/skills.test.ts",
      "server/drivers/agents-call-cards.test.ts", "server/drivers/agents-proxy.test.ts",
      "server/drivers/agents-catalog-wire.test.ts", "server/drivers/agents-bridge-wire.test.ts", "server/drivers/agents-claude-defer.test.ts",
      "server/routine-cron.e2e.test.ts", "server/room-roots.e2e.test.ts",
      "server/mcp-directory.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/drivers/pi-agent.test.ts",
      "server/drivers/openai-chat-tools.test.ts", "server/data-discovery.e2e.test.ts"],
  },
};

export function selectedContracts(files) {
  if (files === null) return Object.keys(CONTRACTS);
  return Object.entries(CONTRACTS).filter(([, group]) => files.some(file => group.source.test(file) || group.files.includes(file))).map(([name]) => name);
}

export function preflightChanges(git, base, all) {
  if (!base) return { base: undefined, files: null };
  try {
    const resolved = git(["rev-parse", "--verify", `${base}^{commit}`]).trim();
    const files = all ? null : [...new Set([...git(["diff", "--name-only", "--no-renames", "-z", resolved, "--"]).split("\0"),
      ...git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0")].filter(Boolean))];
    return { base: resolved, files };
  } catch (error) { return { base: undefined, files: null, fallback: error.message }; }
}

export function preflightSteps(files, base, platform = process.platform) {
  const groups = selectedContracts(files);
  return [
    { name: "ci-contracts", command: "pnpm", args: ["exec", "vitest", "run", ...CI_CONTRACTS] },
    { name: "locales", command: "pnpm", args: ["i18n:check"] },
    { name: "model-manifest", command: "node", args: ["scripts/check-model-manifest.mjs", ...(base ? ["--against", base] : [])] },
    { name: "contrast", command: "pnpm", args: ["check:contrast"] },
    { name: "lint", command: "pnpm", args: ["lint"] },
    { name: "announcements", command: "node", args: ["scripts/check-announcements.mjs", ...(base ? ["--against", base] : [])] },
    { name: "source-guards", command: "pnpm", args: ["exec", "vitest", "run", ...SOURCE_GUARDS] },
    ...(groups.includes("files") && platform === "win32" ? [{ name: "file-guard", command: "pnpm", args: ["build:file-guard"] }] : []),
    ...(groups.length ? [{ name: "affected-contracts", command: "pnpm", args: ["exec", "vitest", "run", ...new Set(groups.flatMap(name => CONTRACTS[name].files))] }] : []),
    { name: "release-tools", command: "node", args: ["--test", "scripts/release/release-progress.node-test.mjs", "scripts/release/actions-artifact.node-test.mjs", "scripts/release/close-release.node-test.mjs"] },
  ].map(step => step.command === "pnpm" && step.args[0] === "exec" && process.env.GITHUB_ACTIONS === "true"
    ? { ...step, args: [...step.args, "--reporter=default", "--reporter=github-actions"] } : step);
}

export function runPreflight({ files, base, fallback, candidate, dirty, root, reportFile, run, platform = process.platform }) {
  const report = { candidate, base: base ?? null, fallback, dirty, platform, node: process.version, arch: process.arch, groups: selectedContracts(files),
    changedFiles: files, startedAt: new Date().toISOString(), status: "running", steps: [] };
  mkdirSync(dirname(reportFile), { recursive: true });
  const save = () => writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
  try {
    for (const step of preflightSteps(files, base, platform)) {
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

function main() {
  const { values } = parseArgs({ options: { base: { type: "string" }, all: { type: "boolean" }, report: { type: "string" } } });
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
    const result = spawnSync(process.execPath, command === "pnpm" ? [process.env.npm_execpath, ...args] : args, {
      cwd: root, stdio: "inherit", env: { ...process.env, AI_BOT_VITEST_E2E: "all" },
    });
    if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${result.status}): ${result.error?.message ?? "see output"}`);
  };
  runPreflight({ ...changes, candidate, dirty, root, run, reportFile: resolve(root, values.report || ".aibot-scratch/verify-evidence/release-preflight/report.json") });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
