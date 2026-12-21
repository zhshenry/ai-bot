import { stripVTControlCharacters } from "node:util";
import { z } from "zod";
import type { officeRunner } from "./cli.ts";
import { weclawAccount } from "./meeting-content.ts";
import { runAdapter } from "../connector-packages/adapter.ts";
import { officeToolAllowed } from "./enterprise.ts";

const modelPattern = /^[^\s:]+:[^\s]+$/u;
const MAX_TASK_CHARS = 8000;
const taskInput = z.object({ task: z.string().trim().min(1).max(MAX_TASK_CHARS).refine(value => !value.includes("\0")), model: z.string().trim().max(1024).regex(modelPattern).refine(value => !value.includes("\0")).optional() }).strict();
const modelsOutput = z.object({ providers: z.array(z.object({ id: z.string().min(1), name: z.string().optional(), models: z.array(z.string().regex(modelPattern)) })) });

function parseModels(raw: string) {
  const decoded = JSON.parse(raw);
  const candidates = ["root", "data", "result", "payload"].filter(name =>
    Array.isArray((name === "root" ? decoded : decoded?.[name])?.providers));
  const selected = runAdapter("weclaw", "model-list", { candidates });
  if (selected === undefined) return modelsOutput.parse(decoded);
  if (typeof selected !== "string" || !candidates.includes(selected) || decoded.ok === false || decoded.success === false ||
      (decoded.code !== undefined && !["0", "200"].includes(String(decoded.code)))) throw new Error("Invalid model list");
  return modelsOutput.parse(selected === "root" ? decoded : decoded[selected]);
}

export const WECLAW_AGENT_TOOLS = [
  { name: "WECLAW_AGENT_MODELS", description: "List the models configured in Employee Assistant, as providerID:modelID. Use these exact IDs when the user requests a specific model for WECLAW_AGENT_TASK. For a mapped Desktop session, also query WECLAW_TASK_STATUS with sessionId and models=true for the project catalog. A listed model does not guarantee quota. This does not list coding tasks, read task results or control existing chats.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: "WECLAW_AGENT_TASK", description: "Submit one user-requested task to Employee Assistant's default agent, optionally selecting a model from WECLAW_AGENT_MODELS. The employee assistant executes it in its own context and under its own rules. Every submission needs explicit confirmation in AI Bot chat, including Full access. An accepted receipt contains agentId and traceId; it is NOT a completed task or final result. Report accepted/completion unverified and the receipt IDs. Use WECLAW_TASK_STATUS for native session state and exact-message results when available. AgentSession mapping alone does not prove this trace completed. WECLAW_SESSION_STOP targets a confirmed native session, not an arbitrary trace. Never resend an unknown or interrupted submission automatically; stopping this call does not cancel the employee assistant's task.", inputSchema: { type: "object", properties: { task: { type: "string", minLength: 1, maxLength: MAX_TASK_CHARS }, model: { type: "string", maxLength: 1024, pattern: "^[^\\s:]+:[^\\s]+$" } }, required: ["task"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
];

async function checkAccount(runner: Pick<ReturnType<typeof officeRunner>, "run">, account: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const current = weclawAccount(await runner.run(["whoami"], 5000, signal));
  signal.throwIfAborted();
  if (current !== account) throw new Error("Employee assistant account changed; reconnect the app");
}
function unknown(reason: "receipt-unverified" | "account-unverified") {
  return { status: "unknown", completion: "unverified", reason, message: "The submission may have reached Employee Assistant. Do not resend automatically. Check the original operation in Employee Assistant; use the native session status tools when available; never infer completion or cancellation from this receipt." };
}

export async function callWeclawAgent(runner: Pick<ReturnType<typeof officeRunner>, "run">, account: string, name: string, value: unknown, signal: AbortSignal) {
  if (!officeToolAllowed("weclaw", name)) throw new Error("Employee Assistant disabled");
  if (name === "WECLAW_AGENT_MODELS") {
    z.object({}).strict().parse(value ?? {});
    await checkAccount(runner, account, signal);
    const models = parseModels(await runner.run(["agent", "models"], 10_000, signal));
    await checkAccount(runner, account, signal);
    return models;
  }
  if (name !== "WECLAW_AGENT_TASK") throw new Error("Unknown employee assistant tool");
  const input = taskInput.parse(value);
  await checkAccount(runner, account, signal);
  if (!officeToolAllowed("weclaw", name)) throw new Error("Employee Assistant disabled");
  let output: string;
  try { output = await runner.run(["agent", "task", ...(input.model ? ["--model", input.model] : []), "--", input.task], 30_000, signal); }
  catch { return unknown("receipt-unverified"); }
  const receipt = /^✓ Task accepted — agent: ([^\s,]{1,128}), trace: ([^\s]{1,128})$/u.exec(stripVTControlCharacters(output).trim());
  if (!receipt) return unknown("receipt-unverified");
  try { await checkAccount(runner, account, signal); }
  catch { return unknown("account-unverified"); }
  return { status: "accepted", completion: "unverified", agentId: receipt[1], traceId: receipt[2], message: "Task accepted by Employee Assistant; completion has not been verified. This receipt is not a final result. Do not submit it again to check progress." };
}
