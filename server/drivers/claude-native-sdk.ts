import type { ElicitationResult, Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { spawnCli } from "../procs.ts";
import { newEventId, newId, type ProviderAdapter, type ProviderInstance, type RuntimeEvent } from "../contracts.ts";
import { parseAskQuestions, questionAnswersByQuestion, type AskQuestion } from "../../shared/ask-question.ts";
import { nativeCliEnvironment } from "../native-cli-environment.ts";
import { commandSummary, toolDetailPreview } from "../tool-summary.ts";
import { createAcpElicitationRequest, buildPlanApprovalElicitation, isHumanOnlyTool } from "./elicitation.ts";
import { claudeDisabledNativeSkillRules } from "./claude-unusable-tools.ts";
import { shellRequest } from "./permission-command.ts";
import { redactSecretsInText } from "../../shared/redact.ts";

type Reply = Parameters<ProviderAdapter["respondToRequest"]>[2];
type Query = typeof import("@anthropic-ai/claude-agent-sdk").query;

async function negotiateMode(stream: ReturnType<Query>, full: boolean, signal: AbortSignal) {
  await stream.initializationResult();
  for (const mode of ["bypassPermissions", "auto", "default"] as const) {
    if (mode === "bypassPermissions" && !full) continue;
    signal.throwIfAborted();
    const result = await stream.setPermissionMode(mode).catch(() => null);
    // Older CLIs acknowledge without echoing the mode. Only accept such an acknowledgement for the strict default.
    if (result === undefined && mode === "default") return mode;
    if (!result?.mode) continue;
    if (result.mode === mode || result.mode === "default" || mode === "bypassPermissions" && result.mode === "auto") return result.mode;
    throw new Error("Unexpected Claude permission mode.");
  }
  throw new Error("Claude did not confirm a permission mode.");
}

export function withClaudeSdk(instance: ProviderInstance, cli: string, environment: Record<string, string>, query?: Query): ProviderInstance {
  const active = new Map<string, { abort: AbortController; turnId: string; done: Promise<void> }>();
  const pending = new Map<string, { thread: string; settle(answer: Reply): void }>();
  const listeners = new Set<(event: RuntimeEvent) => void>();
  const emit = (event: RuntimeEvent) => { for (const listener of listeners) listener(event); };
  const native = instance.adapter;
  const adapter: ProviderAdapter = {
    ...native,
    onEvent(listener) {
      listeners.add(listener);
      const remove = native.onEvent(listener);
      return () => { listeners.delete(listener); remove(); };
    },
    async sendTurn(turn) {
      // Host-managed turns require the MCP broker even with no extra servers: Full still routes human questions through it.
      if (turn.integrations !== undefined || turn.guestConfined || turn.toolScope !== undefined || !turn.botId || turn.images?.length) return native.sendTurn(turn);
      const thread = turn.threadId;
      if (active.has(thread)) throw new Error("Claude session already active.");
      const turnId = newId();
      const abort = new AbortController();
      const base = () => ({ eventId: newEventId(), createdAt: new Date().toISOString(), threadId: thread, turnId, provider: native.provider });
      const ask = (tool: string, summary: string, signal: AbortSignal, questions?: AskQuestion[], actionUrl?: string, command?: string) =>
        new Promise<Reply>(resolve => {
          const requestId = newId();
          const cancel = () => settle({ behavior: "deny" });
          const settle = (answer: Reply) => {
            if (!pending.delete(requestId)) return;
            signal.removeEventListener("abort", cancel);
            abort.signal.removeEventListener("abort", cancel);
            emit({ ...base(), type: "request.resolved", requestId, behavior: answer.behavior, source: signal.aborted || abort.signal.aborted ? "system" : "user" });
            resolve(answer);
          };
          pending.set(requestId, { thread, settle });
          if (signal.aborted || abort.signal.aborted) return cancel();
          signal.addEventListener("abort", cancel, { once: true });
          abort.signal.addEventListener("abort", cancel, { once: true });
          emit({ ...base(), type: "request.opened", requestId, requestType: questions ? "question" : "permission", tool,
            summary: redactSecretsInText(summary).slice(0, 1200), questions, actionUrl, ...(command ? shellRequest(command, turn.cwd) : {}),
            requiresExplicitApproval: isHumanOnlyTool(tool) || undefined });
        });
      const run = async () => {
        emit({ ...base(), type: "turn.started" });
        let ok = false;
        try {
          const launch = query ?? (await import("@anthropic-ai/claude-agent-sdk")).query;
          const env = nativeCliEnvironment(environment);
          delete env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS;
          env.CLAUDE_CODE_DISABLE_CRON = "1";
          const full = turn.approvalMode === "full";
          let mode = full ? "bypassPermissions" : turn.approvalMode === "auto" ? "auto" : turn.approvalMode === "edits" ? "acceptEdits" : "default";
          const reportMode = (actual: string) => {
            if (actual !== mode) emit({ ...base(), type: "runtime.notice", message: "Claude Code permission mode: " + actual });
            mode = actual;
          };
          const options: Options = {
            spawnClaudeCodeProcess({ args, env, cwd, signal }) {
              return spawnCli(cli, args[0] === cli ? args.slice(1) : args, { env, cwd, signal, stdio: ["pipe", "pipe", "pipe"] }, "bot");
            },
            pathToClaudeCodeExecutable: cli, env, cwd: turn.cwd, model: turn.model || undefined, abortController: abort,
            settingSources: ["user", "project", "local"], persistSession: !turn.ephemeral,
            ...(turn.nativeExistingThread ? { resume: turn.nativeExistingThread.id } : {}),
            ...(turn.system ? { systemPrompt: { type: "preset", preset: "claude_code", append: turn.system } } : {}),
            disallowedTools: claudeDisabledNativeSkillRules(turn.botId), permissionMode: turn.approvalMode === "edits" ? "acceptEdits" : "default",
            ...(full ? { allowDangerouslySkipPermissions: true } : {}),
            async canUseTool(tool, input, { signal }) {
              const deny = { behavior: "deny" as const, message: "Action was not approved." };
              if (signal.aborted || abort.signal.aborted) return deny;
              const plan = tool === "ExitPlanMode" && typeof input.plan === "string" ? buildPlanApprovalElicitation({ plan: input.plan }) : null;
              const questions = plan?.card.questions ?? (tool === "AskUserQuestion" ? parseAskQuestions(input) : null);
              if (questions?.length) {
                const reply = await ask(tool, questions.map(q => q.question).join(" · "), signal, questions);
                if (reply.behavior !== "answer" || !reply.message || signal.aborted || abort.signal.aborted) return deny;
                if (plan) {
                  const answer = plan.parseAnswer(reply.message);
                  return answer?.approved ? { behavior: "allow", updatedInput: input } : { ...deny, message: answer?.feedback ?? deny.message };
                }
                const answers = questionAnswersByQuestion(reply.message, questions);
                return questions.every(q => answers[q.question]?.trim()) ? { behavior: "allow", updatedInput: { ...input, answers } } : deny;
              }
              if (isHumanOnlyTool(tool)) return deny;
              const command = tool === "Bash" && typeof input.command === "string" ? input.command : undefined;
              const detail = command ?? (typeof input.file_path === "string" ? input.file_path : "");
              const answer = await ask(tool, tool + " " + detail, signal, undefined, undefined, command);
              return answer.behavior === "allow" && !signal.aborted && !abort.signal.aborted ? { behavior: "allow", updatedInput: input } : deny;
            },
            async onElicitation(request, { signal }) {
              const parsed = createAcpElicitationRequest().parse(request);
              if (!parsed) return { action: "decline" };
              const answer = await ask("MCP", request.message, signal, parsed.questions, parsed.actionUrl);
              if (signal.aborted || abort.signal.aborted || answer.behavior !== "answer" || !answer.message) return { action: "cancel" };
              return parsed.answered(answer.message) as ElicitationResult | null ?? { action: "decline" };
            },
          };
          // Only the original process can negotiate permissions. Never replay a prompt to recover from a refusal.
          let releasePrompt!: (send: boolean) => void;
          const ready = new Promise<boolean>(resolve => { releasePrompt = resolve; });
          const prompt = async function* (): AsyncGenerator<SDKUserMessage> {
            if (!await ready || abort.signal.aborted) return;
            yield { type: "user", session_id: turn.nativeExistingThread?.id ?? "", parent_tool_use_id: null,
              message: { role: "user", content: turn.text } };
          };
          abort.signal.throwIfAborted();
          const stream = launch({ prompt: prompt(), options });
          let initialized = false;
          try {
            if (full || turn.approvalMode === "auto") reportMode(await negotiateMode(stream, full, abort.signal));
            abort.signal.throwIfAborted();
            releasePrompt(true);
            for await (const event of stream) {
              abort.signal.throwIfAborted();
              if (event.type === "system" && event.subtype === "init") {
                if (turn.nativeExistingThread && event.session_id !== turn.nativeExistingThread.id) {
                  emit({ ...base(), type: "runtime.error", message: "Claude Code opened a different native conversation. The task was stopped. Check the original history before retrying." });
                  return;
                }
                initialized = true;
                emit({ ...base(), type: "session.started", sessionId: event.session_id, model: event.model });
                reportMode(event.permissionMode);
              } else if (event.type === "assistant") {
                for (const block of event.message.content) {
                  if (block.type === "text") emit({ ...base(), type: "content.delta", streamKind: "assistant_text", delta: block.text });
                  if (block.type === "tool_use") emit({ ...base(), type: "item.started", itemType: "tool", title: block.name, itemId: block.id,
                    summary: commandSummary(block.input), input: toolDetailPreview(block.input) });
                }
              } else if (event.type === "user" && Array.isArray(event.message.content)) {
                for (const block of event.message.content) if (block.type === "tool_result")
                  emit({ ...base(), type: "item.completed", itemType: "tool", ok: !block.is_error, itemId: block.tool_use_id, output: toolDetailPreview(block.content) });
              } else if (event.type === "system" && event.subtype === "task_progress") {
                emit({ ...base(), type: "item.updated", itemType: "tool", itemId: event.tool_use_id ?? event.task_id });
              } else if (event.type === "result") {
                ok = initialized && event.subtype === "success" && !event.is_error;
                break;
              }
            }
          } finally { releasePrompt(false); stream.close(); }
        } catch {
          if (!abort.signal.aborted) emit({ ...base(), type: "runtime.error", message: "Claude Code did not confirm completion. Check the connected CLI and session." });
        } finally {
          for (const request of pending.values()) if (request.thread === thread) request.settle({ behavior: "deny" });
          active.delete(thread);
          emit({ ...base(), type: "turn.completed", ok, stopReason: abort.signal.aborted ? "interrupted" : ok ? "end_turn" : "error", cost: null });
        }
      };
      active.set(thread, { turnId, abort, done: Promise.resolve().then(run) });
      return { turnId };
    },
    async respondToRequest(thread, id, reply) {
      const request = pending.get(id);
      if (!request) return native.respondToRequest(thread, id, reply);
      if (request.thread !== thread) return "unavailable";
      request.settle(reply);
      return reply.behavior === "allow" ? "allowed-once" : reply.behavior === "answer" ? "answered" : "rejected";
    },
    async interruptTurn(thread, turnId) {
      const current = active.get(thread);
      if (!current) return native.interruptTurn(thread, turnId);
      if (!turnId || turnId === current.turnId) { current.abort.abort(); await current.done; }
    },
    async stopAll() {
      const turns = [...active.values()];
      for (const turn of turns) turn.abort.abort();
      await Promise.all(turns.map(turn => turn.done));
      await native.stopAll();
    },
    hasSession: id => active.has(id) || native.hasSession(id),
  };
  return new Proxy(instance, { get(target, key) {
    if (key === "adapter") return adapter;
    if (key === "dispose") return async () => { await adapter.stopAll(); await instance.dispose(); };
    return Reflect.get(target, key, target);
  } });
}
