// Adapts Grok ACP event and stop contracts from stablyai/orca@7119ce004ee0eb4cedb3c5d793131f9c9777d453,
// src/main/acp/acp-dialects/{grok-background-tasks,grok-background-task-stop,grok-subagents,grok-subagent-stop}.ts.
// MIT License, Copyright (c) 2026 Lovecast Inc. See third_party/orca/LICENSE.
import { randomBytes, randomUUID } from "node:crypto";
import type { LocalAiNativeSession } from "../../../shared/local-ai-apps.ts";
import type { AcpVendorNotificationContext } from "./driver-hooks.ts";
import type { AcpSession, AcpTurn } from "./turn-state.ts";

type Kind = "task" | "subagent";
type Phase = "started" | "updated" | "completed" | "failed";
type Owner = { valid: () => boolean; closed: boolean };
interface Child {
  owner: Owner; session: AcpSession; turn: AcpTurn; sessionId: string; botId: string; kind: Kind; childId: string;
  token: string; pending: boolean; unsupported: boolean;
}

const ownerKey = Symbol("grokTaskOwner");
const children = new Map<string, Child>();
const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" ? value as Record<string, unknown> : {};

export function createGrokTaskOwner(id: string, valid: () => boolean) {
  const owner = { valid, closed: false };
  return {
    fields: id === "grok" ? { [ownerKey]: owner } : {},
    release() {
      owner.closed = true;
      if (id === "grok") for (const [key, row] of children) if (row.owner === owner) children.delete(key);
    },
  };
}

function live(row: Child) {
  const { session, turn } = row;
  return session.current === turn && !session.dead && !session.closing && !session.acp.closed && session.sessionId === row.sessionId
    && !turn.state.settled && !turn.state.stopped && !turn.state.cancelling && turn.turn.botId === row.botId && !turn.turn.guestConfined
    && !row.owner.closed && row.owner.valid();
}

export function grokTasks(botId: string): LocalAiNativeSession[] {
  const tasks: LocalAiNativeSession[] = [];
  for (const [id, row] of children) {
    if (row.botId !== botId || !live(row)) continue;
    const canStop = !row.pending && !row.unsupported;
    tasks.push({ id, state: "running", title: "Grok Build · " + row.kind + " · " + row.childId, canBind: false,
      canRename: false, canFork: false, canCompact: false, canOpenNative: false, canStop, ...(canStop ? { stopToken: row.token } : {}) });
  }
  return tasks;
}

export async function stopGrokTask(botId: string, id: string, token: string, check: () => void): Promise<boolean> {
  const row = children.get(id);
  if (!row || row.botId !== botId || row.token !== token || row.unsupported || row.pending || !live(row)) return false;
  row.pending = true;
  const { session, sessionId, kind, childId } = row;
  const method = kind === "task" ? "_x.ai/task/kill" : "_x.ai/subagent/cancel";
  const key = kind + "Id";
  try {
    check();
    try {
      await session.acp.request(method, {}, 3000);
    } catch (error) {
      const { code, data } = object(error);
      if (code === -32601) row.unsupported = true;
      if (code !== -32602 || kind === "subagent" && (typeof data !== "string" || !data.includes("subagentId"))) return false;
    }
    check();
    if (children.get(id) !== row || !live(row)) return false;
    const response = object(await session.acp.request(method, { sessionId, [key]: childId }, 8000));
    const result = object(response.result);
    if (response.error != null || result[key] !== childId) return false;
    const outcome = object(result.outcome).kind;
    const stopped = kind === "task" ? result.outcome === "killed" : result.cancelled === true && (outcome === undefined || outcome === "cancelled");
    const gone = kind === "task" ? ["not_found", "already_exited"].includes(String(result.outcome)) : outcome === "not_found" || outcome === "already_finished";
    if (gone || stopped) children.delete(id);
    return stopped;
  } catch (error) {
    if (object(error).code === -32601) row.unsupported = true;
    return false;
  } finally { row.pending = false; }
}

