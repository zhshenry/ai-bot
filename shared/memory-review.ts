export const reviewReasons = ["rename", "configuration", "event", "vague", "duplicate", "progress"] as const;
export const reviewEdits = ["merge", "shorten", "update"] as const;

export interface MemoryEdit {
  kind: typeof reviewEdits[number];
  lines: number[];
  after: string;
  proof: string;
}

export interface MemorySuggestion {
  line: number;
  text: string;
  reason: typeof reviewReasons[number] | typeof reviewEdits[number];
  edit?: MemoryEdit;
  others?: string[];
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
  edited: number;
  remaining: number;
}
