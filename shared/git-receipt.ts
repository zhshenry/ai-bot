/** A local Git result verified against the task's working copy. Only the bounded display snapshot travels with the step. */
export type GitReceipt = {
  platform: "GitHub" | "CodeHub";
  repo: string;
  from: string;
  to: string;
} & ({
  kind: "pull" | "push";
  before: string;
  after: string;
  commits: { id: string; title: string }[];
  commitCount: number;
  files: { path: string; added: number | null; removed: number | null }[];
  fileCount: number;
  added: number;
  removed: number;
} | {
  kind: "conflict";
  paths: string[];
  fileCount: number;
});
