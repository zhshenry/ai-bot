import { z } from "zod";
import type { WireTool } from "./wire-tool.ts";

const state = z.enum(["running", "waitingForApproval", "waitingForUser", "waiting", "idle", "unknown"]);
const session = z.object({
  title: z.string().optional(), project: z.string().optional(), state,
  evidence: z.enum(["original-runtime", "shared-local-server", "saved-history"]),
}).transform(row => ({
  title: row.title?.slice(0, 100),
  project: row.project?.split(/[\\/]/).filter(Boolean).at(-1)?.slice(0, 60),
  state: row.evidence === "saved-history" ? "unknown" as const : row.state,
}));
const main = z.intersection(session, z.object({ children: z.array(session).max(20).optional() }));
const source = z.object({
  application: z.enum(["codex", "codex-desktop"]),
  observedAt: z.iso.datetime(), complete: z.boolean(),
  sessions: z.array(main).max(20), unattachedChildren: z.array(session).max(20).optional(),
}).refine(row => row.sessions.reduce((n, item) => n + (item.children?.length ?? 0), row.unattachedChildren?.length ?? 0) <= 20);

/** A bounded, read-only observation. It carries no control targets, conversation IDs or absolute project paths. */
export type CodexOverview = { partial: boolean; sources: z.infer<typeof source>[] };

export function codexOverviewSnapshot(tool: Pick<WireTool, "name" | "ok" | "input" | "output">): CodexOverview | undefined {
  if (!tool.ok || !tool.input || !tool.output || !["codex_threads", "coding_threads"].includes(tool.name)) return;
  try {
    const query = JSON.parse(tool.input);
    if (query?.action !== "overview" || !["codex", "codex-desktop", "all"].includes(query.application)) return;
    const result = JSON.parse(tool.output);
    if (!Array.isArray(result?.sources) || result.sources.length > 32) return;
    const sources = result.sources.filter((row: { application?: string }) =>
      (row?.application === "codex" || row?.application === "codex-desktop") && (query.application === "all" || row.application === query.application));
    const parsed = z.array(source).min(1).max(2).safeParse(sources);
    if (!parsed.success || new Set(parsed.data.map(row => row.application)).size !== parsed.data.length) return;
    const partial = result.coverage?.complete !== true || parsed.data.some(row => !row.complete ||
      row.sessions.some(item => item.state === "unknown" || item.children?.some(child => child.state === "unknown")) ||
      row.unattachedChildren?.some(child => child.state === "unknown"));
    return { partial, sources: parsed.data };
  } catch { return; }
}
