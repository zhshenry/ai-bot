import type { FeedbackEvent } from "../../shared/feedback.mjs";
import type { ServerFrame } from "../../shared/wire";

const recent: FeedbackEvent[] = [];
const starts = new Map<string, { at: number; tool?: string }>();
const windowMs = 15 * 60_000;

function record(stage: string, status: string, tool?: string, errorCode?: string, start?: number) {
  const now = Date.now();
  const elapsed = start === undefined ? -1 : now - start;
  recent.push({ time: new Date(now).toISOString(), stage, tool, errorCode,
    status: elapsed >= 0 && elapsed <= windowMs ? `${status}/${elapsed}ms` : status });
  if (recent.length > 100) recent.shift();
}

export function feedbackSnapshot(): FeedbackEvent[] {
  const cutoff = Date.now() - windowMs;
  return recent.filter(event => Date.parse(event.time!) >= cutoff);
}

export function trackFeedbackFrame(frame: ServerFrame) {
  if (typeof window === "undefined" || !window.ogb?.feedback) return;
  if (frame.kind === "routine.run") {
    record("routine", frame.run.status);
    return;
  }
  if (frame.kind !== "runtime") return;
  const event = frame.event;
  const call = (event.type === "item.started" || event.type === "item.completed") && event.itemType === "tool";
  if (!call && !["turn.started", "turn.completed", "turn.retrying", "runtime.error"].includes(event.type)) return;
  const stage = call ? "tool-call" : "ai-request";
  const id = call ? event.itemId : event.turnId;
  const key = id && JSON.stringify([stage, event.threadId, id]);
  const previous = key ? starts.get(key) : undefined;
  const engine = ["codex", "claude", "gemini"].includes(event.provider) ? event.provider : "other";
  if (event.type === "turn.started" || event.type === "item.started") {
    const tool = event.type === "item.started" ? event.title?.match(/welink|tmeet|weclaw|codehub|browser|shell|mcp/i)?.[0].toLowerCase() ?? "other" : engine;
    if (key) starts.set(key, { at: Date.now(), tool });
    if (starts.size > 100) starts.delete(starts.keys().next().value!);
    record(stage, "started", tool);
  } else if (event.type === "runtime.error") {
    record(stage, "failed", engine, event.setup ? "SETUP" : "RUNTIME", previous?.at);
  } else if (event.type === "turn.retrying") {
    record(stage, "retrying", engine);
  } else if (event.type === "turn.completed" || event.type === "item.completed" && event.itemType === "tool") {
    if (key) starts.delete(key);
    record(stage, event.ok ? "completed" : "failed", previous?.tool ?? (call ? "other" : engine), undefined, previous?.at);
  }
}

export function trackFeedbackRequest(path: string, started: number, status: number, auth?: unknown) {
  if (typeof window === "undefined" || !window.ogb?.feedback) return;
  const connector = /^\/api\/(?:native-office|connectors|codehub)(?:[/?]|$)/.test(path);
  const tool = connector ? path.split(/[/?]/, 5).find(part => ["welink", "weclaw", "tmeet", "codehub"].includes(part)) ?? "other" : undefined;
  if (status < 0 || status >= 400) {
    record(connector ? "connector" : "api", status === -2 ? "timeout" : "failed", tool,
      status === -2 ? "TIMEOUT" : status < 0 ? "NETWORK" : `HTTP_${status}`, started);
  } else if (connector) {
    const state = typeof auth === "string" && ["ready", "renewing", "needs-login", "client-closed", "account-changed", "unavailable"].includes(auth) ? auth : "completed";
    record("connector", state, tool, undefined, started);
  }
}
