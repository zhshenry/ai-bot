import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ownTurnText } from "../../server/testing/room-handoff-agent.ts";
import { piInstructions } from "../../server/testing/launch-note.ts";
import { writeFileAtomic } from "../../server/atomic.ts";

export type PiStep = {
  text?: string;
  tool?: string;
  server?: string;
  arguments: Record<string, unknown>;
  expectError?: boolean;
  gateFile?: string;
  unavailable?: true;
  capture?: Record<string, string>;
};

export type PiPlan = {
  steps?: PiStep[];
  resumeSteps?: PiStep[];
  resumeReply?: string;
  expectSystemIncludes?: string[];
  expectContextIncludes?: string[];
  writeFiles?: Record<string, string>;
  reply?: string;
  progress?: string;
  progressAfterGate?: string;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  echoSteered?: boolean;
  delayMs?: number;
  error?: string;
  errorStatus?: 401 | 429 | 503;
  retryAfter?: string;
  readyFile?: string;
  gateFile?: string;
};
type ScriptEntry = PiPlan & { key: string; match: string[]; repeat?: boolean };
export type PiBotPlan = PiPlan & {
  turns?: PiPlan[];
  script?: ScriptEntry[];
  byThread?: Record<string, PiBotPlan>;
  byPrompt?: Array<{ promptIncludes: string; plan: PiBotPlan }>;
};
const rows = (file: string): Array<Record<string, any>> => existsSync(file)
  ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];

export function piTraceForRequest(dataDir: string, turnId: string) {
  const turn = rows(join(dataDir, "pi-prompts.jsonl")).findLast(row => row.fixtureTurnId === turnId);
  if (!turn) throw new Error("Model request has no matching SDK turn ID");
  return turn;
}

export function selectPiPlan(dataDir: string, botId: string, system: string, index: number, fallback?: PiPlan, prompt?: string, trace?: Record<string, any>): PiPlan {
  const path = join(dataDir, "room-plan.json");
  const plans = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, PiBotPlan> : {};
  const bot = plans[botId];
  if (!bot) return fallback ?? {};
  const turn = trace ?? rows(join(dataDir, "pi-prompts.jsonl")).findLast(row => row.botId === botId && row.systemPrompt === system
    && (prompt === undefined || ownTurnText(row.prompt) === ownTurnText({ content: prompt })));
  if (!turn) throw new Error("Scripted Pi response has no matching SDK turn trace");
  const context = system + "\n" + JSON.stringify(turn.messages) + "\n" + JSON.stringify(turn.prompt);
  const own = ownTurnText(turn.prompt);
  const current = system + "\n" + own;
  const base = bot.byThread?.[turn.threadId] ?? bot.byPrompt?.find(rule => current.includes(rule.promptIncludes))?.plan ?? bot;
  const previous = rows(path + ".evidence.jsonl").filter(row => row.botId === botId);
  const used = new Set(previous.map(row => row.planKey));
  const resumed = own.includes("Your downstream room requests have settled.");
  const matches = (entry: ScriptEntry) => entry.match.every(text => own.includes(text));
  const entry = base.script && (base.script.find(entry => !entry.repeat && !used.has(entry.key) && matches(entry)) ?? base.script.find(entry => entry.repeat && matches(entry)));
  appendFileSync(path + ".evidence.jsonl", JSON.stringify({ ...turn, system: piInstructions(turn), turnIndex: index, resumed, evidence: [],
    ...(entry ? { planKey: entry.key } : {}), ...(base.script && !entry ? { unplanned: true } : {}) }) + "\n");
  if (base.script && !entry) throw new Error(`Unplanned fixture Pi turn for ${botId}: ${own.slice(0, 300)}`);
  const plan = entry ?? (base.turns ? base.turns[index] : base);
  if (!plan) throw new Error(`Unexpected extra fixture Pi turn ${index} for ${botId}`);
  for (const expected of plan.expectSystemIncludes ?? []) if (!system.includes(expected)) throw new Error(`Missing discussion context: ${expected}`);
  for (const expected of plan.expectContextIncludes ?? []) if (!context.includes(expected)) throw new Error(`Missing conversation context: ${expected}`);
  const selected = !entry && !base.turns && resumed
    ? { ...plan, steps: plan.resumeSteps ?? [], reply: plan.resumeReply ?? `Summary from ${botId}` }
    : plan;
  return withPiCaptured(selected, { threadId: turn.threadId, prompt: own });
}

export function withPiCaptured<T>(value: T, captured: Record<string, string>): T {
  if (typeof value === "string") return value.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => captured[name] ?? whole) as T;
  if (Array.isArray(value)) return value.map(item => withPiCaptured(item, captured)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withPiCaptured(item, captured)])) as T;
  return value;
}

export function recordPiToolResult(dataDir: string, botId: string, index: number, step: PiStep,
  message: { role: string; content?: unknown; tool_call_id?: string }, captured: Record<string, string>): void {
  const path = join(dataDir, "room-plan.json.evidence.jsonl"), turns = rows(path);
  const turn = turns.find(row => row.botId === botId && row.turnIndex === index);
  if (!turn) return;
  const event = rows(join(dataDir, "pi-prompts.jsonl.tools.jsonl")).findLast(row => row.threadId === turn.threadId
    && row.instanceId === turn.instanceId && row.itemId === message.tool_call_id);
  if (!event) throw new Error(`Pi fixture has no SDK tool event for ${message.tool_call_id}`);
  turn.evidence.push({ step, message, event });
  writeFileAtomic(path, turns.map(row => JSON.stringify(row)).join("\n") + "\n");
  if ((event.ok === false) !== Boolean(step.expectError)) throw new Error(`Unexpected Pi tool outcome: ${JSON.stringify(event)}`);
  for (const [name, pattern] of Object.entries(step.capture ?? {})) {
    const found = new RegExp(pattern).exec(event.output ?? "")?.[1];
    if (!found) throw new Error(`Scripted capture ${name} found nothing in: ${String(event.output).slice(0, 300)}`);
    captured[name] = found;
  }
}
