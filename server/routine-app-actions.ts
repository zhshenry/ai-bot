import { localConnectorAllows, localConnectorGuard } from "./desktop-apps/connector.ts";
import { trackConnectorWork } from "./connector-packages/activity.ts";
import { activeConnector } from "./connector-packages/runtime.ts";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { allowsTool, canUseMcpServer } from "../shared/tool-scope.ts";
import type { RoutineAppAction, RoutineActionResult } from "../shared/routine-app-action.ts";
import type { WorkBuddyCheckin } from "../shared/workbuddy.ts";
import { routineAppActionScope, routineAppActionTarget } from "./routine-app-action-schema.ts";
import { writeFileAtomic } from "./atomic.ts";
import type { Routine, RoutineRun } from "./routines.ts";
import { routineGrantScope, sameCredentialScope } from "./credential-scope.ts";
import type { VaultStore } from "./vault-store.ts";
import type { WorkBuddyConnection } from "./desktop-apps/workbuddy-connection.ts";
import { WorkBuddyError } from "./desktop-apps/workbuddy-api.ts";

type Bot = { id: string; mcpServers?: string[]; toolScope?: unknown };
type GrantedRoutine = Pick<Routine, "id" | "botId" | "schedule" | "timing" | "resultMode" | "runOnStartup">;

export function botCheckinReceipt(run: RoutineRun, value: WorkBuddyCheckin): RoutineActionResult | undefined {
  const previous = run.actionResult;
  if (previous?.period && previous.period !== value.period) return;
  if (previous?.status === "succeeded" || previous?.status === "already-completed" && value.status !== "claimed") return previous;
  const status = value.status === "claimed" ? value.claimedThisRequest ? "succeeded" : "already-completed" : value.status === "pending" ? "unknown" : "not-executed";
  const reason = value.status === "unavailable" ? "activity-unavailable" : undefined;
  if (previous?.status === status && previous.reward === value.reward && previous.reason === reason) return previous;
  return { actionId: run.id, connectionId: run.appAction?.connectionId ?? "workbuddy-desktop", status, period: value.period, reward: value.reward, claimedThisRun: value.claimedThisRequest, reason };
}

