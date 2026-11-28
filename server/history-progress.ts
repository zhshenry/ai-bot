// Adapted from Rakazo (Apache-2.0), commit 1b3a8b826f6a771a3b17f1e3992397f15d236b04:
// packages/adapters/src/runtime/context/history-compaction.ts. Modified: extracted the contiguous-sequence
// check from selectCompactedHistory and share the batch cursor with AI Bot history segments.
// License and source details: third_party/rakazo/.

export function nextCompactionBatchRange(historyCompactedUpToSeq: number | null, batchSize: number): { fromSeqExclusive: number; take: number } {
  return { fromSeqExclusive: historyCompactedUpToSeq ?? -1, take: batchSize };
}

export function historyContinuesAfter(cursor: number, sequence: readonly number[]): boolean {
  for (let index = 0; index < sequence.length; index += 1) {
    if (sequence[index] !== cursor + index + 1) return false;
  }
  return true;
}
