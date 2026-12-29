import type { AgentTool } from "@earendil-works/pi-agent-core";
import { DATA_DIR } from "../config.ts";
import type { RuntimeEvent, SendTurnInput } from "../contracts.ts";
import { appendDecision } from "../decision-log.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import { welinkConfirmation, type ChatToolCallView, type ChatToolSession } from "./chat-mcp-tools.ts";
import type { createChatToolApproval } from "./chat-tool-approval.ts";
import type { GitHubReadPlan } from "./github-read-plan.ts";
import { mcpConfirmationRequired, piToolDecision } from "./pi-tool-policy.ts";
import { reviewPiTool, toolReviewIdentity } from "./pi-tool-review.ts";

export function createPiToolAuthorizer(options: {
  turn: SendTurnInput;
  signal: AbortSignal;
  safe: (text: string) => string;
  reviewer: Pick<Parameters<typeof reviewPiTool>[0], "model" | "streamFn" | "key" | "onUsage">;
  tools: () => ChatToolSession | undefined;
  definition: (name: string) => AgentTool | undefined;
  githubPlan: GitHubReadPlan;
  ask: ReturnType<typeof createChatToolApproval>["ask"];
  notice: (notice: Pick<Extract<RuntimeEvent, { type: "runtime.notice" }>, "message" | "text">) => void;
}) {
  const { turn, signal, safe } = options;
  const rejectedCalls = new Set<string>();
  return async (shown: ChatToolCallView, callId?: string, boundCwd?: string): Promise<boolean> => {
    const tool = shown.permissionTool ?? shown.title;
    const identity = toolReviewIdentity(tool, boundCwd ? { ...shown.input, projectPath: boundCwd } : shown.input);
    if (rejectedCalls.has(identity)) return false;
    const boundProject = boundCwd ? safe(boundCwd) : undefined;
    const mode = turn.guestConfined ? "ask" : turn.approvalModeNow?.() ?? turn.approvalMode;
    const context = mode === "auto" && shown.kind === "browser" ? turn.approvalContext?.() : undefined;
    const mustConfirm = () => mcpConfirmationRequired(shown, mode, turn.outboundNow?.());
    const manual = mustConfirm();
    const decision = manual ? "ask" : piToolDecision(mode, shown, Boolean(context?.length));
    if (decision === "allow") return true;
    const summary = shown.welinkRequestId ? welinkConfirmation(shown.input, safe) : safe(JSON.stringify(shown.input));
    let askSummary = summary, reviewReason: string | undefined;
    const explicit = manual || shown.alwaysConfirm === true || shown.kind === "host-desktop"
      || shown.kind === "host-file" && (["trash_files", "restore_file_revision"].includes(shown.operation ?? "") || shown.operation === "write_file" && shown.input.overwrite === true);
    if (decision === "review") {
      const authorization = context ?? turn.approvalContext?.(), authorizationIdentity = JSON.stringify(authorization);
      const definition = shown.resolveDefinition ? await shown.resolveDefinition(signal)
        : shown.definition ?? (shown.github ? undefined : options.definition(shown.title));
      const language = conversationLanguage(turn.threadId);
      const tools = options.tools();
      const plan = callId && tools && authorization?.length
        ? await options.githubPlan.prepare(callId, shown, authorizationIdentity, tools, signal, safe) : {};
      const review = plan.reuse ? { decision: "allow", reason: plan.reuse } : await reviewPiTool({ ...options.reviewer, language, request: safe(turn.text), tool,
        relatedOperations: plan.related, boundProject,
        authorization: authorization?.map(instruction => ({ ...instruction, text: safe(instruction.text) })), cwd: turn.cwd,
        definition: definition ? JSON.parse(safe(JSON.stringify({ name: definition.name, description: definition.description, parameters: definition.parameters }))) : undefined,
        input: JSON.parse(summary) as Record<string, unknown>, signal });
      const canApprove = review.decision === "allow" && (turn.approvalModeNow?.() ?? turn.approvalMode) === "auto"
        && !mustConfirm() && JSON.stringify(turn.approvalContext?.()) === authorizationIdentity;
      const reason = safe(!canApprove && review.decision === "allow" ? serverLine(language, "server.toolReview.changed") : review.reason);
      appendDecision(DATA_DIR, { threadId: turn.threadId, botId: turn.botId,
        tool, decision: canApprove ? "auto-approved" : "card-shown",
        source: "auto-review", summary: reason, rule: identity, boundProject });
      const reviewKey = canApprove ? "server.toolReview.allowed" : review.decision === "deny" ? "server.toolReview.deny" : "server.toolReview.ask";
      options.notice({ message: serverLine(language, reviewKey, { reason }),
        text: { key: reviewKey, params: { reason, tool: safe(tool), ...(callId ? { callId: safe(callId) } : {}),
          ...(shown.github ? { service: "github" } : shown.kind === "browser" ? { service: "browser" } : {}), ...(canApprove && plan.reuse ? { reused: 1 } : {}) } } });
      signal.throwIfAborted();
      if (canApprove) { plan.approve?.(reason); return true; }
      reviewReason = reason;
      askSummary = `${reviewReason}\n\n${summary}`;
    }
    const allowed = await options.ask(tool, askSummary, undefined, shown.welinkRequestId, explicit || decision === "review", { reviewReason, boundProject });
    if (!allowed) rejectedCalls.add(identity);
    return allowed;
  };
}