export class RoutineAppActions {
  private readonly deps: { dataDir: string; vault: Pick<VaultStore, "credential" | "saveCredential">; connection(id?: RoutineAppAction["connectionId"]): Pick<WorkBuddyConnection, "actionTarget" | "checkin" | "serves">; bot(id: string): Bot | null | undefined };
  constructor(deps: RoutineAppActions["deps"]) { this.deps = deps; }
  private permitted(botId: string, id: RoutineAppAction["connectionId"]) {
    const bot = this.deps.bot(botId);
    const server = id === "workbuddy-desktop" ? "workbuddy" : id;
    if (!localConnectorAllows(id, "checkin") || !bot || bot.mcpServers && !bot.mcpServers.includes(server) || !canUseMcpServer(bot.toolScope, server)
      || !["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"].every(name => allowsTool(bot.toolScope, { kind: "mcp", server, name }))) throw new WorkBuddyError("blocked");
  }
  prepare(botId: string, kind: RoutineAppAction["kind"] = "app-checkin", id: RoutineAppAction["connectionId"] = "workbuddy-desktop"): RoutineAppAction {
    this.permitted(botId, id);
    const connection = this.deps.connection(id);
    if (!connection.serves(botId)) throw new WorkBuddyError("blocked");
    const target = connection.actionTarget(); if (target.connectionId !== id) throw new WorkBuddyError("changed");
    const epoch = activeConnector(id)?.checkinEpoch;
    if (!epoch) return { ...target, kind };
    // Check-in revisions are UUIDs. Both a new login grant and an explicit reinstall must invalidate pending confirmations.
    const bytes = createHash("sha256").update(JSON.stringify([target.connectionRevision, epoch])).digest();
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    const connectionRevision = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join("-");
    return { ...target, kind, connectionRevision };
  }
  private signature(routine: GrantedRoutine, action: RoutineAppAction, create: boolean) {
    const file = join(this.deps.dataDir, "routine-action-key");
    let saved = existsSync(file) ? this.deps.vault.credential(readFileSync(file, "utf8")) : null;
    if (!saved) {
      if (!create) throw new WorkBuddyError("blocked");
      const value = randomBytes(32).toString("hex");
      const reference = this.deps.vault.saveCredential(routineGrantScope, value, [value]);
      mkdirSync(this.deps.dataDir, { recursive: true }); writeFileAtomic(file, reference);
      saved = this.deps.vault.credential(reference);
    }
    if (!saved || !sameCredentialScope(saved, routineGrantScope) || !/^[a-f0-9]{64}$/.test(saved.value)) throw new WorkBuddyError("storage");
    const key = saved.value;
    return createHmac("sha256", Buffer.from(key, "hex")).update(JSON.stringify([routine.id, routine.botId, action.kind, action.connectionId, action.accountRef, action.connectionRevision, action.hostRef, routineAppActionScope(routine)])).digest("hex");
  }
  authorize(routine: GrantedRoutine & Pick<Routine, "appAction">): RoutineAppAction {
    const target = routineAppActionTarget.parse(routine.appAction), current = this.prepare(routine.botId, target.kind, target.connectionId);
    if (target.accountRef !== current.accountRef || target.connectionRevision !== current.connectionRevision || target.hostRef !== current.hostRef) throw new WorkBuddyError("changed");
    return { ...target, authorization: this.signature(routine, target, true) };
  }
  private assert(routine: Routine, action: RoutineAppAction) {
    const current = this.prepare(routine.botId, action.kind, action.connectionId);
    if (current.accountRef !== action.accountRef || current.connectionRevision !== action.connectionRevision || current.hostRef !== action.hostRef) throw new WorkBuddyError("changed");
    if (!this.grantMatches(routine, action)) throw new WorkBuddyError("blocked");
  }
  grantMatches(routine: Routine, action: RoutineAppAction): boolean {
    if (!action.authorization || !/^[a-f0-9]{64}$/.test(action.authorization)) return false;
    try { return timingSafeEqual(Buffer.from(action.authorization, "hex"), Buffer.from(this.signature(routine, action, false), "hex")); }
    catch { return false; }
  }
  allowsBotRun(run: RoutineRun, routine: Routine | undefined): boolean {
    if (!routine || run.routineId !== routine.id || run.botId !== routine.botId || run.target !== "bot" || run.runOn !== "maus"
      || run.appAction?.kind !== "bot-checkin" || routine.appAction?.kind !== "bot-checkin"
      || run.appAction.authorization !== routine.appAction.authorization) return false;
    try { this.assert(routine, run.appAction); return true; }
    catch { return false; }
  }
  async execute(run: RoutineRun, current: () => Routine | undefined, signal: AbortSignal, checkpoint: (result: RoutineActionResult) => void): Promise<RoutineActionResult> {
    return trackConnectorWork(run.appAction?.connectionId ?? "workbuddy-desktop", this.checkin(run, current, signal, checkpoint));
  }
  private async checkin(run: RoutineRun, current: () => Routine | undefined, signal: AbortSignal, checkpoint: (result: RoutineActionResult) => void): Promise<RoutineActionResult> {
    const result: RoutineActionResult = { actionId: run.id, connectionId: run.appAction?.connectionId ?? "workbuddy-desktop", status: "not-executed", claimedThisRun: false, modelTokens: 0 };
    const valid = localConnectorGuard(result.connectionId, "checkin");
    const check = () => {
      signal.throwIfAborted(); const routine = current();
      if (!valid() || !routine || run.appAction?.kind !== "app-checkin" || JSON.stringify(routine.appAction) !== JSON.stringify(run.appAction) || routine.botId !== run.botId) throw new WorkBuddyError("changed");
      this.assert(routine, run.appAction);
    };
    try {
      check(); const connection = this.deps.connection(result.connectionId);
      const initial = await connection.checkin(undefined, signal, check); check();
      result.period = run.actionResult?.period ?? initial.period;
      if (result.period !== initial.period) { result.status = "blocked"; result.reason = "original-period-ended"; return result; }
      checkpoint({ ...result }); check();
      const value = initial.status === "ready" ? await connection.checkin(initial.period, signal, check) : initial;
      check();
      if (initial.status === "ready" && value.status === "claimed") {
        const verified = await connection.checkin(undefined, signal, check); check();
        if (verified.period !== result.period || verified.status !== "claimed") { result.status = "unknown"; result.reason = "claim-readback-unverified"; return result; }
      }
      result.claimedThisRun = initial.status === "ready" && value.claimedThisRequest; result.reward = result.claimedThisRun ? value.reward : null;
      result.status = value.status === "claimed" ? result.claimedThisRun ? "succeeded" : "already-completed" : value.status === "pending" ? "unknown" : "not-executed";
      if (value.status === "unavailable") result.reason = "activity-unavailable";
      return result;
    } catch (error) {
      result.status = result.period ? "unknown" : "blocked";
      result.reason = signal.aborted ? "cancelled-check-original-result" : error instanceof WorkBuddyError ? error.problem : "connection-unverified";
      return result;
    }
  }
}
