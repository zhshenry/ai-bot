import type { ActivityRow } from "../../shared/activity";
import type { InspectorEntry } from "../../shared/inspector";
import type { TraceDetail, TraceNode, TraceTool, TraceTurn } from "../../shared/usage-trace";
import { activityApp, activityLabel } from "./activity";
import { routineLineText } from "./activity-text";
import { t } from "./i18n";
import { toolLabel } from "./usage-trace";

export interface ExecutionStep {
  id: string;
  at: number;
  label: string;
  detail?: string;
  error?: string;
  outcome: ActivityRow["outcome"] | "interrupted";
  approved: boolean;
  icon: TraceTool["icon"];
}

export function executionTurns(nodes: readonly TraceNode[]): TraceTurn[] {
  return nodes.flatMap((node) => node.kind === "turn" ? [node, ...executionTurns(node.children)]
    : node.kind === "group" ? executionTurns(node.children) : []);
}

export function activityForTurn(row: ActivityRow, turn: TraceTurn): boolean {
  if (row.threadId !== turn.threadId) return false;
  if (row.turnId) return row.turnId === turn.turnId;
  const at = Date.parse(row.at);
  return turn.timed && at >= turn.startedAt && at <= (turn.endedAt ?? Date.now());
}

export function executionSteps(detail: TraceDetail, activity: readonly ActivityRow[]): ExecutionStep[] {
  const result: ExecutionStep[] = [];
  for (const turn of executionTurns(detail.turns)) {
    const rows = activity.filter((row) => activityForTurn(row, turn));
    const used = new Set<ActivityRow>();
    const visit = (nodes: readonly TraceNode[]) => {
      for (const node of nodes) {
        if (node.kind === "group") { visit(node.children); continue; }
        if (node.kind !== "tool") continue;
        const row = rows.filter((entry) => !used.has(entry) && entry.tool === node.name && Math.abs(Date.parse(entry.at) - node.startedAt) <= 1_000)
          .sort((a, b) => Math.abs(Date.parse(a.at) - node.startedAt) - Math.abs(Date.parse(b.at) - node.startedAt))[0];
        if (row) used.add(row);
        result.push({
          id: `${turn.id}:${node.id}`, at: node.startedAt, label: row ? `${row.app ? `${activityApp(row)} · ` : ""}${activityLabel(row)}` : toolLabel(node),
          detail: node.detail ?? (row?.summary ? routineLineText(row.summaryCode, row.summary, row.summaryParams) : undefined),
          error: node.error, icon: node.icon,
          outcome: node.running ? "running" : node.status === "error" ? "failed" : node.status === "interrupted" || node.status === "ended" ? "interrupted" : "ran",
          approved: row?.outcome === "allowed",
        });
      }
    };
    const before = result.length;
    visit(turn.children);
    for (const [index, row] of rows.entries()) {
      if (used.has(row)) continue;
      result.push({ id: `${turn.id}:activity:${index}`, at: Date.parse(row.at), label: `${row.app ? `${activityApp(row)} · ` : ""}${activityLabel(row)}`,
        detail: row.summary ? routineLineText(row.summaryCode, row.summary, row.summaryParams) : undefined,
        outcome: row.outcome, approved: row.outcome === "allowed", icon: "tool" });
    }
    if (result.length === before || (turn.status === "error" && !result.slice(before).some((step) => step.outcome === "failed"))) {
      result.push({ id: turn.id, at: turn.startedAt, label: t("execution.process"), icon: "tool", approved: false,
        outcome: turn.running ? "running" : turn.status === "error" ? "failed" : turn.status === "interrupted" || turn.status === "ended" ? "interrupted" : "ran",
        error: turn.reason });
    }
  }
  return result.sort((a, b) => a.at - b.at);
}

export interface ExecutionScope {
  turnId?: string;
  from: number;
  to?: number;
  timed: boolean;
}

export function executionEntries(entries: readonly InspectorEntry[], scope: ExecutionScope): InspectorEntry[] {
  return entries.filter((entry) => {
    if (entry.kind === "runtime" && "turnId" in entry.data && entry.data.turnId) return entry.data.turnId === scope.turnId;
    const at = Date.parse(entry.at);
    return scope.timed && at >= scope.from && at <= (scope.to ?? Date.now());
  });
}
