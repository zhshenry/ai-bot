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
  "scripts/testing/regression-summary.test.ts",
  "scripts/ci-scope.test.ts", "scripts/ci-workflow.test.ts", "scripts/release-ci.test.ts",
  "scripts/release/windows-regression.test.ts", "scripts/testing/verification-docs.test.ts", "scripts/release/preflight.test.ts", "scripts/release/preflight-vitest.test.ts",
];
export const RELEASE_TOOL_TESTS = ["scripts/release/notes.node-test.mjs", "scripts/release/promote-release.node-test.mjs", "scripts/release/release.node-test.mjs", "scripts/release/release-progress.node-test.mjs", "scripts/release/actions-artifact.node-test.mjs",
  "scripts/release/close-release.node-test.mjs", "scripts/release/readiness.node-test.mjs", "scripts/release/run-release.node-test.mjs", "scripts/release/cloud.node-test.mjs", "scripts/release/evidence.node-test.mjs"];
const FEEDBACK_TESTS = ["electron/welink-cli-install.node-test.mjs", "electron/welink-cli-ipc.node-test.mjs", "electron/feedback.node-test.mjs", "electron/feedback-images.node-test.mjs", "scripts/feedback-receiver/server.test.mjs", "scripts/feedback-receiver/images.node-test.mjs"];
export const CONTRACTS = {
  release: {
    source: /^scripts\/(?:release\/(?:run-actions|run-release|cloud-(?:archive|checkpoint|dispatch|input|run)|contract-shards|handoff(?:-batch|-reuse|-queue|-shared|-snapshot)?|status|preflight|runner-io|preflight-vitest|notes)|testing\/regression-summary|pre-push-check)\.mjs$/,
    files: ["scripts/pre-push-check.test.ts", ...CI_CONTRACTS],
  },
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

const priorityFlows = [
  { source: /^(?:src\/components\/(?:(?:AppConnectionDetail|CodexConnectionDetail|ConnectorPackage|NativeCliSettings)\.tsx|ConnectionDetail\.css)|server\/(?:engine-entry|routes\/instances|native-cli-apps)\.ts|shared\/native-cli\.ts)$/,
    files: ["src/components/CodexConnectionDetail.dom.test.ts", "src/components/PluginsPanel.native.test.ts", "src/components/ConnectorPackage.dom.test.ts",
      "server/connector-packages/codex-isolation.test.ts", "server/native-cli-apps.test.ts", "server/routes/instances.test.ts", "server/engine-entry.test.ts"] },
  { source: /^(?:server\/(?:checkin-recovery|routine-app-actions|routine-manager-options|routine-action-text|routines|credential-scope|vault-store|desktop-apps\/(?:peer-checkin-connection|peer-connection|workbuddy-connection))|shared\/routine-app-action|src\/components\/(?:CheckinRecovery|DesktopConnections|DesktopPeerCard|WorkBuddyCard))\.tsx?$/,
    files: ["server/routine-app-actions.test.ts", "server/routine-app-actions.e2e.test.ts", "server/desktop-apps/peer-checkin.test.ts", "src/components/CheckinRecovery.dom.test.ts"] },
  { source: /^(?:server\/(?:routes\/mcp-servers|connector-packages\/(?:source|host|app-host|managed-apps|catalog-refresh|openx))\.ts|src\/components\/(?:HostedConnector|McpServersPanel)\.tsx|electron\/(?:main|server-child-launch|network-environment)\.mjs)$/,
    files: ["server/connector-packages/openx.test.ts", "server/connector-packages/enterprise.test.ts", "server/connector-packages/managed-apps.test.ts", "src/components/PluginsPanel.native.test.ts"] },
  { source: /^(?:electron\/github-mcp-network\.mjs|server\/(?:github\/mcp-network|connector-packages\/download|native-office\/tmeet-download)\.ts)$/,
    files: ["server/connector-packages/download.test.ts", "server/github/mcp-network.test.ts", "server/native-office/tmeet-download.test.ts"] },
  { source: /^(?:connector-sources\/apps\/|shared\/app-(?:capabilities|skills)\.ts|scripts\/release\/connector-(?:apps|catalog|catalog-remote|catalog-renew|publish)\.ts|server\/(?:connector-packages\/(?:app-|catalog-watermark|legacy-capabilities|managed-apps|managed-skills|web)|routes\/connector-packages\.ts|agents-turn\.ts|drivers\/agents-(?:catalog|tool-groups|call|mcp-env))|src\/components\/(?:PluginsPanel|DynamicApps|ProductSources|AppCatalogRow|AppCatalogToolbar|BatchUpgrade|LegacyConnections)\.tsx)/,
    files: ["server/connector-packages/app-catalog.test.ts", "server/connector-packages/app-mcp.test.ts",
      "server/connector-packages/unified-catalog.test.ts",
      "server/connector-packages/p1-capabilities-availability.test.ts", "server/connector-packages/p1-migration-persistence.test.ts",
      "server/connector-packages/p1-catalog-v4-renewal.test.ts", "server/connector-packages/p1-unknown-app-e2e.test.ts",
      "server/connector-packages/p1-review-regressions.test.ts", "server/connector-packages/p1-review-round2.test.ts",
      "server/connector-packages/p1-review-round3.test.ts", "server/connector-packages/p1-review-round4.test.ts",
      "server/connector-packages/p1-review-round5.test.ts",
      "server/connector-packages/p2-routing-two-step.test.ts", "server/connector-packages/p2-managed-skills.test.ts",
      "server/connector-packages/p2-review-regressions.test.ts", "server/connector-packages/p2-review-round2.test.ts",
      "server/connector-packages/p2-review-round3.test.ts", "server/connector-packages/p2-review-round4.test.ts",
      "server/connector-packages/app-presentation.test.ts", "src/components/ManagedPermissions.dom.test.ts", "src/lib/connector-updates.test.ts",
      "server/connector-packages/app-origin.test.ts", "server/connector-packages/app-approval.test.ts",
      "server/browser/cdp/fetch-coordinator.test.ts", "server/connector-packages/web-access.e2e.test.ts", "server/browser/pane/managed-web.e2e.test.ts",
      "server/browser/cdp/p0a-open-web-isolation.test.ts",
      "server/connector-packages/managed-apps.test.ts", "server/connector-packages/web.test.ts", "server/connector-packages/web.e2e.test.ts",
      "server/drivers/agents-tool-groups.test.ts", "server/drivers/agents-proxy.test.ts", "src/components/PluginsPanel.native.test.ts", "src/components/BatchUpgrade.dom.test.ts"] },
  { source: /^(?:scripts\/release\/connector-distribution|server\/connector-packages\/(?:host|format|store|source|download))\.ts$/,
    files: ["server/connector-packages/unified-catalog.test.ts", "server/connector-packages/app-catalog.test.ts", "server/connector-packages/store.test.ts", "server/connector-packages/download.test.ts"] },
  { source: /^(?:server\/(?:browser\/config|connector-packages\/(?:app-host|managed-apps|web)|index)\.ts|src\/components\/(?:BrowserSettingsRows|settings\/pages\/BetaPage)\.tsx)$/,
    files: ["src/components/settings/pages/BetaPage.dom.test.ts", "server/connector-packages/web-access.e2e.test.ts", "server/connector-packages/managed-apps.test.ts"] },
  { source: /^src\/components\/(?:DesktopConnections|CodeAICard|McpAppDetails|DesktopPeerCard|WorkBuddyCard|NativeCliAppCard|NativeOfficeCard|CodeHub|EmailCard|ImChannelCard|McpServersPanel)\.tsx$/,
    files: ["src/components/ConnectorPackage.dom.test.ts", "src/components/EnterpriseConnectorPackage.dom.test.ts"] },
  { source: /^(?:server\/(?:connector-adapter\.worker|connector-packages\/[^/]+|routes\/connector-packages|desktop-apps\/connector)|shared\/connector-packages|scripts\/release\/connector-(?:package|catalog|key|publish|enterprise)|src\/components\/(?:ConnectorPackage|HostedConnector))\.tsx?$/,
    files: ["server/connector-packages/adapter.test.ts", "server/connector-packages/publisher.test.ts", "server/connector-packages/store.test.ts",
      "server/connector-packages/enterprise.test.ts", "server/connector-packages/openx.test.ts", "src/components/EnterpriseConnectorPackage.dom.test.ts", "server/codehub/adapter.test.ts", "server/connector-packages/packages.e2e.test.ts", "server/connector-packages/distribution.test.ts",
      "server/connector-packages/hosted.test.ts", "server/desktop-apps/connector.test.ts", "server/im-channels/connector-switch.test.ts",
      "server/native-office/tmeet-download.test.ts", "server/email/host.test.ts", "server/ride-mcp.test.ts",
      "src/components/ConnectorPackage.dom.test.ts", "src/lib/connector-inventory.test.ts", "src/components/McpServersPanel.hosted.test.ts"] },
  { source: /^server\/(?:browser\/(?:pending-write|form-workflow|form-observation)|connector-packages\/(?:managed-apps|web))\.ts$/,
    files: ["server/browser/pending-write.test.ts", "server/browser/form-workflow.test.ts", "server/host/browser.test.ts", "server/connector-packages/web.test.ts", "server/connector-packages/managed-apps.test.ts"] },
  { source: /^server\/(?:browser-engine|browser-sites|browser\/(?:backends|engines|service|chrome\/(?:launcher|processes|session-cookies|shared-profile))|host\/browser-switch)\.ts$/,
    files: ["server/browser/account-check.test.ts", "server/browser/account-check.e2e.test.ts", "server/browser/chrome/shell-profile.test.ts", "server/browser/chrome/processes.test.ts", "server/browser/service.test.ts", "server/browser-sites.test.ts", "server/host/browser.test.ts"] },
  { source: /^(?:server\/(?:browser\/(?:temporary-chrome|chrome\/shared-profile)|host\/browser(?:-access|-switch)?|routes\/(?:browser-viewers|bot-messages|config)|direct-send|index)|src\/(?:state\/(?:personal-browser|store)|components\/(?:browser\/BrowserSession|BrowserPanel|ComputerPanel)))\.tsx?$/,
    files: ["server/browser/temporary-chrome.test.ts", "server/browser/temporary-chrome.e2e.test.ts", "server/browser/account-check.test.ts", "server/browser/account-check.e2e.test.ts", "server/routes/browser-viewers.test.ts", "server/routes/config-engine-effect.test.ts", "server/host/browser.test.ts", "src/components/browser/BrowserSession.dom.test.ts"] },
  { source: /^src\/(?:components\/(?:BrowserActivityCard|ChatView|HandoffPreview|TranscriptActivityGroup|chat-bubble)|lib\/activity-runs)\.tsx?$/,
    files: ["src/components/BrowserActivityCard.dom.test.ts", "src/lib/activity-runs.test.ts"] },
  { source: /^(?:server\/(?:browser-sites|browser\/service|host\/browser|routes\/config)|src\/components\/(?:ComputerPanel|SignedInSites|bot-panel\/browser-logins|BrowserSettingsRows))\.tsx?$/,
    files: ["server/routes/browser-sites.test.ts", "server/browser/checklist.e2e.test.ts", "server/host/browser.test.ts", "src/components/ComputerPanel.focus.test.ts", "src/components/SignedInSites.test.ts", "src/components/BrowserSettingsRows.test.ts"] },
  { source: /^server\/browser\/(?:form-recovery|form-workflow|form-observation|dispatch|cdp\/page|engines)\.ts$/,
    files: ["server/browser/form-workflow.test.ts", "server/browser/checklist.e2e.test.ts", "server/browser/engines.test.ts", "scripts/testing/browser-input.e2e.test.ts",
      "server/host/handoff-requests.test.ts", "server/host/sign-in-settle.test.ts"] },
  { source: /^server\/(?:config|browser\/(?:config|backends|engines|chrome\/(?:launcher|resolve|shared-profile)))\.ts$/,
    files: ["server/config.test.ts", "server/browser/config.test.ts", "server/browser/chrome/resolve.test.ts", "server/browser/chrome/launcher.test.ts", "server/browser/chrome/shell-profile.test.ts", "server/browser/backends.test.ts", "server/browser/egress/registry.test.ts", "server/host/browser.test.ts", "server/saved-login.e2e.test.ts"] },
  { source: /^(?:server\/(?:index|screen-frame-gate|drivers\/(?:pi-agent|browser-reading))|shared\/runtime-events)\.ts$/,
    files: ["server/drivers/browser-reading.test.ts", "server/screen-frame-gate.test.ts", "server/screen-frame-source.test.ts"] },
  { source: /^server\/browser\/(?:batch|engines)\.ts$/,
    files: ["server/browser/engines.test.ts", "server/host/browser.test.ts", "server/browser/form-workflow.test.ts", "server/drivers/pi-visible-reply.test.ts", "scripts/testing/browser-input.e2e.test.ts"] },
  { source: /^server\/browser\/(?:chrome\/session-cookies|service)\.ts$/,
    files: ["server/browser/service.test.ts", "server/browser/checklist.e2e.test.ts"] },
  { source: /^server\/(?:automation-reports|routine-failure-report|routine-waits|host\/chief-notices|incidents)\.ts$/,
    files: ["server/automation-reports.e2e.test.ts", "server/main-thread.e2e.test.ts"] },
  { source: /^server\/(?:testing\/fake-im-channels|im-channels\/qq)\.ts$/,
    files: ["server/im-channel-status.e2e.test.ts", "server/im-channels/native-channels.test.ts"] },
  { source: /^server\/(?:browser\/(?:form-observation|form-workflow|engines|service|prompt)|browser-runtime|browser-engine|drivers\/chat-mcp-tools)\.ts$/,
    files: ["server/browser/form-workflow.test.ts", "server/browser/engines.test.ts", "server/drivers/chat-mcp-tools.test.ts"] },
  { source: /^server\/(?:browser-page-health|browser-steps|browser\/(?:health|dispatch|cdp\/page)|host\/browser-access|drivers\/chat-mcp-tools)\.ts$/,
    files: ["server/browser-page-health.test.ts", "server/browser-steps.test.ts", "server/browser/tools.test.ts", "server/drivers/browser-reading.test.ts"] },
  { source: /^(?:shared\/browser-source|server\/(?:drivers\/(?:browser-reading|pi-agent)|surface|local-computer-guidance|your-computer-consent)|src\/components\/(?:BrowserActivityCard|BrowserPanel))\.tsx?$/,
    files: ["server/drivers/browser-reading.test.ts", "server/drivers/pi-agent.test.ts", "server/surface.test.ts", "server/local-computer-guidance.test.ts", "server/your-computer-consent.test.ts", "server/host/computer-gate-answers.test.ts", "server/browser/temporary-chrome.e2e.test.ts", "src/components/BrowserActivityCard.dom.test.ts", "src/components/BrowserPanel.dom.test.ts"] },
  { source: /^server\/(?:skill-request-card|drivers\/(?:browser-progress|pi-visible-reply|pi-agent|pi-tool-policy))\.ts$/,
    files: ["server/drivers/pi-visible-reply.test.ts"] },
  { source: /^(?:electron\/(?:cua|updater(?:-coordinator)?|update-(?:stage|ready|work))\.mjs|server\/update-work\.ts|electron-builder\.release\.yml|scripts\/release\/(?:update-stage\.nsh|(?:stage-manifest|stage-receipt|prepare-release|verify-upgrade|upgrade-companion)\.mjs))$/,
    files: ["electron/updater.test.mjs", "electron/update-stage.test.mjs", "electron/cua-windows-isolation.test.mjs", "server/update-work.test.ts", "src/components/UpdateIndicator.test.ts", "src/components/AppSettingsRows.updates.dom.test.ts", "src/components/UpdateBanner.test.ts", "src/components/SidebarProfileMenu.updates.test.ts"] },
  { source: /^(?:server\/(?:native-office-mcp|native-office\/(?:tmeet(?:-connection|-download)?|cli|connections)|routes\/native-office|drivers\/chat-mcp-tools|connector-capabilities)|shared\/native-office|src\/components\/NativeOfficeCard)\.tsx?$/,
    files: ["server/native-office/tmeet.test.ts", "server/native-office/tmeet-download.test.ts", "server/native-office/tmeet.e2e.test.ts", "src/components/NativeOfficeCard.dom.test.ts", "src/components/PluginsPanel.native.test.ts"] },
  { source: /^(?:server\/(?:steer-queue|drivers\/pi-agent)\.ts|src\/components\/(?:ChatView|Composer|ComposerQueuedMessages)\.tsx)$/,
    files: ["server/steer-queue.test.ts", "server/drivers/pi-agent.test.ts", "src/components/ComposerQueuedMessages.test.ts"] },
  { source: /^(?:server\/(?:(?:routes\/)?setup-request|setup-mode|initial-greeting)|src\/components\/SetupOffer)\.tsx?$/,
    files: ["server/setup-request.test.ts", "server/routes/setup-request.test.ts", "server/setup-mode.test.ts", "server/initial-greeting.test.ts",
      "server/steer-queue.test.ts", "src/components/SetupOffer.test.ts", "src/components/Composer.simple.test.ts", "server/index.test.ts"] },
  { source: /^src\/components\/(?:RoutineCalendarPage\.tsx|routines\/(?:cron-editor\.ts|CronScheduleFields\.tsx))$/,
    files: ["src/components/RoutineCalendarPage.simple.test.ts", "src/components/routines/cron-editor.test.ts", "scripts/testing/cron-routines-ui.e2e.test.ts", "src/components/bot-panel/OverviewRoutines.dom.test.ts"] },
  { source: /^(?:src\/(?:components\/(?:RoutineCalendarPage|Composer|ComposerAttachments)|state\/store)\.tsx|src\/lib\/(?:drafts|composer-attachments)\.ts|server\/routes\/bot-messages\.ts)$/,
    files: ["src/components/RoutineCalendarPage.simple.test.ts", "src/components/Composer.simple.test.ts", "server/routes/bot-messages-apps.test.ts", "server/routine-change.e2e.test.ts"] },
  { source: /^(?:server\/(?:index|routine-requests|routine-change|direct-apply|routes\/limit-resets|limit-reset-requests|drivers\/agents-call-triggers)|shared\/(?:routine-request|approval-mode|new-bot-defaults))\.ts$/,
    files: ["server/limit-reset-requests.test.ts", "server/limit-reset.e2e.test.ts", "server/bot-capabilities.e2e.test.ts", "server/trigger-instructions.e2e.test.ts", "server/index.test.ts"] },
  { source: /^server\/(?:index|routine-unanswered-wait|runtime-roots|routes\/(?:threads|routines)|phone-shared-vm|agents-turn)\.ts$/,
    files: ["server/runtime-roots.e2e.test.ts", "server/routine-unanswered-wait.e2e.test.ts", "server/phone-shared-vm.e2e.test.ts"] },
  { source: /^src\/(?:components\/(?:GroupView|ChatView|ChatRows)|lib\/(?:store|chat-stream))\.tsx?$/,
    files: ["src/components/GroupView.render-count.test.ts"] },
  { source: /^(?:server\/(?:desktop-apps\/(?:officeace-renderer|peer-bridge|peer-host|peer-coding|peer-connection|peer-control-query|discovery)|host\/local-apps)|shared\/desktop-(?:apps|peer)|src\/components\/(?:DesktopPeerCard|DesktopAppCard))\.tsx?$/,
    files: ["server/desktop-apps/officeace.test.ts", "server/desktop-apps/peer-bridge.test.ts", "server/desktop-apps/discovery.e2e.test.ts", "src/components/DesktopAppCard.dom.test.ts"] },
  { source: /^server\/desktop-apps\/workbuddy-(?:bridge|renderer|control|coding)\.ts$/,
    files: ["server/desktop-apps/workbuddy-bridge.test.ts", "server/desktop-apps/workbuddy-control.test.ts", "server/desktop-apps/coding-read-access.test.ts", "src/components/WorkBuddyCard.dom.test.ts", "src/lib/application-sessions.test.ts", "src/components/ApplicationSessions.dom.test.ts"] },
  { source: /^(?:server\/(?:desktop-apps\/(?:workbuddy-local|workbuddy-control|workbuddy-coding|peer-host|peer-connection|peer-coding|peer-checkin-connection)|host\/local-apps|connector-capabilities|drivers\/pi-agent)|shared\/(?:workbuddy-local|desktop-peer)|src\/components\/(?:WorkBuddyCard|DesktopPeerCard|DesktopConnectionScope))\.tsx?$/,
    files: ["server/workbuddy-local.e2e.test.ts", "server/peer-checkin.e2e.test.ts", "server/desktop-apps/peer-connection.test.ts", "server/desktop-apps/workbuddy-control.test.ts", "server/desktop-apps/workbuddy-local.test.ts", "server/desktop-apps/coding-read-access.test.ts", "server/connector-capabilities.test.ts", "src/components/WorkBuddyCard.dom.test.ts", "src/components/DesktopPeerCard.dom.test.ts"] },
  { source: /^server\/(?:desktop-apps\/peer-checkin[^/]*|testing\/fake-peer-checkin)\.ts$/,
    files: ["server/desktop-apps/peer-checkin.test.ts"] },
];

const impactChecks = [
  ...priorityFlows,
  { source: /^(?:shared\/intelligent-ui|server\/intelligent-ui\/[^/]+|server\/drivers\/agents-(?:catalog-profile|mcp-env|chat-card-tools|widget-tools)|src\/intelligent-ui\/[^/]+|src\/components\/widget\/WidgetMessage)\.tsx?$/,
    files: ["server/agents-bridge.e2e.test.ts", "server/drivers/agents-mcp-env.test.ts", "server/bot-box/env.test.ts", "scripts/testing/packaged-intelligent-ui.test.ts", "src/intelligent-ui/legacy-chart.test.ts"] },
  { source: /^server\/(?:native-history-profile|native-cli-account|native-cli-apps|routes\/local-ai-sessions)\.ts$/,
    files: ["server/native-cli-apps.test.ts", "server/drivers/acp/native-products.test.ts", "server/routes/local-ai-sessions.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts"] },
  { source: /^server\/(?:connector-packages\/(?:host|store|runtime)|routine-app-actions|desktop-apps\/peer-host)\.ts$/,
    files: ["server/routine-app-actions.test.ts", "server/connector-packages/store.test.ts", "src/components/DesktopAppCard.dom.test.ts"] },
  { source: /^(?:shared\/(?:local-ai-apps|native-products)|src\/lib\/(?:local-ai-apps|native-products)|server\/routes\/local-ai-sessions|src\/components\/(?:LocalAi\w+|PluginsPanel|DesktopAppCard|WorkBuddyCard|DesktopPeerCard|NativeCliAppCard))\.tsx?$/,
    files: ["server/routes/local-ai-sessions.test.ts", "shared/local-ai-apps.test.ts", "src/lib/native-products.test.ts", "src/components/LocalAiSlots.dom.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts", "src/components/PluginsPanel.native.test.ts", "src/components/WorkBuddyCard.dom.test.ts", "src/components/DesktopAppCard.dom.test.ts", "src/lib/connector-updates.test.ts"] },
  { source: /^(?:server\/(?:drivers\/(?:codex|claude-native-sdk|acp\/(?:grok|grok-native|grok-task-control|core))|plan-usage(?:-runtime|-types)?|native-cli-provider|routes\/local-ai-sessions)|shared\/local-ai-apps)\.ts$/,
    files: ["server/plan-usage.test.ts", "server/plan-usage-runtime.test.ts", "server/drivers/claude-native-sdk.test.ts", "server/drivers/acp/grok-native.test.ts", "server/drivers/acp/grok-task-control.test.ts", "server/native-cli-provider.test.ts", "server/native-conversations.e2e.test.ts"] },
  { source: /^server\/(?:drivers\/(?:acp\/[^/]+|pi-agent)|desktop-apps\/[^/]+|native-(?:cli-(?:apps|config|control|warm-pool)|conversations)|routes\/local-ai-sessions|harness\/registry|env-path)\.ts$/,
    files: ["server/desktop-apps/desktop-parity.test.ts", "server/native-history-actions.test.ts", "server/native-cli-warm-acp.test.ts", "server/native-cli-warm-pool.test.ts", "server/routes/local-ai-sessions.test.ts"] },
  { source: /^(?:server\/(?:deepseek-(?:usage|credentials)|routes\/status)|src\/lib\/local-ai-apps)\.ts$/,
    files: ["server/deepseek-usage.test.ts", "src/components/LocalAiSlots.dom.test.ts"] },
  { source: /^(?:server\/(?:managed-runtime(?:-(?:archive|release))?|routes\/local-ai-runtime|engine-(?:versions|updates(?:-host)?|standalone|install)|contracts|drivers\/acp\/codebuddy|env-path)\.ts|electron\/github-mcp-network\.mjs|src\/components\/(?:ManagedRuntime|NativeCliAppCard)\.tsx)$/,
    files: ["server/managed-runtime.test.ts", "server/routes/local-ai-runtime.test.ts", "src/components/ManagedRuntime.dom.test.ts"] },
  { source: /^(?:shared\/(?:native-products|native-cli|connector-packages)|server\/(?:coding-jobs|coding-sessions|native-cli-apps|native-cli-account|drivers\/acp\/(?:product-cli|trae-cn|qoder-cn|codebuddy|codebuddy-dialect|native-launch))|src\/lib\/native-products)\.ts$/,
    files: ["server/drivers/acp/native-products.test.ts", "server/drivers/acp/native-bridges.test.ts", "server/connector-packages/packages.e2e.test.ts", "server/connector-packages/store.test.ts", "server/coding-jobs.test.ts", "server/coding-jobs.e2e.test.ts", "server/native-conversations.e2e.test.ts", "server/desktop-apps/connector.test.ts", "src/components/PluginsPanel.native.test.ts"] },
  { source: /^(?:shared\/vault-contact|server\/(?:routes\/vault|vault-store|vault\/contact-use|drivers\/(?:pi-agent|chat-tool-approval)|auto-approve|request-auth)|src\/(?:lib\/vault|components\/(?:VaultContactDialog|vault-contact|VaultSettings)))\.(?:tsx?|css)$/,
    files: ["server/routes/vault.test.ts", "server/request-auth.test.ts", "server/vault/contact-use.test.ts", "server/vault/contact-use.e2e.test.ts", "src/components/VaultSettings.test.ts", "src/components/ToolApprovalCard.dom.test.ts"] },
  { source: /^(?:shared\/logins|server\/(?:routes\/logins|vault-store|login-fill|bot-logins)|src\/(?:lib\/logins|components\/(?:LoginForm|VaultSettings)))\.tsx?$/,
    files: ["server/routes/logins.test.ts", "server/routes/vault.test.ts", "server/vault-store.test.ts", "server/vault/choices.test.ts", "server/bot-logins.test.ts", "server/login-fill.test.ts", "server/saved-login.e2e.test.ts", "shared/logins.test.ts", "src/components/VaultSettings.test.ts", "src/components/SignInRequestCard.test.ts"] },
  { source: /^(?:native\/browser-launcher\/|scripts\/(?:prepare-browser\.mjs|smoke-browser-bundle\.mjs|testing\/(?:BrowserTerminals\.cs|browser-startup\.ts))|server\/browser-(?:engine|bundle-release|processes)\.ts)/,
    files: ["scripts/prepare-browser.test.mjs", "scripts/after-pack.test.mjs", "server/browser-engine.test.ts", "server/browser-processes.test.ts", "scripts/testing/browser-startup.test.ts", "scripts/testing/browser-input.e2e.test.ts", "server/browser/chrome/bundled.test.ts", "server/browser/chrome/shell-profile.test.ts"] },
  { source: /^(?:electron-builder\.yml|electron\/main\.mjs|server\/browser\/(?:backends|chrome\/(?:bundled|profile|launcher|flags|launch|resolve|calibrate|identity|processes))\.ts)$/,
    files: ["server/browser/chrome/bundled.test.ts", "server/browser/chrome/shell-profile.test.ts", "server/host/browser.test.ts", "server/browser-engine.test.ts"] },
  { source: /^(?:server\/(?:routines|cloud-lending|routine-upgrade|local-upgrades|routes\/routine-state|internal-storage-guard)\.ts|src\/components\/(?:SidebarInboxRow|inbox\/InboxPanel|routines\/Routine(?:Authorization|StatePanel|UpgradeNotice))\.tsx)$/,
    files: ["server/routine-upgrade.test.ts", "server/routine-upgrade.e2e.test.ts", "src/components/routines/RoutineUpgradeNotice.dom.test.ts", "src/components/inbox/InboxPanel.dom.test.ts"] },
  { source: /^server\/(?:routine-(?:progress|requests|request-schemas|state)|internal-storage-guard|profile-requests|system-prompt|drivers\/(?:agents-call-triggers|agents-catalog|pi-agent|openai-chat))\.ts$/,
    files: ["server/routine-progress.test.ts", "server/routine-requests.test.ts", "server/routine-authorization.e2e.test.ts", "server/routine-state.e2e.test.ts", "server/profile-requests.test.ts"] },
  { source: /^(?:shared\/routines\.ts|server\/(?:index|routines|routine-input|routine-requests|routine-change|routine-upgrade|decision-log|trigger-tools|drivers\/agents-call-triggers|routes\/(?:bot-messages|routine-state))\.ts|src\/components\/(?:RoutineCalendarPage|routines\/Routine(?:Authorization(?:Cards)?|FailureActions|UpgradeNotice))\.tsx)$/,
    files: ["server/routine-authorization.e2e.test.ts", "server/routine-batch.e2e.test.ts", "server/routine-change.e2e.test.ts", "server/pi-tool-review.e2e.test.ts", "src/components/routines/RoutineAuthorization.dom.test.ts"] },
  { source: /^(?:server\/drivers\/(?:pi-agent|pi-tool-authorization)\.ts|src\/(?:components\/(?:ToolApprovalCard|ApprovalReviewRow)\.tsx|lib\/(?:tool-approval-display|approval-reviews)\.ts))$/,
    files: ["src/lib/approval-reviews.test.ts", "src/components/ToolApprovalCard.dom.test.ts", "server/pi-tool-review.e2e.test.ts"] },
  { source: /^(?:server\/(?:drivers\/(?:pi-tool-authorization|pi-tool-review|chat-tool-approval)|request-card)|shared\/application-task)\.ts$/,
    files: ["server/drivers/pi-agent.test.ts", "server/drivers/pi-tool-review.test.ts", "server/drivers/pi-tool-policy.test.ts",
      "server/request-card.test.ts", "server/codex-conversations.test.ts", "server/coding-jobs.test.ts", "server/coding-jobs.e2e.test.ts",
      "src/components/ApplicationSessions.dom.test.ts", "src/components/ToolApprovalCard.dom.test.ts"] },
  { source: /^(?:electron\/github-mcp-network\.mjs|server\/browser\/egress\/(?:desktop-proxy|gate|registry)\.ts)$/,
    files: ["server/github/mcp-network.test.ts", "server/browser/egress/gate.test.ts", "server/browser/egress/registry.test.ts"] },
  { source: /^server\/(?:(?:github\/(?:repository-queries|owned-repositories)|drivers\/(?:github-read-plan|pi-agent|pi-tool-review|chat-mcp-tools)|mcp-remote-proxy)\.ts|testing\/github-transport\.mjs)$/,
    files: ["server/github/repository-queries.test.ts", "server/github/repository-queries.e2e.test.ts", "server/drivers/github-read-plan.test.ts",
      "server/drivers/pi-agent.test.ts", "src/lib/approval-reviews.test.ts", "src/components/ToolApprovalCard.dom.test.ts"] },
  { source: /^(?:server\/(?:mcp-(?:remote-proxy|directory)|drivers\/(?:chat-mcp-tools|chat-mcp-options|pi-agent|pi-tool-policy|pi-tool-review|remote-tool-review))|shared\/outbound)\.ts$/,
    files: ["server/pi-tool-review.e2e.test.ts", "server/drivers/pi-tool-review.test.ts", "server/drivers/pi-tool-policy.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/mcp-remote-proxy.test.ts", "shared/outbound.test.ts"] },
  { source: /^src\/components\/(?:TriggersPage|automations\/RoutineUpgradeList|announcements\/UpgradeHighlights|inbox\/InboxPanel|routines\/Routine(?:UpgradeNotice|StatePanel|Authorization))\.tsx$/,
    files: ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/routines/RoutineUpgradeNotice.dom.test.ts",
      "src/components/RoutineCalendarPage.simple.test.ts", "src/components/routines/RoutineStatePanel.dom.test.ts", "src/components/routines/RoutineAuthorization.dom.test.ts"] },
  { source: /^(?:electron\/desktop-prefs\.(?:mjs|d\.mts)|src\/components\/(?:SidebarProfileMenu|announcements\/UpgradeHighlights)\.tsx)$/,
    files: ["src/components/SidebarProfileMenu.test.ts", "src/components/announcements/UpgradeHighlights.dom.test.ts"] },
  { source: /^(?:electron\/desktop-prefs\.(?:mjs|d\.mts)|src\/components\/announcements\/UpgradeHighlights\.tsx|src\/assets\/whats-new\/(?:memory|routine|vault|calendar|connections|codex-status|memory-filter|management|github|connector-update|background-task|intelligent-ui)\.webp)$/,
    files: ["src/components/settings/pages/BetaPage.dom.test.ts", "src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/VaultSettings.test.ts", "src/components/RoutineCalendarPage.simple.test.ts",
      "src/components/PluginsPanel.native.test.ts", "src/components/McpServersPanel.hosted.test.ts", "src/components/bot-panel/MemoryPage.dom.test.ts", "src/components/ApplicationSessions.dom.test.ts",
      "src/components/bot-panel/panel-link.test.ts", "src/components/SidebarPopoverMenu.anchored.test.ts"] },
  { source: /^(?:electron\/(?:desktop-prefs|startup-cache-eviction|main)\.mjs|src\/components\/(?:AppNotices|announcements\/UpgradeHighlights|routines\/RoutineUpgradeNotice)\.tsx)$/,
    files: ["src/components/announcements/UpgradeHighlights.dom.test.ts", "src/components/announcements/AnnouncementsPage.test.ts",
      "src/components/notice-dialogs.test.ts", "src/lib/corner-popup.test.ts", "src/components/UpdateBanner.updated.test.ts",
      "src/components/routines/RoutineUpgradeNotice.dom.test.ts", "src/components/inbox/InboxPanel.dom.test.ts"] },
  { source: /^(?:src\/(?:components\/(?:SidebarInboxRow|inbox\/[^/]+)|state\/inbox)|server\/(?:host\/place-inbox|message-db))\./,
    files: ["src/components/inbox/InboxEverywhere.dom.test.ts", "src/components/inbox/InboxPanel.dom.test.ts", "src/components/inbox/InboxReading.dom.test.ts",
      "src/components/inbox/InboxThreadReading.dom.test.ts", "src/components/ApprovalReminders.dom.test.ts", "src/state/inbox.test.ts",
      "src/components/Sidebar.header.test.ts", "src/components/language-switch.render.test.ts",
      "server/host/place-inbox.test.ts", "server/routes/inbox.test.ts", "server/place-inbox.e2e.test.ts"] },
  { source: /^(?:electron\/(?:desktop-notifications|preload)\.|src\/(?:components\/(?:ApprovalReminders|SidebarInboxRow|inbox\/InboxPanel)|state\/approval-reminders|lib\/notify|hooks\/use-external-chat-links)\.)/,
    files: ["src/components/ApprovalReminders.dom.test.ts", "src/hooks/use-external-chat-links.test.ts", "src/lib/notify.test.ts",
      "src/components/inbox/InboxEverywhere.dom.test.ts", "server/place-inbox.e2e.test.ts"] },
  { source: /^server\/(?:message-db(?:-memory-index)?|memory-(?:navigation|store|read|topics|write-policy)|recall|workspace)\.ts$/,
    files: ["server/memory-navigation.test.ts", "server/memory-internal-read.e2e.test.ts", "server/recall.test.ts", "server/delete-bot-memory.e2e.test.ts"] },
  { source: /^server\/(?:memory-(?:capture(?:-queue)?|learning|upkeep(?:-reports)?|preference|fact-checks)|host\/conversation-compaction|recall|workspace)\.ts$/,
    files: ["server/memory-continuity.test.ts", "server/memory-capture-restart.e2e.test.ts", "server/memory-context.e2e.test.ts", "server/context-compaction.e2e.test.ts"] },
  { source: /^(?:server\/(?:memory-(?:upgrade|review|upkeep|write-policy|capture|forget)|local-upgrades|routes\/bot-memory)|src\/components\/bot-panel\/(?:MemoryText|use-memory-doc))\.tsx?$/,
    files: ["server/memory-upgrade.test.ts", "server/routes/bot-memory.test.ts", "server/memory-upkeep-lifecycle.test.ts", "server/memory-layer.e2e.test.ts", "src/components/bot-panel/MemoryPage.dom.test.ts"] },
  { source: /^server\/(?:drivers\/pi-(?:agent|visible-reply|reply-delivery)\.ts|testing\/pi-turn-trace\.mjs)$/,
    files: ["server/acp-shutdown.e2e.test.ts", "server/cancelled-turn.e2e.test.ts", "server/delta-context.e2e.test.ts", "server/group-goal-run.e2e.test.ts", "server/long-running-chief.e2e.test.ts", "server/openai-tools.e2e.test.ts", "server/person-stop.e2e.test.ts", "server/room-holds.e2e.test.ts", "server/voice-notes.e2e.test.ts", "server/voice-notes-chat.e2e.test.ts"] },
  { source: /^src\/components\/(?:SidebarWorkingStep\.tsx|Sidebar\.testkit\.ts)$/,
    files: ["src/components/Sidebar.i18n.test.ts", "src/components/SidebarBotListItem.test.ts", "src/components/SidebarBotListItem.expansion.test.ts"] },
  { source: /^server\/(?:browser\/chrome\/profile|user-errors)\.ts$/,
    files: ["server/user-errors.test.ts", "server/browser/account-check.test.ts"] },
  { source: /^server\/drivers\/pi-(?:agent|visible-reply|reply-delivery)\.ts$/,
    files: ["server/drivers/pi-agent.test.ts", "server/drivers/pi-visible-reply.test.ts", "server/drivers/pi-reply-delivery.test.ts", "server/pi-empty-reply.e2e.test.ts"] },
  { source: /^src\/(?:lib\/(?:activity-runs|approval-reviews|friendly-activity|room-activity|search-hit)|components\/(?:ChatView|GroupView|BrowserActivityCard|SidebarWorkingStep|NowCard|TranscriptActivityGroup))\.tsx?$/,
    files: ["src/components/ChatView.live-status.test.ts", "src/components/ChatView.screen.test.ts", "src/components/GroupView.room-control.test.ts", "src/components/BrowserActivityCard.dom.test.ts", "src/lib/approval-reviews.test.ts", "src/components/SidebarWorkingStep.test.ts", "src/components/Sidebar.simple-mode.test.ts", "src/lib/search-hit.test.ts"] },
  { source: /^server\/(?:application-private-files|internal-storage-guard|memory-(?:write-policy|forget|upkeep|capture|organize)|workspace|host-file-tools|local-computer-proxy|mcp-bridge|native-cli-apps|host\/outside-writes|drivers\/(?:agents-(?:catalog|call)|pi-agent|openai-chat))\.ts$/,
    files: ["server/memory-boundary.test.ts", "server/memory-internal-read.e2e.test.ts", "server/memory-room-prompt.e2e.test.ts", "server/memory-upkeep.test.ts", "server/memory-forget.test.ts", "server/routine-state.e2e.test.ts", "server/host-files.test.ts", "server/host-file-recovery.test.ts"] },
  { source: /^(?:server\/(?:routine-failure-report|routine-waits|host\/chief-notices)|shared\/routine-retry|src\/components\/routines\/RoutineFailureActions)\.tsx?$/,
    files: ["server/incidents.e2e.test.ts", "server/routine-unattended-approval.e2e.test.ts", "server/routine-failure-report.test.ts", "src/components/routines/RoutineFailureActions.dom.test.ts"] },
  { source: /^(?:server\/(?:routes\/)?bot-library|src\/components\/bot-panel\/(?:LibraryTab|library-items|use-library-file-actions))\.tsx?$/,
    files: ["server/routes/bot-library.test.ts", "server/bot-library.test.ts", "src/components/bot-panel/LibraryTab.dom.test.ts", "src/components/bot-panel/library-items.test.ts"] },
  { source: /^src\/components\/(?:RoutineRunCard|RoutineRecordAction|routine-interaction|QuestionCard|ToolApprovalCard)\.(?:tsx?|css)$/,
    files: ["src/components/ChatView.automation.test.ts", "src/components/QuestionCard.navigation.dom.test.ts", "src/components/ToolApprovalCard.dom.test.ts", "src/components/OptionsCardRow.test.ts"] },
  { source: /^(?:shared\/routine-request|server\/(?:routine-(?:change|requests|request-schemas|decision)|direct-apply|drivers\/(?:agents-call-triggers|pi-tool-review))|src\/components\/(?:ApprovalCard|PendingApproval|RoutineChangeCard))\.tsx?$/,
    files: ["server/routine-change.e2e.test.ts", "server/routine-requests.test.ts", "server/routine-batch.e2e.test.ts", "server/routine-app-actions.test.ts", "server/routine-app-actions.e2e.test.ts", "server/peer-checkin.e2e.test.ts", "server/active-routines-context.e2e.test.ts", "server/full-access-workflows.e2e.test.ts", "src/components/ApprovalCard.test.ts"] },
  { source: /^(?:shared\/welink-cli-install\.|src\/components\/CompanyCliControls\.|server\/routes\/native-office\.)/,
    files: ["server/codehub/component.test.ts", "server/codehub/connection.e2e.test.ts", "server/native-office/welink-cli-selection.test.ts", "src/components/CodeHub.dom.test.ts", "src/components/NativeOfficeCard.dom.test.ts"] },
  { source: /^(?:server\/(?:(?:routes\/)?routine-state|routines|routine-file|workspace-backup-team-private|agents-turn|drivers\/agents-(?:routine-state|catalog-profile|catalog|bridge|call|mcp-env))|src\/components\/(?:RoutineCalendarPage|routines\/RoutineStatePanel))\.tsx?$/,
    files: ["server/workspace-backup-team-private.test.ts", "server/routine-state.test.ts", "server/routine-state.e2e.test.ts", "server/routines.test.ts", "server/drivers/agents-bridge.test.ts", "server/drivers/agents-tool-groups.test.ts", "src/components/routines/RoutineStatePanel.dom.test.ts"] },
  { source: /^(?:server\/(?:desktop-apps\/codeai-(?:chat|connection|coding|window)|testing\/fake-codeai|routes\/codeai)|shared\/(?:application-task|codeai)|src\/lib\/application-sessions)\.ts$/,
    files: ["server/desktop-apps/codeai.test.ts", "server/desktop-apps/codeai-window.test.ts", "server/codeai.e2e.test.ts", "server/host/application-task.test.ts", "src/lib/application-sessions.test.ts", "src/components/ApplicationSessions.dom.test.ts", "src/components/CodeAICard.dom.test.ts"] },
  { source: /^(?:server\/(?:connector-capabilities|host\/message-pages)|shared\/application-task|src\/lib\/application-sessions)\.ts$/,
    files: ["server/connector-capabilities.office.test.ts", "server/native-office/weclaw-permissions.e2e.test.ts", "server/host/application-task.test.ts", "src/lib/application-sessions.test.ts", "src/components/ApplicationSessions.dom.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"] },
  { source: /^(?:shared\/hosted-mcp|server\/(?:auto-approve|mcp-http|mcp-remote-proxy|bot-box\/broker-mcp|drivers\/(?:claude|chat-mcp-tools|openai-chat)))\.ts$/,
    files: ["server/auto-approve.test.ts", "server/connector-packages/hosted.test.ts", "server/connector-capabilities.office.test.ts", "server/mcp-remote-proxy.test.ts", "server/bot-box/broker-mcp.test.ts", "server/drivers/chat-mcp-tools.test.ts", "server/drivers/claude.test.ts", "server/drivers/openai-chat.test.ts", "src/components/ToolApprovalCard.dom.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"] },
  { source: /^server\/(?:email\/host|im-channels\/private-channel)\.ts$/,
    files: ["server/email/host.test.ts", "server/im-channels/connector-switch.test.ts", "server/im-channel-status.e2e.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"] },
  { source: /^(?:connector-sources\/apps\/[^/]+\/connectors\/(?:cli|desktop)\/(?:adapter\.js|package\.json)|server\/(?:native-session-(?:mapping|title)|dsh-(?:history-worker|session-transcript)|connector-packages\/(?:adapter|store))\.ts)$/,
    files: ["server/connector-packages/native-isolation.test.ts", "server/native-history-mapping.test.ts", "server/dsh-conversations.test.ts", "server/desktop-apps/codeai.test.ts", "server/desktop-apps/peer-bridge.test.ts", "server/desktop-apps/workbuddy-local.test.ts"] },
  { source: /^(?:connector-sources\/apps\/|server\/(?:connector-packages\/(?:adapter|store|host|runtime|format)|native-office\/tmeet|email\/host|im-channels\/adapter|mcp-http)\.ts$)/,
    files: ["server/connector-packages/hosted-isolation.test.ts", "server/connector-packages/script-isolation.test.ts"] },
  { source: /^src\/components\/(?:ServiceConnectionDetail|AppConnectionDetail|DesktopConnections|ConnectionDetail|McpAppDetails|McpServersPanel|EmailCard|ImChannelCard|NativeOfficeCard|CodeHub)\.(?:tsx|css)$/,
    files: ["src/components/PluginsPanel.native.test.ts", "src/components/McpServersPanel.hosted.test.ts", "src/components/EmailCard.dom.test.ts", "src/components/ImChannelCard.dom.test.ts", "src/components/NativeOfficeCard.dom.test.ts", "src/components/CodeHub.dom.test.ts", "src/components/EnterpriseConnectorPackage.dom.test.ts"] },
  { source: /^(?:server\/routes\/local-ai-sessions\.ts|src\/components\/(?:LocalConnectionDetail|LocalSessionDialog|LocalAiConnectedSessions|LocalAiSessionsDesk|NativeCliSettings|NativeCliAppCard|AppConnectionDetail|ConnectionDetail|DesktopConnections|PluginsPanel)\.(?:tsx|css))$/,
    files: ["server/routes/local-ai-sessions.test.ts", "src/components/PluginsPanel.native.test.ts", "src/components/LocalAiConnectedSessions.dom.test.ts", "src/components/NativeCliSettings.dom.test.ts", "src/components/DesktopAppCard.dom.test.ts", "src/components/CodexConnectionDetail.dom.test.ts"] },
  { source: /^(?:connector-sources\/apps\/codex\/connectors\/(?:cli|desktop)\/(?:adapter\.js|package\.json)|server\/(?:codex-(?:adapter|conversations)|coding-overview|native-cli-(?:control|apps)|connector-adapter\.worker|connector-packages\/(?:adapter|store))\.ts)$/,
    files: ["server/codex-adapter.test.ts", "server/connector-packages/codex-isolation.test.ts", "server/native-cli-control.e2e.test.ts", "server/codex-conversations.test.ts", "server/coding-overview.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"] },
  { source: /^(?:server\/(?:codex-(?:capabilities|conversations)|coding-jobs|native-cli-apps|drivers\/codex|routes\/local-ai-sessions)|src\/components\/(?:CodexCapabilities|CodexConnectionDetail|LocalAiSessionsDesk))\.tsx?$/,
    files: ["server/codex-conversations.test.ts", "server/codex-conversations.e2e.test.ts", "server/coding-jobs.test.ts", "server/routes/local-ai-sessions.test.ts", "src/components/PluginsPanel.native.test.ts", "src/components/CodexConnectionDetail.dom.test.ts"] },
  { source: /^server\/(?:coding-(?:action-profile|jobs|overview)|drivers\/pi-agent|codex-conversations|connector-capabilities)\.ts$/,
    files: ["server/coding-action-profile.test.ts", "server/drivers/pi-agent.test.ts", "server/connector-capabilities.test.ts", "src/components/ChatView.connector-cards.dom.test.ts"] },
  { source: /^(?:shared\/application-task|server\/(?:codex-conversations|native-cli-apps|drivers\/(?:codex|pi-agent)|testing\/fake-codex-conversations)|src\/components\/ApplicationSessions)\.tsx?$/,
    files: ["server/codex-conversations.test.ts", "server/codex-conversations.e2e.test.ts", "server/host/application-task.test.ts", "src/components/ApplicationSessions.dom.test.ts"] },
  { source: /^(?:shared\/coding-sessions|server\/(?:coding-(?:sessions|watches|observation|overview|session-evidence)|native-cli-control|native-cli-apps|codex-conversations|desktop-apps\/connector|drivers\/pi-agent)|src\/(?:lib\/application-sessions|components\/(?:ApplicationSessions|CodingSessionControls)))\.tsx?$/,
    files: ["server/coding-sessions.e2e.test.ts", "server/coding-sessions.test.ts", "server/coding-watches.test.ts", "server/coding-overview.test.ts", "src/components/ApplicationSessions.dom.test.ts", "src/lib/application-sessions.test.ts"] },
  { source: /^(?:src\/components\/(?:Sidebar|SidebarTiles|SidebarBotActivity|sidebar-thread-labels|ChatView|RoutineRunCard|RoutineTimeline|inbox\/InboxThreadReading)|server\/(?:automation-reports|routine-run-card)|shared\/routine-run)\.tsx?$/,
    files: ["src/components/Sidebar.simple-mode.test.ts", "src/components/SidebarTiles.test.ts", "src/components/sidebar-thread-labels.test.ts",
      "src/components/ChatView.automation.test.ts", "src/components/RoutineRunCard.test.ts", "src/components/inbox/InboxThreadReading.dom.test.ts"] },
  { source: /^(?:electron\/(?:main|github-mcp-network)\.mjs|server\/(?:github\/mcp-network|mcp-(?:http|probe|proxy-bypass|gate-config|remote-proxy)|host\/mcp-(?:config|url-checks)|routes\/mcp-servers|bot-box\/broker|drivers\/claude)\.ts|src\/components\/(?:McpServersPanel|McpNetworkStatus)\.tsx)$/,
    files: ["server/github/mcp-network.test.ts", "server/mcp-http.test.ts", "server/mcp-gate-config.test.ts", "server/mcp-remote-proxy.test.ts",
      "server/mcp-probe.test.ts", "server/host/mcp-url-checks.test.ts", "server/bot-box/broker-probe.test.ts", "server/bot-box/broker.test.ts", "server/bot-box/broker-mcp.test.ts", "server/routes/mcp-servers.test.ts", "src/components/McpServersPanel.hosted.test.ts", "src/components/McpServersPanel.add.test.ts"] },
  { source: /^(?:server\/(?:git\/operation-receipt|host\/message-pages|index)|shared\/(?:git-receipt|wire-tool)|src\/(?:components\/(?:GitReceiptCard|ChatView|chat-bubble)|lib\/activity-runs))\.tsx?$/,
    files: ["server/git/operation-receipt.test.ts", "server/host/message-pages.test.ts", "src/components/GitReceiptCard.dom.test.ts", "src/lib/activity-runs.test.ts", "src/components/chat-bubble.test.ts"] },
  { source: /^(?:server\/codehub\/|shared\/codehub\.|src\/components\/(?:CodeHub|Composer|PluginsPanel)\.)/,
    files: ["server/codehub/read.test.ts", "server/codehub/component.test.ts", "server/codehub/connection.e2e.test.ts", "src/components/CodeHub.dom.test.ts", "src/components/PluginsPanel.native.test.ts"] },
  { source: /^server\/(?:host\/)?folder-access\.ts$/, files: ["server/codehub/component.test.ts"] },
  { source: /^server\/drivers\/chat-images\.ts$/,
    files: ["server/drivers/chat-images.test.ts", "server/drivers/openai-compat.test.ts", "server/drivers/ollama.test.ts",
      "server/drivers/pi-agent.test.ts", "server/drivers/openai-chat-tools.test.ts"] },
  { source: /^(?:server\/(?:browser-live|browser\/(?:hold|viewers\/(?:hold|core|live-v1)))|src\/(?:lib\/browser-(?:control|stream-client|stream-v1)|components\/(?:BrowserPanel|browser\/(?:ChromeRow|StreamSurface))))\.tsx?$/,
    files: ["src/lib/browser-control.test.ts", "src/lib/browser-stream-client.test.ts", "src/lib/browser-stream-v1.test.ts", "src/components/browser/ChromeRow.test.ts",
      "src/components/browser/StreamSurface.test.ts", "src/components/BrowserPanel.test.ts", "server/browser/hold.test.ts", "server/browser-live.test.ts",
      "server/browser/viewers/core.test.ts", "server/browser/viewers/live-v1.test.ts", "server/host/login-watch.test.ts"] },
  { source: /^(?:server\/(?:tool-approval-context|drivers\/(?:pi-tool-policy|pi-tool-review)|host\/(?:login-watch|sign-in-settle|handoff-requests)|lan-login|login-fill|browser\/(?:login-observation|hold))|shared\/sign-in-request|src\/components\/(?:BrowserPanel|HandoffCard))\./,
    files: ["server/pi-tool-review.e2e.test.ts", "server/host/login-watch.test.ts", "server/host/handoff-requests.test.ts", "server/host/sign-in-settle.test.ts",
      "server/login-fill.test.ts", "server/vault/choices.test.ts", "server/browser/hold.test.ts", "src/components/BrowserPanel.test.ts", "src/components/BrowserPanel.pane.dom.test.ts"] },
  { source: /^(?:shared\/peer-work|server\/(?:routes\/threads|(?:host\/)?bot-exchange|host\/(?:ask-cards|place-inbox))|src\/(?:lib\/peer-work|state\/inbox|components\/(?:ChatView|PeerWorkRequests|SidebarBotActivity|sidebar-thread-labels|ThreadChip|inbox\/(?:InboxAnswer|use-inbox-actions))))\./,
    files: ["server/bot-exchange.e2e.test.ts", "server/bot-exchange.test.ts", "server/place-inbox.e2e.test.ts", "src/components/inbox/InboxEverywhere.dom.test.ts",
      "src/components/sidebar-thread-labels.test.ts", "src/lib/peer-work.test.ts", "src/state/always-allow-save.test.ts"] },
  { source: /^(?:shared\/welink-mail|server\/(?:native-office\/welink-mail(?:-[\w-]+)?|testing\/welink-mail))\.ts$/,
    files: ["server/native-office/welink-mail-data.test.ts", "server/native-office/welink-mail.test.ts", "server/native-office/welink-mail.e2e.test.ts", "server/email/host.test.ts"] },
  { source: /^(?:shared\/routine-request|server\/(?:routine-requests|routine-decision|routine-card-copy|drivers\/agents-(?:call-triggers|catalog))|src\/(?:components\/(?:RoutineChangeCard|TriggerCard|PendingApproval|OptionsCardRow|ApprovalCard|Composer)|lib\/automations))\./,
    files: ["server/routine-batch.e2e.test.ts", "server/routine-requests.test.ts", "server/routine-app-actions.e2e.test.ts", "server/routine-app-actions.test.ts", "server/drivers/agents-call-triggers.test.ts", "src/components/TriggerCard.test.ts", "src/components/ApprovalCard.test.ts"] },
  { source: /^(?:shared\/welink-send|server\/(?:drivers\/(?:chat-mcp-tools|openai-chat|pi-agent)|native-office\/(?:welink-send|tools|connections|welink-auth)|routes\/threads|host\/local-apps)|src\/(?:components\/(?:WeLinkSendStatus|WeLinkCommunication|CommunicationCard)|lib\/communication-card-data))\./,
    files: ["server/native-office/welink-send.test.ts", "server/native-office/welink-send.e2e.test.ts", "src/components/WeLinkCommunication.dom.test.ts"] },
  { source: /^(?:src\/(?:components\/UpdateIndicator|lib\/release-highlights)|scripts\/release\/(?:notes|publish)|announcements\/releases\.json|shared\/release-notes)/,
    files: ["src/components/UpdateIndicator.test.ts", "src/lib/release-highlights.test.ts", "src/components/announcements/AnnouncementsPage.test.ts"] },
  { source: /^server\/(?:im-channels\/private-channel|drivers\/agents-catalog|routes\/internal-mcp|index)\.ts$/,
    files: ["server/im-channel-status.e2e.test.ts"] },
  { source: /^(?:server\/(?:im-channels\/(?:feishu-send|feishu-transport|private-channel|transport)|routes\/im-channels|testing\/fake-feishu|index|contracts|drivers\/pi-agent)\.ts|src\/components\/ImChannelCard\.tsx)$/,
    files: ["server/feishu-send.e2e.test.ts", "server/im-channels/feishu.test.ts", "src/components/PluginsPanel.native.test.ts"] },
  { source: /^(?:src\/components\/(?:PluginsPanel|ImChannelCard|FeishuTables)\.tsx|server\/im-channels\/(?:feishu-base(?:-tool)?|feishu-login|feishu-transport|weixin-login|weixin|private-channel|transport)\.ts|server\/(?:routes\/im-channels|testing\/fake-im-channels)\.ts|shared\/im-channels\.ts|scripts\/(?:bundle-server|smoke-packaged-server)\.mjs)$/,
    files: ["src/components/PluginsPanel.native.test.ts", "server/routes/im-channels.test.ts", "server/im-channels/native-channels.test.ts", "server/im-channels/feishu.test.ts", "server/im-channels/feishu-base.test.ts", "server/feishu-base.e2e.test.ts", "server/im-channels/turns.test.ts"] },
  { source: /^(?:src\/(?:styles\.css|onosan-appearance\.css|lib\/skins\.ts)|electron\/skin-overlay\.cjs)$/,
    files: ["electron/skin-overlay.test.mjs", "src/lib/skins.test.ts"] },
  { source: /^server\/(?:env-path|mcp-health|mcp-probe|host\/mcp-servers-host|harness-mcp-proxy|harness-mcp-request)\.ts$/,
    files: ["server/env-path.test.ts", "server/mcp-health.test.ts", "server/host/mcp-servers-host.test.ts", "server/harness-mcp-proxy.test.ts", "server/peer-checkin.e2e.test.ts"] },
  { source: /^server\/(?:drivers\/(?:welink-scan|welink-read-budget|chat-mcp-tools)|routine-state|native-office-mcp|native-office\/(?:tools|enterprise|welink-messages|welink-query-policy)|testing\/welink-query|connector-packages\/(?:host|runtime))\.ts$/,
    files: ["server/drivers/welink-scan.test.ts", "server/drivers/welink-read-budget.test.ts", "server/native-office/welink-messages.test.ts", "server/native-office/welink-messages.e2e.test.ts", "server/routine-state.test.ts"] },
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

const scopedChecks = [
  { source: /^src\/(?:components\/(?:SidebarConnectApps|SidebarConnectorUpdatePopover)\.tsx|lib\/use-network-environment\.ts)$/,
    files: ["src/components/SidebarConnectApps.test.ts", "src/components/SidebarConnectApps.dom.test.ts", "src/components/SidebarConnectApps.updates.dom.test.ts",
      "src/components/Sidebar.simple-layout.test.ts", "src/lib/connector-updates.test.ts", "src/components/PluginsPanel.updates-intent.dom.test.ts", "src/components/BatchUpgrade.dom.test.ts"] },
  { source: /^src\/components\/(?:ApplicationSessions|use-row-menu|bot-panel\/PanelShell)\.tsx$/,
    files: ["src/components/ApplicationSessions.dom.test.ts", "src/lib/application-sessions.test.ts", "src/components/bot-panel/PanelShell.dom.test.ts"] },
  { source: /^src\/components\/use-row-menu\.tsx$/,
    files: ["src/components/bot-panel/LibraryTab.dom.test.ts", "src/components/AttachmentPreview.test.ts", "src/components/AttachmentPreview.refusal.test.ts"] },
  { source: /^src\/components\/bot-panel\/PanelShell\.tsx$/,
    files: ["src/components/BotSettingsDialog.escape.test.ts", "src/components/BotSettingsDialog.library.test.ts", "src/components/bot-panel/SettingsPage.approval.dom.test.ts"] },
  { source: /^src\/locales\/(?:en|zh|source-hashes)\.json$/, files: ["src/lib/locale-memo.test.ts"] },
];

export function selectedContracts(files, scoped = true) {
  if (files === null) return Object.keys(CONTRACTS);
  if (unclassifiedSources(files, scoped).length) return Object.keys(CONTRACTS);
  return Object.entries(CONTRACTS).filter(([, group]) => files.some(file => group.source.test(file) || group.files.includes(file))).map(([name]) => name);
}

const testFile = /(?:\.test\.[cm]?[jt]sx?|\.node-test\.mjs)$/;
const sourceFile = /^(?:(?:src|server|shared|electron|native|scripts)\/|(?:package\.json|pnpm-lock\.yaml|vitest\.[^/]+|tsconfig[^/]*\.json|electron-builder[^/]*\.yml)$)/;

export const needsDependencyDiscovery = files => (files ?? []).some(file => sourceFile.test(file));

export function unclassifiedSources(files, scoped = true) {
  return (files ?? []).filter(file => sourceFile.test(file) && !testFile.test(file) &&
    !(scoped && scopedChecks.some(rule => rule.source.test(file))) &&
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

export function preflightSteps(files, base, platform = process.platform, changedFiles = files, relatedTests = [], scoped = true) {
  const groups = selectedContracts(files, scoped);
  const rules = scoped ? [...impactChecks, ...scopedChecks] : impactChecks;
  const impact = rules.filter(rule => files === null || files.some(file => rule.source.test(file)));
  const selected = [...new Set([...groups.flatMap(name => CONTRACTS[name].files), ...impact.flatMap(rule => rule.files),
    ...(changedFiles ?? []).filter(file => testFile.test(file) && !file.endsWith(".node-test.mjs")), ...relatedTests])]
    .filter(file => !CI_CONTRACTS.includes(file) && !SOURCE_GUARDS.some(guard => guard === file || (guard.endsWith("/") && file.startsWith(guard))));
  const routine = selected.filter(file => file === "server/automation-reports.e2e.test.ts" || file === "server/main-thread.e2e.test.ts");
  const affected = selected.filter(file => !routine.includes(file));
  const nodeTests = (changedFiles ?? []).filter(file => file.endsWith(".node-test.mjs") && !RELEASE_TOOL_TESTS.includes(file) && !(groups.includes("feedback") && FEEDBACK_TESTS.includes(file)));
  const updateLocks = "electron/update-locks.node-test.mjs";
  const childLaunch = "electron/server-child-launch.node-test.mjs";
  if (!nodeTests.includes(childLaunch) && (!files || files.some(file => /^electron\/(?:main|server-child-launch)\.mjs$/.test(file))))
    nodeTests.push(childLaunch);
  if (platform === "win32" && !nodeTests.includes(updateLocks) && (!files || files.some(file =>
    /^(?:server\/desktop-apps\/workbuddy-(?:bridge|pipe-worker)\.ts|native\/file-guard\/Program\.cs|electron\/(?:main|cua|update-stage|update-ready|update-work)\.mjs|scripts\/release\/(?:update-stage\.nsh|(?:verify-upgrade|upgrade-companion)\.mjs))$/.test(file)))) nodeTests.push(updateLocks);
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
    ...(routine.length ? [{ name: "routine-contracts", command: "pnpm", args: ["exec", "vitest", "run", ...routine] }] : []),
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

export function requiredConsumers(relatedTests, matrix) {
  if (!fullWindowsMatrix(matrix)) return relatedTests;
  const priority = new Set(priorityFlows.flatMap(rule => rule.files));
  return relatedTests.filter(file => priority.has(file));
}

export function phaseSteps(steps, phase, migration) {
  if (phase === "full") return steps;
  if (phase !== "quick" && phase !== "contracts") throw new Error("Unknown preflight phase.");
  const boundary = steps.findIndex(step => step.name === "source-guards");
  if (boundary < 0) throw new Error("Missing source guards.");
  if (phase === "quick") return steps.slice(0, boundary + 1);
  const contracts = steps.slice(boundary + 1);
  if (migration) {
    const [node, flag, ...files] = migration.split(/\s+/);
    if (node !== "node" || flag !== "--test" || !files.length || files.some(file => !/^[\w./-]+\.mjs$/.test(file))) throw new Error("Unexpected test:migration command.");
    const covered = new Set(contracts.flatMap(step => step.command === "node" ? step.args : []));
    const remaining = files.filter(file => !covered.has(file));
    if (remaining.length) contracts.push({name: "migration", command: "node", args: ["--test", ...remaining]});
  }
  return contracts;
}

export function runPreflight({ files, changedFiles = files, base, fallback, candidate, dirty, root, reportFile, run, discover, platform = process.platform, matrix, phase = "full", migration, partition }) {
  const report = { candidate, base: base ?? null, fallback, dirty, phase, platform, node: process.version, arch: process.arch, groups: selectedContracts(files),
    changedFiles, unclassifiedSources: unclassifiedSources(files), relatedTests: [], relatedInWindowsMatrix: fullWindowsMatrix(matrix), workers: Number(process.env.AI_BOT_VITEST_WORKERS) || 1, startedAt: new Date().toISOString(), status: "running", steps: [] };
  mkdirSync(dirname(reportFile), { recursive: true });
  const save = () => writeFileSync(reportFile, JSON.stringify(report, null, 2) + "\n");
  try {
    if (phase !== "quick" && base && needsDependencyDiscovery(changedFiles)) {
      if (!discover) throw new Error("Dependency test discovery is required for source changes.");
      report.relatedTests = discover(base);
      if (!Array.isArray(report.relatedTests) || report.relatedTests.some(file => typeof file !== "string" || !testFile.test(file) || file.split("/").includes("..") || file.startsWith("/"))) {
        throw new Error("Invalid dependency test selection.");
      }
    }
    const existingChanges = changedFiles?.filter(file => existsSync(resolve(root, file))) ?? null;
    const steps = preflightSteps(files, base, platform, existingChanges, requiredConsumers(report.relatedTests, matrix));
    const checks = phaseSteps(steps, phase, migration);
    if (partition && phase !== "contracts") throw new Error("Only the CI contracts phase may be partitioned.");
    for (const step of partition ? partition(checks) : checks) {
      for (const file of step.args.filter(arg => /\.test\.[cm]?[jt]sx?$|\.node-test\.mjs$/.test(arg))) {
        if (!existsSync(resolve(root, file))) throw new Error(`Preflight test is missing: ${file}`);
      }
      const entry = { ...step, status: "running", startedAt: new Date().toISOString() };
      report.steps.push(entry);
      save();
      console.log(`PREFLIGHT ${step.name}`);
      try { run(step.command, step.args); entry.status = "passed"; }
      catch (error) { entry.status = "failed"; entry.error = error.message; throw error; }
      finally {
        entry.finishedAt = new Date().toISOString();
        entry.durationMs = Date.parse(entry.finishedAt) - Date.parse(entry.startedAt);
        save();
      }
    }
    report.status = phase === "full" ? "passed" : "phase-passed";
    return report;
  } catch (error) { report.status = "failed"; report.error = error.message; throw error; }
  finally {
    report.finishedAt = new Date().toISOString();
    report.elapsedMs = Date.parse(report.finishedAt) - Date.parse(report.startedAt);
    save();
    const history = resolve(dirname(reportFile), "history");
    mkdirSync(history, {recursive: true});
    const name = [candidate, phase, Date.parse(report.startedAt)].join("-");
    writeFileSync(resolve(history, name + ".json"), JSON.stringify({
      candidate, phase, startedAt: report.startedAt, elapsedMs: report.elapsedMs, status: report.status,
      run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
      steps: report.steps.map(({name, status, durationMs}) => ({name, status, durationMs})), error: report.error,
    }, null, 2) + "\n", {flag: "wx"});
  }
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
    .map(file => relative(root, resolve(root, file)).replaceAll("\\", "/")).sort();
}

async function main() {
  const { values } = parseArgs({ options: { base: { type: "string" }, all: { type: "boolean" }, report: { type: "string" }, "windows-matrix": {type: "string"},
    phase: {type: "string"}, input: {type: "string"}, "before-push": {type: "boolean"} } });
  const phase = values.phase || process.env.AI_BOT_PREFLIGHT_PHASE || "full";
  const root = resolve(import.meta.dirname, "../..");
  const git = args => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr || result.error?.message || "git failed");
    return result.stdout;
  };
  const candidate = git(["rev-parse", "HEAD"]).trim();
  const dirty = git(["status", "--porcelain"]).trim() !== "";
  if (values.input) {
    if (dirty) throw new Error("Check the reviewed handoffs on a clean candidate.");
    const {inspectHandoffs} = await import("./handoff.mjs");
    const {verifyNotes} = await import("./notes.mjs");
    const input = resolve(root, values.input);
    const receipts = JSON.parse(readFileSync(input, "utf8")).handoffs.map(file => resolve(dirname(input), file));
    const {version} = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
    await verifyNotes(root, version, receipts);
    const reviewed = JSON.parse(readFileSync(resolve(root, "docs/operations/release-notes.json"), "utf8"));
    await inspectHandoffs({root, candidate, base: reviewed.base, receipts});
    console.log("Reviewed release notes and handoff files match. Windows proof remains required.");
  }
  let base = values.base || process.env.AI_BOT_PREFLIGHT_BASE;
  if (values["before-push"] && !values.base) {
    base = git(["ls-remote", "--exit-code", "origin", "refs/heads/main"]).split(/\s/)[0];
    if (!/^[a-f0-9]{40}$/.test(base)) throw new Error("Cannot identify the push baseline.");
  }
  if (base && /^0+$/.test(base)) base = undefined;
  if (!base && !process.env.CI) {
    try { base = git(["describe", "--tags", "--match", "v*", "--abbrev=0", "HEAD"]).trim(); } catch { base = undefined; }
  }
  const changes = preflightChanges(git, base, values.all || process.env.AI_BOT_PREFLIGHT_ALL === "true");
  if (values["before-push"] && !changes.base) throw new Error("Fetch the actual main baseline before checking a release push.");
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
  const reportFile = resolve(root, values.report || ".aibot-scratch/verify-evidence/release-preflight/" + (phase === "full" ? "report" : phase) + ".json");
  const discover = changedBase => discoverRelatedTests({root, base: changedBase, reportFile});
  const matrixText = values["windows-matrix"] || process.env.AI_BOT_PREFLIGHT_MATRIX;
  const matrix = matrixText ? JSON.parse(matrixText) : undefined;
  if (values["windows-matrix"] && !fullWindowsMatrix(matrix)) throw new Error("A complete eight-shard Windows matrix is required.");
  const migration = phase === "contracts" ? JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).scripts["test:migration"] : undefined;
  if (phase === "contracts" && !migration) throw new Error("Missing migration suite.");
  let partition;
  if (phase === "contracts" && process.env.AI_BOT_CONTRACT_SHARD) {
    const {splitContracts} = await import("./contract-shards.mjs");
    partition = steps => splitContracts(steps, root, Number(process.env.AI_BOT_CONTRACT_SHARD), process.env.GITHUB_OUTPUT);
  }
  runPreflight({ ...changes, candidate, dirty, root, run, discover, reportFile, matrix, phase, migration, partition });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
