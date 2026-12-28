import { isAbsolute, relative } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import { allowsTool, parseToolScope } from "../shared/tool-scope.ts";
import { codexAdapter } from "./codex-adapter.ts";
import { accountKey, codexExecution, codexProfileKey, sharedHome, codexConversation, withCodexConversationRpc, type CodexConversation } from "./codex-conversations.ts";
import { codexHome } from "./drivers/codex-identity.ts";
import { resolveClaudeConfigDir } from "./drivers/claude.ts";
import { userHome } from "./env-path.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { nativeConversationSource } from "./native-conversations.ts";
import { execCli } from "./procs.ts";
import { grokControlActions, type GrokCliControl } from "./grok-cli-control.ts";
import { hermesControlActions, type HermesCliControl } from "./hermes-cli-control.ts";
import { workbuddyControlActions, workbuddyControlQuery, type WorkBuddySessionControl } from "./desktop-apps/workbuddy-control-query.ts";
import { officeControlActions, peerControlActions, peerControlQuery, type PeerSessionControl } from "./desktop-apps/peer-control-query.ts";
import { isDesktopPeer } from "../shared/desktop-peer.ts";
import { liveControlActions, parseLiveControl, type LiveControl } from "./native-live-control.ts";

export const CODING_SESSION_CONTROL = "coding_session_control";
const codexActions = ["active_list", "status", "queue", "queue_status", "steer", "interrupt"] as const;
const claudeActions = ["background_list", "logs", "stop"] as const;
export const cliControlActions = { codex: [...codexActions, "rename"] as const, "codex-desktop": ["status", "rename"] as const, "codeai-desktop": ["active_list", "rename"] as const, claude: claudeActions, grok: grokControlActions, cursor: grokControlActions, hermes: hermesControlActions, pi: liveControlActions, deepseek: liveControlActions, "workbuddy-desktop": workbuddyControlActions, "qoder-cn-desktop": peerControlActions, "trae-cn-desktop": peerControlActions, "officeace-desktop": officeControlActions };

type CodexControl = {
  application: "codex"; action: typeof codexActions[number]; threadId?: string;
  turnId?: string; message?: string; receiptId?: string; cursor?: string; limit?: number;
};
type ClaudeControl = { application: "claude"; action: typeof claudeActions[number]; jobId?: string; jobKey?: string };
type RenameControl = { application: "codex" | "codex-desktop" | "codeai-desktop"; action: "rename"; threadId: string; title: string };
type DesktopCodexStatus = { application: "codex-desktop"; action: "status"; threadId: string };
export type CliControl = { application: "codeai-desktop"; action: "active_list" } | DesktopCodexStatus | RenameControl | CodexControl | ClaudeControl | GrokCliControl | HermesCliControl | LiveControl | WorkBuddySessionControl | PeerSessionControl;
export type CliControlApproval = (details: Record<string, unknown>) => Promise<boolean>;
export type CodexTarget = { profileKey: string; project: string };
interface ControlSource {
  cli: string; environment: Record<string, string>; signal: AbortSignal; assertCurrent(): void;
}

export function permitsCliControl(scope: unknown, id: string): id is CliControl["application"] {
  if (id !== "codex" && id !== "codex-desktop" && id !== "codeai-desktop" && id !== "claude" && id !== "grok" && id !== "cursor" && id !== "hermes" && id !== "pi" && id !== "deepseek" && id !== "workbuddy-desktop" && !isDesktopPeer(id)) return false;
  return permitsManagedJob(scope, id);
}

export function permitsManagedJob(scope: unknown, id: string) {
  const permitted = (name: string) => allowsTool(scope, { kind: "native", name });
  if (!permitted(CODING_SESSION_CONTROL) || !permitted("run_cli")) return false;
  if (id !== "codex" && id !== "codex-desktop") return permitted("coding_threads");
  const selected = parseToolScope(scope), denies = selected.ok ? { deny: selected.scope?.deny ?? [] } : scope;
  return permitted("codex_threads") && allowsTool(denies, { kind: "native", name: "coding_threads" });
}

