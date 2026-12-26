import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { desktopPermission } from "./desktop-permission.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import type { WorkBuddyControl } from "./workbuddy-control.ts";

type Run = Parameters<NativeCliApps["run"]>;
export async function continueWorkBuddyChat(input: {
  access: ReturnType<WorkBuddyControl["access"]>; sessionId: string; project: string; task: string; signal: AbortSignal;
  answer: Run[4]; settled: Run[5]; activity: Run[6];
}) {
  const jobId = randomUUID(), fields = { sessionId: input.sessionId, project: input.project, jobId };
  const running = new Set<string>();
  const pending = new Set<string>(), answered = new Set<string>();
  const base = () => ({ eventId: randomUUID(), provider: "workbuddy", providerInstanceId: "workbuddy-desktop", threadId: jobId, createdAt: new Date().toISOString() });
  let dispatched = false, text = "", inputFailed = false;
  const settle = (requestId: string, behavior: "allow" | "deny" | "answer") => {
    if (pending.delete(requestId)) input.settled?.({ ...base(), type: "request.resolved", requestId, behavior, source: "user" });
  };
  try {
    await input.access.request("load", fields);
    input.signal.throwIfAborted(); input.access.assert(); dispatched = true;
    await input.access.request("start", { ...fields, message: input.task });
    const deadline = Date.now() + 30 * 60_000;
    for (;;) {
      if (Date.now() >= deadline) throw new Error("WorkBuddy task deadline reached.");
      const state = await input.access.request<any>("poll", fields);
      if (inputFailed) throw new Error("WorkBuddy input response was not confirmed.");
      if (state.overflow) throw new Error("WorkBuddy input requests exceeded the supported budget.");
      text = redactSecretsInText(state.text ?? "");
      for (const update of state.updates ?? []) {
        if (!update.id) continue;
        const item = { ...base(), itemId: update.id, itemType: "tool" as const };
        if (!running.has(update.id)) {
          input.activity?.({ ...item, type: "item.started", title: redactSecretsInText(update.title || "WorkBuddy") });
          running.add(update.id);
        }
        if (update.type === "tool_call_update") input.activity?.({ ...item, type: "item.updated" });
        if (["completed", "failed", "cancelled"].includes(update.status)) {
          input.activity?.({ ...item, type: "item.completed", ok: update.status === "completed" });
          running.delete(update.id);
        }
      }
      for (const request of state.pending ?? []) {
        if (answered.has(request.requestId) || pending.has(request.requestId)) continue;
        pending.add(request.requestId); answered.add(request.requestId);
        const toolCall = request.request?.toolCall, raw = toolCall?.rawInput ?? request.request;
        const question = request.type === "questionRequest";
        const tool = typeof raw?.name === "string" ? raw.name : typeof toolCall?.title === "string" ? toolCall.title : question ? "WorkBuddy question" : "WorkBuddy tool";
        const allowSession = request.request?.options?.some((option: { kind?: string }) => option.kind === "allow_always");
        void desktopPermission(input.answer, { ...base(), requestId: request.requestId }, tool, raw ?? {}, { question, allowSession }).then(async result => {
          if (!pending.has(request.requestId)) return;
          input.access.assert();
          const allow = result.allow && (!result.question || question || !result.answers);
          await input.access.request("answer", { ...fields, requestId: request.requestId, allow,
            ...(result.always ? { always: true } : {}), ...(result.answers && allow ? { answer: result.answers } : {}) });
          settle(request.requestId, allow ? question ? "answer" : "allow" : "deny");
        }).catch(() => { inputFailed = true; settle(request.requestId, "deny"); });
      }
      const nativePending = new Set((state.pending ?? []).map((request: any) => request.requestId));
      for (const requestId of pending) if (!nativePending.has(requestId)) settle(requestId, "deny");
      if (state.phase !== "running") {
        const ok = state.phase === "completed" && ["end_turn", "stop", "completed"].includes(state.reason);
        return { ok, text: JSON.stringify({ sessionId: input.sessionId, jobId, status: ok ? "completed" : state.phase === "completed" ? state.reason === "cancelled" ? "stopped" : "unverified" : state.phase, response: text,
          ...(state.error ? { error: redactSecretsInText(state.error) } : {}) }) };
      }
      await delay(250, undefined, { signal: input.signal });
    }
  } catch {
    try { input.access.assert(); } catch { text = ""; }
    let stopped = false;
    if (dispatched) try {
      const result = await input.access.request<any>("cancel", fields, AbortSignal.timeout(8000));
      stopped = result.requested === true && result.current?.processing === false;
    } catch {}
    return { ok: false, text: JSON.stringify({ sessionId: input.sessionId, jobId, status: stopped ? "stopped" : dispatched ? "unverified" : "not-sent", response: text,
      instruction: "Read the original WorkBuddy chat and current state before any new request. No prompt was replayed." }) };
  } finally {
    for (const requestId of pending) settle(requestId, "deny");
    if (dispatched) try { await input.access.request("release", fields, AbortSignal.timeout(3000)); } catch {}
  }
}
