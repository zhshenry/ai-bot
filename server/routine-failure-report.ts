import { failureShape, outcomesNewestFirst } from "./routine-outcomes.ts";
import type { RoutineRun } from "./routines.ts";
import { serverLine, type ServerLineKey } from "./server-lines.ts";

const githubTools = new Map<string, ServerLineKey>([
  ["mcp__github__list_commits", "server.runs.githubCommits"],
  ["mcp__github__list_tags", "server.runs.githubTags"],
  ["mcp__github__list_releases", "server.runs.githubReleases"],
]);

export function failureReport(run: RoutineRun, detail: string, language: string | undefined, unverified: boolean): string {
  if (!run.approvalTimeout) return detail;
  const { tool = "", waitedMs } = run.approvalTimeout;
  const key = githubTools.get(tool);
  const name = tool.replace(/^mcp__[^_]+__/, "");
  const label = key ? serverLine(language, key) : /^[\w.-]{1,80}$/.test(name) ? name : serverLine(language, "server.runs.operation");
  const minutes = Math.round(waitedMs / 60_000);
  const reason = serverLine(language, waitedMs >= 60_000 ? "server.runs.approvalMinutes" : "server.runs.approvalExpired", { tool: label, minutes });
  const next = serverLine(language, unverified ? "server.runs.verifyTask" : "server.runs.approvalNext");
  return [reason, next, detail !== run.error && detail.includes("runs in a row failed.") ? serverLine(language, "server.runs.slowed") : ""].filter(Boolean).join(" ");
}

function shape(run: RoutineRun) {
  return run.approvalTimeout?.tool ? "approval:" + run.approvalTimeout.tool : failureShape(run.error ?? "");
}

export function routineEscalation(run: RoutineRun, runs: RoutineRun[]) {
  const eligible = (item: RoutineRun) => item.target === "bot" && !item.webhookId && !item.eventSource &&
    item.resultMode !== "silent" && item.deliver !== "brief" && !!item.threadId && !item.partial;
  if (!eligible(run) || run.status !== "failed" || !shape(run)) return;
  const same = (item: RoutineRun) => item.status === "failed" && eligible(item) && shape(item) === shape(run);
  const before = outcomesNewestFirst(runs, run.routineId, run.id);
  const since = (run.finishedAt ?? run.createdAt) - 3_600_000;
  const latest = new Map<string, RoutineRun>();
  for (const item of runs) {
    const time = item.finishedAt ?? item.createdAt;
    if (item.id === run.id || time < since || (item.status !== "completed" && item.status !== "failed")) continue;
    const old = latest.get(item.routineId);
    if (!old || time > (old.finishedAt ?? old.createdAt)) latest.set(item.routineId, item);
  }
  const affected = new Set([...latest.values()].filter(same).map(item => item.botId));
  if ([...affected].some(id => id !== run.botId)) {
    if (!affected.has(run.botId) && affected.size === 1) return { other: [...affected][0] };
    return;
  }
  if (before.length >= 2 && before.slice(0, 2).every(same) && (!before[2] || !same(before[2]))) return { other: null };
}