export function permitsCliSessionRead(scope: unknown, id: string): boolean {
  if (id !== "codex" && id !== "codex-desktop") return allowsTool(scope, { kind: "native", name: "coding_threads" });
  const selected = parseToolScope(scope), denied = selected.ok ? { deny: selected.scope?.deny ?? [] } : scope;
  return ["coding_threads", "codex_threads"].every(name => allowsTool(denied, { kind: "native", name }))
    && ["coding_threads", "codex_threads"].some(name => allowsTool(scope, { kind: "native", name }));
}

export function isCliSessionRead(action: string): boolean {
  return ["status", "active_list", "queue_status", "background_list", "logs"].includes(action);
}

export function permitsCliSessionAction(scope: unknown, id: string, action: string): boolean {
  const actions = (cliControlActions as Record<string, readonly string[]>)[id];
  if (!actions?.includes(action)) return false;
  return isCliSessionRead(action) ? permitsCliSessionRead(scope, id) : permitsCliControl(scope, id);
}

const codexId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(value);
const claudeId = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}$/i.test(value);

export function parseCliControl(raw: unknown): CliControl | null {
  if (!raw || typeof raw !== "object") return null;
  const query = raw as CliControl;
  if (query.application === "codeai-desktop" && query.action === "active_list") {
    return Object.keys(raw).every(key => key === "application" || key === "action") ? query : null;
  }
  if (query.application === "codex-desktop" && query.action === "status" && codexId(query.threadId)) return query;
  if (query.application === "codex" || query.application === "codex-desktop" || query.application === "codeai-desktop") {
    if (query.action === "rename") {
      const validId = query.application === "codeai-desktop" ? typeof query.threadId === "string" && /^[a-z0-9][a-z0-9._-]{0,255}$/i.test(query.threadId) : codexId(query.threadId);
      if (!validId || typeof query.title !== "string" || !query.title.trim() || query.title.length > 200 || /[\r\n\t]/.test(query.title)) return null;
      return { application: query.application, action: "rename", threadId: query.threadId, title: query.title.trim() };
    }
  }
  if (query.application === "pi" || query.application === "deepseek") return parseLiveControl(raw);
  if (isDesktopPeer(query.application)) return peerControlQuery(raw);
  if (query.application === "workbuddy-desktop") return workbuddyControlQuery(raw);
  if ((query.application === "grok" || query.application === "cursor" || query.application === "hermes") && grokControlActions.includes(query.action)) {
    if (query.action === "active_list") return query;
    if (!codexId(query.threadId)) return null;
    if (query.action === "status") return query;
    if (typeof query.sessionKey !== "string" || !/^[a-f0-9]{64}$/.test(query.sessionKey)) return null;
    if (query.action === "rename" && (typeof query.title !== "string" || !query.title.trim() || query.title.length > (query.application === "hermes" ? 100 : 200))) return null;
    if ((query.action === "steer" || query.action === "interrupt") && (typeof query.runtimeKey !== "string" || !/^[a-f0-9]{64}$/.test(query.runtimeKey))) return null;
    if (query.action === "steer" && (typeof query.message !== "string" || !query.message.trim() || query.message.length > 4_000)) return null;
    return query;
  }
  if (query.application === "codex" && query.action === "active_list") {
    if (query.cursor !== undefined && (typeof query.cursor !== "string" || query.cursor.length > 4096)) return null;
    if (query.limit !== undefined && (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 50)) return null;
    return query;
  }
  if (query.application === "codex" && query.action !== "rename" && codexActions.includes(query.action) && codexId(query.threadId)) {
    if ((query.action === "queue" || query.action === "steer") &&
      (typeof query.message !== "string" || !query.message.trim() || query.message.length > 4_000)) return null;
    if ((query.action === "steer" || query.action === "interrupt") && !codexId(query.turnId)) return null;
    if (query.action === "queue_status" && query.receiptId !== undefined && !codexId(query.receiptId)) return null;
    return query;
  }
  if (query.application === "claude" && claudeActions.includes(query.action) && (query.action === "background_list" ||
    (claudeId(query.jobId) && typeof query.jobKey === "string" && /^[a-f0-9]{64}$/.test(query.jobKey)))) return query;
  return null;
}

