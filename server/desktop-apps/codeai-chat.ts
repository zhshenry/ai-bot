import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { parseAskQuestions, questionAnswersById } from "../../shared/ask-question.ts";
import type { CodeAISelection } from "./codeai-models.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";

type Execution = "completed" | "failed" | "stopped" | "unknown";
type Run = Parameters<NativeCliApps["run"]>;
export async function continueCodeAIChat(input: {
  selection?: CodeAISelection; origin: string; projectPath: string; sessionId?: string; task: string; signal: AbortSignal;
  assert(): void; beforeSend(): Promise<void>;
  answer: Run[4]; settled: Run[5]; activity: Run[6];
}) {
  input.signal.throwIfAborted(); input.assert();
  const url = new URL("/ws/chat", input.origin.replace("http:", "ws:")); url.searchParams.set("project", input.projectPath);
  const ws = new WebSocket(url, { followRedirects: false, handshakeTimeout: 8000, maxPayload: 1024 * 1024, perMessageDeflate: false });
  const threadId = randomUUID();
  const base = () => ({ eventId: randomUUID(), provider: "codeai", providerInstanceId: "codeai-desktop", threadId, createdAt: new Date().toISOString() });
  let sessionId = input.sessionId;
  const creating = sessionId === undefined;
  const selection = input.selection;
  let reported: string | undefined, fallback = false;
  const modelId = (value: unknown) => typeof value === "string" && /^[a-z0-9][a-z0-9._:/@+-]{0,199}$/i.test(value) ? value : undefined;
  let sent = false, owned = false, stopping = false, finished = false, output = "";
  let complete: boolean | undefined;
  let terminal = false;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Set<string>();
  const seen = new Set<string>();
  return new Promise<{ ok: boolean; text: string; execution: Execution; sessionId?: string }>(resolve => {
    const finish = (ok: boolean, message: string, execution: Execution = ok ? "completed" : "unknown") => {
      if (finished) return; finished = true;
      clearTimeout(deadline); clearTimeout(admission); clearTimeout(stopTimer); clearInterval(guard); input.signal.removeEventListener("abort", stop);
      for (const requestId of pending) input.settled?.({ ...base(), type: "request.resolved", requestId, behavior: "deny", source: "unavailable" });
      pending.clear(); ws.close();
      const model = selection && sent ? JSON.stringify({
        requestedModel: selection.modelId ?? selection.model, requestedEffort: selection.effort, effortVerified: false,
        reportedModel: reported ?? null, fallback, modelMatch: selection.modelId && reported ? selection.modelId === reported : null,
      }) : "";
      resolve({ ok, execution, text: [output, message, model].filter(Boolean).join("\n\n"), ...(creating && sessionId ? { sessionId } : {}) });
    };
    const send = (action: string, payload: unknown) => ws.send(JSON.stringify({ action, payload }));
    const stop = () => {
      if (finished || stopping) return; stopping = true;
      if (!sent) { finish(false, "CodeAI task was cancelled before dispatch."); return; }
      if (owned && ws.readyState === WebSocket.OPEN) send("abort", { sessionId, source: "ai-bot" });
      stopTimer = setTimeout(() => finish(false, "CodeAI stop is unconfirmed. Read the original chat before retrying; the prompt was not replayed."), 8000);
    };
    const deadline = setTimeout(stop, 30 * 60_000);
    const admission = setTimeout(stop, 10000);
    const guard = setInterval(() => { try { input.assert(); } catch { output = ""; stop(); } }, 500);
    input.signal.addEventListener("abort", stop, { once: true });
    ws.on("error", () => !terminal && finish(false, sent ? "CodeAI connection lost; task outcome is unknown. Read the original chat before retrying. No prompt was replayed." : "CodeAI chat connection failed before dispatch."));
    ws.on("close", () => !terminal && finish(false, sent ? "CodeAI disconnected without a final task state. Read the original chat before retrying." : "CodeAI disconnected before dispatch."));
    ws.on("message", raw => {
      void (async () => {
        if (finished || terminal) return;
        const frame = JSON.parse(raw.toString()) as { event: string; payload?: Record<string, unknown> };
        const p = frame.payload ?? {};
        if (p.sessionId !== undefined && sessionId !== undefined && p.sessionId !== sessionId) { finish(false, "CodeAI returned a different chat. Nothing was retried; inspect native history."); return; }
        if (frame.event === "connection_ready") {
          if (sent || stopping) return;
          if (p.projectPath !== input.projectPath || p.mode !== "local") throw new Error("Wrong project");
          await input.beforeSend(); if (finished || stopping || sent) return; input.signal.throwIfAborted(); input.assert();
          sent = true;
          if (creating || selection) send("send_message", { prompt: input.task, ...(creating ? { forceNewSession: true } : { sessionId }), ...selection });
          else send("send_resume", { sessionId, prompt: input.task });
          return;
        }
        if (frame.event === "error" && owned && !stopping && p.sessionId === sessionId) {
          const code = typeof p.code === "string" && ["PROCESS_ERROR", "PROMPT_ERROR", "DISPATCH_ERROR", "CONTEXT_OVERFLOW", "TURN_FAILED"].includes(p.code) ? " (" + p.code + ")" : "";
          finish(false, "CodeAI reported a task error" + code + ". No retry was sent.", "failed"); return;
        }
        if (frame.event === "engine_session_reset" || frame.event === "error") { finish(false, "CodeAI could not confirm the original task. Inspect native history before any action. No retry was sent."); return; }
        if (!sent) return;
        if (frame.event === "model_fallback" && sessionId && p.sessionId === sessionId) {
          fallback = true; reported = modelId(p.toModel);
          input.activity?.({ ...base(), type: "runtime.notice", message: `CodeAI 已切换备用模型${reported ? " " + reported : ""}。` });
          return;
        }
        if (frame.event === "session_init") {
          if (creating && sessionId === undefined && typeof p.sessionId === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,255}$/.test(p.sessionId)) sessionId = p.sessionId;
          if (!sessionId || p.sessionId !== sessionId) throw new Error("Missing session");
          if (!fallback) reported = modelId(p.model);
          owned = true; clearTimeout(admission); if (stopping) send("abort", { sessionId, source: "ai-bot" }); return;
        }
        // CodeAI 1.6.8 also emits `aborted` with no running target; wait for its owned process_close.
        if (frame.event === "process_close") {
          if (!owned || p.sessionId !== sessionId) throw new Error("Unowned terminal state");
          if (stopping) { finish(false, "CodeAI task stopped (native process_close confirmed).", "stopped"); return; }
          terminal = true;
          try { input.assert(); await input.beforeSend(); }
          catch { output = ""; finish(false, "CodeAI source could not be verified after execution."); return; }
          if (complete === false || Number.isInteger(p.code) && p.code !== 0) finish(false, "CodeAI task failed. No retry was sent.", "failed");
          else if (complete && p.code === 0) finish(true, selection ? "CodeAI completed the task. Check reported model and fallback; effort is unverified." : creating ? "Created a native CodeAI chat with its current default model." : "Continued the original CodeAI chat with its current default model.");
          else finish(false, "CodeAI task ended without a successful completion.");
          return;
        }
        if (!owned || stopping) return;
        input.assert();
        if (frame.event === "assistant_text" && typeof p.text === "string") output = (p.replace === true || p.isPartial === false ? p.text : output + p.text).slice(-64_000);
        if (frame.event === "task_complete") complete = p.isError !== true && p.success !== false;
        if (frame.event === "tool_use_start" && typeof p.toolCallId === "string") input.activity?.({ ...base(), type: "item.started", itemType: "tool", itemId: p.toolCallId, title: String(p.toolName ?? "CodeAI"), input: JSON.stringify(p.toolInput ?? {}).slice(0, 32000) });
        if (frame.event === "tool_use_result" && typeof p.toolCallId === "string") input.activity?.({ ...base(), type: "item.completed", itemType: "tool", itemId: p.toolCallId, ok: p.isError !== true, output: String(p.result ?? "").slice(0, 32000) });
        if (frame.event === "permission_expired" && typeof p.requestId === "string" && pending.delete(p.requestId)) input.settled?.({ ...base(), type: "request.resolved", requestId: p.requestId, behavior: "deny", source: "unavailable" });
        if (frame.event !== "permission_request") return;
        if (p.sessionId !== sessionId || typeof p.requestId !== "string" || typeof p.toolName !== "string") throw new Error("Invalid permission");
        const requestId = p.requestId; if (seen.has(requestId)) return;
        if (requestId.length > 512 || seen.size >= 2000) throw new Error("Invalid permission count");
        seen.add(requestId); pending.add(requestId);
        const toolInput = p.toolInput && typeof p.toolInput === "object" ? p.toolInput as Record<string, unknown> : {};
        const questions = p.toolName === "AskUserQuestion" ? parseAskQuestions(toolInput) : null;
        const command = p.toolName === "Bash" && typeof toolInput.command === "string" ? toolInput.command : undefined;
        const decision = await input.answer({ ...base(), type: "request.opened", requestId, tool: p.toolName, requestType: questions ? "question" : "permission", summary: JSON.stringify({ tool: p.toolName, input: toolInput }).slice(0, 32000), requiresExplicitApproval: !questions,
          ...(questions ? { questions } : {}), ...(command ? { commandLine: command } : {}) });
        if (finished || stopping || !pending.delete(requestId)) return;
        input.assert();
        const answers = questions && decision.behavior === "answer" && decision.message ? questionAnswersById(decision.message, questions.map(question => ({ id: question.question, question }))) : undefined;
        const allow = questions ? !!answers && Object.keys(answers).length === questions.length : decision.behavior === "allow";
        await input.beforeSend(); if (finished || stopping) return; input.assert();
        send("permission_response", { requestId, decision: allow ? "allow" : "deny", ...(answers && allow ? { updatedInput: { ...toolInput, answers } } : {}) });
        input.settled?.({ ...base(), type: "request.resolved", requestId, behavior: allow ? "allow" : "deny", source: "user" });
      })().catch(() => { output = ""; stop(); if (!sent) finish(false, "CodeAI chat validation failed before dispatch."); });
    });
  });
}
