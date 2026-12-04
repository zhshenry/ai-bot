/** Stored alongside a harness summary. Byte counts are not provider token counts; usage is present only when reported. */
export interface CompactionStats {
  mode: "model" | "segmented" | "excerpts";
  sourceBytes: number;
  inputBudgetBytes: number;
  segments: number;
  calls: number;
  promptBytes: number;
  summaryBytes: number;
  elapsedMs: number;
  fallback?: "unavailable" | "timeout" | "error" | "invalid" | "budget";
  usage: Array<{ model: string; input?: number; output?: number; cachedInput?: number; costUsd?: number }>;
  tokensBeforeSource?: "provider" | "bytes/4";
  replayBytes?: number;
  /** First context measurement reported by the resumed turn, which may include its reply. */
  tokensAfter?: number;
  contextWindow?: number;
}
