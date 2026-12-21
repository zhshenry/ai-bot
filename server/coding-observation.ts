import { createHash } from "node:crypto";
import { nativeApp } from "../shared/native-cli.ts";
import { isPublicConnectorId } from "../shared/connector-packages.ts";
import { activeConnector } from "./connector-packages/runtime.ts";
import type { InstanceConfigMap, SendTurnInput } from "./contracts.ts";
import type { NativeCliApps } from "./native-cli-apps.ts";
import { codingSessionEvidence } from "./coding-session-evidence.ts";
import type { WatchReading, WatchTarget } from "./coding-watches.ts";
import { type CodexTarget, parseCliControl, permitsCliSessionAction, permitsCliSessionRead } from "./native-cli-control.ts";
import type { ChatToolResult } from "./drivers/chat-mcp-tools.ts";

export interface CodingReading extends WatchReading {
  codexTarget?: CodexTarget;
  project?: string;
  turnId?: string;
  controllable?: boolean;
  keys?: { jobId?: string; jobKey?: string; runtimeKey?: string; sessionKey?: string; turnId?: string };
}

function digest(values: unknown[]) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

function parse(result: ChatToolResult) {
  if (!result.ok) throw new Error("Native query unavailable");
  const body = JSON.parse(result.text);
  if (!body || typeof body !== "object") throw new Error("Invalid session result");
  return body;
}

const id = (s: unknown): s is string => typeof s === "string" && !!s.trim() && s.length <= 4096;

export async function observeCoding(apps: NativeCliApps, configs: InstanceConfigMap, parent: SendTurnInput,
  target: WatchTarget, signal: AbortSignal): Promise<CodingReading | null> {
  const { application, sessionId } = target;
  const connector = application === "cursor" ? "grok" : application;
  if (!nativeApp(application) || !isPublicConnectorId(connector) || parent.guestConfined || !parent.botId ||
      parent.botId !== target.botId || parent.threadId !== target.threadId || !permitsCliSessionRead(parent.toolScope, application)) return null;
  const valid = apps.captureSource?.(application);
  if (!valid?.()) return null;
  const config = configs[application], installed = activeConnector(connector);
  const source = digest([application, config?.driver, config?.config, config?.environment, installed?.sha256, installed?.instance]);
  const codex = application === "codex" || application === "codex-desktop";
  const identity = (...parts: unknown[]) => digest([source, sessionId, ...parts]);
  if (!sessionId) {
    if (!apps.conversations) return null;
    const seen = new Set<string>(), pages = new Set<string>();
    let cursor: string | undefined, profile: string | undefined;
    do {
      signal.throwIfAborted();
      if (!valid() || pages.size >= 10 || pages.has(cursor ?? "")) return null;
      pages.add(cursor ?? "");
      const data = parse(await apps.conversations({ application, action: "list", limit: 50, cursor }, parent, signal, true));
      if (!valid() || !Array.isArray(data.threads) || data.truncated || data.unavailable || data.complete === false) return null;
      if (codex && (!id(data.profileKey) || profile && profile !== data.profileKey)) return null;
      profile = data.profileKey;
      for (const row of data.threads) {
        if (!id(row?.id)) return null;
        seen.add(row.id);
      }
      if (data.nextCursor != null && !id(data.nextCursor)) return null;
      cursor = data.nextCursor;
    } while (cursor);
    return { identity: identity(profile), state: "idle", sessionIds: [...seen] };
  }
  const action = application === "claude" ? "background_list" : "status";
  const query = parseCliControl({ application, action, threadId: sessionId });
  if (!query || !apps.control || !permitsCliSessionAction(parent.toolScope, application, action)) return null;
  const result = await apps.control(query, parent, signal, async () => false, true);
  signal.throwIfAborted();
  if (!valid()) return null;
  const body = parse(codingSessionEvidence(result, application, action));
  if (application === "claude") {
    if (!Array.isArray(body.jobs) || !body.observation?.complete) return null;
    const matches = body.jobs.filter((job: { sessionId: string }) => job?.sessionId === sessionId);
    const job = matches[0];
    if (matches.length !== 1 || !id(job.jobId) || !id(job.jobKey) || !id(job.project)) return null;
    const state = job.state === "done" ? "completed" : job.state === "failed" ? "failed" : job.state === "stopped" ? "stopped"
      : job.state === "blocked" || job.activity === "waiting" ? (/approval|user input|permission/i.test(job.waitingFor ?? "") ? "waiting" : "unknown")
      : job.state === "working" ? "running" : "unknown";
    return { state, identity: identity(job.project, job.jobKey), controllable: true, project: job.project, turnId: job.jobId,
      keys: { jobKey: job.jobKey, jobId: job.jobId } };
  }
  const row = body.thread ?? body;
  if ((row.id ?? row.threadId) !== sessionId) return null;
  const project = row.cwd ?? row.project;
  const live = row.execution?.state;
  const state = live === "running" ? "running" : ["waitingForApproval", "waitingForUser"].includes(live) ? "waiting"
    : live === "idle" ? "idle" : "unknown";
  if (codex) {
    const shared = body.sharedRuntime?.sessions?.find((entry: { id: string }) => entry?.id === sessionId);
    const active = body.activeTurnId ?? shared?.activeTurnId;
    const last = row.latestTurn;
    const turnId = active ?? last?.id;
    if (!id(project) || !id(turnId) || !id(body.profileKey)) return null;
    const finished = last?.status === "completed" ? "completed" : last?.status === "failed" ? "failed"
      : last?.status === "interrupted" ? "stopped" : "unknown";
    return { identity: identity(body.profileKey, project, turnId), project, turnId, codexTarget: { profileKey: body.profileKey, project },
      state: active ? state : state === "running" || state === "waiting" ? "unknown" : finished,
      controllable: !!active && application === "codex" && body.canControlCurrentTurn === true, keys: { turnId } };
  }
  if (!id(row.sessionKey) || !id(row.runtimeKey) || !id(project)) return null;
  return { identity: identity(project, row.sessionKey, row.runtimeKey), state, project, controllable: true,
    keys: { sessionKey: row.sessionKey, runtimeKey: row.runtimeKey } };
}
