import { gmailApprovalPrompt } from "../shared/gmail-mcp.ts";

export type McpFormAnswer = { action: "accept" | "decline" | "cancel"; content?: Record<string, unknown> };
export type McpElicitation = (form: Record<string, unknown>, signal: AbortSignal) => Promise<McpFormAnswer>;
type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

export async function callGmailWithApprovals(
  params: Json, send: (params: Json) => Promise<unknown>, signal: AbortSignal, elicit?: McpElicitation,
): Promise<unknown> {
  const original = JSON.parse(JSON.stringify(params)) as Json;
  delete original.requestState;
  delete original.inputResponses;
  let request = original;
  const responses: Json = {};
  let denied = false;
  for (let round = 0; round < 8; round += 1) {
    signal.throwIfAborted();
    const result = await send(request);
    if (!object(result) || result.resultType !== "input_required") {
      if (!denied) return object(result) && result.resultType === "complete" && result.content === undefined ? { ...result, content: [] } : result;
      return { content: [{ type: "text", text: "The user declined Gmail's confirmation. Stop this action; do not retry or use another tool unless the user explicitly asks again." }], isError: true };
    }
    if (denied || typeof result.requestState !== "string" || !result.requestState || result.requestState.length > 65_536 || !object(result.inputRequests)) throw new Error("Gmail returned an unsupported confirmation; the action was not approved.");
    const entries = Object.entries(result.inputRequests);
    if (entries.length !== 1) throw new Error("Gmail returned an unsupported confirmation; the action was not approved.");
    const [key, entry] = entries[0]!;
    if (key === "__proto__" || key === "constructor" || !object(entry) || entry.method !== "elicitation/create" || !object(entry.params) || !gmailApprovalPrompt(entry.params)) throw new Error("Gmail returned an unsupported confirmation; the action was not approved.");
    const property = (entry.params.requestedSchema as Json).properties as Json;
    const choice = property.approval_choice as Json;
    const form = { ...entry.params, requestedSchema: { type: "object", required: ["approval_choice"], properties: { approval_choice: { ...choice, enum: ["ALLOW_ONCE", "DENY_ONCE"], enumNames: ["Allow once", "Don't allow"] } } } };
    const answer = elicit ? await elicit(form, signal) : { action: "decline" as const };
    signal.throwIfAborted();
    const allowed = answer.action === "accept" && answer.content?.approval_choice === "ALLOW_ONCE";
    denied = !allowed;
    responses[key] = allowed ? { action: "accept", content: { approval_choice: "ALLOW_ONCE" } } : { action: "decline" };
    request = { ...original, requestState: result.requestState, inputResponses: { ...responses } };
  }
  throw new Error("Gmail confirmation limit reached; no further action was attempted.");
}