export function grokChildUpdate(method: string, data: Record<string, unknown>, ctx: AcpVendorNotificationContext) {
  const { current, session, emit, base } = ctx;
  if (!current || current.state.settled || current.state.promptSent === false || object(data._meta).isReplay || !session.sessionId || data.sessionId !== session.sessionId) return;
  const sessionId = session.sessionId;
  const turn = current;
  const owner = (turn.turn as (typeof turn.turn & { [ownerKey]?: Owner }) | undefined)?.[ownerKey];
  function record(kind: Kind, childId: unknown, phase: Phase, tokens?: unknown) {
    if (typeof childId !== "string" || !/^[a-z0-9._-]{1,128}$/i.test(childId)) return;
    const item = { ...base(turn.turnId), itemType: "tool" as const, itemId: kind + ":" + childId };
    const botId = turn.turn?.botId;
    if (botId && owner && !owner.closed && !turn.turn.guestConfined) {
      let prior: string | undefined;
      for (const [id, row] of children) {
        if (row.turn === turn && row.session === session && row.sessionId === sessionId && row.kind === kind && row.childId === childId) { prior = id; break; }
      }
      if (phase === "started") {
        if (prior || children.size >= 512) return;
        children.set("grok-task:" + randomUUID(), { owner, session, turn, sessionId, botId, childId, kind,
          token: randomBytes(32).toString("hex"), pending: false, unsupported: false });
      } else if (prior && phase !== "updated") children.delete(prior);
    }
    if (phase === "started") emit({ ...item, type: "item.started", title: "Grok " + kind });
    else if (phase === "updated") emit({ ...item, type: "item.updated", ...(typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens >= 0 ? { tokens } : {}) });
    else emit({ ...item, type: "item.completed", ok: phase === "completed" });
  }
  const update = object(data.update);
  const event = update.sessionUpdate;
  if (method !== "session/update") {
    const task = /^_?x\.ai\/(task|subagent)\/(started|start|updated|progress|completed|failed|cancelled)$/.exec(method);
    if (task) {
      const [, kind, action] = task;
      record(kind === "task" ? "task" : "subagent", kind === "task" ? data.taskId : data.subagentId ?? data.agentId,
        action.startsWith("start") ? "started" : action === "updated" || action === "progress" ? "updated" : action === "completed" ? "completed" : "failed", data.tokens_used);
      return;
    }
    if (!/^_?x\.ai\/(task_backgrounded|task_completed|subagent_spawned|subagent_progress|subagent_finished)$/.test(method) || method.split("/")[1] !== event) return;
  }
  if (event === "task_backgrounded") record("task", update.task_id, "started");
  else if (event === "task_completed") {
    const task = object(update.task_snapshot);
    record("task", task.task_id, task.explicitly_killed || task.error || task.signal != null || task.exit_code ? "failed" : "completed");
  } else if (event === "subagent_spawned") record("subagent", update.subagent_id, "started");
  else if (event === "subagent_progress") record("subagent", update.subagent_id, "updated", update.tokens_used);
  else if (event === "subagent_finished") record("subagent", update.subagent_id, update.status === "success" || update.status === "completed" ? "completed" : "failed");
  else if (event === "tool_call_update" || event === "tool_call") {
    const output = object(update.rawOutput);
    if (output.type === "BackgroundTaskStarted") record("task", output.task_id, "started");
    else if (output.type === "SubagentCompleted") record("subagent", output.subagent_id, "completed");
    else if (output.type === "TaskOutput" || output.type === "KillTask") {
      const multi = object(output.MultiResult).results;
      for (const raw of Array.isArray(multi) ? multi.slice(0, 128) : [output.Result]) {
        const task = object(raw);
        const status = task.status ?? task.outcome;
        const kind = typeof task.command === "string" && /^\[subagent[:\]]/.test(task.command) ? "subagent" : "task";
        if (status === "completed" || status === "success" || task.exit_code === 0) record(kind, task.task_id, "completed");
        else if (task.explicitly_killed || task.signal || task.exit_code || ["failed", "cancelled", "killed"].includes(String(status))) record(kind, task.task_id, "failed");
      }
    }
  }
}
