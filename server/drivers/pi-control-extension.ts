import { basename, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";
import { liveNativeHome, nativeSessionInside, startLiveBridge, type LiveSession } from "../native-live-bridge.ts";

interface PiContext {
  cwd: string; model?: { provider: string; id: string };
  sessionManager: { getSessionFile(): string | undefined };
  isIdle(): boolean; hasPendingMessages(): boolean; abort(): void;
}
interface PiExtension {
  on(name: string, handler: (event: unknown, ctx: PiContext) => unknown): void;
  getSessionName(): string | undefined; setSessionName(name: string): void;
  sendUserMessage(content: string, options?: { deliverAs: "steer" | "followUp" }): void;
}

export default function piControlExtension(pi: PiExtension) {
  if (process.env.AI_BOT_MCP_CONFIG) return;
  const home = liveNativeHome("pi");
  const entry = process.argv[1];
  let context: PiContext, generation = 0, ready: ReturnType<typeof startLiveBridge> | undefined;
  const snapshot = (): LiveSession => {
    const threadId = context?.sessionManager.getSessionFile();
    if (!threadId || !isAbsolute(threadId)) throw new Error("Pi has no saved original session.");
    nativeSessionInside(home, threadId);
    return { threadId: realpathSync(threadId), project: context.cwd, title: pi.getSessionName() || basename(threadId),
      model: context.model ? `${context.model.provider}/${context.model.id}` : undefined,
      status: context.isIdle() ? "idle" : "running", generation, pending: context.hasPendingMessages() };
  };
  pi.on("session_start", async (_event, ctx) => {
    context = ctx; generation++;
    if (ready || !entry || !isAbsolute(entry)) return;
    ready = startLiveBridge("pi", home, entry, fileURLToPath(import.meta.url), {
      async list() { try { return [snapshot()]; } catch { return []; } },
      async status(threadId) { const current = snapshot(); if (current.threadId !== threadId) throw new Error("Pi switched its original session."); return current; },
      async write(action, session, value) {
        const current = snapshot();
        if (current.threadId !== session.threadId || current.generation !== session.generation || current.status !== session.status
          || current.model !== session.model || current.title !== session.title || current.pending !== session.pending) throw new Error("Pi execution changed.");
        if (action === "rename") { pi.setSessionName(value.trim()); return { status: pi.getSessionName() === value.trim() ? "renamed" : "unverified", title: pi.getSessionName() }; }
        if (action === "interrupt") { context.abort(); return { status: "interruptRequested" }; }
        pi.sendUserMessage(value, current.status === "running" ? { deliverAs: action === "steer" ? "steer" : "followUp" } : undefined);
        return { status: current.status === "running" ? "instructionQueued" : "messageSubmitted" };
      },
    });
    await ready;
  });
  pi.on("agent_start", (_event, ctx) => { context = ctx; generation++; });
  pi.on("session_tree", (_event, ctx) => { context = ctx; generation++; });
  pi.on("model_select", (_event, ctx) => { context = ctx; generation++; });
  pi.on("session_shutdown", async () => { const bridge = await ready; await bridge?.close(); ready = undefined; });
}
