import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { CompactionStats } from "../shared/compaction.ts";

export interface CompactionCheckpoint {
  version: 1;
  scope: string;
  states: Record<string, { text: string; sources: Record<string, string> }>;
  retried: boolean;
  blocked?: { key: string; reason: CompactionStats["fallback"] };
}

export interface SummaryRecovery {
  state: CompactionCheckpoint;
  save(): void;
  automatic: boolean;
}

export function compactionCheckpoint(file: string | undefined, scope: string, automatic: boolean): SummaryRecovery & { clear(): void } {
  let state: CompactionCheckpoint = { version: 1, scope, states: {}, retried: false };
  if (file) {
    try {
      const stored = JSON.parse(readFileSync(file, "utf8"));
      if (stored.version === 1 && stored.scope === scope && stored.states && typeof stored.states === "object" && !Array.isArray(stored.states)
        && typeof stored.retried === "boolean" && Buffer.byteLength(JSON.stringify(stored)) <= 1_048_576) state = stored;
    } catch {}
  }
  return { state, automatic,
    save() {
      if (!file) return;
      while (Object.keys(state.states).length > 128 || Buffer.byteLength(JSON.stringify(state)) > 1_048_576) {
        const oldest = Object.keys(state.states)[0];if (!oldest) break;delete state.states[oldest];
      }
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temporary = `${file}.${randomUUID()}.tmp`;
      try { writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });renameSync(temporary, file); }
      finally { rmSync(temporary, { force: true }); }
    },
    clear() { if (file) rmSync(file, { force: true }); },
  };
}