export async function controlCodexCli(source: ControlSource, query: CodexControl, bound: CodexConversation | undefined, approve: CliControlApproval, observe = false, expected?: CodexTarget) {
  const { action, threadId, turnId, message } = query;
  const shared = action !== "queue" && action !== "queue_status";
  const writing = action === "queue" || action === "steer" || action === "interrupt";
  if (writing && !bound) throw new Error("The selected Codex conversation could not be verified. Read its history again.");
  if (writing && !await approve({ application: "Codex CLI", action, threadId, title: bound!.title, project: bound!.cwd,
    ...(turnId ? { turnId } : {}), ...(message !== undefined ? { message } : {}) })) throw new Error("Permission denied or expired. Leave the session as it is.");
  source.assertCurrent();
  return withCodexConversationRpc(source.cli, source.environment, source.signal, async (request, home) => {
    const directory = shared ? sharedHome(source.environment) : codexHome(nativeCliEnvironment(source.environment));
    const verified = directory && home && isAbsolute(home) && !relative(directory, home);
    if ((action === "active_list" || action === "status") && !verified) throw new Error("The selected Codex profile could not be verified.");
    const key = (observe || expected) && verified ? await accountKey(request).catch(() => undefined) : undefined;
    if (observe && action === "active_list" && !key) throw new Error("The selected Codex account could not be verified.");
    const profileKey = key && codexProfileKey(source.environment, key);
    if (expected && (profileKey !== expected.profileKey || bound?.cwd !== expected.project)) throw new Error("The selected Codex account or project changed.");
    if (action === "active_list") {
      const limit = query.limit ?? 20;
      const adapter = codexAdapter(query.application);
      const scan = observe && !query.cursor;
      const sessions: CodexConversation[] = [];
      const seen = new Set<string>(), cursors = new Set<string>();
      const size = scan ? 100 : limit;
      let unavailable = 0, truncated = false, cursor = query.cursor;
      do {
        source.assertCurrent();
        source.signal.throwIfAborted();
        let page;
        try { page = adapter.page(await request("thread/loaded/list", { cursor, limit: size })); }
        catch (error) {
          if ((error as { code?: number }).code === -32601) throw new Error("This Codex version does not expose loaded sessions. Historical notLoaded values cannot establish whether other terminals are running.");
          throw error;
        }
        if (page.data.length > size) truncated = true;
        const ids = page.data.slice(0, size);
        for (let offset = 0; offset < ids.length; offset += 8) {
          source.assertCurrent();
          source.signal.throwIfAborted();
          const rows = await Promise.all(ids.slice(offset, offset + 8).map(async (id: unknown) => {
            if (!codexId(id) || seen.has(id)) { unavailable++; return; }
            seen.add(id);
            try {
              const live = adapter.thread((await request("thread/read", { threadId: id, includeTurns: false })).thread);
              if (live?.id !== id) throw new Error("Codex returned another session.");
              if (adapter.isGuardian(live)) return;
              const execution = profileKey ? await codexExecution(request, profileKey, live).catch(() => undefined) : undefined;
              return { ...codexConversation(live), ...adapter.lineage(live), ...execution };
            } catch { source.signal.throwIfAborted(); unavailable++; }
          }));
          for (const row of rows) if (row) sessions.push(row);
        }
        cursor = page.nextCursor ?? undefined;
        if (!scan || !cursor) break;
        if (cursors.has(cursor) || cursor.length > 4096) { truncated = true; cursor = undefined; break; }
        cursors.add(cursor);
      } while (cursors.size < 2);
      source.assertCurrent();
      return { sessions, ...(observe ? { profileKey } : {}), nextCursor: cursor ?? null, truncated, unavailable,
        scope: "connected-shared-local-server", complete: !cursor && !truncated && unavailable === 0,
        hint: "These are loaded sessions in this shared service, not every terminal on the computer. Check each runtime status; a loaded session can be idle." };
    }
    if (!threadId) throw new Error("Choose the conversation already identified in the list or current dialogue.");
    const rawThread = (await request("thread/read", { threadId, includeTurns: false })).thread;
    const thread = codexConversation(writing ? rawThread : codexAdapter(query.application).thread(rawThread));
    if (thread.id !== threadId || writing && (thread.ephemeral || thread.cwd !== bound!.cwd)) throw new Error("The original Codex conversation or project could not be verified. Read the selected conversation again.");
    const input = [{ type: "text", text: message, text_elements: [] }];
    const latestTurns = async (limit = 1) => {
      const result = await request("thread/turns/list", { threadId, itemsView: "notLoaded", sortDirection: "desc", limit });
      if (!Array.isArray(result?.data)) throw new Error("Codex did not return a turn list.");
      return result.data as Array<{ id: string; status: string }>;
    };
    const queued = async (receiptId?: string) => {
      const result = await request("thread/queue/list", { threadId });
      if (!Array.isArray(result?.data)) throw new Error("Codex did not return a message queue.");
      return result.data.filter((item: any) => codexId(item.id) && codexId(item.clientUserMessageId))
        .filter((item: any) => receiptId === undefined || item.clientUserMessageId === receiptId)
        .map((item: any) => ({ id: item.id, receiptId: item.clientUserMessageId })) as Array<{ id: string; receiptId: string }>;
    };
    if (action === "queue_status") {
      try {
        const items = await queued(query.receiptId);
        source.assertCurrent();
        return { threadId, status: items.length > 0 ? "queued" : "noMatchingPendingMessage", queued: items.slice(0, 30), truncated: items.length > 30,
          hint: "For a missing receipt, read the original history as well. An earlier message may already have left the queue." };
      } catch (error) {
        if ((error as { code?: number }).code === -32601) throw new Error("This Codex CLI version does not expose the message queue.");
        throw error;
      }
    }
    if (action === "queue") {
      if (turnId || expected) {
        const [latest] = await latestTurns();
        if (!turnId || latest?.id !== turnId || latest.status !== "inProgress") throw new Error("The selected Codex turn changed or ended.");
      }
      const receiptId = randomUUID();
      source.assertCurrent();
      try {
        const item = (await request("thread/queue/add", { threadId, clientUserMessageId: receiptId, input })).queuedSubmission;
        if (!codexId(item?.id) || item.clientUserMessageId !== receiptId) throw new Error("Unverified queue receipt.");
        return { threadId, status: "queued", id: item.id, receiptId };
      } catch (error) {
        if ((error as { code?: number }).code === -32601) throw new Error("This Codex CLI version does not support the message queue.");
        return { threadId, status: "unverified", receiptId, hint: "Check queue_status with this receipt and the original history before considering any new request." };
      }
    }
    const [latest] = await latestTurns();
    const activeTurnId = thread.status === "active" && latest?.status === "inProgress" && codexId(latest.id) ? latest.id : null;
    source.assertCurrent();
    if (action === "status") return { threadId, ...(observe ? { profileKey, project: thread.cwd } : {}), status: thread.status, activeFlags: thread.activeFlags ?? [], activeTurnId,
      canControlCurrentTurn: !!activeTurnId,
      ...(thread.status === "active" && !activeTurnId ? { controlReason: "The service reports activity but has not verified the exact active turn. Refresh status before controlling it." } : {}),
      latestTurn: latest ? { id: latest.id, status: latest.status } : null };
    if (!activeTurnId || turnId !== activeTurnId) throw new Error("The selected Codex turn changed or ended. Check its shared status before acting.");
    try {
      if (action === "steer") {
        const result = await request("turn/steer", { threadId, expectedTurnId: turnId, input });
        if (result?.turnId !== turnId) throw new Error("Unverified steer receipt.");
        return { threadId, turnId, status: "instructionAccepted" };
      }
      await request("turn/interrupt", { threadId, turnId });
      const stopped = (await latestTurns(5)).find(turn => turn.id === turnId)?.status === "interrupted";
      return { threadId, turnId, status: stopped ? "interrupted" : "interruptRequested" };
    } catch {
      return { threadId, turnId, status: "unverified", hint: "Read the current status and original history before considering any new request." };
    }
  }, shared);
}

