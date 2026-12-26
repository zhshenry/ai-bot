import type { ModelCatalog } from "../../contracts.ts";
import { buildPlanApprovalElicitation, createAcpElicitationRequest } from "../elicitation.ts";
import { grokChildUpdate } from "./grok-task-control.ts";
import type { AcpSupport } from "./driver-hooks.ts";
import type { AcpQuestionRequest } from "./question-requests.ts";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

export const grokAuthMethod: AcpSupport["pickAuthMethod"] = (methods, env) => {
  const order = env.XAI_API_KEY?.trim() ? ["xai.api_key", "cached_token", "grok.com"] : ["cached_token", "grok.com"];
  return order.find(id => methods.some(method => method.id === id)) ?? null;
};

const mcp = createAcpElicitationRequest();
export const grokElicit: AcpQuestionRequest = {
  cancelled: { outcome: "cancel" },
  parse(params) {
    const raw = object(params);
    const parsed = mcp.parse(raw.request ?? raw.params ?? raw);
    if (!parsed) return null;
    return { ...parsed, answered(message) {
      const { action, content } = object(parsed.answered(message));
      if (action !== "accept" && action !== "decline") return null;
      return { outcome: action, ...(content ? { content } : {}) };
    } };
  },
};

export const grokPlan: AcpQuestionRequest = {
  cancelled: { outcome: "abandoned" },
  parse(params) {
    const plan = object(params).planContent;
    if (typeof plan !== "string" || !plan.trim()) return null;
    const prompt = buildPlanApprovalElicitation({ plan, sourceApp: "Grok Build" });
    if (!prompt) return null;
    return { questions: prompt.card.questions, answered(message) {
      const answer = prompt.parseAnswer(message);
      if (!answer) return null;
      return { outcome: "abandoned", feedback: answer.feedback ?? (answer.approved ? "Plan reviewed. Wait for the next user turn." : "Revise the plan before execution.") };
    } };
  },
};

export function grokEffortCatalog(catalog: ModelCatalog, initialized: unknown): ModelCatalog {
  const state = object(object(object(initialized)._meta).modelState);
  const models = state.models ?? state.availableModels;
  if (!Array.isArray(models)) return catalog;
  const options = catalog.options.map(option => {
    const model = models.map(object).find(item => (item.modelId ?? item.id) === option.id);
    const levels = model?.reasoningEfforts ?? model?.supportedReasoningEfforts ?? model?.reasoningEffortLevels;
    if (!Array.isArray(levels)) return option;
    const variants = Array.from(new Set(levels.map(level => typeof level === "string" ? level : object(level).id)
      .filter((id): id is string => typeof id === "string" && /^[a-z][a-z0-9_-]{0,31}$/i.test(id)))).map(id => ({ id, label: id }));
    return variants.length ? { ...option, variants } : option;
  });
  return { ...catalog, options };
}

export const grokNotification: NonNullable<AcpSupport["vendorNotification"]> = (msg, context) => {
  const { session, current, emit, base } = context;
  if (!current || current.state.settled || typeof msg.method !== "string") return;
  if (msg.method === "session/update") return grokChildUpdate(msg.method, object(msg.params), context);
  if (!/^_?x\.ai\//.test(msg.method)) return;
  const data = object(msg.params);
  if (data.sessionId !== session.sessionId || !session.sessionId) return;
  const meta = base(current.turnId);
  const reason = object(data.cancellationContext).reason;
  if (reason === "HookDenied" || data.type === "HookDenied") {
    emit({ ...meta, type: "runtime.notice", message: "Grok blocked the operation through a configured hook." });
  } else if (msg.method.endsWith("/retry_state") && data.type === "failed") {
    emit({ ...meta, type: "runtime.notice", message: "Grok exhausted its retries. Check the current task before retrying." });
  } else if (msg.method.endsWith("/mcp/elicit_complete")) {
    emit({ ...meta, type: "runtime.notice", message: "Grok external authorization flow ended." });
  } else grokChildUpdate(msg.method, data, context);
};
