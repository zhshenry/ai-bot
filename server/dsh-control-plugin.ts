import { fileURLToPath } from "node:url";
import { liveNativeHome, livePath, startLiveBridge, type LiveSession } from "./native-live-bridge.ts";

export const name = "aibot-session-control";
export const inject = ["connection", "typertGateway", "sessionController", "agents"];

interface DshContext {
  connection: { createPeer(input: { principal: { kind: "owner" } }): { signal: AbortSignal } };
  typertGateway: { invoke(input: { namespace: string; method: string; args: unknown; peer: unknown; signal: AbortSignal }): Promise<any> };
  agents: { get(id: string): { status: string; session: { header: { cwd?: string }; seq: number } } | undefined };
  on(name: string, handler: (id: string, running: boolean) => void): void;
  effect(callback: () => () => void): void;
}

// DSH 0.3.0-rc.1 exposes the original Host's Session Controller through Typert Gateway.
export async function apply(ctx: DshContext, config: { home: string; entry: string }) {
  if (livePath(liveNativeHome("dsh")) !== livePath(config.home) || !process.argv[1] || livePath(process.argv[1]) !== livePath(config.entry)) throw new Error("Load this bridge only in its connected original DSH profile and program.");
  const peer = ctx.connection.createPeer({ principal: { kind: "owner" } });
  const generations = new Map<string, { running: boolean; value: number }>();
  const sample = (id: string, running: boolean) => {
    const previous = generations.get(id), value = (previous?.value ?? 0) + (running && !previous?.running ? 1 : 0);
    generations.set(id, { running, value }); return value;
  };
  ctx.on("api-session/status", (id, running) => { sample(id, running); });
  const call = (method: string, request: unknown) => ctx.typertGateway.invoke({ namespace: "session", method, args: method === "list" ? { _request: request } : { request }, peer, signal: peer.signal });
  const rows = async () => {
    const result = await call("list", {});
    if (!Array.isArray(result?.items) || result.items.length > 10_000) throw new Error("Invalid DSH session catalog.");
    return result.items;
  };
  const snapshot = async (threadId: string, listed?: any): Promise<LiveSession> => {
    const row = listed ?? (await rows()).find((item: any) => item.sessionId === threadId);
    if (!row || typeof row.cwd !== "string" || row.origin === "subagent") throw new Error("DSH did not verify an original project session.");
    const state = await call("state", { sessionId: threadId });
    if (typeof state?.running !== "boolean" || typeof state.active !== "boolean" || !Array.isArray(state.pendingInput)) throw new Error("Invalid DSH live state.");
    const projections = await call("projections", { sessionId: threadId });
    const selected = projections?.values?.modelSelection?.next ?? projections?.values?.modelSelection?.lastUsed;
    return { threadId, title: String(projections?.values?.title ?? row.projections?.values?.title ?? threadId), project: row.cwd,
      model: typeof selected?.provider === "string" && typeof selected.model === "string" ? `${selected.provider}/${selected.model}` : undefined,
      status: state.running ? "running" : state.active ? "idle" : "notLoaded",
      generation: sample(threadId, state.running), pending: Boolean(state.queue?.length || state.pendingInput.length) };
  };
  const bridge = await startLiveBridge("dsh", config.home, config.entry, fileURLToPath(import.meta.url), {
    async list() { return Promise.all((await rows()).filter((row: any) => row.agentAvailable).slice(0, 21).map((row: any) => snapshot(row.sessionId, row))); },
    status: snapshot,
    async write(action, session, value, requestId) {
      const current = await snapshot(session.threadId);
      if (current.generation !== session.generation || current.status !== session.status || livePath(current.project) !== livePath(session.project)
        || current.model !== session.model || current.title !== session.title || current.pending !== session.pending) throw new Error("DSH execution changed.");
      if (action === "rename") {
        const result = await call("rename", { sessionId: session.threadId, title: value.trim() });
        return { status: result?.title === value.trim() ? "renamed" : "unverified", title: result?.title };
      }
      if (action === "interrupt") {
        // Native cancellation retains pending inbox work; it does not stop the Host.
        const result = await call("cancel", { sessionId: session.threadId });
        return { status: result?.accepted === true ? "interruptRequested" : "unverified", pendingInboxRetained: true };
      }
      const result = await call("prompt", { sessionId: session.threadId, requestId, mode: action === "steer" ? "steer" : "queue", content: [{ type: "text", text: value }] });
      return { status: result?.accepted === true ? "instructionQueued" : "unverified" };
    },
  });
  ctx.effect(() => () => { void bridge.close(); });
}
