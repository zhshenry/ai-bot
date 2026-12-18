export const reviewReasons = ["rename", "configuration", "event", "vague", "duplicate", "progress"] as const;

export interface MemorySuggestion {
  line: number;
  text: string;
  reason: typeof reviewReasons[number];
}

export interface MemoryReviewGroup {
  path: string;
  hash: string;
  items: MemorySuggestion[];
  hidesWhenAllSelected: boolean;
}

export interface MemoryReviewResult {
  groups: MemoryReviewGroup[];
  skipped: number;
}

export interface MemoryCleanup {
  changes: string[];
  removed: number;
  hidden: number;
}
