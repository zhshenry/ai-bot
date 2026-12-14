import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { parseAskQuestions, questionAnswersById } from "../../shared/ask-question.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import type { WorkBuddyControl } from "./workbuddy-control.ts";

type Run = Parameters<NativeCliApps["run"]>;
export async function continueWorkBuddyChat(input: {
  access: ReturnType<WorkBuddyControl["access"]>; sessionId: string; project: string; task: string; signal: AbortSignal;
  answer: Run[4]; settled: Run[5]; activity: Run[6];
}) {
  const jobId = randomUUID(), fields = { sessionId: input.sessionId, project: input.project, jobId };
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
      for (const request of state.pending ?? []) {
        if (answered.has(request.requestId) || pending.has(request.requestId)) continue;
        pending.add(request.requestId); answered.add(request.requestId);
        const toolCall = request.request?.toolCall, raw = toolCall?.rawInput ?? request.request;
        const questions = request.type === "questionRequest" ? parseAskQuestions(raw) : null;
        if (request.type === "questionRequest" && !questions) throw new Error("Answer this input in WorkBuddy itself.");
        const tool = typeof raw?.name === "string" ? raw.name : request.type === "questionRequest" ? "WorkBuddy question" : "WorkBuddy tool";
        void input.answer({ ...base(), type: "request.opened", requestId: request.requestId, tool, requestType: questions ? "question" : "permission",
          summary: redactSecretsInText(JSON.stringify(raw ?? {})).slice(0, 32000), requiresExplicitApproval: !questions, ...(questions ? { questions } : {}) }).then(async decision => {
          if (!pending.has(request.requestId)) return;
          input.access.assert();
          const answers = questions && decision.behavior === "answer" && decision.message ? questionAnswersById(decision.message, questions.map(question => ({ id: question.question, question }))) : undefined;
          const allow = questions ? !!answers && Object.keys(answers).length === questions.length : decision.behavior === "allow";
          await input.access.request("answer", { ...fields, requestId: request.requestId, allow, ...(answers && allow ? { answer: answers } : {}) });
          settle(request.requestId, allow ? decision.behavior : "deny");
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
