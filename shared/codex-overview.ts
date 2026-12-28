import { z } from "zod";
import type { WireTool } from "./wire-tool.ts";

const state = z.enum(["running", "waitingForApproval", "waitingForUser", "waiting", "idle", "unknown"]);
const application = z.enum([
  "codex", "codex-desktop", "claude", "claude-desktop", "grok", "cursor", "cursor-desktop",
  "pi", "hermes", "deepseek", "deepseek-desktop", "trae-cn", "qoder-cn", "workbuddy-code",
  "workbuddy-desktop", "codeai-desktop",
]);
const session = z.object({
  title: z.string().optional(), project: z.string().optional(), state,
  evidence: z.enum(["original-runtime", "shared-local-server", "saved-history"]),
}).transform(row => ({
  title: row.title?.slice(0, 100),
  project: row.project,
  state: row.evidence === "saved-history" ? "unknown" as const : row.state,
}));
const main = z.intersection(session, z.object({ children: z.array(session).max(20).optional() }));
const source = z.object({
  application,
  timedOut: z.literal(true).optional(),
  observedAt: z.iso.datetime(), complete: z.boolean(),
  sessions: z.array(main).max(20), unattachedChildren: z.array(session).max(20).optional(),
}).refine(row => row.sessions.reduce((n, item) => n + (item.children?.length ?? 0), row.unattachedChildren?.length ?? 0) <= 20);

/** A bounded, read-only observation. It carries no control targets, conversation IDs or absolute project paths. */
export type CodexOverview = { partial: boolean; sources: z.infer<typeof source>[] };

export function overviewGroups(sources: CodexOverview["sources"]) {
  const groups = new Map<string, CodexOverview["sources"]>();
  for (const item of sources) {
    const id = item.application.replace(/-(desktop|code)$/, "");
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

function labelFolders(sources: CodexOverview["sources"]) {
  for (const group of overviewGroups(sources).values()) {
    const names = new Map<string, string>(), used = new Set<string>();
    for (const item of group) {
      for (const row of [...item.sessions, ...item.sessions.flatMap(main => main.children ?? []), ...(item.unattachedChildren ?? [])]) {
        const path = row.project?.replaceAll("\\", "/").replace(/\/+$/, "");
        const leaf = path?.split("/").at(-1)?.trim().slice(0, 60);
        row.project = undefined;
        if (!path || !leaf || /^[A-Za-z]:$/.test(leaf)) continue;
        if (!names.has(path)) {
          let name = leaf;
          for (let i = 2; used.has(name); i++) name = leaf + " (" + i + ")";
          names.set(path, name);
          used.add(name);
        }
        row.project = names.get(path);
      }
    }
  }
}

export function codexOverviewSnapshot(tool: Pick<WireTool, "name" | "ok" | "input" | "output">): CodexOverview | undefined {
  if (!tool.ok || !tool.input || !tool.output || !["codex_threads", "coding_threads"].includes(tool.name)) return;
  try {
    const query = JSON.parse(tool.input);
    if (query?.action !== "overview" || (query.application !== "all" && !application.safeParse(query.application).success)) return;
    const result = JSON.parse(tool.output);
    if (!Array.isArray(result?.sources) || result.sources.length > 32) return;
    const sources: CodexOverview["sources"] = [];
    let skipped = false;
    for (const raw of result.sources) {
      if (query.application !== "all" && raw?.application !== query.application) continue;
      if (tool.name === "codex_threads" && !["codex", "codex-desktop"].includes(raw?.application)) continue;
      const parsed = source.safeParse(raw);
      if (!parsed.success) { skipped = true; continue; }
      const item = parsed.data;
      if (sources.some(row => row.application === item.application)) return;
      if (Array.isArray(raw.gaps) && raw.gaps.includes("history:timeout")) item.timedOut = true;
      sources.push(item);
    }
    if (!sources.length) return;
    labelFolders(sources);
    const partial = skipped || result.coverage?.complete !== true || sources.some(row => !row.complete ||
      row.sessions.some(item => item.state === "unknown" || item.children?.some(child => child.state === "unknown")) ||
      row.unattachedChildren?.some(child => child.state === "unknown"));
    return { partial, sources };
  } catch { return; }
}
