import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { CompactionStats } from "../../shared/compaction.ts";
import { draftSummary, type SummaryEntry } from "../compaction-summary.ts";
import { compactionCheckpoint } from "../compaction-checkpoint.ts";
import { serverVersion } from "../environment.ts";
import type { ProviderInstance } from "../contracts.ts";
import { PiContextBudgetError } from "./pi-context-budget.ts";

export function piCompaction(options: {
  dataDir: string; session: string; threadId: string; turnId: string; ephemeral?: boolean; reset?: boolean; automatic: boolean;
  scope(): string; budget(): number; window(): number; model: string;
  generateText: NonNullable<ProviderInstance["generateText"]>;
  report(stats: CompactionStats): void;
  usage(usage: CompactionStats["usage"][number]): void;
  summarizing(active: boolean): void;
  progress(progress: { completed: number; total: number; phase: "segment" | "merge" }): void;
}) {
  const directory = join(options.dataDir, "pi-agent-compactions");
  const checkpointFile = options.ephemeral ? undefined : join(directory, `${options.session}.json`);
  if (options.reset && checkpointFile) rmSync(checkpointFile, { force: true });
  const record = (entry: object) => {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    appendFileSync(join(directory, `reports-${new Date().toISOString().slice(0, 7)}.ndjson`), JSON.stringify({ threadId: options.threadId, turnId: options.turnId, at: Date.now(), ...entry }) + "\n", { mode: 0o600 });
  };
  let recovery: ReturnType<typeof compactionCheckpoint> | undefined, clearAfterCommit = false, attemptId: string | undefined;
  return {
    async summarize(history: SummaryEntry[], signal: AbortSignal): Promise<string> {
      clearAfterCommit = false;
      const scope = options.scope();
      if (!recovery || recovery.state.scope !== scope) recovery = compactionCheckpoint(checkpointFile, scope, options.automatic);
      let report: CompactionStats | undefined;
      const summary = await draftSummary(history, { signal, contextWindow: options.window(), timeoutMs: 300_000, callTimeoutMs: 60_000,
        retryTransient: true, recovery, generateText: (prompt, input) => options.generateText(prompt, { ...input, model: options.model }),
        onSummarizing: options.summarizing, onProgress: options.progress,
        onReport: stats => {
          report = { ...stats, attemptId: randomUUID(), model: options.model, runtimeVersion: serverVersion(), contextWindow: options.budget() };
          attemptId = report.attemptId;
          for (const item of stats.usage) options.usage(item);
          record({ kind: "compaction", ...report });
          if (!signal.aborted) options.report(report);
        },
      });
      if (report?.fallback) throw new PiContextBudgetError(options.budget(), "summary", report);
      return summary;
    },
    applied() { clearAfterCommit = true;if (attemptId) record({ kind: "compaction.applied", attemptId }); },
    rejected() { if (attemptId && !clearAfterCommit) record({ kind: "compaction.not-applied", attemptId, reason: "budget" }); },
    committed() { if (clearAfterCommit) { if (attemptId) record({ kind: "compaction.saved", attemptId });recovery?.clear(); } },
    recordUsage(purpose: "main" | "review", usage: CompactionStats["usage"][number]) {
      record({ kind: "usage", purpose, model: options.model, runtimeVersion: serverVersion(), usage, reported: Boolean(usage.input || usage.output || usage.cachedInput) });
    },
  };
}
