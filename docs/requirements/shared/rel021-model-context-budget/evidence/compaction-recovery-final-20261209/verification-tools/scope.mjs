export const sources = [
  "server/chat-notices.ts", "server/compaction-checkpoint.ts", "server/compaction-summary.ts", "server/contracts.ts",
  "server/drivers/pi-agent.ts", "server/drivers/pi-compaction.ts", "server/drivers/pi-context-budget.ts", "server/first-reply-rescue.ts",
  "server/index.ts", "server/room-turn-timeout.ts", "server/routine-recovery.ts", "server/thread-events.ts",
  "shared/compaction.ts", "shared/runtime-events.ts", "src/lib/friendly-activity.ts", "src/lib/live-activity.ts", "src/state/turn-status.ts",
  "src/locales/en.json", "src/locales/zh.json",
];
export const tests = [
  "server/compaction-recovery.test.ts", "server/drivers/pi-compaction.test.ts", "server/pi-compaction-recovery.e2e.test.ts",
  "server/drivers/pi-agent.test.ts", "server/first-reply-rescue.test.ts", "server/host/chief-notices-retry.test.ts",
  "server/room-turn-timeout.test.ts", "server/thread-events.test.ts", "src/lib/friendly-activity.test.ts",
  "src/lib/live-activity.test.ts", "src/state/turn-status.test.ts", "server/routine-recovery.test.ts",
];
export const documents = [
  "docs/requirements/README.md", "docs/requirements/shared/rel016-context-compaction-fidelity/tasks.md",
  "docs/requirements/shared/rel021-model-context-budget/proposal.md", "docs/requirements/shared/rel021-model-context-budget/compaction-recovery-20261209.md",
];
export const languageKeys = ["chat.notice.contextSummary", "serverError.model.contextSummaryTimeout", "serverError.model.contextSummaryInvalid",
  "serverError.model.contextSummaryPaused", "chat.activity.summaryParts", "chat.activity.summaryMerging"];
export const evidence = "docs/requirements/shared/rel021-model-context-budget/evidence/compaction-recovery-final-20261209";
export const handoff = "docs/requirements/shared/rel021-model-context-budget/evidence/compaction-recovery-handoff-20261209-attempt-2";