export function claudeControlHome(environment: Record<string, string>): string {
  return resolveClaudeConfigDir(undefined, nativeCliEnvironment(environment));
}

export async function controlClaudeCli(source: ControlSource, query: ClaudeControl, home: string, approve: CliControlApproval) {
  const env = { ...nativeCliEnvironment(source.environment), CLAUDE_CONFIG_DIR: home };
  const profile = nativeConversationSource(home);
  const cli = async (args: string[]) => {
    source.signal.throwIfAborted();
    return new Promise<string>((resolve, reject) => execCli(source.cli, args, {
      env, cwd: userHome(env),
      maxBuffer: 1024 * 1024, timeout: 12_000, signal: source.signal,
    }, (error, out) => error ? reject(error) : resolve(out)));
  };
  const jobs = async () => {
    let rows: unknown;
    try { rows = JSON.parse(await cli(["agents", "--json", "--all"])); }
    catch { throw new Error("Claude Code did not return its background-session list. Check the connected CLI and Agent View support."); }
    if (!Array.isArray(rows)) throw new Error("Claude Code returned an invalid background-session list.");
    return rows.filter(row => row?.kind === "background" && claudeId(row.id) && codexId(row.sessionId) &&
      typeof row.cwd === "string" && Number.isSafeInteger(row.startedAt)).map(row => ({
      jobId: row.id as string, sessionId: row.sessionId as string, project: row.cwd as string, startedAt: row.startedAt as number,
      jobKey: nativeConversationJobKey(profile, row), name: typeof row.name === "string" ? row.name.slice(0, 300) : row.id as string,
      state: ["working", "blocked", "done", "failed", "stopped"].includes(row.state) ? row.state as string : "unknown",
      activity: ["busy", "waiting", "idle"].includes(row.status) ? row.status as string : undefined,
      waitingFor: typeof row.waitingFor === "string" ? row.waitingFor.slice(0, 160) : undefined,
    }));
  };
  source.assertCurrent();
  const current = await jobs();
  source.assertCurrent();
  if (query.action === "background_list") return { jobs: current.sort((a, b) => b.startedAt - a.startedAt).slice(0, 30), truncated: current.length > 30 };
  const job = current.find(row => row.jobId === query.jobId && row.jobKey === query.jobKey);
  if (!job) throw new Error("The selected Claude background session changed. List sessions again.");
  if (query.action === "logs") {
    const text = stripVTControlCharacters(await cli(["logs", job.jobId]));
    source.assertCurrent();
    return { job, output: text.slice(-8_000), truncated: text.length > 8_000 };
  }
  if (["done", "failed", "stopped"].includes(job.state)) return { job, status: job.state };
  if (!["working", "blocked"].includes(job.state)) throw new Error("Claude Code could not verify an active background session to stop.");
  if (!await approve({ application: "Claude Code CLI", action: "stop", jobId: job.jobId, sessionId: job.sessionId, name: job.name, project: job.project })) {
    throw new Error("Permission denied or expired. Leave the session as it is.");
  }
  source.assertCurrent();
  const active = (await jobs()).find(row => row.jobKey === job.jobKey);
  if (!active || !["working", "blocked"].includes(active.state)) throw new Error("The selected Claude background session changed. List sessions again.");
  source.assertCurrent();
  await cli(["stop", job.jobId]).catch(() => {});
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await delay(200, undefined, { signal: source.signal });
      source.assertCurrent();
      const verified = (await jobs()).find(row => row.jobKey === job.jobKey);
      if (verified?.state === "stopped") return { jobId: job.jobId, status: "stopped" };
    }
  } catch {
    // Claude can stop the job before a subsequent Agent View query succeeds.
  }
  return { jobId: job.jobId, status: "unverified", hint: "Read the background-session list before considering another stop." };
}

function nativeConversationJobKey(profile: string, row: { id: string; sessionId: string; cwd: string }): string {
  return createHash("sha256").update(JSON.stringify([profile, row.id, row.sessionId, row.cwd])).digest("hex");
}
