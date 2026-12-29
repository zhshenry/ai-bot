import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { splitContracts } from "./contract-shards.mjs";
import { CONTRACTS, fullWindowsMatrix, phaseSteps, preflightChanges, preflightSteps, requiredConsumers, runPreflight, selectedContracts, SOURCE_GUARDS } from "./preflight.mjs";

const roots: string[] = [];
it("checks intelligent UI across the agent environment, packaged runtime and legacy charts", () => {
  for (const file of ["shared/intelligent-ui.ts", "server/intelligent-ui/binding.ts", "server/drivers/agents-mcp-env.ts", "src/components/widget/WidgetMessage.tsx", "src/intelligent-ui/visuals.tsx"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/agents-bridge.e2e.test.ts", "server/drivers/agents-mcp-env.test.ts", "server/bot-box/env.test.ts", "scripts/testing/packaged-intelligent-ui.test.ts", "src/intelligent-ui/legacy-chart.test.ts"]));
  }
});
it("checks automatic check-in recovery across the scheduler, vault and application UI", () => {
  for (const file of ["server/checkin-recovery.ts", "server/routines.ts", "server/vault-store.ts", "src/components/CheckinRecovery.tsx"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/routine-app-actions.e2e.test.ts", "server/desktop-apps/peer-checkin.test.ts", "src/components/CheckinRecovery.dom.test.ts"]));
  }
});
it("checks native product packages, runtime jobs and the merged catalog together", () => {
  for (const file of ["server/coding-jobs.ts", "server/drivers/acp/product-cli.ts", "shared/native-products.ts"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/connector-packages/packages.e2e.test.ts", "server/connector-packages/store.test.ts", "server/coding-jobs.e2e.test.ts", "server/native-conversations.e2e.test.ts", "server/desktop-apps/connector.test.ts", "src/components/PluginsPanel.native.test.ts"]));
  }
});
it("checks the browser control hand-off across both transports and the login watcher", () => {
  for (const file of ["server/browser/hold.ts", "server/browser/viewers/core.ts", "src/lib/browser-stream-v1.ts", "src/components/browser/ChromeRow.tsx"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["src/lib/browser-control.test.ts", "src/components/BrowserPanel.test.ts", "server/browser-live.test.ts", "server/browser/viewers/core.test.ts", "server/host/login-watch.test.ts"]));
  }
});

it("checks Windows browser defaults, upgrades and page delivery across the host boundary", () => {
  for (const file of ["server/config.ts", "server/browser/config.ts", "server/browser/chrome/resolve.ts", "server/browser/chrome/launcher.ts", "server/browser/backends.ts"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/config.test.ts", "server/browser/chrome/resolve.test.ts", "server/browser/chrome/launcher.test.ts", "server/browser/chrome/shell-profile.test.ts", "server/host/browser.test.ts", "server/saved-login.e2e.test.ts"]));
  }
  for (const file of ["server/screen-frame-gate.ts", "shared/runtime-events.ts", "server/drivers/browser-reading.ts"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/drivers/browser-reading.test.ts", "server/screen-frame-gate.test.ts", "server/screen-frame-source.test.ts"]));
  }
});

it("checks per-use contact permission from the dialog through the driver", () => {
  for (const file of ["shared/vault-contact.ts", "server/drivers/pi-agent.ts", "src/components/VaultContactDialog.tsx", "server/vault/contact-use.ts"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/routes/vault.test.ts", "server/vault/contact-use.e2e.test.ts", "src/components/VaultSettings.test.ts"]));
  }
});

it("checks vault settings, login storage and browser filling together", () => {
  for (const file of ["src/components/LoginForm.tsx", "src/components/VaultSettings.tsx", "shared/logins.ts", "server/vault-store.ts", "server/routes/logins.ts", "server/login-fill.ts"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["server/routes/logins.test.ts", "server/vault-store.test.ts", "server/login-fill.test.ts", "server/saved-login.e2e.test.ts", "src/components/VaultSettings.test.ts"]));
  }
});

afterEach(() => { vi.unstubAllEnvs(); });
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

it.each(["server/routine-failure-report.ts", "server/routine-waits.ts", "server/host/chief-notices.ts", "server/automation-reports.ts"])(
  "checks incident readership and repeated failure delivery before the broad contracts for %s", file => {
    const critical = ["server/automation-reports.e2e.test.ts", "server/main-thread.e2e.test.ts"];
    const steps = preflightSteps([file], undefined, "win32", [file], critical);
    const first = steps.findIndex(step => step.name === "routine-contracts");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(steps.findIndex(step => step.name === "affected-contracts"));
    for (const test of critical) {
      expect(steps[first].args).toContain(test);
      expect(steps.flatMap(step => step.args).filter(arg => arg === test)).toHaveLength(1);
    }
  },
);

it.each(["false", "true"])("partitions the full affected set once, preserving migration, flags and every required file guard (GITHUB_ACTIONS=%s)", actions => {
  vi.stubEnv("GITHUB_ACTIONS", actions);
  const checks = phaseSteps(preflightSteps(null, undefined, "win32"), "contracts", "node --test one.mjs");
  const partitions = [1, 2, 3].map(i => splitContracts(checks, process.cwd(), i));
  const affected = (steps: typeof checks): string[] => steps.filter(step => step.name === "affected-contracts").flatMap(step => step.args.slice(3));
  const files = (steps: typeof checks) => affected(steps).filter(arg => !arg.startsWith("--"));
  const flags = actions === "true" ? ["--reporter=default", "--reporter=github-actions"] : [];
  expect(partitions.flatMap(files).sort()).toEqual(files(checks).sort());
  for (const part of partitions) {
    expect(files(part).length).toBeGreaterThan(0);
    expect(affected(part).filter(arg => arg.startsWith("--"))).toEqual(flags);
    expect(part.some(step => step.name === "file-guard")).toBe(true);
  }
  expect(partitions.flat().filter(step => step.name === "migration")).toHaveLength(1);
  expect(splitContracts([{name: "affected-contracts", command: "pnpm", args: ["exec", "vitest", "run", "only.test.ts", "--reporter=default"]}], process.cwd(), 2)).toEqual([]);
  expect(() => splitContracts(checks, process.cwd(), 4)).toThrow(/shard/);
});

it("uses all critical contracts when a base cannot be read, including deleted and untracked paths otherwise", () => {
  const missing = preflightChanges(() => { throw new Error("missing commit"); }, "missing", false);
  expect(missing).toEqual({ files: null, changedFiles: null, base: undefined, fallback: "missing commit" });
  const git = (args: string[]) => args[0] === "rev-parse" ? "a".repeat(40) : args[0] === "diff"
    ? "server/local-computer.ts\0src/components/PendingApproval.tsx\0" : "server/context-budget.e2e.test.ts\0";
  expect(preflightChanges(git, "base", false).files).toEqual(["server/local-computer.ts", "src/components/PendingApproval.tsx", "server/context-budget.e2e.test.ts"]);
  expect(preflightChanges(git, "base", true).files).toBeNull();
  expect(preflightChanges(git, "base", true).changedFiles).toEqual(preflightChanges(git, "base", false).files);
});

it.each([
  ["server/browser/dispatch.ts", ["server/browser/tools.test.ts", "server/drivers/browser-reading.test.ts"]],
  ["server/browser/cdp/page.ts", ["server/browser-page-health.test.ts", "server/drivers/browser-reading.test.ts"]],
  ["server/browser/chrome/shared-profile.ts", ["server/browser/account-check.test.ts", "server/browser/chrome/processes.test.ts", "server/browser-sites.test.ts", "server/host/browser.test.ts", "server/browser/account-check.e2e.test.ts"]],
  ["src/components/browser/BrowserSession.tsx", ["server/browser/temporary-chrome.e2e.test.ts", "server/browser/account-check.e2e.test.ts", "src/components/browser/BrowserSession.dom.test.ts"]],
  ["src/components/BrowserActivityCard.tsx", ["src/components/BrowserActivityCard.dom.test.ts", "src/lib/activity-runs.test.ts"]],
  ["server/browser/form-recovery.ts", ["server/browser/engines.test.ts", "scripts/testing/browser-input.e2e.test.ts", "server/host/handoff-requests.test.ts", "server/host/sign-in-settle.test.ts"]],
  ["server/browser/form-workflow.ts", ["server/browser/form-workflow.test.ts", "server/browser/engines.test.ts", "server/drivers/chat-mcp-tools.test.ts"]],
  ["server/browser/batch.ts", ["server/browser/engines.test.ts", "server/host/browser.test.ts", "server/browser/form-workflow.test.ts", "server/drivers/pi-visible-reply.test.ts", "scripts/testing/browser-input.e2e.test.ts"]],
  ["server/browser/chrome/session-cookies.ts", ["server/browser/service.test.ts", "server/browser/checklist.e2e.test.ts"]],
  ["server/drivers/browser-progress.ts", ["server/drivers/pi-visible-reply.test.ts"]],
  ["server/browser/chrome/profile.ts", ["server/user-errors.test.ts", "server/browser/account-check.test.ts"]],
  ["server/testing/pi-turn-trace.mjs", ["server/delta-context.e2e.test.ts", "server/long-running-chief.e2e.test.ts", "server/voice-notes.e2e.test.ts"]],
  ["server/drivers/pi-reply-delivery.ts", ["server/acp-shutdown.e2e.test.ts", "server/cancelled-turn.e2e.test.ts", "server/delta-context.e2e.test.ts", "server/group-goal-run.e2e.test.ts", "server/long-running-chief.e2e.test.ts", "server/openai-tools.e2e.test.ts", "server/person-stop.e2e.test.ts", "server/room-holds.e2e.test.ts", "server/voice-notes.e2e.test.ts", "server/voice-notes-chat.e2e.test.ts", "server/drivers/pi-agent.test.ts", "server/drivers/pi-reply-delivery.test.ts", "server/pi-empty-reply.e2e.test.ts"]],
  ["src/lib/approval-reviews.ts", ["src/components/ChatView.screen.test.ts", "src/components/GroupView.room-control.test.ts", "src/lib/search-hit.test.ts"]],
  ["src/components/SidebarWorkingStep.tsx", ["src/components/Sidebar.i18n.test.ts", "src/components/SidebarBotListItem.test.ts", "src/components/SidebarBotListItem.expansion.test.ts", "src/components/SidebarWorkingStep.test.ts", "src/components/Sidebar.simple-mode.test.ts"]],
  ["src/components/SidebarConnectApps.tsx", ["src/components/SidebarConnectApps.updates.dom.test.ts", "src/components/PluginsPanel.updates-intent.dom.test.ts"]],
  ["src/components/SidebarConnectorUpdatePopover.tsx", ["src/components/SidebarConnectApps.updates.dom.test.ts", "src/components/BatchUpgrade.dom.test.ts"]],
  ["src/lib/use-network-environment.ts", ["src/components/SidebarConnectApps.updates.dom.test.ts", "src/lib/connector-updates.test.ts"]],
  ["native/browser-launcher/Program.cs", ["scripts/prepare-browser.test.mjs", "scripts/after-pack.test.mjs", "server/browser-engine.test.ts", "server/browser-processes.test.ts"]],
  ["scripts/testing/BrowserTerminals.cs", ["scripts/testing/browser-input.e2e.test.ts", "scripts/testing/browser-startup.test.ts"]],
  ["scripts/testing/browser-startup.ts", ["scripts/testing/browser-input.e2e.test.ts", "server/browser-engine.test.ts", "scripts/prepare-browser.test.mjs"]],
  ["server/steer-queue.ts", ["server/steer-queue.test.ts", "server/drivers/pi-agent.test.ts", "src/components/ComposerQueuedMessages.test.ts"]],
  ["src/components/ChatView.tsx", ["server/steer-queue.test.ts", "src/components/ComposerQueuedMessages.test.ts"]],
  ["server/drivers/chat-mcp-options.ts", ["server/drivers/chat-mcp-tools.test.ts", "server/mcp-remote-proxy.test.ts"]],
  ["server/setup-mode.ts", ["server/setup-request.test.ts", "server/routes/setup-request.test.ts", "server/steer-queue.test.ts", "src/components/Composer.simple.test.ts"]],
  ["src/components/SetupOffer.tsx", ["server/index.test.ts", "server/setup-mode.test.ts", "src/components/SetupOffer.test.ts"]],
  ["electron/desktop-notifications.mjs", ["src/components/ApprovalReminders.dom.test.ts", "src/hooks/use-external-chat-links.test.ts"]],
  ["src/components/SidebarInboxRow.tsx", ["src/components/Sidebar.header.test.ts", "src/components/language-switch.render.test.ts", "server/place-inbox.e2e.test.ts"]],
  ["server/host/place-inbox.ts", ["src/components/inbox/InboxReading.dom.test.ts", "src/state/inbox.test.ts", "server/host/place-inbox.test.ts"]],
  ["src/state/approval-reminders.ts", ["server/place-inbox.e2e.test.ts", "src/components/inbox/InboxEverywhere.dom.test.ts"]],
  ["server/routine-requests.ts", ["server/index.test.ts", "server/bot-capabilities.e2e.test.ts", "server/limit-reset-requests.test.ts", "server/limit-reset.e2e.test.ts", "server/trigger-instructions.e2e.test.ts"]],
  ["server/index.ts", ["server/runtime-roots.e2e.test.ts", "server/routine-unanswered-wait.e2e.test.ts", "server/phone-shared-vm.e2e.test.ts"]],
  ["src/components/GroupView.tsx", ["src/components/GroupView.render-count.test.ts"]],
  ["server/desktop-apps/workbuddy-bridge.ts", ["server/desktop-apps/workbuddy-control.test.ts", "server/desktop-apps/coding-read-access.test.ts", "src/components/WorkBuddyCard.dom.test.ts", "src/lib/application-sessions.test.ts", "src/components/ApplicationSessions.dom.test.ts"]],
  ["src/components/DesktopConnectionScope.tsx", ["server/workbuddy-local.e2e.test.ts", "server/peer-checkin.e2e.test.ts", "src/components/WorkBuddyCard.dom.test.ts", "src/components/DesktopPeerCard.dom.test.ts"]],
  ["server/desktop-apps/officeace-renderer.ts", ["server/desktop-apps/officeace.test.ts", "server/desktop-apps/peer-bridge.test.ts", "src/components/DesktopAppCard.dom.test.ts"]],
  ["server/desktop-apps/peer-checkin-auth.ts", ["server/desktop-apps/peer-checkin.test.ts"]],
  ["scripts/release/notes.mjs", ["scripts/pre-push-check.test.ts", "src/components/UpdateIndicator.test.ts"]],
  ["server/internal-storage-guard.ts", ["server/memory-internal-read.e2e.test.ts", "server/memory-boundary.test.ts", "server/host-file-recovery.test.ts", "server/routine-state.e2e.test.ts"]],
  ["server/memory-navigation.ts", ["server/memory-navigation.test.ts", "server/memory-internal-read.e2e.test.ts", "server/recall.test.ts", "server/delete-bot-memory.e2e.test.ts"]],
  ["server/memory-capture-queue.ts", ["server/memory-continuity.test.ts", "server/memory-capture-restart.e2e.test.ts", "server/memory-context.e2e.test.ts", "server/context-compaction.e2e.test.ts"]],
  ["server/memory-write-policy.ts", ["server/memory-layer.e2e.test.ts", "server/memory-upkeep.test.ts", "server/memory-boundary.test.ts", "server/routes/bot-memory.test.ts"]],
  ["server/routine-upgrade.ts", ["server/routine-authorization.e2e.test.ts", "server/pi-tool-review.e2e.test.ts", "server/routine-upgrade.e2e.test.ts"]],
  ["server/drivers/agents-call-triggers.ts", ["server/routine-authorization.e2e.test.ts", "src/components/routines/RoutineAuthorization.dom.test.ts"]],
  ["server/routine-progress.ts", ["server/routine-progress.test.ts", "server/routine-authorization.e2e.test.ts", "server/profile-requests.test.ts", "server/routine-state.e2e.test.ts"]],
  ["server/local-upgrades.ts", ["server/routine-upgrade.e2e.test.ts", "src/components/routines/RoutineUpgradeNotice.dom.test.ts", "server/memory-upgrade.test.ts", "server/routes/bot-memory.test.ts", "src/components/bot-panel/MemoryPage.dom.test.ts"]],
  ["src/components/SidebarProfileMenu.tsx", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/SidebarProfileMenu.test.ts"]],
  ["electron/desktop-prefs.mjs", ["src/components/SidebarProfileMenu.test.ts", "src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/announcements/AnnouncementsPage.test.ts", "src/components/inbox/InboxPanel.dom.test.ts"]],
  ["src/components/announcements/UpgradeHighlights.tsx", ["src/components/VaultSettings.test.ts", "src/components/RoutineCalendarPage.simple.test.ts"]],
  ["src/assets/whats-new/connector-update.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["src/assets/whats-new/intelligent-ui.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/settings/pages/BetaPage.dom.test.ts"]],
  ["src/assets/whats-new/background-task.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/ApplicationSessions.dom.test.ts", "src/components/bot-panel/panel-link.test.ts"]],
  ["src/assets/whats-new/management.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["src/assets/whats-new/github.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/McpServersPanel.hosted.test.ts"]],
  ["src/assets/whats-new/codex-status.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["electron/desktop-prefs.d.mts", ["src/components/bot-panel/MemoryPage.dom.test.ts", "src/components/SidebarPopoverMenu.anchored.test.ts"]],
  ["src/assets/whats-new/calendar.webp", ["src/components/announcements/UpgradeHighlights.dom.test.ts"]],
  ["src/components/AppNotices.tsx", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/lib/corner-popup.test.ts", "src/components/UpdateBanner.updated.test.ts"]],
  ["src/components/automations/RoutineUpgradeList.tsx", ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/routines/RoutineUpgradeNotice.dom.test.ts", "src/components/RoutineCalendarPage.simple.test.ts", "src/components/routines/RoutineStatePanel.dom.test.ts", "src/components/routines/RoutineAuthorization.dom.test.ts"]],
  ["src/components/RoutineCalendarPage.tsx", ["src/components/RoutineCalendarPage.simple.test.ts", "src/components/routines/cron-editor.test.ts", "scripts/testing/cron-routines-ui.e2e.test.ts", "src/components/bot-panel/OverviewRoutines.dom.test.ts"]],
  ["src/lib/drafts.ts", ["src/components/RoutineCalendarPage.simple.test.ts", "src/components/Composer.simple.test.ts", "server/routes/bot-messages-apps.test.ts", "server/routine-change.e2e.test.ts"]],
  ["src/components/routines/RoutineAuthorization.tsx", ["server/routine-authorization.e2e.test.ts", "server/pi-tool-review.e2e.test.ts", "src/components/routines/RoutineAuthorization.dom.test.ts"]],
  ["src/components/RoutineChangeCard.tsx", ["server/routine-batch.e2e.test.ts", "server/routine-app-actions.test.ts", "src/components/TriggerCard.test.ts"]],
  ["server/codex-capabilities.ts", ["server/codex-conversations.e2e.test.ts", "server/routes/local-ai-sessions.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["src/components/CodexCapabilities.tsx", ["server/codex-conversations.test.ts", "server/coding-jobs.test.ts", "server/routes/local-ai-sessions.test.ts", "src/components/CodexConnectionDetail.dom.test.ts"]],
  ["server/coding-jobs.ts", ["server/routes/local-ai-sessions.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["server/connector-capabilities.ts", ["server/connector-capabilities.office.test.ts", "server/native-office/weclaw-permissions.e2e.test.ts", "server/host/application-task.test.ts", "src/lib/application-sessions.test.ts", "src/components/ApplicationSessions.dom.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"]],
  ["shared/hosted-mcp.ts", ["server/auto-approve.test.ts", "server/connector-packages/hosted.test.ts", "server/connector-capabilities.office.test.ts", "server/mcp-remote-proxy.test.ts", "server/bot-box/broker-mcp.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/drivers/claude.test.ts", "server/drivers/openai-chat.test.ts", "src/components/ToolApprovalCard.dom.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"]],
  ["server/email/host.ts", ["server/email/host.test.ts", "server/im-channels/connector-switch.test.ts", "server/im-channel-status.e2e.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"]],
  ["server/coding-action-profile.ts", ["server/drivers/pi-agent.test.ts", "server/connector-capabilities.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"]],
  ["server/native-history-profile.ts", ["server/native-cli-apps.test.ts", "server/routes/local-ai-sessions.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts"]],
  ["server/connector-packages/store.ts", ["server/routine-app-actions.test.ts", "server/connector-packages/store.test.ts"]],
  ["src/components/ImChannelCard.tsx", ["src/components/PluginsPanel.native.test.ts", "server/routes/im-channels.test.ts", "server/im-channels/turns.test.ts"]],
  ["server/env-path.ts", ["server/env-path.test.ts", "server/harness-mcp-proxy.test.ts", "server/peer-checkin.e2e.test.ts"]],
  ["server/mcp-health.ts", ["server/mcp-health.test.ts", "server/host/mcp-servers-host.test.ts", "server/peer-checkin.e2e.test.ts"]],
  ["server/drivers/remote-tool-review.ts", ["server/pi-tool-review.e2e.test.ts", "server/drivers/pi-tool-policy.test.ts", "server/mcp-remote-proxy.test.ts", "shared/outbound.test.ts"]],
  ["src/lib/approval-reviews.ts", ["src/lib/approval-reviews.test.ts", "src/components/ToolApprovalCard.dom.test.ts", "server/pi-tool-review.e2e.test.ts"]],
  ["server/drivers/pi-tool-authorization.ts", ["server/drivers/pi-agent.test.ts", "server/pi-tool-review.e2e.test.ts", "server/request-card.test.ts", "src/lib/approval-reviews.test.ts", "src/components/ToolApprovalCard.dom.test.ts"]],
  ["shared/application-task.ts", ["server/codex-conversations.test.ts", "server/coding-jobs.test.ts", "server/coding-jobs.e2e.test.ts", "src/components/ApplicationSessions.dom.test.ts"]],
  ["server/github/repository-queries.ts", ["server/github/repository-queries.e2e.test.ts", "server/drivers/github-read-plan.test.ts", "src/lib/approval-reviews.test.ts"]],
  ["server/drivers/github-read-plan.ts", ["server/drivers/pi-agent.test.ts", "server/github/repository-queries.e2e.test.ts", "src/components/ToolApprovalCard.dom.test.ts"]],
  ["src/onosan-appearance.css", ["electron/skin-overlay.test.mjs", "src/lib/skins.test.ts"]],
  ["electron/skin-overlay.cjs", ["electron/skin-overlay.test.mjs", "src/lib/skins.test.ts"]],
  ["shared/approval-mode.ts", ["server/new-bot-defaults.e2e.test.ts", "server/peer-checkin.e2e.test.ts", "server/native-office/welink-mail.e2e.test.ts",
    "server/native-office/weclaw-permissions.e2e.test.ts", "server/routine-unattended-approval.e2e.test.ts", "server/drivers/chat-tool-approval.test.ts", "server/host-files.e2e.test.ts"]],
  ["server/store.ts", ["server/full-access-default.e2e.test.ts", "server/team-backup.test.ts"]],
  ["server/default-model-selection.ts", ["server/token-usage.test.ts", "server/drivers/chat-mcp-tools.test.ts"]],
  ["server/native-session-title.ts", ["server/native-history-mapping.test.ts", "server/dsh-conversations.test.ts", "server/connector-packages/native-isolation.test.ts"]],
  ["src/components/LocalConnectionDetail.tsx", ["src/components/PluginsPanel.native.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts"]],
  ["src/components/LocalAiConnectedSessions.tsx", ["server/routes/local-ai-sessions.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts"]],
  ["server/routes/local-ai-sessions.ts", ["src/components/PluginsPanel.native.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts"]],
  ["src/components/ServiceConnectionDetail.tsx", ["src/components/EmailCard.dom.test.ts", "src/components/EnterpriseConnectorPackage.dom.test.ts", "src/components/McpServersPanel.hosted.test.ts"]],
  ["server/connector-packages/store.ts", ["server/connector-packages/script-isolation.test.ts", "server/connector-packages/hosted-isolation.test.ts"]],
  ["server/host/message-pages.ts", ["server/message-search.e2e.test.ts", "server/team-backup.test.ts"]],
  ["src/lib/bot-button.ts", ["src/components/bot-buttons.test.ts"]],
  ["shared/welink-send.ts", ["server/native-office/welink-send.test.ts", "server/native-office/welink-send.e2e.test.ts", "src/components/WeLinkCommunication.dom.test.ts"]],
  ["server/im-channels/feishu-send.ts", ["server/feishu-send.e2e.test.ts", "server/im-channels/feishu.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["server/native-office/tmeet-connection.ts", ["server/native-office/tmeet.test.ts", "server/native-office/tmeet.e2e.test.ts", "src/components/NativeOfficeCard.dom.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["electron/github-mcp-network.mjs", ["server/connector-packages/download.test.ts", "server/github/mcp-network.test.ts"]],
  ["src/components/DesktopConnections.tsx", ["src/components/ConnectorPackage.dom.test.ts", "src/components/EnterpriseConnectorPackage.dom.test.ts"]],
  ["server/native-office/tmeet-download.ts", ["server/connector-packages/download.test.ts", "server/native-office/tmeet-download.test.ts", "server/native-office/tmeet.e2e.test.ts"]],
  ["server/connector-adapter.worker.ts", ["server/connector-packages/adapter.test.ts", "server/connector-packages/packages.e2e.test.ts"]],
  ["electron/network-environment.mjs", ["server/connector-packages/openx.test.ts", "server/connector-packages/enterprise.test.ts"]],
  ["server/connector-packages/catalog-refresh.ts", ["server/connector-packages/openx.test.ts", "server/connector-packages/managed-apps.test.ts"]],
  ["scripts/release/connector-distribution.ts", ["server/connector-packages/unified-catalog.test.ts", "server/connector-packages/store.test.ts"]],
  ["server/browser/config.ts", ["src/components/settings/pages/BetaPage.dom.test.ts", "server/connector-packages/web-access.e2e.test.ts"]],
  ["server/connector-packages/openx.ts", ["server/connector-packages/openx.test.ts", "server/connector-packages/enterprise.test.ts"]],
  ["server/connector-packages/source.ts", ["server/connector-packages/openx.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["server/routes/mcp-servers.ts", ["server/connector-packages/enterprise.test.ts", "src/components/PluginsPanel.native.test.ts"]],
  ["scripts/release/connector-enterprise.ts", ["server/connector-packages/enterprise.test.ts", "src/components/EnterpriseConnectorPackage.dom.test.ts"]],
    ["scripts/release/connector-publish.ts", ["server/connector-packages/publisher.test.ts"]],
  ["shared/connector-packages.ts", ["server/connector-packages/packages.e2e.test.ts", "server/im-channels/connector-switch.test.ts", "server/desktop-apps/connector.test.ts", "src/components/ConnectorPackage.dom.test.ts"]],
  ["shared/welink-mail.ts", ["server/native-office/welink-mail-data.test.ts", "server/native-office/welink-mail.e2e.test.ts", "server/email/host.test.ts"]],
  ["server/drivers/welink-scan.ts", ["server/native-office/welink-messages.e2e.test.ts", "server/drivers/welink-read-budget.test.ts", "server/routine-state.test.ts"]],
  ["server/native-office/welink-query-policy.ts", ["server/drivers/welink-scan.test.ts", "server/native-office/welink-messages.e2e.test.ts"]],
  ["server/native-office/welink-bodies.ts", ["server/native-office/welink-messages.e2e.test.ts", "src/components/WeLinkCommunication.dom.test.ts"]],
  ["src/components/WeLinkBody.tsx", ["server/native-office/welink-mail-host.test.ts", "src/lib/communication-card-data.test.ts"]],
  ["server/desktop-apps/codeai-coding.ts", ["server/codeai.e2e.test.ts", "src/lib/application-sessions.test.ts", "src/components/ApplicationSessions.dom.test.ts"]],
  ["server/desktop-apps/codeai-window.ts", ["server/desktop-apps/codeai-window.test.ts", "server/desktop-apps/codeai.test.ts", "src/components/CodeAICard.dom.test.ts"]],
  ["shared/application-task.ts", ["server/codex-conversations.e2e.test.ts", "src/components/ApplicationSessions.dom.test.ts"]],
  ["server/drivers/pi-visible-reply.ts", ["server/drivers/pi-agent.test.ts", "server/pi-empty-reply.e2e.test.ts"]],
  ["server/routes/bot-library.ts", ["server/routes/bot-library.test.ts", "src/components/bot-panel/LibraryTab.dom.test.ts"]],
  ["src/components/bot-panel/use-library-file-actions.tsx", ["server/routes/bot-library.test.ts", "src/components/bot-panel/LibraryTab.dom.test.ts"]],
  ["src/components/RoutineRecordAction.ts", ["src/components/ChatView.automation.test.ts", "src/components/QuestionCard.navigation.dom.test.ts", "src/components/ToolApprovalCard.dom.test.ts"]],
  ["src/components/RoutineTimeline.tsx", ["src/components/ChatView.automation.test.ts", "src/components/RoutineRunCard.test.ts", "src/components/inbox/InboxThreadReading.dom.test.ts"]],
  ["shared/routine-run.ts", ["src/components/Sidebar.simple-mode.test.ts", "src/components/ChatView.automation.test.ts", "src/components/inbox/InboxThreadReading.dom.test.ts"]],
  ["server/drivers/chat-images.ts", ["server/drivers/chat-images.test.ts", "server/drivers/openai-compat.test.ts", "server/drivers/ollama.test.ts", "server/drivers/pi-agent.test.ts"]],
  ["server/native-office/connections.ts", ["server/native-office/connections.test.ts", "server/native-office/weclaw-permissions.e2e.test.ts"]],
] as const)("keeps cross-feature checks for %s even without deferred consumers", (file, checks) => {
  const steps = preflightSteps([file], undefined, "win32");
  const selected = steps.find(step => step.name === "affected-contracts")!.args;
  expect(selected).toEqual(expect.arrayContaining([...checks]));
  if (selected.includes("server/host-files.e2e.test.ts")) expect(steps.some(step => step.name === "file-guard")).toBe(true);
  const repeated = preflightSteps([file], undefined, "win32", [file], [checks[0]]).flatMap(step => step.args);
  expect(repeated.filter(item => item === checks[0])).toHaveLength(1);
});

it.each(["server/routes/threads.ts", "src/components/PeerWorkRequests.tsx", "shared/peer-work.ts"])("checks both ends of work sent between bots for %s", file => {
  const selected = preflightSteps([file]).find(step => step.name === "affected-contracts")!.args;
  expect(selected).toEqual(expect.arrayContaining(["server/bot-exchange.e2e.test.ts", "server/place-inbox.e2e.test.ts", "src/components/inbox/InboxEverywhere.dom.test.ts"]));
});

it("selects consumers when a permission component changes, not only when its tests change", () => {
  expect(selectedContracts(["src/components/ApprovalModeSelector.tsx"])).toEqual(["permissions"]);
  const files = preflightSteps(["src/components/PendingApproval.tsx"]).find(step => step.name === "affected-contracts")!.args;
  expect(files).toEqual(expect.arrayContaining(CONTRACTS.permissions.files));
  expect(files).toContain("src/components/bot-settings/PermissionsSection.test.ts");
});

it.each(["src/components/feedback/FeedbackDialog.tsx", "shared/feedback-images.mjs", "electron/feedback-files.mjs", "scripts/feedback-receiver/images.mjs"])("keeps image feedback checks selected for %s", file => {
  expect(selectedContracts([file])).toEqual(["feedback"]);
  const steps = preflightSteps([file]);
  expect(steps.find(step => step.name === "affected-contracts")!.args).toContain("src/components/feedback/FeedbackDialog.dom.test.ts");
  expect(steps.find(step => step.name === "feedback-contracts")!.args).toEqual(expect.arrayContaining([
    "electron/feedback-images.node-test.mjs", "scripts/feedback-receiver/images.node-test.mjs",
  ]));
});

it("runs changed feedback node tests once when the mandatory feedback contract already covers them", () => {
  const files = ["electron/feedback-images.node-test.mjs", "scripts/feedback-receiver/images.node-test.mjs"];
  const commands = preflightSteps(files).flatMap(step => step.args);
  for (const file of files) expect(commands.filter(arg => arg === file)).toHaveLength(1);
});

it.each(["shared/welink-cli.mjs", "shared/welink-cli-install.mjs"])("keeps feedback and office consumers selected for %s", file => {
  expect(selectedContracts([file])).toEqual(["feedback", "budget"]);
  const steps = preflightSteps([file]);
  expect(steps.find(step => step.name === "feedback-contracts")).toBeDefined();
  expect(steps.find(step => step.name === "affected-contracts")!.args).toContain("server/native-office/connections.test.ts");
});

it("covers CodeHub navigation and approved-folder discovery across module boundaries", () => {
  expect(preflightSteps(["server/codehub/discovery.ts"]).flatMap(step => step.args)).toEqual(expect.arrayContaining([
    "server/codehub/connection.e2e.test.ts", "src/components/CodeHub.dom.test.ts", "src/components/PluginsPanel.native.test.ts"
  ]));
  expect(preflightSteps(["server/folder-access.ts"]).flatMap(step => step.args)).toContain("server/codehub/component.test.ts");
});

it.each(["shared/welink-cli-install.mjs", "src/components/CompanyCliControls.tsx"])("checks both company apps for %s", file => {
  const commands = preflightSteps([file]).flatMap(step => step.args);
  expect(commands).toEqual(expect.arrayContaining(["server/codehub/component.test.ts", "server/native-office/welink-cli-selection.test.ts",
    "src/components/CodeHub.dom.test.ts", "src/components/NativeOfficeCard.dom.test.ts"]));
});

it.each(["electron/github-mcp-network.mjs", "server/github/mcp-network.ts", "server/bot-box/broker.ts", "src/components/McpServersPanel.tsx", "src/components/McpNetworkStatus.tsx", "server/routes/mcp-servers.ts"])("checks remote MCP network and retry paths for %s", file => {
  const args = preflightSteps([file]).flatMap(step => step.args);
  expect(args).toEqual(expect.arrayContaining(["server/github/mcp-network.test.ts", "server/mcp-remote-proxy.test.ts", "src/components/McpServersPanel.hosted.test.ts", "src/components/McpServersPanel.add.test.ts"]));
});

it.each(["server/git/operation-receipt.ts", "shared/wire-tool.ts", "src/components/GitReceiptCard.tsx"])("checks both ends of Git receipts for %s", file => {
  const commands = preflightSteps([file]).flatMap(step => step.args);
  expect(commands).toEqual(expect.arrayContaining(["server/git/operation-receipt.test.ts", "server/host/message-pages.test.ts", "src/components/GitReceiptCard.dom.test.ts"]));
});

it("retains staged changes even when the working file has been reverted", () => {
  const git = (args: string[]) => args[0] === "rev-parse" ? "a".repeat(40) : args.includes("--cached") ? "server/new-route.ts\0" : "";
  expect(preflightChanges(git, "base", false).changedFiles).toEqual(["server/new-route.ts"]);
});

it.each(["server/system-prompt.ts", "server/chief-of-staff.ts", "server/peer-roster.ts", "server/data/tools.ts", "server/drivers/agents-catalog.ts", "server/mcp-directory.ts", "server/drivers/chat-mcp-tools.ts"])("checks tool consumers when prompt producer %s changes", file => {
  expect(selectedContracts([file])).toContain("budget");
  expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args).toEqual(expect.arrayContaining([
    "server/drivers/agents-call-cards.test.ts", "server/drivers/agents-proxy.test.ts",
    "server/drivers/agents-catalog-wire.test.ts", "server/drivers/agents-bridge-wire.test.ts",
    "server/drivers/agents-claude-defer.test.ts", "server/routine-cron.e2e.test.ts", "server/room-roots.e2e.test.ts",
    "server/mcp-directory.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/drivers/pi-agent.test.ts",
    "server/drivers/openai-chat-tools.test.ts", "server/data-discovery.e2e.test.ts",
  ]));
});

it("prepares the Windows helper before file contracts, and includes all budget scenarios", () => {
  const steps = preflightSteps(["server/local-computer.ts", "server/drivers/pi-agent.ts"], undefined, "win32");
  expect(steps.findIndex(step => step.name === "file-guard")).toBeLessThan(steps.findIndex(step => step.name === "affected-contracts"));
  expect(steps.find(step => step.name === "affected-contracts")!.args).toEqual(expect.arrayContaining([...CONTRACTS.files.files, ...CONTRACTS.budget.files]));
  expect(steps.find(step => step.name === "delegated-budget")!.args).toEqual(expect.arrayContaining([
    "server/direct-coordination.e2e.test.ts", "server/comms.test.ts", "--testNamePattern", "step cap|follow-up sent",
  ]));
  expect(preflightSteps(["docs/guide.md"]).some(step => step.name === "affected-contracts")).toBe(false);
  expect(selectedContracts(null)).toEqual(["release", "feedback", "permissions", "files", "budget"]);
});

it("splits the same required checks once and keeps the entire migration suite", () => {
  const migration = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).scripts["test:migration"];
  for (const files of [null, ["scripts/release/notes.mjs"], ["docs/guide.md"]]) {
    const all = preflightSteps(files, "abc", "win32");
    const quick = phaseSteps(all, "quick"), contracts = phaseSteps(all, "contracts");
    expect(quick.at(-1)?.name).toBe("source-guards");
    expect([...quick, ...contracts]).toEqual(all);
    const tests = phaseSteps(all, "contracts", migration).flatMap(step => step.args).filter(arg => arg.endsWith(".mjs"));
    for (const file of migration.split(" ").slice(2)) expect(tests.filter(test => test === file), file).toHaveLength(1);
  }
  expect(() => phaseSteps([], "unknown")).toThrow(/phase/);
  expect(() => phaseSteps(preflightSteps([]), "contracts", "node --test")).toThrow(/migration/);
});

it("skips delegated budget subsets already covered by whole-file checks", () => {
  const files = ["server/direct-coordination.e2e.test.ts", "server/comms.test.ts"];
  const steps = preflightSteps(["server/system-prompt.ts", ...files], undefined, "win32");
  expect(steps.find(step => step.name === "affected-contracts")!.args).toEqual(expect.arrayContaining(files));
  expect(steps.some(step => step.name === "delegated-budget")).toBe(false);
});

it.each([
  ["server/direct-coordination.e2e.test.ts", "server/comms.test.ts"],
  ["server/comms.test.ts", "server/direct-coordination.e2e.test.ts"],
])("keeps an uncovered delegated budget file when %s is fully selected", (covered, remaining) => {
  const steps = preflightSteps(["server/system-prompt.ts", covered], undefined, "win32");
  const subset = steps.find(step => step.name === "delegated-budget")!.args;
  expect(subset).toContain(remaining);
  expect(subset).not.toContain(covered);
  expect(subset).toEqual(expect.arrayContaining(["--testNamePattern", "step cap|follow-up sent"]));
});

it.each(["scripts/testing/store-read-ratchet.test.ts", "server/turn-prompt-budget.test.ts"])("stops on failing guard %s before any contract or helper runs", guard => {
  const root = mkdtempSync(join(tmpdir(), "aibot-preflight-")); roots.push(root);
  for (const step of preflightSteps(null, undefined, "win32")) for (const arg of step.args.filter(arg => /\.test\.|\.node-test\./.test(arg))) {
    const file = join(root, arg); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, "fixture");
  }
  const calls: string[][] = [];
  const reportFile = join(root, "report.json");
  expect(() => runPreflight({ root, reportFile, files: null, candidate: "a".repeat(40), dirty: true, platform: "win32", run(command, args) {
    calls.push([command, ...args]);
    if (args.includes(guard)) throw new Error(`contract failed: ${guard}`);
  } })).toThrow(`contract failed: ${guard}`);
  expect(calls.some(args => args.includes("build:file-guard"))).toBe(false);
  const report = JSON.parse(readFileSync(reportFile, "utf8"));
  expect(report).toMatchObject({ status: "failed", candidate: "a".repeat(40), dirty: true });
  expect(report.steps.at(-1)).toMatchObject({ name: "source-guards", status: "failed", error: `contract failed: ${guard}` });
  const history = JSON.parse(readFileSync(join(root, "history", `${report.candidate}-full-${Date.parse(report.startedAt)}.json`), "utf8"));
  expect(history.steps.at(-1)).toMatchObject({name: "source-guards", status: "failed", durationMs: expect.any(Number)});
  expect(history.error).toContain(guard);
  expect(SOURCE_GUARDS).toContain(guard);
});

it("fails when a listed test disappears rather than silently letting Vitest match nothing", () => {
  const root = mkdtempSync(join(tmpdir(), "aibot-preflight-missing-")); roots.push(root);
  let called = false;
  expect(() => runPreflight({ root, reportFile: join(root, "report.json"), files: [], candidate: "a".repeat(40), dirty: false,
    run() { called = true; } })).toThrow(/Preflight test is missing/);
  expect(called).toBe(false);
});

it("checks enterprise config delivery when the desktop server launch changes", () => {
  for (const file of ["electron/main.mjs", "electron/server-child-launch.mjs"]) {
    const step = preflightSteps([file]).find(row => row.name === "changed-node-tests");
    expect(step?.args).toContain("electron/server-child-launch.node-test.mjs");
  }
});

it("includes the Windows directory lock regression when launch or upgrade changes", () => {
  for (const file of ["server/desktop-apps/workbuddy-bridge.ts", "native/file-guard/Program.cs", "scripts/release/verify-upgrade.mjs", "scripts/release/update-stage.nsh", "electron/update-ready.mjs", "electron/update-work.mjs", "electron/cua.mjs"]) {
    const tests = preflightSteps([file], undefined, "win32").find(step => step.name === "changed-node-tests");
    expect(tests?.args).toContain("electron/update-locks.node-test.mjs");
  }
});

it("checks both sides of the private update protocol with Windows packaging changes", () => {
  for (const file of ["electron-builder.release.yml", "scripts/release/update-stage.nsh", "electron/update-work.mjs", "server/update-work.ts", "electron/cua.mjs"]) {
    expect(preflightSteps([file]).find(step => step.name === "affected-contracts")!.args)
      .toEqual(expect.arrayContaining(["electron/update-stage.test.mjs", "electron/cua-windows-isolation.test.mjs", "server/update-work.test.ts", "src/components/UpdateIndicator.test.ts"]));
  }
});

it("checks the actual update card when release content or publishing changes", () => {
  for (const file of ["announcements/releases.json", "scripts/release/publish.mjs", "scripts/release/notes.mjs"]) {
    const steps = preflightSteps([file]);
    expect(steps.find(step => step.name === "affected-contracts")!.args).toContain("src/components/UpdateIndicator.test.ts");
    expect(steps.find(step => step.name === "release-tools")!.args).toContain("scripts/release/notes.node-test.mjs");
  }
});

it("maps the handoff planner to release checks and receipt validation", () => {
  const files = ["scripts/release/handoff-batch.mjs"];
  expect(selectedContracts(files)).toEqual(["release"]);
  const steps = preflightSteps(files);
  expect(steps.find(step => step.name === "affected-contracts")!.args).toContain("scripts/pre-push-check.test.ts");
  expect(steps.find(step => step.name === "release-tools")!.args).toContain("scripts/release/readiness.node-test.mjs");
});

it("selects session, panel and shared menu consumers without unrelated fallback suites", () => {
  const files = ["src/components/ApplicationSessions.tsx", "src/components/use-row-menu.tsx",
    "src/components/bot-panel/PanelShell.tsx", "src/components/ApplicationSessions.dom.test.ts"];
  const steps = preflightSteps(files, "abc", "win32");
  const affected = steps.find(step => step.name === "affected-contracts")!.args;
  expect(affected).toEqual(expect.arrayContaining([
    "src/components/ApplicationSessions.dom.test.ts", "src/lib/application-sessions.test.ts",
    "src/components/bot-panel/PanelShell.dom.test.ts", "src/components/bot-panel/LibraryTab.dom.test.ts",
    "src/components/AttachmentPreview.test.ts", "src/components/BotSettingsDialog.escape.test.ts",
    "src/components/bot-panel/SettingsPage.approval.dom.test.ts", "server/codex-conversations.e2e.test.ts",
  ]));
  expect(affected).not.toContain("server/context-budget.e2e.test.ts");
  expect(selectedContracts([...files, "src/components/Unmapped.tsx"])).toEqual(Object.keys(CONTRACTS));
  expect(selectedContracts([...files, "server/folder-access.ts"])).toContain("files");
  expect(selectedContracts(files, false)).toEqual(Object.keys(CONTRACTS));
});

it.each(["false", "true"])("keeps language guards and undeferred consumers, with fallback for other locale inputs (GITHUB_ACTIONS=%s)", actions => {
  vi.stubEnv("GITHUB_ACTIONS", actions);
  const files = ["src/locales/en.json", "src/locales/zh.json", "src/locales/source-hashes.json"];
  const steps = preflightSteps(files, "abc", "win32", files, ["src/unrelated.test.ts"]);
  expect(steps.find(step => step.name === "source-guards")!.args).toContain("src/locales/");
  expect(steps.find(step => step.name === "locales")!.args).toContain("i18n:check");
  const flags = actions === "true" ? ["--reporter=default", "--reporter=github-actions"] : [];
  expect(steps.find(step => step.name === "affected-contracts")!.args).toEqual(
    ["exec", "vitest", "run", "src/lib/locale-memo.test.ts", "src/unrelated.test.ts", ...flags]);
  expect(selectedContracts(["src/locales/loader.ts"])).toEqual(Object.keys(CONTRACTS));
});

it("always runs receipt recovery and close handoff regressions, even for documentation changes", () => {
  expect(preflightSteps(["docs/qa.md"]).find(step => step.name === "release-tools")!.args).toEqual(expect.arrayContaining([
    "scripts/release/release.node-test.mjs",
    "scripts/release/actions-artifact.node-test.mjs", "scripts/release/close-release.node-test.mjs",
    "scripts/release/readiness.node-test.mjs", "scripts/release/run-release.node-test.mjs", "scripts/release/evidence.node-test.mjs",
  ]));
});

it("falls back for an unclassified source instead of silently selecting no consumers", () => {
  expect(selectedContracts(["server/new-feature.ts"])).toEqual(Object.keys(CONTRACTS));
  expect(selectedContracts(["src/components/NewAction.tsx"])).toEqual(Object.keys(CONTRACTS));
  expect(selectedContracts(["docs/new-feature.md"])).toEqual([]);
});

it("includes changed tests and dependency consumers once, including in all-contract mode", () => {
  const changed = ["server/new-feature.test.ts", "scripts/release/new.node-test.mjs"];
  const steps = preflightSteps(null, undefined, "win32", changed, ["server/new-feature.test.ts", "server/consumer.test.ts"]);
  const tests = steps.find(step => step.name === "affected-contracts")!.args;
  expect(tests.filter(file => file === "server/new-feature.test.ts")).toHaveLength(1);
  expect(tests).toContain("server/consumer.test.ts");
  expect(steps.find(step => step.name === "changed-node-tests")!.args).toContain("scripts/release/new.node-test.mjs");
});

it("delegates dependency-only consumers only to a complete full Windows matrix, retaining changed and critical tests", () => {
  const matrix = {include: Array.from({length: 8}, (_, i) => ({os: "windows-2022", shard: i + 1, shards: 8, files: ""}))};
  expect(fullWindowsMatrix(matrix)).toBe(true);
  const consumers = ["server/phone-shared-vm.e2e.test.ts", "server/index.test.ts", "server/dependency-consumer.test.ts"];
  expect(requiredConsumers(consumers, matrix)).toEqual(consumers.slice(0, 2));
  expect(requiredConsumers(consumers, {include: matrix.include.slice(1)})).toEqual(consumers);
  expect(fullWindowsMatrix({include: matrix.include.slice(1)})).toBe(false);
  expect(fullWindowsMatrix({include: matrix.include.map(entry => ({...entry, files: "src/"}))})).toBe(false);
  const root = mkdtempSync(join(tmpdir(), "aibot-preflight-matrix-")); roots.push(root);
  for (const step of preflightSteps(null, undefined, "win32", ["server/changed.test.ts"])) for (const arg of step.args.filter(arg => /\.test\.|\.node-test\./.test(arg))) {
    const file = join(root, arg); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, "fixture");
  }
  const calls: string[][] = [], reportFile = join(root, "report.json");
  const report = runPreflight({root, reportFile, files: null, changedFiles: ["server/changed.test.ts"], base: "a".repeat(40),
    candidate: "b".repeat(40), dirty: false, platform: "win32", matrix,
    discover: () => ["server/dependency-consumer.test.ts"], run(_command, args) { calls.push(args); }});
  expect(calls.flat()).toContain("server/changed.test.ts");
  expect(calls.flat()).toEqual(expect.arrayContaining(CONTRACTS.budget.files));
  expect(calls.flat()).toContain("server/codex-conversations.test.ts");
  expect(calls.flat()).toContain("server/pi-session-occupancy.test.ts");
  expect(calls.flat()).not.toContain("server/dependency-consumer.test.ts");
  expect(report).toMatchObject({relatedInWindowsMatrix: true, relatedTests: ["server/dependency-consumer.test.ts"]});
});

it("rejects a failed dependency selection before running validation", () => {
  const root = mkdtempSync(join(tmpdir(), "aibot-selection-")); roots.push(root);
  let runs = 0;
  const reportFile = join(root, "report.json");
  expect(() => runPreflight({ root, files: ["server/new-feature.ts"], base: "a".repeat(40), reportFile,
    candidate: "b".repeat(40), dirty: true, run() { runs++; }, discover() { throw new Error("graph unavailable"); } })).toThrow("graph unavailable");
  expect(runs).toBe(0);
  expect(JSON.parse(readFileSync(reportFile, "utf8"))).toMatchObject({status: "failed", error: "graph unavailable"});
});

it("records removed tests without invoking missing files, while mandatory missing tests still fail", () => {
  const root = mkdtempSync(join(tmpdir(), "aibot-removed-test-")); roots.push(root);
  for (const step of preflightSteps([], undefined, "win32")) for (const arg of step.args.filter(arg => /\.test\.|\.node-test\./.test(arg))) {
    const file = join(root, arg); mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, "fixture");
  }
  const calls: string[][] = [], reportFile = join(root, "report.json");
  runPreflight({root, reportFile, files: ["server/removed.test.ts"], candidate: "a".repeat(40), dirty: true, platform: "win32", run(_command, args) {calls.push(args);}});
  expect(calls.flat()).not.toContain("server/removed.test.ts");
  expect(JSON.parse(readFileSync(reportFile, "utf8")).changedFiles).toEqual(["server/removed.test.ts"]);
});
