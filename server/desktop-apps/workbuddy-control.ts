import { randomUUID } from "node:crypto";
import { connectWorkBuddyBridge, WorkBuddyBridgeError, type WorkBuddyBridge, type WorkBuddyLaunch } from "./workbuddy-bridge.ts";
import type { WorkBuddyHistorySource } from "./workbuddy-history.ts";
import type { WorkBuddyBridgeOperation } from "./workbuddy-renderer.ts";
import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local.ts";

export interface WorkBuddyBoundSource { onDemand?: boolean; revision: string; identity: string; account: string; source: WorkBuddyHistorySource }
export type WorkBuddyControlState = NonNullable<WorkBuddyLocalStatus["control"]>;
export function createWorkBuddyControl(deps: { current(): WorkBuddyBoundSource; pause?(revision: string): void; launch?: WorkBuddyLaunch }) {
  let startup: Promise<void> | undefined;
  let bridge: WorkBuddyBridge | undefined, bound: WorkBuddyBoundSource | undefined;
  let pending: { id: string; controller: AbortController } | undefined, problem: WorkBuddyControlState["problem"], closed = false;
  const failed = (reason: WorkBuddyControlState["problem"], saved: WorkBuddyBoundSource) => {
    problem = reason;
    bridge?.disconnect();
    if (saved.onDemand && (reason === "account" || reason === "login")) deps.pause?.(saved.revision);
  };
  const cancelled = new Set<string>();
  const same = (a: WorkBuddyBoundSource, b: WorkBuddyBoundSource) => a.revision === b.revision && a.identity === b.identity && a.source.installation === b.source.installation;
  const state = (): WorkBuddyControlState => {
    if (pending) return { connected: false, starting: true, requestId: pending.id };
    try { if (bound && bridge?.alive) return same(bound, deps.current()) ? { connected: true } : { connected: false, problem: "changed" }; }
    catch { return { connected: false, problem: "changed" }; }
    return { connected: false, ...(problem || bound && bridge?.closed ? { problem: problem ?? "offline" } : {}) };
  };
  return {
    state,
    start(id: string) {
      if (closed || cancelled.has(id)) throw new Error("WorkBuddy control request was cancelled.");
      if (pending) { if (pending.id === id) return state(); throw new Error("WorkBuddy control is already connecting."); }
      if (state().connected) return state();
      const saved = deps.current(), controller = new AbortController();
      pending = { id, controller }; problem = undefined;
      startup = (async () => {
        let candidate: WorkBuddyBridge | undefined;
        try {
          if (bridge && !bridge.closed && bound?.identity === saved.identity && bound.source.installation === saved.source.installation) { candidate = bridge; await candidate.reconnect(controller.signal); }
          else candidate = await connectWorkBuddyBridge(saved.source, saved.account, controller.signal, deps.launch);
          controller.signal.throwIfAborted();
          if (closed || pending?.id !== id || !same(saved, deps.current())) throw new WorkBuddyBridgeError("changed");
          if (bridge && bridge !== candidate) bridge.dispose();
          bridge = candidate; bound = saved;
        } catch (error) {
          if (error instanceof WorkBuddyBridgeError && error.retryBridge) {
            candidate = error.retryBridge;
            if (pending?.controller === controller && !controller.signal.aborted) {
              if (bridge && bridge !== candidate) bridge.dispose();
              bridge = candidate; bound = saved;
            }
          }
          if (candidate && candidate !== bridge) candidate.dispose();
          if (pending?.controller === controller) failed(error instanceof WorkBuddyBridgeError ? error.problem : "protocol", saved);
        }
        finally { if (pending?.controller === controller) pending = undefined; }
      })();
      return state();
    },
    async ensure(signal: AbortSignal, check: () => void) {
      signal.throwIfAborted(); check();
      if (state().connected) return;
      const saved = deps.current();
      if (!saved.onDemand) throw new Error("Enable WorkBuddy desktop control in Apps.");
      if (!pending) this.start(randomUUID());
      await startup;
      signal.throwIfAborted(); check();
      const current = deps.current(), result = state();
      if (!current.onDemand || !same(saved, current) || !result.connected) throw new WorkBuddyBridgeError(result.problem ?? "changed");
    },
    disconnect(id?: string) {
      if (id) { cancelled.add(id); if (cancelled.size > 128) cancelled.delete(cancelled.values().next().value!); }
      if (id && pending?.id !== id) return state();
      pending?.controller.abort(); pending = undefined; bridge?.disconnect(); problem = undefined;
      return state();
    },
    access(signal: AbortSignal, check: () => void) {
      signal.throwIfAborted(); check();
      const saved = deps.current(), selected = bridge;
      const assert = () => {
        check();
        if (closed || !selected?.alive || !bound || !same(saved, bound) || !same(saved, deps.current()) || selected !== bridge) throw new Error("Connect WorkBuddy desktop control again in Apps.");
      };
      assert();
      return { ...saved, assert, request: async <T = any>(operation: WorkBuddyBridgeOperation, args: Record<string, unknown>, callSignal = signal): Promise<T> => {
        assert();
        try { const result = await selected!.request<T>(operation, args, callSignal); assert(); return result; }
        catch (error) { if (error instanceof WorkBuddyBridgeError && selected === bridge && !callSignal.aborted) failed(error.problem, saved); throw error; }
      } };
    },
    close() { closed = true; pending?.controller.abort(); pending = undefined; bridge?.dispose(); },
  };
}
export type WorkBuddyControl = ReturnType<typeof createWorkBuddyControl>;
